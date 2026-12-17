// backend/routes/authRoutes.js
const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');
const { createRateLimiter, isValidEmail } = require('../middleware/security');
const { getGeneralRoomId, getAppSetting, createNotification } = require('../utils/helpers');

const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: 'Too many login attempts. Please try again in 15 minutes.'
});

const resetLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many password reset requests. Please try again later.'
});

/**
 * Helper to issue a signed JWT and record an active session in user_sessions.
 */
const issueSessionToken = async (user, req) => {
    const jti = crypto.randomBytes(24).toString('hex');
    const tokenVersion = user.token_version || 1;
    const timeoutHours = Number(await getAppSetting('session_timeout_hours', 168)) || 168;

    const token = jwt.sign(
        {
            id: user.id,
            username: user.username,
            role: user.role,
            jti,
            token_version: tokenVersion
        },
        process.env.JWT_SECRET,
        { expiresIn: `${timeoutHours}h` }
    );

    const userAgent = String(req.headers['user-agent'] || 'Unknown Device').slice(0, 250);
    const ipAddress = String(req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').slice(0, 60);

    await query(
        `INSERT INTO user_sessions (user_id, token_jti, user_agent, ip_address, is_active)
         VALUES ($1, $2, $3, $4, true)`,
        [user.id, jti, userAgent, ipAddress]
    );

    return { token, jti };
};

// ======================= ADMIN REGISTER EMPLOYEE =======================
router.post('/register', verifyToken, requireAdmin, async (req, res) => {
    const { username, email, password, role, full_name, department, job_title } = req.body;

    if (!username || !email || !password) {
        return res.status(400).json({ success: false, error: 'Username, email, and password are required.' });
    }

    const cleanUsername = String(username).trim();
    const cleanEmail = String(email).trim().toLowerCase();
    const safeRole = role === 'admin' ? 'admin' : 'employee';

    if (cleanUsername.length < 2 || cleanUsername.length > 50) {
        return res.status(400).json({ success: false, error: 'Username must be between 2 and 50 characters.' });
    }
    if (!isValidEmail(cleanEmail)) {
        return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
    }
    if (String(password).length < 6) {
        return res.status(400).json({ success: false, error: 'Password must be at least 6 characters.' });
    }

    try {
        const userCheck = await query(
            'SELECT id FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($2)',
            [cleanEmail, cleanUsername]
        );

        if (userCheck.rows.length > 0) {
            return res.status(400).json({ success: false, error: 'An employee with this email or username already exists.' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const newUserResult = await query(
            `INSERT INTO users (username, email, password_hash, role, approved_by_admin, is_active, full_name, department, job_title, token_version)
             VALUES ($1, $2, $3, $4, true, true, $5, $6, $7, 1)
             RETURNING id, username, email, role, full_name, department, job_title, is_active, approved_by_admin`,
            [cleanUsername, cleanEmail, hashedPassword, safeRole, full_name || null, department || null, job_title || null]
        );

        const newUser = newUserResult.rows[0];
        const generalRoomId = await getGeneralRoomId();

        await query(
            `INSERT INTO room_members (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [generalRoomId, newUser.id]
        );

        // Initialize default user settings
        await query(
            `INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING`,
            [newUser.id]
        );

        return res.status(201).json({
            success: true,
            message: 'Employee registered successfully.',
            user: newUser
        });
    } catch (err) {
        console.error('Register error:', err);
        return res.status(500).json({ success: false, error: 'Failed to register employee.' });
    }
});

// ======================= PUBLIC EMPLOYEE SELF-REGISTRATION =======================
router.post('/self-register', resetLimiter, async (req, res) => {
    const { username, email, password, full_name, department, job_title } = req.body;

    if (!username || !email || !password) {
        return res.status(400).json({ success: false, error: 'Username, email, and password are required.' });
    }

    const cleanUsername = String(username).trim();
    const cleanEmail = String(email).trim().toLowerCase();

    if (cleanUsername.length < 2 || cleanUsername.length > 50) {
        return res.status(400).json({ success: false, error: 'Username must be between 2 and 50 characters.' });
    }
    if (!isValidEmail(cleanEmail)) {
        return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
    }
    if (String(password).length < 6) {
        return res.status(400).json({ success: false, error: 'Password must be at least 6 characters.' });
    }

    try {
        const userCheck = await query(
            'SELECT id FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($2)',
            [cleanEmail, cleanUsername]
        );

        if (userCheck.rows.length > 0) {
            return res.status(400).json({ success: false, error: 'An account with this email or username already exists.' });
        }

        const requireApproval = Boolean(await getAppSetting('require_admin_approval', false));
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Always force role = 'employee' on self-registration
        const newUserResult = await query(
            `INSERT INTO users (username, email, password_hash, role, approved_by_admin, is_active, full_name, department, job_title, token_version)
             VALUES ($1, $2, $3, 'employee', $4, true, $5, $6, $7, 1)
             RETURNING id, username, email, role, approved_by_admin`,
            [cleanUsername, cleanEmail, hashedPassword, !requireApproval, full_name || null, department || null, job_title || null]
        );

        const newUser = newUserResult.rows[0];
        const generalRoomId = await getGeneralRoomId();
        await query(
            `INSERT INTO room_members (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [generalRoomId, newUser.id]
        );
        await query(`INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, [newUser.id]);

        return res.status(201).json({
            success: true,
            pendingApproval: requireApproval,
            message: requireApproval
                ? 'Registration submitted. Please wait for administrator approval before logging in.'
                : 'Account created successfully! You can now log in.',
            user: newUser
        });
    } catch (err) {
        console.error('Self-register error:', err);
        return res.status(500).json({ success: false, error: 'Registration failed.' });
    }
});

// ======================= LOGIN (Supports Email OR Username) =======================
router.post('/login', loginLimiter, async (req, res) => {
    const { email, username, password } = req.body;
    const identifier = String(email || username || '').trim();

    if (!identifier || !password) {
        return res.status(400).json({ success: false, error: 'Email/username and password are required.' });
    }

    try {
        const userResult = await query(
            'SELECT * FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1) LIMIT 1',
            [identifier]
        );

        if (userResult.rows.length === 0) {
            return res.status(401).json({ success: false, error: 'Invalid email/username or password.' });
        }

        const user = userResult.rows[0];
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ success: false, error: 'Invalid email/username or password.' });
        }

        if (user.is_active === false) {
            return res.status(403).json({
                success: false,
                error: 'Your account has been disabled. Contact admin.'
            });
        }

        if (user.approved_by_admin === false) {
            return res.status(403).json({
                success: false,
                error: 'Your account is pending administrator approval.'
            });
        }

        const { token } = await issueSessionToken(user, req);

        await query(
            `UPDATE users SET status = 'online', last_seen = CURRENT_TIMESTAMP WHERE id = $1`,
            [user.id]
        );

        return res.json({
            success: true,
            token,
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                role: user.role,
                full_name: user.full_name || null,
                department: user.department || null,
                job_title: user.job_title || null,
                avatar_url: user.avatar_url || null
            }
        });
    } catch (err) {
        console.error('Login error:', err);
        return res.status(500).json({ success: false, error: 'Authentication failed.' });
    }
});

// ======================= CURRENT USER (/me) =======================
router.get('/me', verifyToken, async (req, res) => {
    try {
        const userRes = await query(
            `SELECT id, username, email, role, status, full_name, department, job_title, bio, avatar_url, created_at, last_seen
             FROM users WHERE id = $1`,
            [req.user.id]
        );
        if (userRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'User not found.' });
        }
        return res.json({ success: true, user: userRes.rows[0] });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to load profile.' });
    }
});

// ======================= CHANGE PASSWORD (Authenticated) =======================
router.post('/change-password', verifyToken, async (req, res) => {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
        return res.status(400).json({ success: false, error: 'Current password and new password are required.' });
    }
    if (String(newPassword).length < 6) {
        return res.status(400).json({ success: false, error: 'New password must be at least 6 characters.' });
    }

    try {
        const userRes = await query(`SELECT * FROM users WHERE id = $1`, [req.user.id]);
        if (userRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'User not found.' });
        }
        const user = userRes.rows[0];
        const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
        if (!isMatch) {
            return res.status(400).json({ success: false, error: 'Current password is incorrect.' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashed = await bcrypt.hash(newPassword, salt);
        const nextVersion = (user.token_version || 1) + 1;

        await query(
            `UPDATE users
             SET password_hash = $1, token_version = $2, updated_at = CURRENT_TIMESTAMP
             WHERE id = $3`,
            [hashed, nextVersion, req.user.id]
        );

        // Revoke old sessions and issue a fresh token for the current device
        await query(`UPDATE user_sessions SET is_active = false WHERE user_id = $1`, [req.user.id]);
        const updatedUser = { ...user, token_version: nextVersion };
        const { token } = await issueSessionToken(updatedUser, req);

        await createNotification({
            io: req.io,
            userId: req.user.id,
            type: 'security',
            title: 'Password Changed',
            body: 'Your WizeChat password was updated and older sessions were signed out.'
        });

        return res.json({
            success: true,
            message: 'Password updated successfully.',
            token
        });
    } catch (err) {
        console.error('Change password error:', err);
        return res.status(500).json({ success: false, error: 'Failed to change password.' });
    }
});

// ======================= PASSWORD RESET REQUEST =======================
router.post('/request-reset', resetLimiter, async (req, res) => {
    const { email, newPassword } = req.body;

    if (!email || !newPassword) {
        return res.status(400).json({ success: false, error: 'Email and new password are required.' });
    }
    if (String(newPassword).length < 6) {
        return res.status(400).json({ success: false, error: 'New password must be at least 6 characters.' });
    }

    try {
        const userCheck = await query(
            'SELECT id FROM users WHERE LOWER(email) = LOWER($1)',
            [String(email).trim()]
        );

        if (userCheck.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'No account found with this email.' });
        }

        const userId = userCheck.rows[0].id;
        const salt = await bcrypt.genSalt(10);
        const hashedPending = await bcrypt.hash(newPassword, salt);

        await query(
            `UPDATE users
             SET reset_requested = true,
                 pending_new_password = $1
             WHERE id = $2`,
            [hashedPending, userId]
        );

        await query(
            `INSERT INTO password_requests (user_id, status) VALUES ($1, 'pending')`,
            [userId]
        );

        return res.json({
            success: true,
            message: 'Reset request sent to Admin successfully.'
        });
    } catch (err) {
        console.error('Request reset error:', err);
        return res.status(500).json({ success: false, error: 'Failed to submit password reset request.' });
    }
});

// ======================= LOGOUT (Current Device) =======================
router.post('/logout', verifyToken, async (req, res) => {
    try {
        if (req.user.jti) {
            await query(
                `UPDATE user_sessions SET is_active = false WHERE token_jti = $1 AND user_id = $2`,
                [req.user.jti, req.user.id]
            );
        }
        await query(
            `UPDATE users SET status = 'offline', last_seen = CURRENT_TIMESTAMP WHERE id = $1`,
            [req.user.id]
        );
        return res.json({ success: true, message: 'Logged out successfully.' });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Logout failed.' });
    }
});

// ======================= LOGOUT ALL DEVICES =======================
router.post('/logout-all', verifyToken, async (req, res) => {
    try {
        await query(
            `UPDATE users
             SET token_version = COALESCE(token_version, 1) + 1,
                 status = 'offline',
                 last_seen = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [req.user.id]
        );
        await query(`UPDATE user_sessions SET is_active = false WHERE user_id = $1`, [req.user.id]);

        if (req.io) {
            req.io.to(`user:${req.user.id}`).emit('force_logout', {
                userId: req.user.id,
                reason: 'Logged out from all devices.'
            });
        }

        return res.json({ success: true, message: 'Logged out from all devices.' });
    } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to log out from all devices.' });
    }
});

module.exports = router;