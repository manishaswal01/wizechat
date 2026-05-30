// backend/routes/authRoutes.js

const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query } = require('../config/db');
const verifyToken = require('../middleware/auth'); // Middleware reuse


// ======================= REGISTER =======================
router.post('/register', verifyToken, async (req, res) => {
    const { username, email, password, role } = req.body;

    if (!username || !email || !password) {
        return res.status(400).json({
            success: false,
            error: 'Please fulfill all fields.'
        });
    }

    try {
        // Check existing user
        const userCheck = await query(
            'SELECT * FROM users WHERE email = $1 OR username = $2',
            [email, username]
        );

        if (userCheck.rows.length > 0) {
            return res.status(400).json({
                success: false,
                error: 'Employee already exists.'
            });
        }

        // Hash password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // ✅ FIRST create user
        const newUserResult = await query(
            `INSERT INTO users (username, email, password_hash, role, approved_by_admin)
             VALUES ($1, $2, $3, $4, true)
             RETURNING id, username, email, role`,
            [username, email, hashedPassword, role || 'employee']
        );

        const newUser = newUserResult.rows[0];

        // ✅ THEN add to default room (general-chat = id 1)
        await query(
            `INSERT INTO room_members (room_id, user_id)
             VALUES (1, $1) ON CONFLICT DO NOTHING`,
            [newUser.id]
        );

        return res.status(201).json({
            success: true,
            message: 'Employee registered successfully.',
            user: newUser
        });

    } catch (err) {
        console.error(err);
        return res.status(500).json({
            success: false,
            error: err.message
        });
    }
});


// ======================= LOGIN =======================
router.post('/login', async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            success: false,
            error: 'Missing input fields.'
        });
    }

    try {
        const userResult = await query(
            'SELECT * FROM users WHERE email = $1',
            [email]
        );

        if (userResult.rows.length === 0) {
            return res.status(400).json({
                success: false,
                error: 'Invalid Email or Password.'
            });
        }

        const user = userResult.rows[0];

        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(400).json({
                success: false,
                error: 'Invalid Email or Password.'
            });
        }

        // ✅ Disabled user check
        if (user.is_active === false) {
            return res.status(403).json({
            success: false,
            error: 'Your account has been disabled. Contact admin.'
            });
        }

        const token = jwt.sign(
            {
                id: user.id,
                username: user.username,
                role: user.role
            },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        // Update user status
        await query(
    `UPDATE users 
     SET status = 'online', 
         last_seen = CURRENT_TIMESTAMP 
     WHERE id = $1`,
    [user.id]
);

        return res.json({
            success: true,
            token,
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                role: user.role
            }
        });

    } catch (err) {
        console.error(err);
        return res.status(500).json({
            success: false,
            error: err.message
        });
    }
});


// ======================= Employee initiates a ticket for password reset request =======================
// Employee initiates a ticket for password reset request
router.post('/request-reset', async (req, res) => {
    const { email, newPassword } = req.body;

    // ✅ Validation — dono fields zaroori hain
    if (!email || !newPassword) {
        return res.status(400).json({ success: false, error: 'Email and new password are required.' });
    }

    try {
        // ✅ Pehle check karo ki user exist karta hai
        const userCheck = await query(
            'SELECT id FROM users WHERE email = $1', 
            [email]
        );

        if (userCheck.rows.length === 0) {
            return res.status(404).json({ 
                success: false, 
                error: 'No account found with this email.' 
            });
        }

        // ✅ Hash the new password properly
        const salt = await bcrypt.genSalt(10);
        const hashedPending = await bcrypt.hash(newPassword, salt);

        await query(
            `UPDATE users 
             SET reset_requested = true, 
                 pending_new_password = $1 
             WHERE email = $2`, 
            [hashedPending, email]
        );

        return res.json({ 
            success: true, 
            message: 'Reset request sent to Admin successfully.' 
        });

    } catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
});

// ======================= LOGOUT =======================
router.post('/logout', verifyToken, async (req, res) => {
    try {
        await query(`UPDATE users SET status = 'offline', last_seen = CURRENT_TIMESTAMP WHERE id = $1`, [req.user.id]);
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;