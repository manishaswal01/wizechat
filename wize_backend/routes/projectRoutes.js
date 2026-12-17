// backend/routes/projectRoutes.js
// Unified Project Management & Project Submission Deadline module built directly on existing rooms + room_members tables.
const express = require('express');
const fs = require('fs');
const router = express.Router();
const { query } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');
const { fileUploader } = require('../middleware/fileUpload');
const { slugifyRoomName } = require('../middleware/security');
const {
    canUserAccessRoom,
    createNotification,
    computeProjectMeta,
    getAppSetting,
    checkAndSendDeadlineReminders
} = require('../utils/helpers');

const VALID_PROJECT_STATUSES = new Set([
    'not_started',
    'in_progress',
    'under_review',
    'completed',
    'on_hold',
    'overdue'
]);

const VALID_REVIEW_STATUSES = new Set([
    'approved',
    'rejected',
    'resubmission_requested'
]);

const handleSubmissionUpload = (req, res, next) => {
    fileUploader.single('submissionFile')(req, res, (err) => {
        if (err) return res.status(400).json({ success: false, error: err.message });
        next();
    });
};

// ======================= 1. LIST PROJECTS =======================
router.get('/', verifyToken, async (req, res) => {
    const includeArchived = req.query.includeArchived === 'true' && req.user.role === 'admin';
    try {
        let projectsRes;
        if (req.user.role === 'admin') {
            projectsRes = await query(
                `SELECT r.*,
                        u_creator.username AS creator_name,
                        u_deadline.username AS deadline_setter_name,
                        (SELECT COUNT(*)::int FROM room_members rm WHERE rm.room_id = r.id) AS member_count,
                        (SELECT COUNT(*)::int FROM project_submissions ps WHERE ps.room_id = r.id) AS submission_count,
                        (SELECT status FROM project_submissions ps WHERE ps.room_id = r.id ORDER BY ps.submitted_at DESC LIMIT 1) AS latest_submission_status
                 FROM rooms r
                 LEFT JOIN users u_creator ON r.created_by = u_creator.id
                 LEFT JOIN users u_deadline ON r.deadline_set_by = u_deadline.id
                 WHERE r.is_group = true
                   AND r.name != 'general-chat'
                   AND (r.is_project = true OR r.parent_room_id IS NOT NULL OR r.deadline IS NOT NULL)
                   ${includeArchived ? '' : 'AND (r.is_archived = false OR r.is_archived IS NULL)'}
                 ORDER BY r.deadline ASC NULLS LAST, r.created_at DESC`
            );
        } else {
            projectsRes = await query(
                `SELECT DISTINCT r.*,
                        u_creator.username AS creator_name,
                        u_deadline.username AS deadline_setter_name,
                        (SELECT COUNT(*)::int FROM room_members rm2 WHERE rm2.room_id = r.id) AS member_count,
                        (SELECT COUNT(*)::int FROM project_submissions ps WHERE ps.room_id = r.id) AS submission_count,
                        (SELECT status FROM project_submissions ps WHERE ps.room_id = r.id ORDER BY ps.submitted_at DESC LIMIT 1) AS latest_submission_status
                 FROM rooms r
                 JOIN room_members rm ON rm.room_id = r.id
                 LEFT JOIN users u_creator ON r.created_by = u_creator.id
                 LEFT JOIN users u_deadline ON r.deadline_set_by = u_deadline.id
                 WHERE rm.user_id = $1
                   AND r.is_group = true
                   AND r.name != 'general-chat'
                   AND (r.is_project = true OR r.parent_room_id IS NOT NULL OR r.deadline IS NOT NULL)
                   AND (r.is_archived = false OR r.is_archived IS NULL)
                 ORDER BY r.deadline ASC NULLS LAST, r.created_at DESC`,
                [req.user.id]
            );
        }

        const projects = projectsRes.rows.map(computeProjectMeta);
        return res.json({ success: true, projects });
    } catch (err) {
        console.error('List projects error:', err);
        return res.status(500).json({ success: false, error: 'Failed to fetch projects.' });
    }
});

