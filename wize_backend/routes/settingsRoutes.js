// backend/routes/settingsRoutes.js
const express = require('express');
const fs = require('fs');
const router = express.Router();
const { query } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');
const { avatarUploader } = require('../middleware/fileUpload');
const { isValidEmail } = require('../middleware/security');

const DEFAULT_PREFERENCES = {
    show_online_status: true,
    show_last_seen: true,
    profile_visibility: 'company',
    allow_direct_messages: 'everyone',
    notify_private_messages: true,
    notify_group_messages: true,
    notify_project_assignments: true,
    notify_project_updates: true,
    notify_deadline_reminders: true,
    notify_submissions: true,
    notify_security: true,
    notification_sound: true,
    theme: 'dark',
    enter_to_send: true,
    compact_mode: false,
    show_timestamps: true,
    show_grammar_suggestions: false
};

const ensureUserSettings = async (userId) => {
    await query(
        `INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
        [userId]
    );
    const res = await query(`SELECT * FROM user_settings WHERE user_id = $1`, [userId]);
    return res.rows[0] || { user_id: userId, ...DEFAULT_PREFERENCES };
};

// ======================= GET MY SETTINGS & PROFILE =======================
router.get('/me', verifyToken, async (req, res) => {
    try {
        const userRes = await query(
            `SELECT id, username, email, role, status, full_name, department, job_title, bio, avatar_url, created_at, last_seen
             FROM users WHERE id = $1`,
            [req.user.id]
        );
        const preferences = await ensureUserSettings(req.user.id);
        const sessionsRes = await query(
            `SELECT id, token_jti, user_agent, ip_address, created_at, last_active_at
             FROM user_sessions
             WHERE user_id = $1 AND is_active = true
             ORDER BY last_active_at DESC`,
            [req.user.id]
        );

        const sessions = sessionsRes.rows.map(s => ({
            id: s.id,
            user_agent: s.user_agent,
            ip_address: s.ip_address,
            created_at: s.created_at,
            last_active_at: s.last_active_at,
            is_current: s.token_jti === req.user.jti
        }));

        return res.json({
            success: true,
            profile: userRes.rows[0],
            preferences,
            sessions
        });
    } catch (err) {
        console.error('Get settings error:', err);
        return res.status(500).json({ success: false, error: 'Failed to load settings.' });
    }
});

// ======================= UPDATE OWN PROFILE =======================
router.put('/profile', verifyToken, async (req, res) => {
    const { username, email, full_name, department, job_title, bio } = req.body;

    try {
        const currentRes = await query(`SELECT * FROM users WHERE id = $1`, [req.user.id]);
        if (currentRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'User not found.' });
        }
        const current = currentRes.rows[0];

        const nextUsername = username !== undefined ? String(username).trim() : current.username;
        const nextEmail = email !== undefined ? String(email).trim().toLowerCase() : current.email;

        if (nextUsername.length < 2 || nextUsername.length > 50) {
            return res.status(400).json({ success: false, error: 'Username must be between 2 and 50 characters.' });
        }
        if (!isValidEmail(nextEmail)) {
            return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
        }

        // Check uniqueness against other users
        const conflictRes = await query(
            `SELECT id FROM users WHERE (LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($2)) AND id != $3`,
            [nextEmail, nextUsername, req.user.id]
        );
        if (conflictRes.rows.length > 0) {
            return res.status(400).json({ success: false, error: 'Username or email is already in use.' });
        }

        const updatedRes = await query(
            `UPDATE users
             SET username = $1,
                 email = $2,
                 full_name = $3,
                 department = $4,
                 job_title = $5,
                 bio = $6,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $7
             RETURNING id, username, email, role, full_name, department, job_title, bio, avatar_url`,
            [
                nextUsername,
                nextEmail,
                full_name !== undefined ? String(full_name).trim().slice(0, 120) : current.full_name,
                department !== undefined ? String(department).trim().slice(0, 100) : current.department,
                job_title !== undefined ? String(job_title).trim().slice(0, 100) : current.job_title,
                bio !== undefined ? String(bio).trim().slice(0, 500) : current.bio,
                req.user.id
            ]
        );

        return res.json({
            success: true,
            message: 'Profile updated successfully.',
            profile: updatedRes.rows[0]
        });
    } catch (err) {
        console.error('Update profile error:', err);
        return res.status(500).json({ success: false, error: 'Failed to update profile.' });
    }
});

// ======================= UPLOAD AVATAR =======================
router.post('/avatar', verifyToken, (req, res, next) => {
    avatarUploader.single('avatar')(req, res, (err) => {
        if (err) return res.status(400).json({ success: false, error: err.message });
        next();
    });
}, async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, error: 'No image file provided.' });
    }
    try {
        const avatarUrl = `/uploads/${req.file.filename}`;
        const updated = await query(
            `UPDATE users SET avatar_url = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2
             RETURNING id, username, email, role, avatar_url`,
            [avatarUrl, req.user.id]
        );
        return res.json({
            success: true,
            message: 'Profile picture updated.',
            avatar_url: avatarUrl,
            profile: updated.rows[0]
        });
    } catch (err) {
        if (req.file?.path) fs.unlink(req.file.path, () => {});
        return res.status(500).json({ success: false, error: 'Failed to update profile picture.' });
    }
});

// ======================= UPDATE OWN PREFERENCES =======================
router.put('/preferences', verifyToken, async (req, res) => {
    try {
        const current = await ensureUserSettings(req.user.id);
        const body = req.body || {};

        const validVisibility = new Set(['company', 'team', 'private']);
        const validDM = new Set(['everyone', 'team', 'admin_only']);
        const validThemes = new Set(['dark', 'light', 'system']);

        const profile_visibility = validVisibility.has(body.profile_visibility)
            ? body.profile_visibility
            : current.profile_visibility;
        const allow_direct_messages = validDM.has(body.allow_direct_messages)
            ? body.allow_direct_messages
            : current.allow_direct_messages;
        const theme = validThemes.has(body.theme)
            ? body.theme
            : current.theme;

        const boolVal = (key) => (typeof body[key] === 'boolean' ? body[key] : current[key]);

        const updatedRes = await query(
            `UPDATE user_settings
             SET show_online_status = $1,
                 show_last_seen = $2,
                 profile_visibility = $3,
                 allow_direct_messages = $4,
                 notify_private_messages = $5,
                 notify_group_messages = $6,
                 notify_project_assignments = $7,
                 notify_project_updates = $8,
                 notify_deadline_reminders = $9,
                 notify_submissions = $10,
                 notify_security = $11,
                 notification_sound = $12,
                 theme = $13,
                 enter_to_send = $14,
                 compact_mode = $15,
                 show_timestamps = $16,
                 show_grammar_suggestions = $17,
                 updated_at = CURRENT_TIMESTAMP
             WHERE user_id = $18
             RETURNING *`,
            [
                boolVal('show_online_status'),
                boolVal('show_last_seen'),
                profile_visibility,
                allow_direct_messages,
                boolVal('notify_private_messages'),
                boolVal('notify_group_messages'),
                boolVal('notify_project_assignments'),
                boolVal('notify_project_updates'),
                boolVal('notify_deadline_reminders'),
                boolVal('notify_submissions'),
                boolVal('notify_security'),
                boolVal('notification_sound'),
                theme,
                boolVal('enter_to_send'),
                boolVal('compact_mode'),
                boolVal('show_timestamps'),
                boolVal('show_grammar_suggestions'),
                req.user.id
            ]
        );

        return res.json({
            success: true,
            message: 'Preferences saved successfully.',
            preferences: updatedRes.rows[0]
        });
    } catch (err) {
        console.error('Update preferences error:', err);
        return res.status(500).json({ success: false, error: 'Failed to save preferences.' });
    }
});

// ======================= RESET OWN PREFERENCES =======================
router.post('/reset', verifyToken, async (req, res) => {
    try {
        await ensureUserSettings(req.user.id);
        const resetRes = await query(
            `UPDATE user_settings
             SET show_online_status = true,
                 show_last_seen = true,
                 profile_visibility = 'company',
                 allow_direct_messages = 'everyone',
                 notify_private_messages = true,
                 notify_group_messages = true,
                 notify_project_assignments = true,
                 notify_project_updates = true,
                 notify_deadline_reminders = true,
                 notify_submissions = true,
                 notify_security = true,
                 notification_sound = true,
                 theme = 'dark',
                 enter_to_send = true,
                 compact_mode = false,
                 show_timestamps = true,
                 show_grammar_suggestions = false,
                 updated_at = CURRENT_TIMESTAMP
             WHERE user_id = $1
             RETURNING *`,
            [req.user.id]
        );
        return res.json({
            success: true,
            message: 'Preferences reset to defaults.',
            preferences: resetRes.rows[0]
        });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to reset preferences.' });
    }
});

// ======================= REVOKE SPECIFIC SESSION =======================
router.delete('/sessions/:sessionId', verifyToken, async (req, res) => {
    const { sessionId } = req.params;
    try {
        const result = await query(
            `UPDATE user_sessions SET is_active = false
             WHERE id = $1 AND user_id = $2
             RETURNING id`,
            [sessionId, req.user.id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Session not found.' });
        }
        return res.json({ success: true, message: 'Session revoked.' });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to revoke session.' });
    }
});

// ======================= IN-APP NOTIFICATIONS =======================
router.get('/notifications', verifyToken, async (req, res) => {
    try {
        const resNotifs = await query(
            `SELECT * FROM notifications
             WHERE user_id = $1
             ORDER BY created_at DESC
             LIMIT 50`,
            [req.user.id]
        );
        return res.json({ success: true, notifications: resNotifs.rows });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to fetch notifications.' });
    }
});

router.put('/notifications/read', verifyToken, async (req, res) => {
    const { notificationId } = req.body || {};
    try {
        if (notificationId) {
            await query(
                `UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2`,
                [notificationId, req.user.id]
            );
        } else {
            await query(
                `UPDATE notifications SET is_read = true WHERE user_id = $1`,
                [req.user.id]
            );
        }
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to update notifications.' });
    }
});

// ======================= ADMIN GLOBAL SETTINGS (ADMIN ONLY) =======================
const ALLOWED_ADMIN_KEYS = new Set([
    'company_name',
    'require_admin_approval',
    'allow_employee_room_creation',
    'allow_employee_project_creation',
    'default_deadline_reminder_days',
    'max_file_size_mb',
    'session_timeout_hours',
    'default_notification_preferences'
]);

router.get('/admin', verifyToken, requireAdmin, async (req, res) => {
    try {
        const resSettings = await query(`SELECT key, value, updated_at FROM app_settings ORDER BY key ASC`);
        const settings = {};
        for (const row of resSettings.rows) {
            settings[row.key] = row.value;
        }
        return res.json({ success: true, settings });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to load admin settings.' });
    }
});

router.put('/admin', verifyToken, requireAdmin, async (req, res) => {
    const updates = req.body || {};
    try {
        for (const [key, val] of Object.entries(updates)) {
            if (!ALLOWED_ADMIN_KEYS.has(key)) continue;

            if (key === 'default_deadline_reminder_days' && (Number(val) < 1 || Number(val) > 30)) {
                return res.status(400).json({ success: false, error: 'Reminder lead days must be between 1 and 30.' });
            }
            if (key === 'max_file_size_mb' && (Number(val) < 1 || Number(val) > 100)) {
                return res.status(400).json({ success: false, error: 'Max file size must be between 1 and 100 MB.' });
            }
            if (key === 'session_timeout_hours' && (Number(val) < 1 || Number(val) > 720)) {
                return res.status(400).json({ success: false, error: 'Session timeout must be between 1 and 720 hours.' });
            }

            await query(
                `INSERT INTO app_settings (key, value, updated_by, updated_at)
                 VALUES ($1, $2::jsonb, $3, CURRENT_TIMESTAMP)
                 ON CONFLICT (key) DO UPDATE
                 SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
                [key, JSON.stringify(val), req.user.id]
            );
        }

        const resSettings = await query(`SELECT key, value FROM app_settings ORDER BY key ASC`);
        const settings = {};
        for (const row of resSettings.rows) settings[row.key] = row.value;

        return res.json({ success: true, message: 'Admin settings updated successfully.', settings });
    } catch (err) {
        console.error('Update admin settings error:', err);
        return res.status(500).json({ success: false, error: 'Failed to update admin settings.' });
    }
});

module.exports = router;
