// backend/routes/messageRoutes.js
const express = require('express');
const router = express.Router();
const { query } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');
const { sanitizeMessageHtml, slugifyRoomName, isValidEmail } = require('../middleware/security');
const {
    canUserAccessRoom,
    getGeneralRoomId,
    createNotification,
    computeProjectMeta,
    getAppSetting
} = require('../utils/helpers');

// ========================= 1. SEND MESSAGE =========================
router.post('/send', verifyToken, async (req, res) => {
    const { room_id, message_text, file_url, file_name } = req.body;
    const sender_id = req.user.id;

    if (!room_id) {
        return res.status(400).json({ success: false, error: 'Room ID is required.' });
    }

    const cleanText = message_text ? sanitizeMessageHtml(message_text) : null;
    if (!cleanText && !file_url) {
        return res.status(400).json({ success: false, error: 'Message content cannot be empty.' });
    }

    try {
        // Security: verify caller is authorized to post in this room
        const access = await canUserAccessRoom(room_id, sender_id, req.user.role);
        if (!access.allowed) {
            return res.status(access.room ? 403 : 404).json({ success: false, error: access.reason });
        }

        const result = await query(
            `INSERT INTO messages (room_id, sender_id, message_text, file_url, file_name, created_at_epoch)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING *`,
            [room_id, sender_id, cleanText, file_url || null, file_name || null, Date.now()]
        );

        const message = {
            ...result.rows[0],
            username: req.user.username
        };

        if (req.io) {
            req.io.to(room_id.toString()).emit('receive_message', message);
        }

        return res.json({ success: true, data: message });
    } catch (err) {
        console.error('Send message error:', err);
        return res.status(500).json({ success: false, error: 'Failed to send message.' });
    }
});

// ========================= 2. FETCH ROOM MESSAGES =========================
router.get('/rooms/:roomId/messages', verifyToken, async (req, res) => {
    const { roomId } = req.params;
    try {
        const access = await canUserAccessRoom(roomId, req.user.id, req.user.role);
        if (!access.allowed) {
            return res.status(access.room ? 403 : 404).json({ success: false, error: access.reason });
        }

        const result = await query(
            `SELECT m.*, u.username, u.avatar_url
             FROM messages m
             JOIN users u ON m.sender_id = u.id
             WHERE m.room_id = $1
             ORDER BY m.created_at ASC`,
            [roomId]
        );
        return res.json({ success: true, messages: result.rows });
    } catch (err) {
        console.error('Fetch messages error:', err);
        return res.status(500).json({ success: false, error: 'Failed to load messages.' });
    }
});

// ========================= 3. PERSISTENT MESSAGE REACTIONS =========================
router.post('/react/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    const { emoji } = req.body;

    if (!emoji || typeof emoji !== 'string' || emoji.length > 16) {
        return res.status(400).json({ success: false, error: 'Valid emoji is required.' });
    }

    try {
        const msgRes = await query(`SELECT * FROM messages WHERE id = $1`, [id]);
        if (msgRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Message not found.' });
        }
        const msg = msgRes.rows[0];

        const access = await canUserAccessRoom(msg.room_id, req.user.id, req.user.role);
        if (!access.allowed) {
            return res.status(403).json({ success: false, error: 'Unauthorized access.' });
        }

        const currentReactions = (msg.reactions && typeof msg.reactions === 'object') ? { ...msg.reactions } : {};
        const users = Array.isArray(currentReactions[emoji]) ? [...currentReactions[emoji]] : [];
        const idx = users.indexOf(req.user.id);
        if (idx > -1) users.splice(idx, 1);
        else users.push(req.user.id);

        if (users.length === 0) delete currentReactions[emoji];
        else currentReactions[emoji] = users;

        const updatedRes = await query(
            `UPDATE messages SET reactions = $1::jsonb WHERE id = $2 RETURNING id, room_id, reactions`,
            [JSON.stringify(currentReactions), id]
        );

        const payload = updatedRes.rows[0];
        if (req.io) {
            req.io.to(msg.room_id.toString()).emit('message_reacted', payload);
        }

        return res.json({ success: true, data: payload });
    } catch (err) {
        console.error('React error:', err);
        return res.status(500).json({ success: false, error: 'Failed to update reaction.' });
    }
});

