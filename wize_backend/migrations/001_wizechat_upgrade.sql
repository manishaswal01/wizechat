-- WizeChat Backward-Compatible Database Migration (001_wizechat_upgrade.sql)
-- SAFE MIGRATION: Never drops tables, never deletes or overwrites existing records.
-- All statements are idempotent (IF NOT EXISTS).

-- 1. Extend users table for profile, security sessions, and token invalidation
ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name VARCHAR(120);
ALTER TABLE users ADD COLUMN IF NOT EXISTS department VARCHAR(100);
ALTER TABLE users ADD COLUMN IF NOT EXISTS job_title VARCHAR(100);
ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- 2. Extend rooms table for Project Management & Deadline tracking (uses existing rooms system)
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_project BOOLEAN DEFAULT false;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS project_status VARCHAR(30) DEFAULT 'not_started';
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS progress INTEGER DEFAULT 0;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP DEFAULT NULL;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- Mark existing sub-rooms or rooms with deadlines as projects (non-destructive)
UPDATE rooms
SET is_project = true
WHERE (parent_room_id IS NOT NULL OR deadline IS NOT NULL)
  AND (is_project IS NULL OR is_project = false)
  AND is_group = true;

-- 3. Extend password_requests table with timestamps if missing
ALTER TABLE password_requests ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE password_requests ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMP DEFAULT NULL;
ALTER TABLE password_requests ADD COLUMN IF NOT EXISTS resolved_by INTEGER REFERENCES users(id);

-- 4. Project Submissions table
CREATE TABLE IF NOT EXISTS project_submissions (
    id              SERIAL PRIMARY KEY,
    room_id         INTEGER      NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    submitted_by    INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title           VARCHAR(200) NOT NULL,
    notes           TEXT,
    file_url        VARCHAR(255),
    file_name       VARCHAR(255),
    status          VARCHAR(30)  DEFAULT 'pending',
    is_late         BOOLEAN      DEFAULT false,
    version         INTEGER      DEFAULT 1,
    reviewed_by     INTEGER      REFERENCES users(id),
    review_comment  TEXT,
    reviewed_at     TIMESTAMP    DEFAULT NULL,
    submitted_at    TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

-- 5. User Settings table (Account privacy, notifications, appearance, chat)
CREATE TABLE IF NOT EXISTS user_settings (
    user_id                    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    show_online_status         BOOLEAN     DEFAULT true,
    show_last_seen             BOOLEAN     DEFAULT true,
    profile_visibility         VARCHAR(20) DEFAULT 'company',
    allow_direct_messages      VARCHAR(20) DEFAULT 'everyone',
    notify_private_messages    BOOLEAN     DEFAULT true,
    notify_group_messages      BOOLEAN     DEFAULT true,
    notify_project_assignments BOOLEAN     DEFAULT true,
    notify_project_updates     BOOLEAN     DEFAULT true,
    notify_deadline_reminders  BOOLEAN     DEFAULT true,
    notify_submissions         BOOLEAN     DEFAULT true,
    notify_security            BOOLEAN     DEFAULT true,
    notification_sound         BOOLEAN     DEFAULT true,
    theme                      VARCHAR(20) DEFAULT 'dark',
    enter_to_send              BOOLEAN     DEFAULT true,
    compact_mode               BOOLEAN     DEFAULT false,
    show_timestamps            BOOLEAN     DEFAULT true,
    show_grammar_suggestions   BOOLEAN     DEFAULT false,
    updated_at                 TIMESTAMP   DEFAULT CURRENT_TIMESTAMP
);

-- 6. Global Admin Settings table
CREATE TABLE IF NOT EXISTS app_settings (
    key         VARCHAR(100) PRIMARY KEY,
    value       JSONB        NOT NULL,
    updated_by  INTEGER      REFERENCES users(id),
    updated_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

-- 7. Persistent Notifications & Deadline Reminders table
CREATE TABLE IF NOT EXISTS notifications (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type        VARCHAR(50)  NOT NULL,
    title       VARCHAR(200) NOT NULL,
    body        TEXT,
    room_id     INTEGER      REFERENCES rooms(id) ON DELETE CASCADE,
    is_read     BOOLEAN      DEFAULT false,
    created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

-- 8. Active User Sessions table (for Security Settings)
CREATE TABLE IF NOT EXISTS user_sessions (
    id             SERIAL PRIMARY KEY,
    user_id        INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_jti      VARCHAR(64) UNIQUE NOT NULL,
    user_agent     VARCHAR(255),
    ip_address     VARCHAR(64),
    is_active      BOOLEAN     DEFAULT true,
    created_at     TIMESTAMP   DEFAULT CURRENT_TIMESTAMP,
    last_active_at TIMESTAMP   DEFAULT CURRENT_TIMESTAMP
);

-- 9. Performance indexes (idempotent)
CREATE INDEX IF NOT EXISTS idx_messages_room_created ON messages(room_id, created_at);
CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members(user_id);
CREATE INDEX IF NOT EXISTS idx_project_submissions_room ON project_submissions(room_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, is_active);

-- 10. Seed default app_settings safely (never overwrites existing values)
INSERT INTO app_settings (key, value) VALUES
    ('company_name', '"WizeChat Workspace"'::jsonb),
    ('require_admin_approval', 'false'::jsonb),
    ('allow_employee_room_creation', 'true'::jsonb),
    ('allow_employee_project_creation', 'false'::jsonb),
    ('default_deadline_reminder_days', '3'::jsonb),
    ('max_file_size_mb', '25'::jsonb),
    ('session_timeout_hours', '168'::jsonb),
    ('default_notification_preferences', '{"notify_private_messages":true,"notify_group_messages":true,"notify_project_assignments":true,"notify_project_updates":true,"notify_deadline_reminders":true,"notify_submissions":true,"notify_security":true}'::jsonb)
ON CONFLICT (key) DO NOTHING;
