// frontend/src/utils/sanitize.js

/**
 * Sanitizes rich-text message HTML on the client before rendering to prevent XSS.
 */
export const sanitizeHtml = (input) => {
    if (typeof input !== 'string') return '';
    let clean = input;
    clean = clean.replace(/<\s*(script|iframe|object|embed|style|svg|math|form|input|button|textarea|select)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    clean = clean.replace(/<\s*(script|iframe|object|embed|style|link|meta|base|svg|math|form|input|button)[^>]*\/?>/gi, '');
    clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    clean = clean.replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data:text\/html)[^"']*\2/gi, '$1="#"');
    clean = clean.replace(/expression\s*\([^)]*\)/gi, '');
    return clean;
};

/**
 * Builds an authenticated URL for protected /uploads/* files so images/downloads work securely.
 */
export const getAuthFileUrl = (apiBase, fileUrl, token, download = false) => {
    if (!fileUrl) return '';
    const base = `${apiBase}${fileUrl}`;
    const params = new URLSearchParams();
    if (token) params.set('token', token);
    if (download) params.set('download', '1');
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
};

/**
 * Applies theme ('dark' | 'light' | 'system') to the root HTML element.
 */
export const applyThemePreference = (theme) => {
    const mode = theme || 'dark';
    let resolved = mode;
    if (mode === 'system') {
        resolved = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
            ? 'light'
            : 'dark';
    }
    document.documentElement.setAttribute('data-theme', resolved);
    localStorage.setItem('wizechat_theme', mode);
};

/**
 * Safely parses a YYYY-MM-DD date string without timezone off-by-one shift.
 */
export const parseLocalDate = (dateStr) => {
    if (!dateStr) return null;
    const iso = typeof dateStr === 'string' ? dateStr.slice(0, 10) : new Date(dateStr).toISOString().slice(0, 10);
    const parts = iso.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999);
};