// ========================= 4. CREATE GROUP / PROJECT ROOM =========================
router.post('/rooms/create', verifyToken, async (req, res) => {
    const { name, parent_room_id, is_project, description, deadline } = req.body;

    try {
        if (req.user.role !== 'admin') {
            const allowRooms = Boolean(await getAppSetting('allow_employee_room_creation', true));
            if (!allowRooms) {
                return res.status(403).json({ success: false, error: 'Only administrators can create channels.' });
            }
        }

        const cleanName = slugifyRoomName(name);
        if (!cleanName || cleanName.length < 2) {
            return res.status(400).json({ success: false, error: 'Room name must be at least 2 characters.' });
        }

        const markAsProject = Boolean(is_project) || Boolean(parent_room_id) || Boolean(deadline);
        const deadlineVal = deadline ? String(deadline).slice(0, 10) : null;

        const result = await query(
            `INSERT INTO rooms (name, is_group, parent_room_id, created_by, is_project, description, deadline, deadline_set_by, project_status, progress)
             VALUES ($1, true, $2, $3, $4, $5, $6, $7, 'not_started', 0)
             RETURNING *`,
            [
                cleanName,
                parent_room_id || null,
                req.user.id,
                markAsProject,
                description ? String(description).trim().slice(0, 2000) : null,
                deadlineVal,
                deadlineVal ? req.user.id : null
            ]
        );

        const room = computeProjectMeta(result.rows[0]);

        await query(
            `INSERT INTO room_members (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [room.id, req.user.id]
        );

        // Emit only to creator and admins (not leaking private group creation to non-members)
        if (req.io) {
            req.io.to(`user:${req.user.id}`).emit('new_room_created', room);
            const admins = await query(`SELECT id FROM users WHERE role = 'admin' AND id != $1`, [req.user.id]);
            for (const a of admins.rows) {
                req.io.to(`user:${a.id}`).emit('new_room_created', room);
            }
        }

        return res.status(201).json({ success: true, data: room });
    } catch (err) {
        console.error('Create room error:', err);
        return res.status(500).json({ success: false, error: 'Failed to create room.' });
    }
});

// ========================= 5. ADD MEMBER TO GROUP ROOM =========================
router.post('/rooms/add-member', verifyToken, async (req, res) => {
    const { room_id, user_id } = req.body;

    if (!room_id || !user_id) {
        return res.status(400).json({ success: false, error: 'Room ID and User ID are required.' });
    }

    try {
        const roomRes = await query(`SELECT * FROM rooms WHERE id = $1`, [room_id]);
        if (roomRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Room not found.' });
        }
        const room = roomRes.rows[0];

        if (!room.is_group) {
            return res.status(403).json({ success: false, error: 'Cannot add members to a private 1-on-1 conversation.' });
        }

        // Security: only admin or room creator can add members
        if (req.user.role !== 'admin' && room.created_by !== req.user.id) {
            return res.status(403).json({ success: false, error: 'Only admin or room creator can add members.' });
        }

        const check = await query(
            `SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2`,
            [room_id, user_id]
        );

        if (check.rows.length > 0) {
            return res.status(400).json({ success: false, error: 'User is already a member of this room.' });
        }

        await query(
            `INSERT INTO room_members (room_id, user_id) VALUES ($1, $2)`,
            [room_id, user_id]
        );

        if (room.is_project || room.parent_room_id || room.deadline) {
            await createNotification({
                io: req.io,
                userId: Number(user_id),
                type: 'project_assigned',
                title: `Added to Project: #${room.name}`,
                body: `You have been added to #${room.name}.`,
                roomId: room.id
            });
        }

        if (req.io) {
            req.io.to(`user:${user_id}`).emit('new_room_created', room);
            req.io.to(room_id.toString()).emit('room_updated', room);
        }

        return res.json({ success: true, message: 'Member added successfully.' });
    } catch (err) {
        console.error('Add member error:', err);
        return res.status(500).json({ success: false, error: 'Failed to add member.' });
    }
});

