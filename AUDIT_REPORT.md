# WizeChat — Complete Project Audit, Repair, Security & QA Report

## 1. Executive Summary
A full-stack audit, security hardening, bug repair, and feature upgrade was performed on the existing **WizeChat** codebase (`wize_backend` + `wize_frontend`) without rebuilding from scratch or altering existing data schemas destructively. All existing tables (`users`, `rooms`, `room_members`, `messages`, `password_requests`) and records are preserved through idempotent, backward-compatible migrations.

All **23 automated functional and security integration tests** executed against the live Express + Socket.IO server passed, and all **16 frontend JSX/JS modules** and **12 backend JS modules** passed syntax verification.

---

## 2. Bug Identification Report (Root Causes Found)

| # | Area | Severity | File(s) | Root Cause Identified |
|---|------|----------|---------|-----------------------|
| 1 | File Uploads | Critical | `wize_backend/middleware/fileUpload.js`, `server.js` | `fileUpload.js` saved uploads to `middleware/uploads/`, whereas `server.js` served `/uploads` from `wize_backend/uploads/`, causing 404s on newly uploaded files. |
| 2 | OS Command Injection (RCE) | Critical | `wize_backend/routes/messageRoutes.js` | `POST /api/messages/open-path` executed `child_process.exec('explorer "' + safePath + '"')` with only quotes stripped, enabling arbitrary server-side command execution. |
| 3 | Privilege Escalation | Critical | `wize_backend/routes/authRoutes.js` | `POST /api/auth/register` verified only JWT presence (`verifyToken`) without checking `role === 'admin'`, allowing any employee to create new admin accounts. |
| 4 | Unauthenticated File Access | Critical | `wize_backend/server.js` | `express.static('/uploads')` exposed all internal company documents publicly without authentication or room membership checks. |
| 5 | Socket.IO Spoofing & Eavesdropping | Critical | `wize_backend/server.js` | Socket.IO trusted unverified `socket.handshake.auth.userId`, allowed any client to `join_room` on any private DM/project, allowed any client to broadcast `force_logout`, and set `cors: { origin: "*" }`. |
| 6 | Broken Room Authorization | High | `wize_backend/routes/messageRoutes.js`, `uploadRoutes.js` | `POST /send`, `POST /upload/file`, `POST /rooms/add-member`, and `GET /rooms/:roomId/members` did not verify room membership or creator/admin privileges. |
| 7 | Stored XSS in Rich Messages | High | `wize_frontend/src/components/ChatBox.jsx`, `messageRoutes.js` | Raw HTML messages were stored and rendered directly via `dangerouslySetInnerHTML` without sanitization. |
| 8 | Revoked/Disabled JWTs Still Valid | High | `wize_backend/middleware/auth.js` | `verifyToken` only validated JWT signature and never checked `is_active`, `approved_by_admin`, or `token_version` against PostgreSQL. |
| 9 | Broken Login Error & Username Login | Medium | `wize_frontend/src/components/Login.jsx`, `authRoutes.js` | Login UI displayed `"Username or Email"` but backend only queried `email`; UI checked `data.message` while backend returned `data.error`, hiding real errors. |
| 10 | Project Deadlines Invisible & Timezone Bug | High | `wize_frontend/src/components/DeadlineBanner.jsx` | `DeadlineBanner` returned `null` for any room without `parent_room_id`, parsed `YYYY-MM-DD` as UTC midnight (causing off-by-one-day IST errors), divided by zero (`NaN%`) on same-day deadlines, and lacked submission/status controls. |
| 11 | Reactions Not Persisted | Medium | `wize_frontend/src/components/ChatBox.jsx`, `messageRoutes.js` | Reactions were stored only in React component state and lost on reload despite `messages.reactions` JSONB column existing in PostgreSQL. |
| 12 | Admin Panel Layout Bug | Low | `wize_frontend/src/components/Dashboard.jsx` | The "User Management" block was accidentally nested inside the "Password Reset Requests" container. |
| 13 | External Privacy Leak | Medium | `wize_frontend/src/components/InputBar.jsx` | Every typed company message was automatically sent to external `api.languagetool.org` without user opt-in. |
| 14 | Hardcoded `general-chat` ID | Medium | `wize_backend/routes/authRoutes.js` | Registration hardcoded `room_id = 1` instead of dynamically resolving `general-chat`. |