// ======================= 2. UPCOMING & OVERDUE DEADLINES =======================
router.get('/deadlines/upcoming', verifyToken, async (req, res) => {
    try {
        let rows;
        if (req.user.role === 'admin') {
            const r = await query(
                `SELECT r.* FROM rooms r
                 WHERE r.is_group = true
                   AND r.deadline IS NOT NULL
                   AND (r.is_archived = false OR r.is_archived IS NULL)
                   AND COALESCE(r.project_status, 'not_started') != 'completed'
                 ORDER BY r.deadline ASC`
            );
            rows = r.rows;
        } else {
            const r = await query(
                `SELECT DISTINCT r.* FROM rooms r
                 JOIN room_members rm ON rm.room_id = r.id
                 WHERE rm.user_id = $1
                   AND r.is_group = true
                   AND r.deadline IS NOT NULL
                   AND (r.is_archived = false OR r.is_archived IS NULL)
                   AND COALESCE(r.project_status, 'not_started') != 'completed'
                 ORDER BY r.deadline ASC`,
                [req.user.id]
            );
            rows = r.rows;
        }

        const deadlines = rows.map(computeProjectMeta);
        return res.json({ success: true, deadlines });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to load upcoming deadlines.' });
    }
});

// ======================= 3. TRIGGER DEADLINE REMINDER SCAN (ADMIN) =======================
router.post('/deadlines/check-reminders', verifyToken, requireAdmin, async (req, res) => {
    try {
        await checkAndSendDeadlineReminders(req.io);
        return res.json({ success: true, message: 'Deadline reminders checked and dispatched.' });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to run reminder check.' });
    }
});

// ======================= 4. CREATE PROJECT =======================
router.post('/', verifyToken, async (req, res) => {
    try {
        if (req.user.role !== 'admin') {
            const allowed = Boolean(await getAppSetting('allow_employee_project_creation', false));
            if (!allowed) {
                return res.status(403).json({
                    success: false,
                    error: 'Only administrators are permitted to create projects.'
                });
            }
        }

        const { name, description, parent_room_id, deadline, project_status, member_ids } = req.body;
        const cleanName = slugifyRoomName(name);

        if (!cleanName || cleanName.length < 2) {
            return res.status(400).json({ success: false, error: 'Project title must be at least 2 characters.' });
        }

        const status = VALID_PROJECT_STATUSES.has(project_status) ? project_status : 'not_started';
        const deadlineVal = deadline ? String(deadline).slice(0, 10) : null;
        if (deadlineVal && !/^\d{4}-\d{2}-\d{2}$/.test(deadlineVal)) {
            return res.status(400).json({ success: false, error: 'Invalid deadline format. Expected YYYY-MM-DD.' });
        }

        const result = await query(
            `INSERT INTO rooms (name, is_group, is_project, description, parent_room_id, created_by, deadline, deadline_set_by, project_status, progress, is_archived)
             VALUES ($1, true, true, $2, $3, $4, $5, $6, $7, 0, false)
             RETURNING *`,
            [
                cleanName,
                description ? String(description).trim().slice(0, 2000) : null,
                parent_room_id || null,
                req.user.id,
                deadlineVal,
                deadlineVal ? req.user.id : null,
                status
            ]
        );

        const project = result.rows[0];

        // Add creator as member
        const uniqueMemberIds = new Set([req.user.id]);
        if (Array.isArray(member_ids)) {
            for (const id of member_ids) {
                const num = Number(id);
                if (Number.isInteger(num) && num > 0) uniqueMemberIds.add(num);
            }
        }

        for (const uid of uniqueMemberIds) {
            await query(
                `INSERT INTO room_members (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
                [project.id, uid]
            );
            if (uid !== req.user.id) {
                await createNotification({
                    io: req.io,
                    userId: uid,
                    type: 'project_assigned',
                    title: `Assigned to Project: #${project.name}`,
                    body: deadlineVal
                        ? `You were assigned to "${project.name}" with deadline ${deadlineVal}.`
                        : `You were assigned to project "${project.name}".`,
                    roomId: project.id
                });
                if (req.io) {
                    req.io.to(`user:${uid}`).emit('new_room_created', project);
                }
            }
        }

        if (req.io) {
            req.io.to(`user:${req.user.id}`).emit('new_room_created', project);
        }

        return res.status(201).json({
            success: true,
            message: 'Project created successfully.',
            project: computeProjectMeta(project)
        });
    } catch (err) {
        console.error('Create project error:', err);
        return res.status(500).json({ success: false, error: 'Failed to create project.' });
    }
});