// ========================= 6. GET MY ROOMS =========================
router.get('/rooms/my-rooms', verifyToken, async (req, res) => {
    try {
        const generalId = await getGeneralRoomId();
        let result;
        if (req.user.role === 'admin') {
            // Admin sees all active group rooms + ONLY their own private DMs (never other employees' DMs!)
            result = await query(
                `SELECT DISTINCT r.*
                 FROM rooms r
                 LEFT JOIN room_members rm ON r.id = rm.room_id
                 WHERE (r.is_archived = false OR r.is_archived IS NULL)
                   AND (r.is_group = true OR rm.user_id = $1)
                 ORDER BY r.created_at ASC`,
                [req.user.id]
            );
        } else {
            result = await query(
                `SELECT DISTINCT r.*
                 FROM rooms r
                 LEFT JOIN room_members rm ON r.id = rm.room_id
                 WHERE (rm.user_id = $1 OR r.name = 'general-chat' OR r.id = $2)
                   AND (r.is_archived = false OR r.is_archived IS NULL)
                 ORDER BY r.created_at ASC`,
                [req.user.id, generalId]
            );
        }
        return res.json({ success: true, rooms: result.rows.map(computeProjectMeta) });
    } catch (err) {
        console.error('My rooms error:', err);
        return res.status(500).json({ success: false, error: 'Failed to load rooms.' });
    }
});

// ========================= 7. GET USERS (Privacy-Enforced) =========================
router.get('/users/all', verifyToken, async (req, res) => {
    try {
        const isAdmin = req.user.role === 'admin';
        const result = await query(
            `SELECT u.id, u.username, u.email, u.role, u.status, u.reset_requested,
                    u.last_seen, u.is_active, u.approved_by_admin,
                    u.full_name, u.department, u.job_title, u.avatar_url,
                    COALESCE(us.show_online_status, true) AS show_online_status,
                    COALESCE(us.show_last_seen, true) AS show_last_seen,
                    COALESCE(us.profile_visibility, 'company') AS profile_visibility,
                    COALESCE(us.allow_direct_messages, 'everyone') AS allow_direct_messages
             FROM users u
             LEFT JOIN user_settings us ON u.id = us.user_id
             WHERE u.id != $1
             ORDER BY
               CASE WHEN u.is_active = false THEN 1 ELSE 0 END ASC,
               u.username ASC`,
            [req.user.id]
        );

        // Enforce backend privacy settings for non-admin viewers
        const users = result.rows.map(u => {
            const hideOnline = !isAdmin && u.show_online_status === false;
            const hideLastSeen = !isAdmin && u.show_last_seen === false;
            const privateProfile = !isAdmin && u.profile_visibility === 'private';

            const record = {
                id: u.id,
                username: u.username,
                role: u.role,
                status: hideOnline ? 'hidden' : u.status,
                last_seen: hideLastSeen ? null : u.last_seen,
                is_active: u.is_active,
                avatar_url: privateProfile ? null : u.avatar_url,
                full_name: privateProfile ? null : u.full_name,
                department: privateProfile ? null : u.department,
                job_title: privateProfile ? null : u.job_title,
                allow_direct_messages: u.allow_direct_messages
            };

            // Only expose email & admin workflow flags when permitted
            if (isAdmin) {
                record.email = u.email;
                record.reset_requested = u.reset_requested;
                record.approved_by_admin = u.approved_by_admin;
            } else if (!privateProfile) {
                record.email = u.email;
            }

            return record;
        });

        return res.json({ success: true, users });
    } catch (err) {
        console.error('Get users error:', err);
        return res.status(500).json({ success: false, error: 'Failed to load users.' });
    }
});

