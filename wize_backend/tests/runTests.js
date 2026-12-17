// backend/tests/runTests.js
// Comprehensive end-to-end Functional & Security Test Suite for WizeChat Express + Socket.IO server.
// Uses an isolated in-memory PostgreSQL adapter so real company data is never touched.

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'wizechat_test_secret_key_for_ci_only';

// ===================== IN-MEMORY PG ADAPTER =====================
const dbState = {
    users: [],
    rooms: [],
    room_members: [],
    messages: [],
    password_requests: [],
    project_submissions: [],
    user_settings: [],
    app_settings: [
        { key: 'company_name', value: 'WizeChat Workspace' },
        { key: 'require_admin_approval', value: false },
        { key: 'allow_employee_room_creation', value: true },
        { key: 'allow_employee_project_creation', value: false },
        { key: 'default_deadline_reminder_days', value: 3 },
        { key: 'max_file_size_mb', value: 25 },
        { key: 'session_timeout_hours', value: 168 }
    ],
    notifications: [],
    user_sessions: [],
    seq: { users: 1, rooms: 1, messages: 1, project_submissions: 1, notifications: 1, user_sessions: 1, password_requests: 1 }
};

const mockQuery = async (sql, params = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();

    // --- USERS ---
    if (/^SELECT id, username, email, role, is_active, approved_by_admin, token_version FROM users WHERE id = \$1$/i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[0]));
        return { rows: u ? [{ ...u }] : [] };
    }
    if (/^SELECT id, username, role, is_active, approved_by_admin, token_version FROM users WHERE id = \$1$/i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[0]));
        return { rows: u ? [{ ...u }] : [] };
    }
    if (/^SELECT \* FROM users WHERE LOWER\(email\) = LOWER\(\$1\) OR LOWER\(username\) = LOWER\(\$1\)/i.test(q)) {
        const id = String(params[0]).toLowerCase();
        const u = dbState.users.find(x => x.email.toLowerCase() === id || x.username.toLowerCase() === id);
        return { rows: u ? [{ ...u }] : [] };
    }
    if (/^SELECT id FROM users WHERE LOWER\(email\) = LOWER\(\$1\) OR LOWER\(username\) = LOWER\(\$2\)/i.test(q)) {
        const em = String(params[0]).toLowerCase();
        const un = String(params[1]).toLowerCase();
        const rows = dbState.users.filter(x => x.email.toLowerCase() === em || x.username.toLowerCase() === un);
        return { rows };
    }
    if (/^SELECT id FROM users WHERE \(LOWER\(email\) = LOWER\(\$1\) OR LOWER\(username\) = LOWER\(\$2\)\) AND id != \$3/i.test(q)) {
        const em = String(params[0]).toLowerCase();
        const un = String(params[1]).toLowerCase();
        const selfId = Number(params[2]);
        const rows = dbState.users.filter(x => x.id !== selfId && (x.email.toLowerCase() === em || x.username.toLowerCase() === un));
        return { rows };
    }
    if (/^SELECT \* FROM users WHERE id = \$1$/i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[0]));
        return { rows: u ? [{ ...u }] : [] };
    }
    if (/^SELECT id, username, email, role, status, full_name, department, job_title, bio, avatar_url, created_at, last_seen FROM users WHERE id = \$1$/i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[0]));
        return { rows: u ? [{ ...u }] : [] };
    }
    if (/^SELECT id FROM users WHERE role = 'admin' AND is_active = true/i.test(q)) {
        return { rows: dbState.users.filter(x => x.role === 'admin' && x.is_active !== false).map(x => ({ id: x.id })) };
    }
    if (/^SELECT id FROM users WHERE role = 'admin' AND id != \$1/i.test(q)) {
        return { rows: dbState.users.filter(x => x.role === 'admin' && x.id !== Number(params[0])).map(x => ({ id: x.id })) };
    }
    if (/^SELECT role, username FROM users WHERE id = \$1$/i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[0]));
        return { rows: u ? [{ role: u.role, username: u.username }] : [] };
    }
    if (/^SELECT id FROM users WHERE avatar_url = \$1/i.test(q)) {
        const u = dbState.users.find(x => x.avatar_url === params[0]);
        return { rows: u ? [{ id: u.id }] : [] };
    }
    if (/^SELECT u\.id, u\.role, u\.is_active, COALESCE\(us\.allow_direct_messages/i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[0]));
        if (!u) return { rows: [] };
        const s = dbState.user_settings.find(x => x.user_id === u.id);
        return { rows: [{ id: u.id, role: u.role, is_active: u.is_active, allow_dm: s?.allow_direct_messages || 'everyone' }] };
    }
    if (/^SELECT u\.id, u\.username, u\.email, u\.role, u\.status, u\.reset_requested/i.test(q)) {
        const selfId = Number(params[0]);
        const rows = dbState.users.filter(x => x.id !== selfId).map(u => {
            const s = dbState.user_settings.find(x => x.user_id === u.id) || {};
            return {
                ...u,
                show_online_status: s.show_online_status ?? true,
                show_last_seen: s.show_last_seen ?? true,
                profile_visibility: s.profile_visibility || 'company',
                allow_direct_messages: s.allow_direct_messages || 'everyone'
            };
        });
        return { rows };
    }
    if (/^INSERT INTO users \(username, email, password_hash, role, approved_by_admin/i.test(q)) {
        const id = dbState.seq.users++;
        const isSelfReg = q.includes("'employee'");
        const user = isSelfReg
            ? {
                id, username: params[0], email: params[1], password_hash: params[2],
                role: 'employee', approved_by_admin: params[3], is_active: true,
                full_name: params[4], department: params[5], job_title: params[6],
                status: 'offline', token_version: 1, reset_requested: false, created_at: new Date(), last_seen: new Date()
            }
            : {
                id, username: params[0], email: params[1], password_hash: params[2],
                role: params[3], approved_by_admin: true, is_active: true,
                full_name: params[4], department: params[5], job_title: params[6],
                status: 'offline', token_version: 1, reset_requested: false, created_at: new Date(), last_seen: new Date()
            };
        dbState.users.push(user);
        return { rows: [{ ...user }] };
    }
    if (/^UPDATE users SET status = /i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[0]));
        if (u) {
            u.status = q.includes("'online'") ? 'online' : 'offline';
            u.last_seen = new Date();
        }
        return { rows: [] };
    }
    if (/^UPDATE users SET password_hash = \$1, token_version = \$2/i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[2]));
        if (u) { u.password_hash = params[0]; u.token_version = params[1]; }
        return { rows: [] };
    }
    if (/^UPDATE users SET token_version = COALESCE\(token_version, 1\) \+ 1/i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[0]));
        if (u) { u.token_version = (u.token_version || 1) + 1; u.status = 'offline'; }
        return { rows: [] };
    }
    if (/^UPDATE users SET is_active = false/i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[0]));
        if (u) { u.is_active = false; u.status = 'offline'; u.token_version = (u.token_version || 1) + 1; }
        return { rows: [] };
    }
    if (/^UPDATE users SET is_active = true/i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[0]));
        if (u) { u.is_active = true; return { rows: [{ username: u.username }] }; }
        return { rows: [] };
    }
    if (/^UPDATE users SET username = \$1, email = \$2, full_name = \$3/i.test(q)) {
        const u = dbState.users.find(x => x.id === Number(params[6]));
        if (u) {
            u.username = params[0]; u.email = params[1]; u.full_name = params[2];
            u.department = params[3]; u.job_title = params[4]; u.bio = params[5];
            return { rows: [{ ...u }] };
        }
        return { rows: [] };
    }

    // --- SESSIONS ---
    if (/^INSERT INTO user_sessions/i.test(q)) {
        const sess = {
            id: dbState.seq.user_sessions++,
            user_id: params[0], token_jti: params[1], user_agent: params[2], ip_address: params[3],
            is_active: true, created_at: new Date(), last_active_at: new Date()
        };
        dbState.user_sessions.push(sess);
        return { rows: [sess] };
    }
    if (/^SELECT is_active FROM user_sessions WHERE token_jti = \$1 AND user_id = \$2/i.test(q)) {
        const s = dbState.user_sessions.find(x => x.token_jti === params[0] && x.user_id === Number(params[1]));
        return { rows: s ? [{ is_active: s.is_active }] : [] };
    }
    if (/^UPDATE user_sessions SET last_active_at/i.test(q)) {
        const s = dbState.user_sessions.find(x => x.token_jti === params[0]);
        if (s) s.last_active_at = new Date();
        return { rows: [] };
    }
    if (/^UPDATE user_sessions SET is_active = false WHERE token_jti = \$1 AND user_id = \$2/i.test(q)) {
        const s = dbState.user_sessions.find(x => x.token_jti === params[0] && x.user_id === Number(params[1]));
        if (s) s.is_active = false;
        return { rows: [] };
    }
    if (/^UPDATE user_sessions SET is_active = false WHERE user_id = \$1/i.test(q)) {
        dbState.user_sessions.filter(x => x.user_id === Number(params[0])).forEach(s => { s.is_active = false; });
        return { rows: [] };
    }
    if (/^SELECT id, token_jti, user_agent, ip_address, created_at, last_active_at FROM user_sessions/i.test(q)) {
        return { rows: dbState.user_sessions.filter(x => x.user_id === Number(params[0]) && x.is_active) };
    }

    // --- ROOMS & MEMBERS ---
    if (/^SELECT id FROM rooms WHERE name = 'general-chat'/i.test(q)) {
        const r = dbState.rooms.find(x => x.name === 'general-chat');
        return { rows: r ? [{ id: r.id }] : [] };
    }
    if (/^SELECT \* FROM rooms WHERE id = \$1$/i.test(q)) {
        const r = dbState.rooms.find(x => x.id === Number(params[0]));
        return { rows: r ? [{ ...r }] : [] };
    }
    if (/^SELECT \* FROM rooms WHERE name = \$1$/i.test(q)) {
        const r = dbState.rooms.find(x => x.name === params[0]);
        return { rows: r ? [{ ...r }] : [] };
    }
    if (/^SELECT 1 FROM room_members WHERE room_id = \$1 AND user_id = \$2/i.test(q)) {
        const m = dbState.room_members.find(x => x.room_id === Number(params[0]) && x.user_id === Number(params[1]));
        return { rows: m ? [{ '?column?': 1 }] : [] };
    }
    if (/^SELECT user_id FROM room_members WHERE room_id = \$1/i.test(q)) {
        return { rows: dbState.room_members.filter(x => x.room_id === Number(params[0])).map(x => ({ user_id: x.user_id })) };
    }
    if (/^INSERT INTO room_members \(room_id, user_id\) VALUES \(\$1, \$2\), \(\$1, \$3\)/i.test(q)) {
        for (const uid of [Number(params[1]), Number(params[2])]) {
            if (!dbState.room_members.some(x => x.room_id === Number(params[0]) && x.user_id === uid)) {
                dbState.room_members.push({ room_id: Number(params[0]), user_id: uid });
            }
        }
        return { rows: [] };
    }
    if (/^INSERT INTO room_members \(room_id, user_id\) VALUES \(\$1, \$2\)/i.test(q)) {
        const rid = Number(params[0]), uid = Number(params[1]);
        if (!dbState.room_members.some(x => x.room_id === rid && x.user_id === uid)) {
            dbState.room_members.push({ room_id: rid, user_id: uid });
        }
        return { rows: [] };
    }
    if (/^DELETE FROM room_members WHERE room_id = \$1 AND user_id = \$2/i.test(q)) {
        dbState.room_members = dbState.room_members.filter(x => !(x.room_id === Number(params[0]) && x.user_id === Number(params[1])));
        return { rows: [] };
    }
    if (/^SELECT rm1\.room_id FROM room_members rm1/i.test(q)) {
        const u1 = Number(params[0]), u2 = Number(params[1]), genId = Number(params[2]);
        const shared = dbState.rooms.filter(r =>
            r.is_group && r.id !== genId &&
            dbState.room_members.some(m => m.room_id === r.id && m.user_id === u1) &&
            dbState.room_members.some(m => m.room_id === r.id && m.user_id === u2)
        );
        return { rows: shared.map(r => ({ room_id: r.id })) };
    }
    if (/^INSERT INTO rooms \(name, is_group, is_project, created_by\)/i.test(q)) {
        const r = {
            id: dbState.seq.rooms++, name: params[0], is_group: false, is_project: false,
            created_by: params[1], is_archived: false, created_at: new Date()
        };
        dbState.rooms.push(r);
        return { rows: [{ ...r }] };
    }
    if (/^INSERT INTO rooms \(name, is_group, is_project, description, parent_room_id, created_by, deadline, deadline_set_by, project_status/i.test(q)) {
        const r = {
            id: dbState.seq.rooms++, name: params[0], is_group: true, is_project: true,
            description: params[1], parent_room_id: params[2], created_by: params[3],
            deadline: params[4], deadline_set_by: params[5], project_status: params[6],
            progress: 0, is_archived: false, completed_at: null, created_at: new Date()
        };
        dbState.rooms.push(r);
        return { rows: [{ ...r }] };
    }
    if (/^UPDATE rooms SET deadline = \$1, deadline_set_by = \$2/i.test(q)) {
        const r = dbState.rooms.find(x => x.id === Number(params[2]));
        if (r) { r.deadline = params[0]; r.deadline_set_by = params[1]; r.is_project = true; return { rows: [{ ...r }] }; }
        return { rows: [] };
    }
    if (/^UPDATE rooms SET name = \$1, description = \$2, project_status = \$3/i.test(q)) {
        const r = dbState.rooms.find(x => x.id === Number(params[8]));
        if (r) {
            r.name = params[0]; r.description = params[1]; r.project_status = params[2];
            r.progress = params[3]; r.deadline = params[4]; r.deadline_set_by = params[5];
            r.is_archived = params[6]; r.is_project = true; r.completed_at = params[7];
            return { rows: [{ ...r }] };
        }
        return { rows: [] };
    }
    if (/^UPDATE rooms SET project_status = 'under_review'/i.test(q)) {
        const r = dbState.rooms.find(x => x.id === Number(params[0]));
        if (r) r.project_status = 'under_review';
        return { rows: [] };
    }
    if (/^UPDATE rooms SET project_status = 'completed'/i.test(q)) {
        const r = dbState.rooms.find(x => x.id === Number(params[0]));
        if (r) { r.project_status = 'completed'; r.progress = 100; r.completed_at = new Date(); }
        return { rows: [] };
    }
    if (/^SELECT r\.\*, u_creator\.username AS creator_name/i.test(q)) {
        const r = dbState.rooms.find(x => x.id === Number(params[0]));
        if (!r) return { rows: [] };
        const c = dbState.users.find(u => u.id === r.created_by);
        return { rows: [{ ...r, creator_name: c?.username || null, deadline_setter_name: c?.username || null }] };
    }
    if (/^SELECT DISTINCT r\.\* FROM rooms r JOIN room_members rm ON rm\.room_id = r\.id WHERE rm\.user_id = \$1 AND r\.is_group = true AND r\.deadline IS NOT NULL/i.test(q)) {
        const uid = Number(params[0]);
        const rows = dbState.rooms.filter(r =>
            r.is_group && r.deadline && !r.is_archived && r.project_status !== 'completed' &&
            dbState.room_members.some(m => m.room_id === r.id && m.user_id === uid)
        );
        return { rows };
    }
    if (/^SELECT DISTINCT r\.\*.*FROM rooms r.*WHERE rm\.user_id = \$1/i.test(q)) {
        const uid = Number(params[0]);
        const rows = dbState.rooms.filter(r =>
            r.is_group && r.name !== 'general-chat' && !r.is_archived && (r.is_project || r.parent_room_id || r.deadline) &&
            dbState.room_members.some(m => m.room_id === r.id && m.user_id === uid)
        );
        return { rows };
    }
    if (/^SELECT u\.id, u\.username, u\.email, u\.role, u\.status, u\.department/i.test(q)) {
        const rid = Number(params[0]);
        const uids = dbState.room_members.filter(m => m.room_id === rid).map(m => m.user_id);
        return { rows: dbState.users.filter(u => uids.includes(u.id)) };
    }

    // --- MESSAGES ---
    if (/^INSERT INTO messages/i.test(q)) {
        const msg = {
            id: dbState.seq.messages++,
            room_id: Number(params[0]),
            sender_id: Number(params[1]),
            message_text: params[2],
            file_url: params[3] || null,
            file_name: params[4] || null,
            created_at: new Date(),
            is_edited: false,
            reactions: {}
        };
        dbState.messages.push(msg);
        return { rows: [{ ...msg }] };
    }
    if (/^SELECT \* FROM messages WHERE id = \$1$/i.test(q)) {
        const m = dbState.messages.find(x => x.id === Number(params[0]));
        return { rows: m ? [{ ...m }] : [] };
    }
    if (/^SELECT room_id FROM messages WHERE file_url = \$1/i.test(q)) {
        const m = dbState.messages.find(x => x.file_url === params[0]);
        return { rows: m ? [{ room_id: m.room_id }] : [] };
    }
    if (/^SELECT m\.\*, u\.username, u\.avatar_url FROM messages m/i.test(q)) {
        const rid = Number(params[0]);
        const rows = dbState.messages.filter(m => m.room_id === rid).map(m => ({
            ...m,
            username: dbState.users.find(u => u.id === m.sender_id)?.username || 'Unknown'
        }));
        return { rows };
    }
    if (/^UPDATE messages SET reactions = \$1::jsonb WHERE id = \$2/i.test(q)) {
        const m = dbState.messages.find(x => x.id === Number(params[1]));
        if (m) { m.reactions = JSON.parse(params[0]); return { rows: [{ id: m.id, room_id: m.room_id, reactions: m.reactions }] }; }
        return { rows: [] };
    }
    if (/^UPDATE messages SET message_text = \$1, is_edited = true/i.test(q)) {
        const m = dbState.messages.find(x => x.id === Number(params[1]));
        if (m) { m.message_text = params[0]; m.is_edited = true; return { rows: [{ ...m }] }; }
        return { rows: [] };
    }
    if (/^DELETE FROM messages WHERE id = \$1$/i.test(q)) {
        dbState.messages = dbState.messages.filter(x => x.id !== Number(params[0]));
        return { rows: [] };
    }

    // --- PROJECT SUBMISSIONS ---
    if (/^SELECT COALESCE\(MAX\(version\), 0\)::int AS max_ver FROM project_submissions/i.test(q)) {
        const subs = dbState.project_submissions.filter(s => s.room_id === Number(params[0]));
        const max_ver = subs.reduce((a, b) => Math.max(a, b.version), 0);
        return { rows: [{ max_ver }] };
    }
    if (/^INSERT INTO project_submissions/i.test(q)) {
        const sub = {
            id: dbState.seq.project_submissions++,
            room_id: Number(params[0]), submitted_by: Number(params[1]), title: params[2],
            notes: params[3], file_url: params[4], file_name: params[5],
            status: 'pending', is_late: params[6], version: params[7],
            reviewed_by: null, review_comment: null, reviewed_at: null, submitted_at: new Date()
        };
        dbState.project_submissions.push(sub);
        return { rows: [{ ...sub }] };
    }
    if (/^SELECT \* FROM project_submissions WHERE id = \$1 AND room_id = \$2/i.test(q)) {
        const s = dbState.project_submissions.find(x => x.id === Number(params[0]) && x.room_id === Number(params[1]));
        return { rows: s ? [{ ...s }] : [] };
    }
    if (/^SELECT room_id FROM project_submissions WHERE file_url = \$1/i.test(q)) {
        const s = dbState.project_submissions.find(x => x.file_url === params[0]);
        return { rows: s ? [{ room_id: s.room_id }] : [] };
    }
    if (/^UPDATE project_submissions SET status = \$1/i.test(q)) {
        const s = dbState.project_submissions.find(x => x.id === Number(params[3]));
        if (s) {
            s.status = params[0]; s.reviewed_by = params[1]; s.review_comment = params[2]; s.reviewed_at = new Date();
            return { rows: [{ ...s }] };
        }
        return { rows: [] };
    }
    if (/^SELECT ps\.\*, u_sub\.username AS submitter_name/i.test(q)) {
        const rid = Number(params[0]);
        const rows = dbState.project_submissions.filter(s => s.room_id === rid).map(s => ({
            ...s,
            submitter_name: dbState.users.find(u => u.id === s.submitted_by)?.username || 'Unknown',
            reviewer_name: dbState.users.find(u => u.id === s.reviewed_by)?.username || null
        }));
        return { rows };
    }

    // --- SETTINGS & NOTIFICATIONS ---
    if (/^INSERT INTO user_settings \(user_id\) VALUES \(\$1\)/i.test(q)) {
        const uid = Number(params[0]);
        if (!dbState.user_settings.some(s => s.user_id === uid)) {
            dbState.user_settings.push({
                user_id: uid, show_online_status: true, show_last_seen: true,
                profile_visibility: 'company', allow_direct_messages: 'everyone',
                notify_private_messages: true, notify_group_messages: true,
                notify_project_assignments: true, notify_project_updates: true,
                notify_deadline_reminders: true, notify_submissions: true,
                notify_security: true, notification_sound: true, theme: 'dark',
                enter_to_send: true, compact_mode: false, show_timestamps: true,
                show_grammar_suggestions: false
            });
        }
        return { rows: [] };
    }
    if (/^SELECT \* FROM user_settings WHERE user_id = \$1$/i.test(q)) {
        const s = dbState.user_settings.find(x => x.user_id === Number(params[0]));
        return { rows: s ? [{ ...s }] : [] };
    }
    if (/^SELECT .* AS enabled FROM user_settings WHERE user_id = \$1$/i.test(q)) {
        const col = q.match(/^SELECT (\w+) AS enabled/i)[1];
        const s = dbState.user_settings.find(x => x.user_id === Number(params[0]));
        return { rows: s ? [{ enabled: s[col] }] : [] };
    }
    if (/^UPDATE user_settings SET show_online_status = \$1/i.test(q)) {
        const uid = Number(params[17]);
        const s = dbState.user_settings.find(x => x.user_id === uid);
        if (s) {
            s.show_online_status = params[0]; s.show_last_seen = params[1];
            s.profile_visibility = params[2]; s.allow_direct_messages = params[3];
            s.notify_private_messages = params[4]; s.notify_group_messages = params[5];
            s.notify_project_assignments = params[6]; s.notify_project_updates = params[7];
            s.notify_deadline_reminders = params[8]; s.notify_submissions = params[9];
            s.notify_security = params[10]; s.notification_sound = params[11];
            s.theme = params[12]; s.enter_to_send = params[13];
            s.compact_mode = params[14]; s.show_timestamps = params[15];
            s.show_grammar_suggestions = params[16];
            return { rows: [{ ...s }] };
        }
        return { rows: [] };
    }
    if (/^SELECT value FROM app_settings WHERE key = \$1$/i.test(q)) {
        const a = dbState.app_settings.find(x => x.key === params[0]);
        return { rows: a ? [{ value: a.value }] : [] };
    }
    if (/^SELECT key, value/i.test(q) && q.includes('FROM app_settings')) {
        return { rows: dbState.app_settings.map(x => ({ ...x })) };
    }
    if (/^INSERT INTO app_settings/i.test(q)) {
        const key = params[0], val = JSON.parse(params[1]);
        const existing = dbState.app_settings.find(x => x.key === key);
        if (existing) existing.value = val;
        else dbState.app_settings.push({ key, value: val });
        return { rows: [] };
    }
    if (/^INSERT INTO notifications/i.test(q)) {
        const n = {
            id: dbState.seq.notifications++, user_id: Number(params[0]),
            type: params[1], title: params[2], body: params[3], room_id: params[4],
            is_read: false, created_at: new Date()
        };
        dbState.notifications.push(n);
        return { rows: [n] };
    }
    if (/^SELECT \* FROM notifications WHERE user_id = \$1/i.test(q)) {
        return { rows: dbState.notifications.filter(x => x.user_id === Number(params[0])) };
    }

    return { rows: [] };
};

