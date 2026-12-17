// backend/middleware/security.js
// Lightweight, dependency-free security utilities: rate limiting, security headers, HTML sanitization, validation.

/**
 * In-memory sliding-window rate limiter for sensitive endpoints (login, password reset, etc.)
 */
const createRateLimiter = ({ windowMs = 15 * 60 * 1000, max = 20, message = 'Too many requests. Please try again later.' } = {}) => {
    const store = new Map();

    // Periodic cleanup to avoid unbounded memory growth
    const timer = setInterval(() => {
        const now = Date.now();
        for (const [key, entries] of store.entries()) {
            const valid = entries.filter(ts => now - ts < windowMs);
            if (valid.length === 0) store.delete(key);
            else store.set(key, valid);
        }
    }, Math.min(windowMs, 5 * 60 * 1000));
    if (timer.unref) timer.unref();

    return (req, res, next) => {
        const ip = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
        const key = `${ip}:${req.baseUrl}${req.path}`;
        const now = Date.now();
        const timestamps = (store.get(key) || []).filter(ts => now - ts < windowMs);

        if (timestamps.length >= max) {
            return res.status(429).json({
                success: false,
                error: message
            });
        }

        timestamps.push(now);
        store.set(key, timestamps);
        next();
    };
};

/**
 * Standard defensive HTTP response headers
 */
const securityHeaders = (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
};

/**
 * Sanitizes rich-text message HTML to prevent XSS while preserving safe formatting tags
 * produced by FormattingToolbar (b, i, u, strong, em, code, br, div, p, span, font).
 */
const sanitizeMessageHtml = (input) => {
    if (typeof input !== 'string') return '';
    let clean = input.trim();
    if (!clean) return '';

    // Remove script, iframe, object, embed, style, link, meta, svg, math tags and their contents
    clean = clean.replace(/<\s*(script|iframe|object|embed|style|svg|math|form|input|button|textarea|select)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    clean = clean.replace(/<\s*(script|iframe|object|embed|style|link|meta|base|svg|math|form|input|button)[^>]*\/?>/gi, '');

    // Strip all inline event handlers (onclick=, onerror=, onload=, etc.)
    clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

    // Neutralize javascript:, vbscript:, data:text/html URIs in href/src/style
    clean = clean.replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data:text\/html)[^"']*\2/gi, '$1="#"');
    clean = clean.replace(/expression\s*\([^)]*\)/gi, '');
    clean = clean.replace(/url\s*\(\s*["']?\s*javascript:[^)]*\)/gi, '');

    return clean;
};

/**
 * Basic email validation
 */
const isValidEmail = (email) => {
    if (typeof email !== 'string') return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
};

/**
 * Room/project name slugifier
 */
const slugifyRoomName = (name) => {
    return String(name || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\s-_]/g, '')
        .replace(/\s+/g, '-')
        .slice(0, 90);
};

module.exports = {
    createRateLimiter,
    securityHeaders,
    sanitizeMessageHtml,
    isValidEmail,
    slugifyRoomName
};
