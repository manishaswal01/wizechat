// backend/middleware/auth.js
const jwt = require('jsonwebtoken');
const { query } = require('../config/db');

/**
 * Extracts Bearer token from Authorization header or (when explicitly allowed) query parameter.
 */
const extractToken = (req, allowQuery = false) => {
    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
        return authHeader.split(' ')[1];
    }
    if (allowQuery && req.query && req.query.token) {
        return String(req.query.token);
    }
    return null;
};

/**
 * Verifies JWT signature AND checks live user status, approval, token_version, and session state.
 */
const verifyTokenInternal = async (req, res, next, allowQuery = false) => {
    const token = extractToken(req, allowQuery);

    if (!token) {
        return res.status(401).json({
            success: false,
            error: 'Access Denied: No authentication token provided.'
        });
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        // Live DB verification so disabled/revoked users cannot continue using old JWTs
        const userRes = await query(
            `SELECT id, username, email, role, is_active, approved_by_admin, token_version
             FROM users WHERE id = $1`,
            [decoded.id]
        );

        if (userRes.rows.length === 0) {
            return res.status(401).json({ success: false, error: 'Account no longer exists.' });
        }

        const dbUser = userRes.rows[0];

        if (dbUser.is_active === false) {
            return res.status(403).json({
                success: false,
                error: 'Your account has been disabled. Contact admin.'
            });
        }

        if (dbUser.approved_by_admin === false) {
            return res.status(403).json({
                success: false,
                error: 'Your account is pending administrator approval.'
            });
        }

        const dbTokenVersion = dbUser.token_version || 1;
        const tokenVersion = decoded.token_version || 1;
        if (tokenVersion !== dbTokenVersion) {
            return res.status(401).json({
                success: false,
                error: 'Session has been invalidated. Please log in again.'
            });
        }

        // If token has a jti session identifier, verify session is still active
        if (decoded.jti) {
            const sessionRes = await query(
                `SELECT is_active FROM user_sessions WHERE token_jti = $1 AND user_id = $2`,
                [decoded.jti, dbUser.id]
            );
            if (sessionRes.rows.length > 0 && sessionRes.rows[0].is_active === false) {
                return res.status(401).json({
                    success: false,
                    error: 'Session has been revoked. Please log in again.'
                });
            }
            // Touch last_active_at asynchronously (non-blocking)
            query(
                `UPDATE user_sessions SET last_active_at = CURRENT_TIMESTAMP WHERE token_jti = $1`,
                [decoded.jti]
            ).catch(() => {});
        }

        req.user = {
            id: dbUser.id,
            username: dbUser.username,
            email: dbUser.email,
            role: dbUser.role,
            jti: decoded.jti || null,
            token_version: dbTokenVersion
        };
        return next();
    } catch (err) {
        return res.status(401).json({
            success: false,
            error: 'Session Expired or Invalid Token.'
        });
    }
};

const verifyToken = (req, res, next) => verifyTokenInternal(req, res, next, false);
const verifyTokenAllowQuery = (req, res, next) => verifyTokenInternal(req, res, next, true);

const requireAdmin = (req, res, next) => {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({
            success: false,
            error: 'Administrator privileges required.'
        });
    }
    return next();
};

module.exports = verifyToken;
module.exports.verifyToken = verifyToken;
module.exports.verifyTokenAllowQuery = verifyTokenAllowQuery;
module.exports.requireAdmin = requireAdmin;