// ========================= 8. ADMIN: EDIT EMPLOYEE =========================
router.put('/admin/users/:id', verifyToken, requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { username, email, role, full_name, department, job_title, approved_by_admin } = req.body;

    try {
        const userRes = await query(`SELECT * FROM users WHERE id = $1`, [id]);
        if (userRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Employee not found.' });
        }
        const target = userRes.rows[0];

        // Prevent admin from demoting themselves accidentally
        if (Number(id) === req.user.id && role && role !== 'admin') {
            return res.status(400).json({ success: false, error: 'You cannot demote your own admin role.' });
        }

        const nextUsername = username !== undefined ? String(username).trim() : target.username;
        const nextEmail = email !== undefined ? String(email).trim().toLowerCase() : target.email;
        const nextRole = role === 'admin' || role === 'employee' ? role : target.role;

        if (!isValidEmail(nextEmail)) {
            return res.status(400).json({ success: false, error: 'Invalid email address.' });
        }

        const updatedRes = await query(
            `UPDATE users
             SET username = $1,
                 email = $2,
                 role = $3,
                 full_name = $4,
                 department = $5,
                 job_title = $6,
                 approved_by_admin = $7,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $8
             RETURNING id, username, email, role, full_name, department, job_title, is_active, approved_by_admin`,
            [
                nextUsername,
                nextEmail,
                nextRole,
                full_name !== undefined ? full_name : target.full_name,
                department !== undefined ? department : target.department,
                job_title !== undefined ? job_title : target.job_title,
                typeof approved_by_admin === 'boolean' ? approved_by_admin : target.approved_by_admin,
                id
            ]
        );

        return res.json({ success: true, message: 'Employee updated successfully.', user: updatedRes.rows[0] });
    } catch (err) {
        console.error('Admin update user error:', err);
        return res.status(500).json({ success: false, error: 'Failed to update employee.' });
    }
});

// ========================= 9. ADMIN: APPROVE PENDING ACCOUNT =========================
router.post('/admin/approve-user', verifyToken, requireAdmin, async (req, res) => {
    const { userId } = req.body;
    try {
        const result = await query(
            `UPDATE users SET approved_by_admin = true, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING id, username`,
            [userId]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'User not found.' });
        }
        return res.json({ success: true, message: `${result.rows[0].username} approved.` });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to approve user.' });
    }
});

// ========================= 10. ADMIN: APPROVE / REJECT PASSWORD RESET =========================
router.post('/admin/approve-reset', verifyToken, requireAdmin, async (req, res) => {
    const { userId } = req.body;
    try {
        const userRes = await query('SELECT id, pending_new_password FROM users WHERE id = $1', [userId]);
        if (userRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'User not found.' });
        }
        const pendingPass = userRes.rows[0].pending_new_password;
        if (!pendingPass) {
            return res.status(400).json({ success: false, error: 'No pending reset request.' });
        }

        await query(
            `UPDATE users
             SET password_hash = $1,
                 reset_requested = false,
                 pending_new_password = NULL,
                 token_version = COALESCE(token_version, 1) + 1
             WHERE id = $2`,
            [pendingPass, userId]
        );

        await query(
            `UPDATE password_requests
             SET status = 'approved', resolved_at = CURRENT_TIMESTAMP, resolved_by = $1
             WHERE user_id = $2 AND status = 'pending'`,
            [req.user.id, userId]
        );

        await createNotification({
            io: req.io,
            userId: Number(userId),
            type: 'security',
            title: 'Password Reset Approved',
            body: 'An administrator approved your password reset request.'
        });

        return res.json({ success: true, message: 'Password approved and updated.' });
    } catch (err) {
        console.error('Approve reset error:', err);
        return res.status(500).json({ success: false, error: 'Failed to approve password reset.' });
    }
});

router.post('/admin/reject-reset', verifyToken, requireAdmin, async (req, res) => {
    const { userId } = req.body;
    try {
        await query(
            `UPDATE users SET reset_requested = false, pending_new_password = NULL WHERE id = $1`,
            [userId]
        );
        await query(
            `UPDATE password_requests
             SET status = 'rejected', resolved_at = CURRENT_TIMESTAMP, resolved_by = $1
             WHERE user_id = $2 AND status = 'pending'`,
            [req.user.id, userId]
        );
        return res.json({ success: true, message: 'Password reset request rejected.' });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to reject password reset.' });
    }
});

// ========================= 11. EDIT MESSAGE — 5 min limit =========================
router.put('/edit/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    const { message_text } = req.body;
    const cleanText = sanitizeMessageHtml(message_text);

    if (!cleanText) {
        return res.status(400).json({ success: false, error: 'Message text cannot be empty.' });
    }

    try {
        const check = await query(`SELECT * FROM messages WHERE id = $1`, [id]);
        if (check.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Message not found.' });
        }

        const msg = check.rows[0];
        if (msg.sender_id !== req.user.id) {
            return res.status(403).json({ success: false, error: 'Not authorized to edit this message.' });
        }

        const diffMinutes = (Date.now() - new Date(msg.created_at).getTime()) / 1000 / 60;
        if (diffMinutes > 5) {
            return res.status(403).json({
                success: false,
                error: 'Edit window expired. You can only edit within 5 minutes.'
            });
        }

        const result = await query(
            `UPDATE messages
             SET message_text = $1, is_edited = true, updated_at = CURRENT_TIMESTAMP
             WHERE id = $2
             RETURNING *`,
            [cleanText, id]
        );

        const updatedMsg = result.rows[0];
        if (req.io) {
            req.io.to(updatedMsg.room_id.toString()).emit('message_edited_live', updatedMsg);
        }
        return res.json({ success: true, data: updatedMsg });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to edit message.' });
    }
});