// ======================= 5. GET SINGLE PROJECT DETAILS =======================
router.get('/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    try {
        const access = await canUserAccessRoom(id, req.user.id, req.user.role);
        if (!access.allowed) {
            return res.status(access.room ? 403 : 404).json({ success: false, error: access.reason });
        }

        const projRes = await query(
            `SELECT r.*,
                    u_creator.username AS creator_name,
                    u_deadline.username AS deadline_setter_name
             FROM rooms r
             LEFT JOIN users u_creator ON r.created_by = u_creator.id
             LEFT JOIN users u_deadline ON r.deadline_set_by = u_deadline.id
             WHERE r.id = $1`,
            [id]
        );

        const membersRes = await query(
            `SELECT u.id, u.username, u.email, u.role, u.status, u.department, u.job_title
             FROM users u
             JOIN room_members rm ON u.id = rm.user_id
             WHERE rm.room_id = $1
             ORDER BY u.username ASC`,
            [id]
        );

        const subsRes = await query(
            `SELECT ps.*,
                    u_sub.username AS submitter_name,
                    u_rev.username AS reviewer_name
             FROM project_submissions ps
             JOIN users u_sub ON ps.submitted_by = u_sub.id
             LEFT JOIN users u_rev ON ps.reviewed_by = u_rev.id
             WHERE ps.room_id = $1
             ORDER BY ps.submitted_at DESC`,
            [id]
        );

        return res.json({
            success: true,
            project: computeProjectMeta(projRes.rows[0]),
            members: membersRes.rows,
            submissions: subsRes.rows
        });
    } catch (err) {
        console.error('Get project error:', err);
        return res.status(500).json({ success: false, error: 'Failed to load project details.' });
    }
});

