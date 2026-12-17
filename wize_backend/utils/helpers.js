// backend/utils/helpers.js
const { query } = require('../config/db');

/**
 * Dynamically finds the general-chat room ID (avoids hardcoded id = 1 bugs).
 */
const getGeneralRoomId = async () => {
    const res = await query(`SELECT id FROM rooms WHERE name = 'general-chat' LIMIT 1`);
    return res.rows[0]?.id || 1;
};

/**
 * Checks whether a user is authorized to read/write in a room.
 * - Private DMs (is_group = false): ONLY participants in room_members (even admins cannot snoop others' DMs).
 * - general-chat: all active users.
 * - Group / Project rooms: members in room_members OR admin.
 */
const canUserAccessRoom = async (roomId, userId, userRole) => {
    const roomRes = await query(`SELECT * FROM rooms WHERE id = $1`, [roomId]);
    if (roomRes.rows.length === 0) return { allowed: false, room: null, reason: 'Room not found.' };

    const room = roomRes.rows[0];
    if (room.name === 'general-chat') {
        return { allowed: true, room };
    }

    const memberRes = await query(
        `SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2`,
        [roomId, userId]
    );
    const isMember = memberRes.rows.length > 0;

    if (!room.is_group) {
        // Private DM: strictly participants only
        return isMember
            ? { allowed: true, room }
            : { allowed: false, room, reason: 'Unauthorized access to private conversation.' };
    }

    if (userRole === 'admin' || isMember) {
        return { allowed: true, room };
    }

    return { allowed: false, room, reason: 'Unauthorized access to restricted room or project.' };
};

/**
 * Reads a global app setting with safe fallback.
 */
const getAppSetting = async (key, defaultValue) => {
    try {
        const res = await query(`SELECT value FROM app_settings WHERE key = $1`, [key]);
        if (res.rows.length === 0) return defaultValue;
        return res.rows[0].value;
    } catch {
        return defaultValue;
    }
};

/**
 * Maps notification type to the corresponding user_settings preference column.
 */
const NOTIF_PREF_MAP = {
    project_assigned: 'notify_project_assignments',
    project_updated: 'notify_project_updates',
    deadline_set: 'notify_deadline_reminders',
    deadline_reminder: 'notify_deadline_reminders',
    deadline_overdue: 'notify_deadline_reminders',
    submission_created: 'notify_submissions',
    submission_reviewed: 'notify_submissions',
    security: 'notify_security'
};

/**
 * Creates a persistent notification respecting the user's notification preferences
 * and pushes it live over Socket.IO to the user's personal room.
 */
const createNotification = async ({ io, userId, type, title, body, roomId = null }) => {
    try {
        const prefCol = NOTIF_PREF_MAP[type];
        if (prefCol) {
            const prefRes = await query(
                `SELECT ${prefCol} AS enabled FROM user_settings WHERE user_id = $1`,
                [userId]
            );
            if (prefRes.rows.length > 0 && prefRes.rows[0].enabled === false) {
                return null;
            }
        }

        const res = await query(
            `INSERT INTO notifications (user_id, type, title, body, room_id)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [userId, type, title, body || '', roomId]
        );

        const notif = res.rows[0];
        if (io) {
            io.to(`user:${userId}`).emit('new_notification', notif);
        }
        return notif;
    } catch (err) {
        console.error('Notification error:', err.message);
        return null;
    }
};

/**
 * Computes effective project status (automatically marking non-completed past-deadline projects as overdue).
 */
const computeProjectMeta = (room) => {
    const rawStatus = room.project_status || 'not_started';
    let isOverdue = false;
    let daysRemaining = null;

    if (room.deadline) {
        // Parse YYYY-MM-DD safely without local timezone shift
        const dStr = room.deadline instanceof Date
            ? room.deadline.toISOString().slice(0, 10)
            : String(room.deadline).slice(0, 10);
        const [y, m, d] = dStr.split('-').map(Number);
        const deadlineEnd = new Date(y, m - 1, d, 23, 59, 59, 999);
        const now = new Date();
        daysRemaining = Math.ceil((deadlineEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        if (daysRemaining < 0 && rawStatus !== 'completed') {
            isOverdue = true;
        }
    }

    const effectiveStatus = isOverdue ? 'overdue' : rawStatus;
    return {
        ...room,
        project_status: rawStatus,
        effective_status: effectiveStatus,
        is_overdue: isOverdue,
        days_remaining: daysRemaining
    };
};

/**
 * Scans active projects for upcoming or overdue deadlines and sends deduplicated daily reminders.
 */
const checkAndSendDeadlineReminders = async (io) => {
    try {
        const leadDays = Number(await getAppSetting('default_deadline_reminder_days', 3)) || 3;
        const projectsRes = await query(
            `SELECT id, name, deadline, project_status
             FROM rooms
             WHERE is_group = true
               AND (is_archived = false OR is_archived IS NULL)
               AND deadline IS NOT NULL
               AND COALESCE(project_status, 'not_started') != 'completed'`
        );

        for (const proj of projectsRes.rows) {
            const meta = computeProjectMeta(proj);
            if (meta.days_remaining === null) continue;

            let type = null;
            let title = '';
            let body = '';

            if (meta.is_overdue) {
                type = 'deadline_overdue';
                title = `Overdue Project: #${proj.name}`;
                body = `Project "${proj.name}" is ${Math.abs(meta.days_remaining)} day(s) past its submission deadline.`;
            } else if (meta.days_remaining <= leadDays) {
                type = 'deadline_reminder';
                title = `Upcoming Deadline: #${proj.name}`;
                body = meta.days_remaining === 0
                    ? `Project "${proj.name}" is due today!`
                    : `Project "${proj.name}" is due in ${meta.days_remaining} day(s).`;
            }

            if (!type) continue;

            const membersRes = await query(
                `SELECT user_id FROM room_members WHERE room_id = $1`,
                [proj.id]
            );

            for (const m of membersRes.rows) {
                // Deduplicate: send at most once per 24 hours per user/project/type
                const existing = await query(
                    `SELECT 1 FROM notifications
                     WHERE user_id = $1 AND room_id = $2 AND type = $3
                       AND created_at > CURRENT_TIMESTAMP - INTERVAL '24 hours'
                     LIMIT 1`,
                    [m.user_id, proj.id, type]
                );
                if (existing.rows.length === 0) {
                    await createNotification({
                        io,
                        userId: m.user_id,
                        type,
                        title,
                        body,
                        roomId: proj.id
                    });
                }
            }
        }
    } catch (err) {
        console.error('Deadline reminder check error:', err.message);
    }
};

module.exports = {
    getGeneralRoomId,
    canUserAccessRoom,
    getAppSetting,
    createNotification,
    computeProjectMeta,
    checkAndSendDeadlineReminders
};