// ========================= 12. PRIVATE DM (Privacy-Enforced) =========================
router.post('/rooms/private', verifyToken, async (req, res) => {
    const targetUserId = Number(req.body.targetUserId);
    const currentUserId = req.user.id;

    if (!targetUserId || targetUserId === currentUserId) {
        return res.status(400).json({ success: false, error: 'Valid target user is required.' });
    }

    try {
        const targetRes = await query(
            `SELECT u.id, u.role, u.is_active, COALESCE(us.allow_direct_messages, 'everyone') AS allow_dm
             FROM users u
             LEFT JOIN user_settings us ON u.id = us.user_id
             WHERE u.id = $1`,
            [targetUserId]
        );

        if (targetRes.rows.length === 0 || targetRes.rows[0].is_active === false) {
            return res.status(404).json({ success: false, error: 'Target user is unavailable.' });
        }

        const target = targetRes.rows[0];

        if (req.user.role !== 'admin') {
            if (target.allow_dm === 'admin_only') {
                return res.status(403).json({
                    success: false,
                    error: 'This user only accepts direct messages from administrators.'
                });
            }

            const targetIsAdmin = target.role === 'admin';
            if (!targetIsAdmin) {
                const generalId = await getGeneralRoomId();
                const commonGroup = await query(
                    `SELECT rm1.room_id FROM room_members rm1
                     JOIN room_members rm2 ON rm1.room_id = rm2.room_id
                     JOIN rooms r ON r.id = rm1.room_id
                     WHERE rm1.user_id = $1
                       AND rm2.user_id = $2
                       AND r.is_group = true
                       AND r.id != $3`,
                    [currentUserId, targetUserId, generalId]
                );
                if (commonGroup.rows.length === 0 && target.allow_dm !== 'everyone') {
                    return res.status(403).json({
                        success: false,
                        error: 'You can only DM users from your shared groups.'
                    });
                }
            }
        }

        const smallId = Math.min(currentUserId, targetUserId);
        const bigId = Math.max(currentUserId, targetUserId);
        const dmRoomName = `dm-${smallId}-${bigId}`;

        const roomCheck = await query(`SELECT * FROM rooms WHERE name = $1`, [dmRoomName]);
        if (roomCheck.rows.length > 0) {
            const existingRoom = roomCheck.rows[0];
            await query(
                `INSERT INTO room_members (room_id, user_id)
                 VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING`,
                [existingRoom.id, currentUserId, targetUserId]
            );
            return res.json({ success: true, data: existingRoom });
        }

        const newRoomResult = await query(
            `INSERT INTO rooms (name, is_group, is_project, created_by) VALUES ($1, false, false, $2) RETURNING *`,
            [dmRoomName, currentUserId]
        );
        const newRoom = newRoomResult.rows[0];

        await query(
            `INSERT INTO room_members (room_id, user_id)
             VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING`,
            [newRoom.id, currentUserId, targetUserId]
        );

        // Emit ONLY to the 2 participants (not global io.emit!)
        if (req.io) {
            req.io.to(`user:${currentUserId}`).emit('new_room_created', newRoom);
            req.io.to(`user:${targetUserId}`).emit('new_room_created', newRoom);
        }

        return res.status(201).json({ success: true, data: newRoom });
    } catch (err) {
        console.error('Private DM error:', err);
        return res.status(500).json({ success: false, error: 'Failed to start private chat.' });
    }
});

