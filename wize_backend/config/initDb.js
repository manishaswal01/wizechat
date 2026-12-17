// backend/config/initDb.js
const fs = require('fs');
const path = require('path');
const { query } = require('./db');
const bcrypt = require('bcryptjs');

const initializeDatabase = async () => {
    try {
        console.log('🔄 Initializing WizeChat database (safe, non-destructive)...');

        await query(`
            CREATE TABLE IF NOT EXISTS users (
                id                   SERIAL PRIMARY KEY,
                username             VARCHAR(50)  NOT NULL,
                email                VARCHAR(100) NOT NULL,
                password_hash        VARCHAR(255) NOT NULL,
                role                 VARCHAR(20)  DEFAULT 'employee',
                status               VARCHAR(20)  DEFAULT 'offline',
                created_at           TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
                approved_by_admin    BOOLEAN      DEFAULT true,
                reset_requested      BOOLEAN      DEFAULT false,
                pending_new_password VARCHAR(255) DEFAULT NULL,
                last_seen            TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
                is_active            BOOLEAN      DEFAULT true
            );
        `);

        await query(`
            CREATE TABLE IF NOT EXISTS rooms (
                id              SERIAL PRIMARY KEY,
                name            VARCHAR(100),
                is_group        BOOLEAN   DEFAULT false,
                created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                parent_room_id  INTEGER,
                created_by      INTEGER,
                deadline        DATE,
                deadline_set_by INTEGER,
                is_archived     BOOLEAN   DEFAULT false
            );
        `);

        await query(`
            CREATE TABLE IF NOT EXISTS room_members (
                room_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                PRIMARY KEY (room_id, user_id)
            );
        `);

        await query(`
            CREATE TABLE IF NOT EXISTS messages (
                id               SERIAL PRIMARY KEY,
                room_id          INTEGER,
                sender_id        INTEGER,
                message_text     TEXT,
                file_url         VARCHAR(255),
                file_name        VARCHAR(255),
                created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                is_edited        BOOLEAN   DEFAULT false,
                updated_at       TIMESTAMP,
                reactions        JSONB     DEFAULT '{}',
                created_at_epoch BIGINT
            );
        `);

        await query(`
            CREATE TABLE IF NOT EXISTS password_requests (
                id      SERIAL PRIMARY KEY,
                user_id INTEGER,
                status  VARCHAR(20) DEFAULT 'pending'
            );
        `);

        // Unique constraints (idempotent)
        await query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unique_email') THEN
                    ALTER TABLE users ADD CONSTRAINT unique_email UNIQUE (email);
                END IF;
            END $$;
        `);

        await query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unique_username') THEN
                    ALTER TABLE users ADD CONSTRAINT unique_username UNIQUE (username);
                END IF;
            END $$;
        `);

        await query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unique_room_user') THEN
                    ALTER TABLE room_members ADD CONSTRAINT unique_room_user UNIQUE (room_id, user_id);
                END IF;
            END $$;
        `);

        // Foreign keys (idempotent)
        const foreignKeys = [
            {
                name: 'messages_room_id_fkey',
                sql: `ALTER TABLE messages ADD CONSTRAINT messages_room_id_fkey FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE`
            },
            {
                name: 'messages_sender_id_fkey',
                sql: `ALTER TABLE messages ADD CONSTRAINT messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE`
            },
            {
                name: 'room_members_room_id_fkey',
                sql: `ALTER TABLE room_members ADD CONSTRAINT room_members_room_id_fkey FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE`
            },
            {
                name: 'room_members_user_id_fkey',
                sql: `ALTER TABLE room_members ADD CONSTRAINT room_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
            },
            {
                name: 'rooms_parent_room_id_fkey',
                sql: `ALTER TABLE rooms ADD CONSTRAINT rooms_parent_room_id_fkey FOREIGN KEY (parent_room_id) REFERENCES rooms(id) ON DELETE CASCADE`
            },
            {
                name: 'rooms_created_by_fkey',
                sql: `ALTER TABLE rooms ADD CONSTRAINT rooms_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id)`
            },
            {
                name: 'rooms_deadline_set_by_fkey',
                sql: `ALTER TABLE rooms ADD CONSTRAINT rooms_deadline_set_by_fkey FOREIGN KEY (deadline_set_by) REFERENCES users(id)`
            },
        ];

        for (const fk of foreignKeys) {
            await query(`
                DO $$ BEGIN
                    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${fk.name}') THEN
                        ${fk.sql};
                    END IF;
                END $$;
            `);
        }

        // Run backward-compatible upgrade migration safely
        const migrationPath = path.join(__dirname, '../migrations/001_wizechat_upgrade.sql');
        if (fs.existsSync(migrationPath)) {
            const migrationSql = fs.readFileSync(migrationPath, 'utf8');
            await query(migrationSql);
            console.log('✅ Safe upgrade migration verified.');
        }

        // Seed initial admin ONLY if no admin exists (uses env vars if provided)
        const adminCheck = await query(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`);
        let adminId;

        if (adminCheck.rows.length === 0) {
            const defaultAdminUser = process.env.DEFAULT_ADMIN_USERNAME || 'admin';
            const defaultAdminEmail = process.env.DEFAULT_ADMIN_EMAIL || 'admin@thewizecompany.com';
            const defaultAdminPass = process.env.DEFAULT_ADMIN_PASSWORD || 'Admin@1234';
            const salt = await bcrypt.genSalt(10);
            const hashedPass = await bcrypt.hash(defaultAdminPass, salt);

            const newAdmin = await query(`
                INSERT INTO users
                    (username, email, password_hash, role, status, approved_by_admin, is_active, token_version)
                VALUES
                    ($1, $2, $3, 'admin', 'offline', true, true, 1)
                RETURNING id
            `, [defaultAdminUser, defaultAdminEmail, hashedPass]);

            adminId = newAdmin.rows[0].id;
            console.log(`✅ Initial admin account created (${defaultAdminEmail}).`);
        } else {
            adminId = adminCheck.rows[0].id;
            console.log('ℹ️  Admin already exists — preserved.');
        }

        // Ensure general-chat room exists
        const roomCheck = await query(`SELECT id FROM rooms WHERE name = 'general-chat' LIMIT 1`);
        let generalRoomId;

        if (roomCheck.rows.length === 0) {
            const newRoom = await query(`
                INSERT INTO rooms (name, is_group, is_archived, created_by, is_project)
                VALUES ('general-chat', true, false, $1, false)
                RETURNING id
            `, [adminId]);
            generalRoomId = newRoom.rows[0].id;
            console.log(`✅ general-chat room created (id: ${generalRoomId}).`);
        } else {
            generalRoomId = roomCheck.rows[0].id;
        }

        await query(`
            INSERT INTO room_members (room_id, user_id)
            VALUES ($1, $2)
            ON CONFLICT DO NOTHING
        `, [generalRoomId, adminId]);

        console.log('✅ WizeChat database initialization complete.');
    } catch (error) {
        console.error('❌ Database initialization failed:', error.message);
        console.error(error);
        process.exit(1);
    }
};

module.exports = initializeDatabase;