// ======================= 6. UPDATE PROJECT (Status, Progress, Deadline, Info, Archive) =======================
router.put('/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    try {
        const access = await canUserAccessRoom(id, req.user.id, req.user.role);
        if (!access.allowed) {
            return res.status(access.room ? 403 : 404).json({ success: false, error: access.reason });
        }

        const room = access.room;
        const isManager = req.user.role === 'admin' || room.created_by === req.user.id;
        const { name, description, project_status, progress, deadline, is_archived } = req.body;

        // Only admin or creator can rename, change deadline, or archive
        if (!isManager && (name !== undefined || deadline !== undefined || is_archived !== undefined || description !== undefined)) {
            return res.status(403).json({
                success: false,
                error: 'Only administrators or the project creator can edit project metadata, deadlines, or archive status.'
            });
        }

        const nextName = name !== undefined ? slugifyRoomName(name) : room.name;
        if (!nextName || nextName.length < 2) {
            return res.status(400).json({ success: false, error: 'Project title must be at least 2 characters.' });
        }

        let nextStatus = room.project_status || 'not_started';
        if (project_status !== undefined) {
            if (!VALID_PROJECT_STATUSES.has(project_status)) {
                return res.status(400).json({ success: false, error: 'Invalid project status.' });
            }
            nextStatus = project_status;
        }

        let nextProgress = Number.isInteger(room.progress) ? room.progress : 0;
        if (progress !== undefined) {
            const p = Number(progress);
            if (Number.isNaN(p) || p < 0 || p > 100) {
                return res.status(400).json({ success: false, error: 'Progress must be a number between 0 and 100.' });
            }
            nextProgress = Math.round(p);
        }

        let nextDeadline = room.deadline;
        let nextDeadlineSetBy = room.deadline_set_by;
        let deadlineChanged = false;
        if (deadline !== undefined) {
            if (deadline === null || deadline === '') {
                nextDeadline = null;
                nextDeadlineSetBy = null;
                deadlineChanged = true;
            } else {
                const dStr = String(deadline).slice(0, 10);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) {
                    return res.status(400).json({ success: false, error: 'Invalid deadline format. Expected YYYY-MM-DD.' });
                }
                nextDeadline = dStr;
                nextDeadlineSetBy = req.user.id;
                deadlineChanged = true;
            }
        }

        const nextDescription = description !== undefined
            ? String(description).trim().slice(0, 2000)
            : room.description;

        const nextArchived = typeof is_archived === 'boolean' ? is_archived : (room.is_archived || false);
        const completedAt = nextStatus === 'completed'
            ? (room.completed_at || new Date())
            : (project_status !== undefined ? null : room.completed_at);

        if (nextStatus === 'completed' && progress === undefined) {
            nextProgress = 100;
        }

        const updatedRes = await query(
            `UPDATE rooms
             SET name = $1,
                 description = $2,
                 project_status = $3,
                 progress = $4,
                 deadline = $5,
                 deadline_set_by = $6,
                 is_archived = $7,
                 is_project = true,
                 completed_at = $8,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $9
             RETURNING *`,
            [nextName, nextDescription, nextStatus, nextProgress, nextDeadline, nextDeadlineSetBy, nextArchived, completedAt, id]
        );

        const updated = computeProjectMeta(updatedRes.rows[0]);

        // Notify assigned project members of deadline or status updates
        const membersRes = await query(`SELECT user_id FROM room_members WHERE room_id = $1`, [id]);
        for (const m of membersRes.rows) {
            if (m.user_id !== req.user.id) {
                if (deadlineChanged && nextDeadline) {
                    await createNotification({
                        io: req.io,
                        userId: m.user_id,
                        type: 'deadline_set',
                        title: `Deadline Updated: #${updated.name}`,
                        body: `Submission deadline set to ${nextDeadline}.`,
                        roomId: updated.id
                    });
                } else if (project_status !== undefined || progress !== undefined) {
                    await createNotification({
                        io: req.io,
                        userId: m.user_id,
                        type: 'project_updated',
                        title: `Project Updated: #${updated.name}`,
                        body: `Status: ${updated.effective_status.replace('_', ' ')} (${updated.progress}% complete).`,
                        roomId: updated.id
                    });
                }
            }
            if (req.io) {
                req.io.to(`user:${m.user_id}`).emit('room_updated', updated);
            }
        }
        if (req.io) {
            req.io.to(id.toString()).emit('room_updated', updated);
        }

        return res.json({ success: true, message: 'Project updated.', project: updated });
    } catch (err) {
        console.error('Update project error:', err);
        return res.status(500).json({ success: false, error: 'Failed to update project.' });
    }
});

// ======================= 7. ASSIGN / REMOVE PROJECT MEMBERS =======================
router.post('/:id/members', verifyToken, async (req, res) => {
    const { id } = req.params;
    const { user_id } = req.body;
    if (!user_id) return res.status(400).json({ success: false, error: 'User ID is required.' });

    try {
        const roomRes = await query(`SELECT * FROM rooms WHERE id = $1`, [id]);
        if (roomRes.rows.length === 0) return res.status(404).json({ success: false, error: 'Project not found.' });
        const room = roomRes.rows[0];

        if (req.user.role !== 'admin' && room.created_by !== req.user.id) {
            return res.status(403).json({ success: false, error: 'Only admin or project creator can assign members.' });
        }

        await query(
            `INSERT INTO room_members (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [id, user_id]
        );

        await createNotification({
            io: req.io,
            userId: Number(user_id),
            type: 'project_assigned',
            title: `Assigned to Project: #${room.name}`,
            body: room.deadline
                ? `You were assigned to "${room.name}". Deadline: ${String(room.deadline).slice(0, 10)}.`
                : `You were assigned to "${room.name}".`,
            roomId: room.id
        });

        if (req.io) {
            req.io.to(`user:${user_id}`).emit('new_room_created', room);
        }

        return res.json({ success: true, message: 'Employee assigned to project.' });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to assign member.' });
    }
});