// ========================= 13. DELETE MESSAGE — 1 min limit =========================
router.delete('/delete/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    try {
        const result = await query(`SELECT * FROM messages WHERE id = $1`, [id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Message not found.' });
        }

        const msg = result.rows[0];
        if (msg.sender_id !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ success: false, error: 'Not authorized to delete this message.' });
        }

        const diffMinutes = (Date.now() - new Date(msg.created_at).getTime()) / 1000 / 60;
        if (diffMinutes > 1 && req.user.role !== 'admin') {
            return res.status(403).json({
                success: false,
                error: 'Delete window expired. You can only delete within 1 minute.'
            });
        }

        await query(`DELETE FROM messages WHERE id = $1`, [id]);
        if (req.io) {
            req.io.to(msg.room_id.toString()).emit('message_deleted', { id: Number(id), room_id: msg.room_id });
        }
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to delete message.' });
    }
});

// ========================= 14. GET ROOM MEMBERS (Authorized) =========================
router.get('/rooms/:roomId/members', verifyToken, async (req, res) => {
    const { roomId } = req.params;
    try {
        const access = await canUserAccessRoom(roomId, req.user.id, req.user.role);
        if (!access.allowed) {
            return res.status(access.room ? 403 : 404).json({ success: false, error: access.reason });
        }

        const result = await query(
            `SELECT u.id, u.username, u.role, u.status,
                    COALESCE(us.show_online_status, true) AS show_online_status
             FROM users u
             JOIN room_members rm ON u.id = rm.user_id
             LEFT JOIN user_settings us ON u.id = us.user_id
             WHERE rm.room_id = $1`,
            [roomId]
        );

        const members = result.rows.map(m => ({
            id: m.id,
            username: m.username,
            role: m.role,
            status: (req.user.role !== 'admin' && m.show_online_status === false) ? 'hidden' : m.status
        }));

        return res.json({ success: true, members });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to load room members.' });
    }
});

// ========================= 15. DELETE ROOM (Soft Archive) =========================
router.delete('/rooms/delete/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    try {
        const room = await query(`SELECT * FROM rooms WHERE id = $1`, [id]);
        if (room.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Room not found.' });
        }

        const r = room.rows[0];
        if (req.user.role !== 'admin' && r.created_by !== req.user.id) {
            return res.status(403).json({ success: false, error: 'Only admin or room creator can archive this room.' });
        }

        if (r.name === 'general-chat') {
            return res.status(403).json({ success: false, error: 'General chat cannot be deleted.' });
        }

        await query(`UPDATE rooms SET is_archived = true, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [id]);

        if (req.io) {
            req.io.to(id.toString()).emit('room_deleted', { id: Number(id) });
        }
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to archive room.' });
    }
});

// ========================= 16. EDIT ROOM NAME =========================
router.put('/rooms/edit/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    const { name } = req.body;
    const cleanName = slugifyRoomName(name);

    if (!cleanName || cleanName.length < 2) {
        return res.status(400).json({ success: false, error: 'Room name must be at least 2 characters.' });
    }

    try {
        const room = await query(`SELECT * FROM rooms WHERE id = $1`, [id]);
        if (room.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Room not found.' });
        }

        const r = room.rows[0];
        if (req.user.role !== 'admin' && r.created_by !== req.user.id) {
            return res.status(403).json({ success: false, error: 'Only admin or room creator can edit.' });
        }

        const result = await query(
            `UPDATE rooms SET name = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *`,
            [cleanName, id]
        );
        if (req.io) {
            req.io.to(id.toString()).emit('room_updated', result.rows[0]);
        }
        return res.json({ success: true, data: result.rows[0] });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to update room name.' });
    }
});

// ========================= 17. REMOVE MEMBER FROM ROOM =========================
router.delete('/rooms/:roomId/member/:userId', verifyToken, async (req, res) => {
    const { roomId, userId } = req.params;
    try {
        const room = await query(`SELECT * FROM rooms WHERE id = $1`, [roomId]);
        if (room.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Room not found.' });
        }

        const r = room.rows[0];
        if (req.user.role !== 'admin' && r.created_by !== req.user.id) {
            return res.status(403).json({ success: false, error: 'Only admin or room creator can remove members.' });
        }

        await query(`DELETE FROM room_members WHERE room_id = $1 AND user_id = $2`, [roomId, userId]);
        if (req.io) {
            req.io.to(`user:${userId}`).emit('member_removed', { roomId: Number(roomId), userId: Number(userId) });
            req.io.to(roomId.toString()).emit('member_removed', { roomId: Number(roomId), userId: Number(userId) });
        }
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to remove member.' });
    }
});

// ========================= 18. SET / UPDATE DEADLINE (Backward-Compatible + Enhanced) =========================
router.post('/rooms/:id/deadline', verifyToken, async (req, res) => {
    const { id } = req.params;
    const { deadline } = req.body;

    try {
        const room = await query(`SELECT * FROM rooms WHERE id = $1`, [id]);
        if (room.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Room not found.' });
        }

        const r = room.rows[0];
        if (req.user.role !== 'admin' && r.created_by !== req.user.id) {
            return res.status(403).json({ success: false, error: 'Only admin or room creator can set deadline.' });
        }

        let deadlineVal = null;
        if (deadline !== null && deadline !== '') {
            const dStr = String(deadline).slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) {
                return res.status(400).json({ success: false, error: 'Invalid date format. Expected YYYY-MM-DD.' });
            }
            deadlineVal = dStr;
        }

        const result = await query(
            `UPDATE rooms
             SET deadline = $1,
                 deadline_set_by = $2,
                 is_project = true,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $3
             RETURNING *`,
            [deadlineVal, deadlineVal ? req.user.id : null, id]
        );

        const updated = computeProjectMeta(result.rows[0]);

        // Notify project members of the new/updated deadline
        const membersRes = await query(`SELECT user_id FROM room_members WHERE room_id = $1`, [id]);
        for (const m of membersRes.rows) {
            if (m.user_id !== req.user.id && deadlineVal) {
                await createNotification({
                    io: req.io,
                    userId: m.user_id,
                    type: 'deadline_set',
                    title: `Project Deadline Set: #${updated.name}`,
                    body: `Submission deadline is ${deadlineVal}.`,
                    roomId: updated.id
                });
            }
            if (req.io) {
                req.io.to(`user:${m.user_id}`).emit('room_updated', updated);
            }
        }
        if (req.io) {
            req.io.to(id.toString()).emit('room_updated', updated);
        }

        return res.json({ success: true, data: updated });
    } catch (err) {
        console.error('Set deadline error:', err);
        return res.status(500).json({ success: false, error: 'Failed to set deadline.' });
    }
});

