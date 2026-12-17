// backend/server.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const { query } = require('./config/db');
const initializeDatabase = require('./config/initDb');
const { securityHeaders } = require('./middleware/security');
const { verifyTokenAllowQuery } = require('./middleware/auth');
const { canUserAccessRoom, checkAndSendDeadlineReminders } = require('./utils/helpers');

const authRoutes = require('./routes/authRoutes');
const messageRoutes = require('./routes/messageRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const projectRoutes = require('./routes/projectRoutes');
const settingsRoutes = require('./routes/settingsRoutes');

const app = express();

// Build allowed CORS origins list (supports local dev, Render deployment, and optional LAN IP)
const allowedOrigins = [
    'https://wizechat-3.onrender.com',
    'https://wizechat.onrender.com',
    'http://localhost:5173',
    'http://localhost:5000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5000'
];
if (process.env.FRONTEND_URL) allowedOrigins.push(process.env.FRONTEND_URL);
if (process.env.LAN_SERVER_IP) {
    allowedOrigins.push(`http://${process.env.LAN_SERVER_IP}:5173`);
    allowedOrigins.push(`http://${process.env.LAN_SERVER_IP}:5000`);
}

const corsOptions = {
    origin: (origin, callback) => {
        // Allow same-origin / server-to-server requests with no Origin header, or whitelisted origins
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }
        return callback(new Error('CORS policy: Origin not allowed.'));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    credentials: true
};

app.use(securityHeaders);
app.use(cors(corsOptions));
app.use(express.json({ limit: '2mb' }));

const server = http.createServer(app);

const io = new Server(server, {
    cors: corsOptions
});

// Attach io to request pipeline
app.use((req, res, next) => {
    req.io = io;
    next();
});

// PROTECTED FILE ACCESS: Replaces insecure public express.static('/uploads')
app.get('/uploads/:filename', verifyTokenAllowQuery, uploadRoutes.serveProtectedFile);

// API ROUTES
app.use('/api/auth', authRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/settings', settingsRoutes);

// Health endpoint
app.get('/api/health', (req, res) => {
    res.json({ success: true, status: 'ok', timestamp: new Date().toISOString() });
});

// Serve frontend production build
const frontendDist = path.join(__dirname, '../wize_frontend/dist');
app.use(express.static(frontendDist));

app.get(/.*/, (req, res) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ success: false, error: 'API endpoint not found.' });
    }
    return res.sendFile(path.resolve(frontendDist, 'index.html'));
});

// Global error handler (never leaks raw stack traces)
app.use((err, req, res, next) => {
    if (err && err.message && err.message.startsWith('CORS policy')) {
        return res.status(403).json({ success: false, error: err.message });
    }
    console.error('Unhandled server error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Internal server error.' });
});

// ========================= SOCKET.IO AUTHENTICATION & AUTHORIZATION =========================
io.use(async (socket, next) => {
    try {
        const token = socket.handshake.auth?.token;
        if (!token) {
            return next(new Error('Authentication required.'));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const userRes = await query(
            `SELECT id, username, role, is_active, approved_by_admin, token_version
             FROM users WHERE id = $1`,
            [decoded.id]
        );

        if (userRes.rows.length === 0) {
            return next(new Error('Invalid user.'));
        }
        const dbUser = userRes.rows[0];
        if (dbUser.is_active === false || dbUser.approved_by_admin === false) {
            return next(new Error('Account disabled or pending approval.'));
        }
        if ((decoded.token_version || 1) !== (dbUser.token_version || 1)) {
            return next(new Error('Session invalidated.'));
        }

        socket.userId = dbUser.id;
        socket.username = dbUser.username;
        socket.userRole = dbUser.role;
        return next();
    } catch (err) {
        return next(new Error('Invalid or expired authentication token.'));
    }
});

io.on('connection', async (socket) => {
    const userId = socket.userId;

    // Personal room for targeted notifications, DM announcements, and admin force-logout
    socket.join(`user:${userId}`);

    try {
        await query(
            `UPDATE users SET status = 'online', last_seen = CURRENT_TIMESTAMP WHERE id = $1`,
            [userId]
        );
    } catch (err) {
        console.error('Socket connect DB error:', err.message);
    }

    // Verified room join (prevents eavesdropping on unauthorized DMs or projects)
    socket.on('join_room', async (room_id, ack) => {
        try {
            const access = await canUserAccessRoom(room_id, socket.userId, socket.userRole);
            if (!access.allowed) {
                if (typeof ack === 'function') ack({ success: false, error: access.reason });
                return;
            }
            socket.join(room_id.toString());
            if (typeof ack === 'function') ack({ success: true });
        } catch (err) {
            if (typeof ack === 'function') ack({ success: false, error: 'Failed to join room.' });
        }
    });

    socket.on('leave_room', (room_id) => {
        if (room_id !== undefined && room_id !== null) {
            socket.leave(room_id.toString());
        }
    });

    socket.on('disconnect', () => {
        if (!socket.userId) return;

        setTimeout(async () => {
            try {
                const sockets = await io.fetchSockets();
                const stillOnline = sockets.some(s => s.userId === socket.userId);
                if (!stillOnline) {
                    await query(
                        `UPDATE users SET status = 'offline', last_seen = CURRENT_TIMESTAMP WHERE id = $1`,
                        [socket.userId]
                    );
                }
            } catch (err) {
                console.error('Socket disconnect error:', err.message);
            }
        }, 3000);
    });
});

let reminderInterval = null;

const startServer = async () => {
    await initializeDatabase();
    // Run initial deadline reminder scan and schedule every 15 minutes
    checkAndSendDeadlineReminders(io).catch(() => {});
    reminderInterval = setInterval(() => {
        checkAndSendDeadlineReminders(io).catch(() => {});
    }, 15 * 60 * 1000);
    if (reminderInterval.unref) reminderInterval.unref();

    const PORT = process.env.PORT || 5000;
    server.listen(PORT, '0.0.0.0', () => {
        console.log(`WizeChat Core Engine live on port ${PORT}`);
    });
};

if (require.main === module) {
    startServer();
}

module.exports = { app, server, io, startServer };