---

## 3. Bug Fixing & Feature Implementation Report

### A. Database Migrations (`wize_backend/migrations/001_wizechat_upgrade.sql` & `config/initDb.js`)
- 100% backward-compatible, idempotent `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` and `CREATE TABLE IF NOT EXISTS` statements.
- **Zero destructive operations**: never drops tables or modifies existing user/message/room records.
- Extended `users` (`full_name`, `department`, `job_title`, `bio`, `avatar_url`, `token_version`, `updated_at`), `rooms` (`is_project`, `description`, `project_status`, `progress`, `completed_at`, `updated_at`), and `password_requests` (`created_at`, `resolved_at`, `resolved_by`).
- Added `project_submissions`, `user_settings`, `app_settings`, `notifications`, and `user_sessions` tables plus performance indexes.

### B. Repaired Project Management & Submission Deadline System
- Built directly on the existing `rooms` + `room_members` tables (no duplicate project system) via `wize_backend/routes/projectRoutes.js` (`/api/projects`) and `wize_frontend/src/components/ProjectsView.jsx`.
- Repaired `DeadlineBanner.jsx` to work on both top-level project rooms and sub-rooms, fixed local date parsing and progress percentage calculation, and added status badges + direct links to submissions.
- Implemented full workflow: project creation, member assignment/removal, status tracking (`not_started`, `in_progress`, `under_review`, `completed`, `on_hold`, `overdue`), progress percentage (0–100%), automatic overdue detection, versioned deliverable submissions with file attachments & automatic late-submission flagging, admin review (Approve / Request Revision / Reject with comments), and automatic deadline reminder notifications.

### C. New Settings Module (`wize_backend/routes/settingsRoutes.js` & `wize_frontend/src/components/SettingsView.jsx`)
- Added dedicated **Settings** navigation button in the Sidebar user bar with 7 functional tabs persisted in PostgreSQL:
  1. **Account**: username, email, full name, department, job title, bio, profile picture upload.
  2. **Privacy** (backend-enforced): online status visibility, last seen visibility, profile visibility, direct message access controls (`everyone`, `team`, `admin_only`).
  3. **Notifications**: granular toggles for private messages, group messages, project assignments, project updates, deadline reminders, submissions, security alerts, and sound.
  4. **Appearance**: Light Mode, Dark Mode, and System Default with immediate application and cross-session persistence.
  5. **Chat**: Enter-to-send toggle, compact message display, timestamp visibility, opt-in external grammar suggestions (off by default).
  6. **Security**: authenticated password change (invalidates older sessions), active sessions list with per-session revocation, Logout, and Logout All Devices.
  7. **Admin Settings** (strictly `role === 'admin'`): workspace name, require admin approval for new accounts, employee room/project creation permissions, deadline reminder lead days, max upload size, and JWT session timeout.

### D. Security & Privacy Hardening
- Removed `child_process.exec` RCE endpoint completely.
- Enforced live DB user/session verification on every API request and Socket.IO handshake (`token_version`, `is_active`, `approved_by_admin`, `user_sessions`).
- Replaced public `/uploads` static serving with authenticated, room/submission-authorized file serving (`GET /uploads/:filename` and `GET /api/upload/download/:filename`) supporting both `uploads/` and legacy `middleware/uploads/`.
- Added dual MIME + extension whitelisting, filename sanitization, sliding-window rate limiting on login and password reset, defensive HTTP headers, and both server-side and client-side HTML XSS sanitization.
- Scoped all Socket.IO room joins and event broadcasts (`receive_message`, `message_deleted`, `message_edited_live`, `message_reacted`, `new_room_created`, `force_logout`) so private DMs and restricted projects never leak to unauthorized clients.

---

## 4. Dependency Review
- **Backend (`wize_backend/package.json`)**: Removed unused native `bcrypt` package (codebase uses pure-JS `bcryptjs`), eliminating unnecessary C++ build failures across Windows/Linux while keeping `express`, `pg`, `socket.io`, `jsonwebtoken`, `multer`, `cors`, `dotenv`, `bcryptjs`. Added `"test": "node tests/runTests.js"`.
- **Frontend (`wize_frontend/package.json`)**: Kept all existing compatible React 18 / Vite 5 / Tailwind 3 / Lucide / Socket.IO-client dependencies intact without breaking changes.