// ========================= 19. SAFE LAN PATH HANDLER (RCE FIXED) =========================
router.post('/open-path', verifyToken, (req, res) => {
    // SECURITY FIX: Server-side OS shell execution (child_process.exec) was removed to eliminate RCE vulnerability.
    // The frontend safely copies LAN paths to the user's clipboard instead.
    return res.status(400).json({
        success: false,
        error: 'Server-side path execution is disabled for security. Copy the path locally from chat.'
    });
});

// ========================= 20. DISABLE / ENABLE USER (ADMIN) =========================
router.post('/admin/disable-user', verifyToken, requireAdmin, async (req, res) => {
    const { userId } = req.body;
    try {
        const userCheck = await query(`SELECT role, username FROM users WHERE id = $1`, [userId]);
        if (userCheck.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'User not found.' });
        }
        if (userCheck.rows[0].role === 'admin') {
            return res.status(403).json({ success: false, error: 'Cannot disable an admin account.' });
        }

        await query(
            `UPDATE users
             SET is_active = false,
                 status = 'offline',
                 token_version = COALESCE(token_version, 1) + 1
             WHERE id = $1`,
            [userId]
        );
        await query(`UPDATE user_sessions SET is_active = false WHERE user_id = $1`, [userId]);

        if (req.io) {
            req.io.to(`user:${userId}`).emit('force_logout', {
                userId: Number(userId),
                reason: 'Your account has been disabled by an administrator.'
            });
        }

        return res.json({ success: true, message: `${userCheck.rows[0].username} disabled.` });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to disable user.' });
    }
});

router.post('/admin/enable-user', verifyToken, requireAdmin, async (req, res) => {
    const { userId } = req.body;
    try {
        const resUpdate = await query(
            `UPDATE users SET is_active = true WHERE id = $1 RETURNING username`,
            [userId]
        );
        if (resUpdate.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'User not found.' });
        }
        return res.json({ success: true, message: `${resUpdate.rows[0].username} enabled successfully.` });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to enable user.' });
    }
});

module.exports = router;