router.delete('/:id/members/:userId', verifyToken, async (req, res) => {
    const { id, userId } = req.params;
    try {
        const roomRes = await query(`SELECT * FROM rooms WHERE id = $1`, [id]);
        if (roomRes.rows.length === 0) return res.status(404).json({ success: false, error: 'Project not found.' });
        const room = roomRes.rows[0];

        if (req.user.role !== 'admin' && room.created_by !== req.user.id) {
            return res.status(403).json({ success: false, error: 'Only admin or project creator can remove members.' });
        }

        await query(`DELETE FROM room_members WHERE room_id = $1 AND user_id = $2`, [id, userId]);
        if (req.io) {
            req.io.to(`user:${userId}`).emit('member_removed', { roomId: Number(id), userId: Number(userId) });
        }
        return res.json({ success: true, message: 'Member removed from project.' });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to remove member.' });
    }
});

// ======================= 8. LIST SUBMISSIONS =======================
router.get('/:id/submissions', verifyToken, async (req, res) => {
    const { id } = req.params;
    try {
        const access = await canUserAccessRoom(id, req.user.id, req.user.role);
        if (!access.allowed) {
            return res.status(access.room ? 403 : 404).json({ success: false, error: access.reason });
        }

        const subsRes = await query(
            `SELECT ps.*,
                    u_sub.username AS submitter_name,
                    u_rev.username AS reviewer_name
             FROM project_submissions ps
             JOIN users u_sub ON ps.submitted_by = u_sub.id
             LEFT JOIN users u_rev ON ps.reviewed_by = u_rev.id
             WHERE ps.room_id = $1
             ORDER BY ps.submitted_at DESC`,
            [id]
        );
        return res.json({ success: true, submissions: subsRes.rows });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to load submissions.' });
    }
});

// ======================= 9. SUBMIT PROJECT DELIVERABLE =======================
router.post('/:id/submissions', verifyToken, handleSubmissionUpload, async (req, res) => {
    const { id } = req.params;
    const { title, notes } = req.body;

    try {
        const access = await canUserAccessRoom(id, req.user.id, req.user.role);
        if (!access.allowed) {
            if (req.file?.path) fs.unlink(req.file.path, () => {});
            return res.status(access.room ? 403 : 404).json({ success: false, error: access.reason });
        }

        const room = access.room;
        const cleanTitle = String(title || '').trim();
        if (!cleanTitle) {
            if (req.file?.path) fs.unlink(req.file.path, () => {});
            return res.status(400).json({ success: false, error: 'Submission title is required.' });
        }

        // Compute version number (supports resubmission history)
        const verRes = await query(
            `SELECT COALESCE(MAX(version), 0)::int AS max_ver FROM project_submissions WHERE room_id = $1`,
            [id]
        );
        const nextVersion = (verRes.rows[0]?.max_ver || 0) + 1;

        // Compute late submission flag against project deadline
        let isLate = false;
        if (room.deadline) {
            const meta = computeProjectMeta(room);
            isLate = meta.days_remaining !== null && meta.days_remaining < 0;
        }

        const fileUrl = req.file ? `/uploads/${req.file.filename}` : null;
        const fileName = req.file ? req.file.originalname : null;

        const insertRes = await query(
            `INSERT INTO project_submissions (room_id, submitted_by, title, notes, file_url, file_name, status, is_late, version)
             VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8)
             RETURNING *`,
            [id, req.user.id, cleanTitle.slice(0, 200), notes ? String(notes).trim().slice(0, 4000) : null, fileUrl, fileName, isLate, nextVersion]
        );

        const submission = { ...insertRes.rows[0], submitter_name: req.user.username };

        // Move project status to under_review (if not already completed)
        if (room.project_status !== 'completed') {
            await query(
                `UPDATE rooms SET project_status = 'under_review', is_project = true, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
                [id]
            );
        }

        // Notify admins about the new submission
        const adminsRes = await query(`SELECT id FROM users WHERE role = 'admin' AND is_active = true`);
        for (const admin of adminsRes.rows) {
            if (admin.id !== req.user.id) {
                await createNotification({
                    io: req.io,
                    userId: admin.id,
                    type: 'submission_created',
                    title: `New Submission (v${nextVersion}): #${room.name}`,
                    body: `${req.user.username} submitted "${cleanTitle}"${isLate ? ' (Late Submission)' : ''}.`,
                    roomId: room.id
                });
            }
        }

        if (req.io) {
            req.io.to(id.toString()).emit('submission_updated', { room_id: Number(id), submission });
        }

        return res.status(201).json({
            success: true,
            message: isLate ? 'Submission recorded (marked as late).' : 'Submission uploaded successfully.',
            submission
        });
    } catch (err) {
        if (req.file?.path) fs.unlink(req.file.path, () => {});
        console.error('Submit project error:', err);
        return res.status(500).json({ success: false, error: 'Failed to submit project.' });
    }
});