// Inject mock DB before requiring server.js
const dbModulePath = require.resolve('../config/db');
require.cache[dbModulePath] = {
    id: dbModulePath,
    filename: dbModulePath,
    loaded: true,
    exports: { query: mockQuery, pool: { query: mockQuery } }
};

const { server } = require('../server');
const ioClient = require('../../wize_frontend/node_modules/socket.io-client');

async function seedTestUsers() {
    const hash = await bcrypt.hash('TestPass123!', 10);
    dbState.users.push(
        { id: dbState.seq.users++, username: 'testadmin', email: 'admin@test.local', password_hash: hash, role: 'admin', is_active: true, approved_by_admin: true, token_version: 1, status: 'offline', created_at: new Date(), last_seen: new Date() },
        { id: dbState.seq.users++, username: 'alice', email: 'alice@test.local', password_hash: hash, role: 'employee', is_active: true, approved_by_admin: true, token_version: 1, status: 'offline', created_at: new Date(), last_seen: new Date() },
        { id: dbState.seq.users++, username: 'bob', email: 'bob@test.local', password_hash: hash, role: 'employee', is_active: true, approved_by_admin: true, token_version: 1, status: 'offline', created_at: new Date(), last_seen: new Date() }
    );
    dbState.rooms.push({
        id: dbState.seq.rooms++, name: 'general-chat', is_group: true, is_project: false,
        created_by: 1, is_archived: false, created_at: new Date()
    });
    for (const u of dbState.users) {
        dbState.room_members.push({ room_id: 1, user_id: u.id });
    }
}