---

## 5. Functional & Security Testing Report
Executed `npm test` (`wize_backend/tests/runTests.js`) against the real Express + Socket.IO server using an isolated in-memory PostgreSQL adapter (zero impact on real company data). **Result: 23 / 23 Passed.**

1. Admin login via email — **PASS**
2. Employee login via username — **PASS**
3. Invalid password rejected (401) — **PASS**
4. Secondary employee login — **PASS**
5. Unauthenticated request to protected route rejected (401) — **PASS**
6. Employee blocked from admin `/api/auth/register` (403 RBAC) — **PASS**
7. RCE `/api/messages/open-path` disabled (400) — **PASS**
8. Message send + XSS payload sanitization (`<script>` and `onerror=` stripped) — **PASS**
9. Persistent message reaction stored and returned — **PASS**
10. Message edit within 5-minute window — **PASS**
11. Admin creates project with deadline and assigns Employee A — **PASS**
12. Assigned Employee A views project & receives `project_assigned` notification — **PASS**
13. Unassigned Employee B blocked from viewing/posting to restricted project (403) — **PASS**
14. Employee A submits deliverable (v1, on-time, moves project to `under_review`) — **PASS**
15. Admin approves submission -> project marked `completed` (100%) — **PASS**
16. Overdue project auto-detection & late submission `is_late: true` flagging — **PASS**
17. Unsafe `.html` file upload rejected (400) & valid `.txt` accepted (201) — **PASS**
18. Uploaded file access: unauthenticated (401), unauthorized employee (403), assigned member (200) — **PASS**
19. Employee privacy settings enforced by backend (`status: 'hidden'`, `last_seen: null`, DM blocked 403) — **PASS**
20. Settings persist across logout (old token rejected 401) and re-login — **PASS**
21. Employee blocked from `/api/settings/admin` (403); Admin allowed (200) — **PASS**
22. Unauthenticated Socket.IO connection rejected — **PASS**
23. Socket.IO `join_room` blocked for unassigned employee, allowed for assigned employee — **PASS**

Syntax verification:
- All **12** backend `.js` files verified with `node --check` — **PASS**.
- All **16** frontend `.js`/`.jsx` files verified with `@babel/parser` (JSX + ESM) — **PASS**.

---

## 6. Remaining Limitations (Environment Constraints)
1. **Live Neon PostgreSQL Execution**: The sandbox VM has outbound internet disabled and no local PostgreSQL server installed, so `001_wizechat_upgrade.sql` could not be executed against your live Neon instance from here. It runs automatically and safely on first backend startup (`initializeDatabase()`), or can be applied manually via `psql`.
2. **Production Frontend Bundle (`vite build`)**: The uploaded `wize_frontend/node_modules` was installed on Windows (`@rollup/rollup-win32-x64-msvc`), and outbound `npm install` is disabled in this Linux sandbox. All 16 JSX files were syntax-verified with `@babel/parser`; run `npm install && npm run build` locally on your machine to regenerate `wize_frontend/dist/`.
3. **Credentials & Uploaded Files Excluded from Archive**: To protect company secrets and employee files, `.env` files, `node_modules/`, and personal uploaded files were excluded from the packaged zip. Copy your existing `.env` files (or use `.env.example`) when deploying.

---

## 7. Local Installation & Verification Instructions

### 1. Backend Setup
```bash
cd wize_backend
cp .env.example .env   # Or keep your existing .env with DATABASE_URL & JWT_SECRET
npm install
npm test               # Runs all 23 automated functional & security tests
npm start              # Safely applies 001_wizechat_upgrade.sql and starts server on PORT (default 5000)
```

### 2. Frontend Setup
```bash
cd wize_frontend
cp .env.example .env   # Set VITE_API_URL=http://localhost:5000
npm install
npm run build          # Generates production bundle served by backend
npm run dev            # Or run Vite dev server on http://localhost:5173
```

### 3. Safe Database Backup Recommendation (Before First Startup)
Before starting the upgraded backend against your production Neon database, take a quick Neon branch snapshot or `pg_dump` backup as best practice. All migrations in `001_wizechat_upgrade.sql` are strictly additive (`IF NOT EXISTS`) and preserve all existing records.