// ======================= 10. ADMIN REVIEW SUBMISSION =======================
router.put('/:id/submissions/:subId/review', verifyToken, requireAdmin, async (req, res) => {
    const { id, subId } = req.params;
    const { status, review_comment } = req.body;

    if (!VALID_REVIEW_STATUSES.has(status)) {
        return res.status(400).json({
            success: false,
            error: 'Status must be one of: approved, rejected, resubmission_requested.'
        });
    }

    try {
        const subRes = await query(
            `SELECT * FROM project_submissions WHERE id = $1 AND room_id = $2`,
            [subId, id]
        );
        if (subRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Submission not found.' });
        }

        const updatedSubRes = await query(
            `UPDATE project_submissions
             SET status = $1,
                 reviewed_by = $2,
                 review_comment = $3,
                 reviewed_at = CURRENT_TIMESTAMP
             WHERE id = $4
             RETURNING *`,
            [status, req.user.id, review_comment ? String(review_comment).trim().slice(0, 2000) : null, subId]
        );

        const updatedSub = { ...updatedSubRes.rows[0], reviewer_name: req.user.username };

        // Sync project completion status
        if (status === 'approved') {
            await query(
                `UPDATE rooms
                 SET project_status = 'completed',
                     progress = 100,
                     completed_at = CURRENT_TIMESTAMP,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1`,
                [id]
            );
        } else if (status === 'rejected' || status === 'resubmission_requested') {
            await query(
                `UPDATE rooms
                 SET project_status = 'in_progress',
                     completed_at = NULL,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1`,
                [id]
            );
        }

        const roomRes = await query(`SELECT * FROM rooms WHERE id = $1`, [id]);
        const updatedRoom = computeProjectMeta(roomRes.rows[0]);

        // Notify submitter
        await createNotification({
            io: req.io,
            userId: updatedSub.submitted_by,
            type: 'submission_reviewed',
            title: `Submission ${status.replace('_', ' ')}: #${updatedRoom.name}`,
            body: review_comment
                ? `Admin comment: ${review_comment}`
                : `Your submission "${updatedSub.title}" was marked as ${status.replace('_', ' ')}.`,
            roomId: updatedRoom.id
        });

        if (req.io) {
            req.io.to(id.toString()).emit('room_updated', updatedRoom);
            req.io.to(id.toString()).emit('submission_updated', { room_id: Number(id), submission: updatedSub });
        }

        return res.json({
            success: true,
            message: `Submission marked as ${status.replace('_', ' ')}.`,
            submission: updatedSub,
            project: updatedRoom
        });
    } catch (err) {
        console.error('Review submission error:', err);
        return res.status(500).json({ success: false, error: 'Failed to review submission.' });
    }
});

module.exports = router;