async function runTests() {
    await seedTestUsers();

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;
    let passed = 0;

    const test = async (name, fn) => {
        await fn();
        passed++;
        console.log(`  PASS: ${name}`);
    };

    try {
        console.log('\n=== WIZECHAT AUTOMATED FUNCTIONAL & SECURITY TEST SUITE ===\n');

        let adminToken, aliceToken, bobToken;

        // 1. AUTHENTICATION TESTS
        await test('Auth: Admin login via email succeeds', async () => {
            const res = await fetch(`${base}/api/auth/login`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: 'admin@test.local', password: 'TestPass123!' })
            });
            const data = await res.json();
            assert.strictEqual(res.status, 200);
            assert.strictEqual(data.success, true);
            assert.ok(data.token);
            adminToken = data.token;
        });

        await test('Auth: Employee login via username (not just email) succeeds', async () => {
            const res = await fetch(`${base}/api/auth/login`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: 'alice', password: 'TestPass123!' })
            });
            const data = await res.json();
            assert.strictEqual(res.status, 200);
            assert.strictEqual(data.user.username, 'alice');
            aliceToken = data.token;
        });

        await test('Auth: Invalid password rejected with 401', async () => {
            const res = await fetch(`${base}/api/auth/login`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: 'bob@test.local', password: 'WrongPassword' })
            });
            assert.strictEqual(res.status, 401);
        });

        await test('Auth: Employee Bob login succeeds', async () => {
            const res = await fetch(`${base}/api/auth/login`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: 'bob@test.local', password: 'TestPass123!' })
            });
            const data = await res.json();
            assert.strictEqual(res.status, 200);
            bobToken = data.token;
        });

        await test('Security: Unauthenticated request to protected route returns 401', async () => {
            const res = await fetch(`${base}/api/projects`);
            assert.strictEqual(res.status, 401);
        });

        await test('Security: Employee cannot call admin /api/auth/register (403 RBAC)', async () => {
            const res = await fetch(`${base}/api/auth/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
                body: JSON.stringify({ username: 'hacker', email: 'h@test.local', password: 'Password1!', role: 'admin' })
            });
            assert.strictEqual(res.status, 403);
        });

        await test('Security: RCE /api/messages/open-path is disabled (400)', async () => {
            const res = await fetch(`${base}/api/messages/open-path`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
                body: JSON.stringify({ path: 'C:\\Windows & whoami' })
            });
            assert.strictEqual(res.status, 400);
        });

        // 2. CHAT, XSS SANITIZATION & REACTIONS TESTS
        let msgId;
        await test('Chat: Send message in general-chat & sanitize XSS payload', async () => {
            const res = await fetch(`${base}/api/messages/send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
                body: JSON.stringify({ room_id: 1, message_text: '<b>Hello</b><script>alert(1)</script><img src=x onerror=alert(2)>' })
            });
            const data = await res.json();
            assert.strictEqual(res.status, 200);
            assert.ok(!data.data.message_text.includes('<script>'));
            assert.ok(!data.data.message_text.includes('onerror='));
            assert.ok(data.data.message_text.includes('<b>Hello</b>'));
            msgId = data.data.id;
        });

        await test('Chat: Persistent message reaction toggles and saves in DB', async () => {
            const res = await fetch(`${base}/api/messages/react/${msgId}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bobToken}` },
                body: JSON.stringify({ emoji: '🔥' })
            });
            const data = await res.json();
            assert.strictEqual(res.status, 200);
            assert.deepStrictEqual(data.data.reactions['🔥'], [3]);
        });

        await test('Chat: Message edit within 5 minutes succeeds', async () => {
            const res = await fetch(`${base}/api/messages/edit/${msgId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
                body: JSON.stringify({ message_text: 'Updated message text' })
            });
            const data = await res.json();
            assert.strictEqual(res.status, 200);
            assert.strictEqual(data.data.is_edited, true);
        });

        // 3. PROJECT MANAGEMENT & SUBMISSION DEADLINE WORKFLOW
        let projectId, submissionId;
        const futureDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
        const pastDate = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);

        await test('Projects: Admin creates project with deadline and assigns Alice (not Bob)', async () => {
            const res = await fetch(`${base}/api/projects`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                body: JSON.stringify({
                    name: 'Q4 Security Audit',
                    description: 'Complete security remediation',
                    deadline: futureDate,
                    member_ids: [2]
                })
            });
            const data = await res.json();
            assert.strictEqual(res.status, 201);
            assert.strictEqual(data.project.name, 'q4-security-audit');
            assert.strictEqual(data.project.deadline, futureDate);
            projectId = data.project.id;
        });

        await test('Projects: Assigned employee Alice can view project & receives assignment notification', async () => {
            const res = await fetch(`${base}/api/projects/${projectId}`, {
                headers: { Authorization: `Bearer ${aliceToken}` }
            });
            const data = await res.json();
            assert.strictEqual(res.status, 200);
            assert.strictEqual(data.project.id, projectId);

            const nRes = await fetch(`${base}/api/settings/notifications`, {
                headers: { Authorization: `Bearer ${aliceToken}` }
            });
            const nData = await nRes.json();
            assert.ok(nData.notifications.some(n => n.type === 'project_assigned' && n.room_id === projectId));
        });

        await test('Security: Unassigned employee Bob is blocked from viewing or posting to restricted project (403)', async () => {
            const r1 = await fetch(`${base}/api/projects/${projectId}`, {
                headers: { Authorization: `Bearer ${bobToken}` }
            });
            assert.strictEqual(r1.status, 403);

            const r2 = await fetch(`${base}/api/messages/send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bobToken}` },
                body: JSON.stringify({ room_id: projectId, message_text: 'Unauthorized snooping' })
            });
            assert.strictEqual(r2.status, 403);
        });

        await test('Projects: Alice submits project deliverable (v1, on-time) -> status moves to under_review', async () => {
            const fd = new FormData();
            fd.append('title', 'Initial Audit Deliverable');
            fd.append('notes', 'All backend checks completed');
            const res = await fetch(`${base}/api/projects/${projectId}/submissions`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${aliceToken}` },
                body: fd
            });
            const data = await res.json();
            assert.strictEqual(res.status, 201);
            assert.strictEqual(data.submission.version, 1);
            assert.strictEqual(data.submission.is_late, false);
            submissionId = data.submission.id;
        });

        await test('Projects: Admin approves submission -> project marked completed (100%)', async () => {
            const res = await fetch(`${base}/api/projects/${projectId}/submissions/${submissionId}/review`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                body: JSON.stringify({ status: 'approved', review_comment: 'Excellent work!' })
            });
            const data = await res.json();
            assert.strictEqual(res.status, 200);
            assert.strictEqual(data.submission.status, 'approved');
            assert.strictEqual(data.project.project_status, 'completed');
            assert.strictEqual(data.project.progress, 100);
        });

        await test('Projects: Overdue project detection & late submission flagging', async () => {
            const createRes = await fetch(`${base}/api/projects`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                body: JSON.stringify({ name: 'Overdue Task', deadline: pastDate, member_ids: [2] })
            });
            const created = await createRes.json();
            assert.strictEqual(created.project.is_overdue, true);
            assert.strictEqual(created.project.effective_status, 'overdue');

            const fd = new FormData();
            fd.append('title', 'Late Deliverable');
            const subRes = await fetch(`${base}/api/projects/${created.project.id}/submissions`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${aliceToken}` },
                body: fd
            });
            const subData = await subRes.json();
            assert.strictEqual(subRes.status, 201);
            assert.strictEqual(subData.submission.is_late, true);
        });

        // 4. FILE UPLOAD & AUTHORIZED DOWNLOAD SECURITY
        let uploadedUrl;
        await test('Files: Reject unsafe .html upload (400) and accept valid .txt upload (201)', async () => {
            const badFd = new FormData();
            badFd.append('room_id', String(projectId));
            badFd.append('chatAttachment', new Blob(['<script>evil()</script>'], { type: 'text/html' }), 'evil.html');
            const badRes = await fetch(`${base}/api/upload/file`, {
                method: 'POST', headers: { Authorization: `Bearer ${aliceToken}` }, body: badFd
            });
            assert.strictEqual(badRes.status, 400);

            const goodFd = new FormData();
            goodFd.append('room_id', String(projectId));
            goodFd.append('chatAttachment', new Blob(['Confidential project spec'], { type: 'text/plain' }), 'spec.txt');
            const goodRes = await fetch(`${base}/api/upload/file`, {
                method: 'POST', headers: { Authorization: `Bearer ${aliceToken}` }, body: goodFd
            });
            const goodData = await goodRes.json();
            assert.strictEqual(goodRes.status, 201);
            uploadedUrl = goodData.data.file_url;
        });

        await test('Security: Uploaded file access denied without token (401), denied to Bob (403), allowed to Alice (200)', async () => {
            const rUnauth = await fetch(`${base}${uploadedUrl}`);
            assert.strictEqual(rUnauth.status, 401);

            const rBob = await fetch(`${base}${uploadedUrl}`, { headers: { Authorization: `Bearer ${bobToken}` } });
            assert.strictEqual(rBob.status, 403);

            const rAlice = await fetch(`${base}${uploadedUrl}`, { headers: { Authorization: `Bearer ${aliceToken}` } });
            assert.strictEqual(rAlice.status, 200);
            const text = await rAlice.text();
            assert.strictEqual(text, 'Confidential project spec');

            // Cleanup test uploaded file
            const uploadedPath = path.join(__dirname, '..', uploadedUrl);
            if (fs.existsSync(uploadedPath)) fs.unlinkSync(uploadedPath);
        });

        // 5. SETTINGS & PRIVACY ENFORCEMENT TESTS
        await test('Settings: Alice updates privacy, appearance, and chat settings and backend enforces them', async () => {
            const putRes = await fetch(`${base}/api/settings/preferences`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
                body: JSON.stringify({
                    show_online_status: false,
                    show_last_seen: false,
                    allow_direct_messages: 'admin_only',
                    theme: 'light',
                    enter_to_send: false
                })
            });
            const putData = await putRes.json();
            assert.strictEqual(putRes.status, 200);
            assert.strictEqual(putData.preferences.theme, 'light');
            assert.strictEqual(putData.preferences.enter_to_send, false);

            // Bob checks users list: Alice's online status & last_seen must be hidden!
            const usersRes = await fetch(`${base}/api/messages/users/all`, {
                headers: { Authorization: `Bearer ${bobToken}` }
            });
            const usersData = await usersRes.json();
            const aliceForBob = usersData.users.find(u => u.username === 'alice');
            assert.strictEqual(aliceForBob.status, 'hidden');
            assert.strictEqual(aliceForBob.last_seen, null);

            // Bob attempts to DM Alice -> rejected because allow_direct_messages === 'admin_only'!
            const dmRes = await fetch(`${base}/api/messages/rooms/private`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bobToken}` },
                body: JSON.stringify({ targetUserId: 2 })
            });
            assert.strictEqual(dmRes.status, 403);
        });

        await test('Settings: Preferences persist across logout and re-login', async () => {
            await fetch(`${base}/api/auth/logout`, {
                method: 'POST', headers: { Authorization: `Bearer ${aliceToken}` }
            });
            // Old token should now be rejected!
            const staleRes = await fetch(`${base}/api/settings/me`, {
                headers: { Authorization: `Bearer ${aliceToken}` }
            });
            assert.strictEqual(staleRes.status, 401);

            // Re-login and verify settings persisted
            const loginRes = await fetch(`${base}/api/auth/login`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: 'alice@test.local', password: 'TestPass123!' })
            });
            const loginData = await loginRes.json();
            aliceToken = loginData.token;

            const meRes = await fetch(`${base}/api/settings/me`, {
                headers: { Authorization: `Bearer ${aliceToken}` }
            });
            const meData = await meRes.json();
            assert.strictEqual(meData.preferences.theme, 'light');
            assert.strictEqual(meData.preferences.enter_to_send, false);
        });

        await test('Security: Employee cannot access or modify Admin Settings (403); Admin can (200)', async () => {
            const empGet = await fetch(`${base}/api/settings/admin`, {
                headers: { Authorization: `Bearer ${aliceToken}` }
            });
            assert.strictEqual(empGet.status, 403);

            const admPut = await fetch(`${base}/api/settings/admin`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                body: JSON.stringify({ default_deadline_reminder_days: 5, require_admin_approval: true })
            });
            const admData = await admPut.json();
            assert.strictEqual(admPut.status, 200);
            assert.strictEqual(admData.settings.default_deadline_reminder_days, 5);
        });

        // 6. SOCKET.IO AUTHENTICATION & ROOM AUTHORIZATION TESTS
        await test('Socket.IO: Unauthenticated socket connection is rejected', async () => {
            const err = await new Promise((resolve) => {
                const s = ioClient(base, { transports: ['websocket'], reconnection: false });
                s.on('connect_error', (e) => { s.disconnect(); resolve(e); });
                s.on('connect', () => { s.disconnect(); resolve(null); });
            });
            assert.ok(err, 'Expected connect_error for unauthenticated socket');
        });

        await test('Socket.IO: Bob blocked from joining restricted project room; Alice allowed', async () => {
            const bobResult = await new Promise((resolve) => {
                const s = ioClient(base, { auth: { token: bobToken }, transports: ['websocket'], reconnection: false });
                s.on('connect', () => {
                    s.emit('join_room', projectId, (ack) => { s.disconnect(); resolve(ack); });
                });
            });
            assert.strictEqual(bobResult.success, false);

            const aliceResult = await new Promise((resolve) => {
                const s = ioClient(base, { auth: { token: aliceToken }, transports: ['websocket'], reconnection: false });
                s.on('connect', () => {
                    s.emit('join_room', projectId, (ack) => { s.disconnect(); resolve(ack); });
                });
            });
            assert.strictEqual(aliceResult.success, true);
        });

        console.log(`\n✅ ALL ${passed} AUTOMATED FUNCTIONAL & SECURITY TESTS PASSED!\n`);
    } finally {
        server.close();
        process.exit(0);
    }
}

runTests().catch((err) => {
    console.error('❌ TEST FAILED:', err);
    server.close();
    process.exit(1);
});
