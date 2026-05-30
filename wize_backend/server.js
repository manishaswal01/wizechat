// backend/server.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const { query } = require('./config/db');
const initializeDatabase = require('./config/initDb');
const authRoutes = require('./routes/authRoutes');
const messageRoutes = require('./routes/messageRoutes');
const uploadRoutes = require('./routes/uploadRoutes');

const app = express();
app.use(cors({
    origin: [
        'https://wizechat-3.onrender.com',   // ← frontend URL
        'https://wizechat.onrender.com',      // ← backend URL
        'http://localhost:5173',               // ← local dev
        'http://localhost:5000'
    ],
    methods:     ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    credentials: true
}));

app.use(express.json());

app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

const server = http.createServer(app);

const io = new Server(server, {
    cors: { origin: "*" }
});

// Attaching Io directly into Request Pipeline
app.use((req, res, next) => {
    req.io = io;
    next();
});

// ROUTE MOUNTING MAPPING
app.use('/api/auth', authRoutes);
app.use('/api/messages', messageRoutes); // 👈 Maps right into messageRoutes.js
app.use('/api/upload', uploadRoutes);

// Serve frontend build
app.use(express.static(path.join(__dirname, "../wize_frontend/dist")));

app.get(/.*/, (req, res) => {
    res.sendFile(path.resolve(__dirname, "../wize_frontend/dist/index.html"));
});

io.on('connection', (socket) => {
    const userId = socket.handshake.auth?.userId;

    if (userId) {
    socket.userId = userId;

    (async () => {
        await query(
            `UPDATE users 
             SET status = 'online', 
                 last_seen = CURRENT_TIMESTAMP 
             WHERE id = $1`,
            [userId]
        );
    })();
}

    socket.on('join_room', (room_id) => {
        socket.join(room_id.toString());
    });

    socket.on('force_logout', (data) => {
        io.emit('force_logout', data);
    });

    // Jab browser band ho ya connection toote
    socket.on('set_user_online', async (userId) => {
        socket.userId = userId;
        await query(`UPDATE users SET status = 'online' WHERE id = $1`, [userId]);
    });

    socket.on('disconnect', () => {
    if (!socket.userId) return;

    setTimeout(async () => {
        try {
            const sockets = await io.fetchSockets();

            const stillOnline = sockets.some(s => s.userId === socket.userId);

            if (!stillOnline) {
                await query(
                    `UPDATE users 
                     SET status = 'offline', 
                         last_seen = CURRENT_TIMESTAMP 
                     WHERE id = $1`,
                    [socket.userId]
                );
            }
        } catch (err) {
            console.error("disconnect error:", err);
        }
    }, 3000);
});
    
});

const startServer = async () => {
    await initializeDatabase();
    const PORT = process.env.PORT || 5000;
    server.listen(PORT, '0.0.0.0', () => {
        console.log(`WizeChat Core Engine live on port ${PORT}`);
    });
};

startServer();