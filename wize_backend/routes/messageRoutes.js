// backend/routes/messageRoutes.js

const express = require('express');
const router = express.Router();
const { query } = require('../config/db');
const verifyToken = require('../middleware/auth');


// ========================= 1. SEND MESSAGE =========================
router.post('/send', verifyToken, async (req, res) => {
    const { room_id, message_text, file_url, file_name } = req.body;
    const sender_id = req.user.id;

    if (!room_id) return res.status(400).json({ success: false, error: "Room ID is required" });

    try {
        const result = await query(
            `INSERT INTO messages (room_id, sender_id, message_text, file_url, file_name)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *, (SELECT username FROM users WHERE id = $2) as username`,
            [room_id, sender_id, message_text || null, file_url || null, file_name || null]
        );

        const message = result.rows[0];

        const user = await query(
            `SELECT username FROM users WHERE id = $1`,
            [sender_id]
        );

        message.username = user.rows[0].username;

        req.io.to(room_id.toString()).emit('receive_message', message);

        return res.json({ success: true, data: message });

    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 2. FETCH ROOM MESSAGES =========================
router.get('/rooms/:roomId/messages', verifyToken, async (req, res) => {
    const { roomId } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    try {
        if (userRole !== 'admin') {
            const memberCheck = await query(
                `SELECT * FROM room_members WHERE room_id = $1 AND user_id = $2`,
                [roomId, userId]
            );
            const roomCheck = await query(`SELECT name FROM rooms WHERE id = $1`, [roomId]);
            const isGeneral = roomCheck.rows[0]?.name === 'general-chat' || Number(roomId) === 1;

            if (memberCheck.rows.length === 0 && !isGeneral) {
                return res.status(403).json({ success: false, error: "Unauthorized access." });
            }
        }

        const result = await query(
            `SELECT m.*, u.username
             FROM messages m
             JOIN users u ON m.sender_id = u.id
             WHERE m.room_id = $1
             ORDER BY m.created_at ASC`,
            [roomId]
        );
        return res.json({ success: true, messages: result.rows });
    } catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 3. CREATE GROUP ROOM =========================
// ✅ FIX: VALUES mein $3 add kiya — created_by ke liye
router.post('/rooms/create', verifyToken, async (req, res) => {
    const { name, parent_room_id } = req.body;

    try {
        const result = await query(
            `INSERT INTO rooms (name, is_group, parent_room_id, created_by)
             VALUES ($1, true, $2, $3)
             RETURNING *`,
            [name, parent_room_id || null, req.user.id]
        );

        const room = result.rows[0];

        await query(
            `INSERT INTO room_members (room_id, user_id) VALUES ($1, $2)`,
            [room.id, req.user.id]
        );

        req.io.emit('new_room_created', room);

        return res.json({ success: true, data: room });

    } catch (err) {
        console.error(err);
        return res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 4. ADD MEMBER =========================
router.post('/rooms/add-member', verifyToken, async (req, res) => {
    const { room_id, user_id } = req.body;

    try {
        const check = await query(
            `SELECT * FROM room_members WHERE room_id = $1 AND user_id = $2`,
            [room_id, user_id]
        );

        if (check.rows.length > 0) {
            return res.json({ success: false, error: "Already member" });
        }

        await query(
            `INSERT INTO room_members (room_id, user_id) VALUES ($1, $2)`,
            [room_id, user_id]
        );

        return res.json({ success: true });

    } catch (err) {
        console.error(err);
        return res.status(500).json({ success: false });
    }
});


// ========================= 5. GET MY ROOMS =========================
router.get('/rooms/my-rooms', verifyToken, async (req, res) => {
    try {
        let result;
        if (req.user.role === 'admin') {
            result = await query(
                `SELECT * FROM rooms 
                 WHERE is_archived = false OR is_archived IS NULL
                 ORDER BY created_at ASC`
            );
        } else {
            result = await query(
                `SELECT DISTINCT r.*
                 FROM rooms r
                 LEFT JOIN room_members rm ON r.id = rm.room_id
                 WHERE (rm.user_id = $1 OR r.name = 'general-chat' OR r.id = 1)
                   AND (r.is_archived = false OR r.is_archived IS NULL)
                 ORDER BY r.created_at ASC`,
                [req.user.id]
            );
        }
        return res.json({ success: true, rooms: result.rows });
    } catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
});

// ========================= 6. GET USERS =========================
router.get('/users/all', verifyToken, async (req, res) => {
    try {
        const result = await query(
            `SELECT id, username, email, status, reset_requested, last_seen, is_active
             FROM users
             WHERE id != $1
             ORDER BY 
               CASE WHEN is_active = false THEN 1 ELSE 0 END ASC,
               username ASC`,
            [req.user.id]
        );
        return res.json({ success: true, users: result.rows });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 7. ADMIN APPROVES PASSWORD RESET =========================
router.post('/admin/approve-reset', verifyToken, async (req, res) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Access denied' });
    }

    const { userId } = req.body;

    try {
        const userRes = await query(
            'SELECT id, pending_new_password FROM users WHERE id = $1',
            [userId]
        );

        if (userRes.rows.length === 0) {
            return res.status(400).json({ success: false, error: 'User not found.' });
        }

        const pendingPass = userRes.rows[0].pending_new_password;

        if (!pendingPass) {
            return res.status(400).json({ success: false, error: 'No pending reset request.' });
        }

        await query(
            `UPDATE users
             SET password_hash = $1,
                 reset_requested = false,
                 pending_new_password = NULL
             WHERE id = $2`,
            [pendingPass, userId]
        );

        return res.json({ success: true, message: 'Password approved and updated.' });

    } catch (err) {
        console.error('Approve reset error:', err);
        return res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 8. EDIT MESSAGE — 5 min limit =========================
router.put('/edit/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    const { message_text } = req.body;

    try {
        const check = await query(`SELECT * FROM messages WHERE id = $1`, [id]);
        if (check.rows.length === 0)
            return res.status(404).json({ success: false, error: 'Message not found' });

        const msg = check.rows[0];

        if (msg.sender_id !== req.user.id)
            return res.status(403).json({ success: false, error: 'Not authorized' });

        // ⏱️ 5 minute time limit
        const diffMinutes = (Date.now() - new Date(msg.created_at).getTime()) / 1000 / 60;
        if (diffMinutes > 5) {
            return res.status(403).json({
                success: false,
                error: 'Edit window expired. You can only edit within 5 minutes.'
            });
        }

        const result = await query(
            `UPDATE messages
             SET message_text = $1, is_edited = true, updated_at = CURRENT_TIMESTAMP
             WHERE id = $2
             RETURNING *`,
            [message_text, id]
        );

        const updatedMsg = result.rows[0];
        req.io.to(updatedMsg.room_id.toString()).emit('message_edited_live', updatedMsg);
        res.json({ success: true, data: updatedMsg });

    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 9. PRIVATE DM =========================
router.post('/rooms/private', verifyToken, async (req, res) => {
    const { targetUserId } = req.body;
    const currentUserId = req.user.id;

    try {
        if (req.user.role !== 'admin') {
            // Target admin hai? Toh allow karo
            const targetUser = await query(
                `SELECT role FROM users WHERE id = $1`, [targetUserId]
            );
            const targetIsAdmin = targetUser.rows[0]?.role === 'admin';

            if (!targetIsAdmin) {
                // Same group mein hona chahiye
                const commonGroup = await query(
                    `SELECT rm1.room_id FROM room_members rm1
                     JOIN room_members rm2 ON rm1.room_id = rm2.room_id
                     JOIN rooms r ON r.id = rm1.room_id
                     WHERE rm1.user_id = $1
                       AND rm2.user_id = $2
                       AND r.is_group = true
                       AND r.id != 1`,
                    [currentUserId, targetUserId]
                );
                if (commonGroup.rows.length === 0) {
                    return res.status(403).json({
                        success: false,
                        error: 'You can only DM users from your shared groups.'
                    });
                }
            }
        }

        const smallId = Math.min(currentUserId, targetUserId);
        const bigId   = Math.max(currentUserId, targetUserId);
        const dmRoomName = `dm-${smallId}-${bigId}`;

        const roomCheck = await query(
            `SELECT * FROM rooms WHERE name = $1`, [dmRoomName]
        );

        if (roomCheck.rows.length > 0) {
            const existingRoom = roomCheck.rows[0];
            await query(
                `INSERT INTO room_members (room_id, user_id)
                 VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING`,
                [existingRoom.id, currentUserId, targetUserId]
            );
            return res.json({ success: true, data: existingRoom });
        }

        const newRoomResult = await query(
            `INSERT INTO rooms (name, is_group) VALUES ($1, false) RETURNING *`,
            [dmRoomName]
        );
        const newRoom = newRoomResult.rows[0];

        await query(
            `INSERT INTO room_members (room_id, user_id)
             VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING`,
            [newRoom.id, currentUserId, targetUserId]
        );

        req.io.emit('new_room_created', newRoom);
        return res.status(201).json({ success: true, data: newRoom });

    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 10. DELETE MESSAGE — 1 min limit =========================
router.delete('/delete/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    try {
        const result = await query(`SELECT * FROM messages WHERE id = $1`, [id]);
        if (result.rows.length === 0)
            return res.status(404).json({ success: false, error: 'Message not found' });

        const msg = result.rows[0];

        if (msg.sender_id !== req.user.id && req.user.role !== 'admin')
            return res.status(403).json({ success: false, error: 'Not authorized' });

        // ⏱️ 1 minute time limit (admin exempt)
        const diffMinutes = (Date.now() - new Date(msg.created_at).getTime()) / 1000 / 60;
        if (diffMinutes > 1 && req.user.role !== 'admin') {
            return res.status(403).json({
                success: false,
                error: 'Delete window expired. You can only delete within 1 minute.'
            });
        }

        await query(`DELETE FROM messages WHERE id = $1`, [id]);
        req.io.emit('message_deleted', { id: Number(id), room_id: msg.room_id });
        return res.json({ success: true });

    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 11. GET ROOM MEMBERS =========================
router.get('/rooms/:roomId/members', verifyToken, async (req, res) => {
    const { roomId } = req.params;
    try {
        const result = await query(
            `SELECT u.id, u.username, u.status
             FROM users u
             JOIN room_members rm ON u.id = rm.user_id
             WHERE rm.room_id = $1`,
            [roomId]
        );
        return res.json({ success: true, members: result.rows });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 12. DELETE ROOM (Soft Delete) =========================
router.delete('/rooms/delete/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    try {
        const room = await query(`SELECT * FROM rooms WHERE id = $1`, [id]);
        if (room.rows.length === 0)
            return res.status(404).json({ success: false, error: 'Room not found' });

        const r = room.rows[0];

        if (req.user.role !== 'admin' && r.created_by !== req.user.id)
            return res.status(403).json({ success: false, error: 'Only admin or room creator can delete.' });

        if (r.name === 'general-chat' || Number(r.id) === 1)
            return res.status(403).json({ success: false, error: 'General chat cannot be deleted.' });

        // ✅ SOFT DELETE — data safe, sirf archived ho gaya
        await query(
            `UPDATE rooms SET is_archived = true WHERE id = $1`, [id]
        );

        req.io.emit('room_deleted', { id: Number(id) });
        return res.json({ success: true });

    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 13. EDIT ROOM NAME =========================
router.put('/rooms/edit/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    const { name } = req.body;
    try {
        const room = await query(`SELECT * FROM rooms WHERE id = $1`, [id]);
        if (room.rows.length === 0)
            return res.status(404).json({ success: false });

        const r = room.rows[0];
        if (req.user.role !== 'admin' && r.created_by !== req.user.id)
            return res.status(403).json({ success: false, error: 'Only admin or room creator can edit.' });

        const result = await query(
            `UPDATE rooms SET name = $1 WHERE id = $2 RETURNING *`,
            [name.trim().toLowerCase().replace(/\s+/g, '-'), id]
        );
        req.io.emit('room_updated', result.rows[0]);
        return res.json({ success: true, data: result.rows[0] });

    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 14. REMOVE MEMBER FROM ROOM =========================
router.delete('/rooms/:roomId/member/:userId', verifyToken, async (req, res) => {
    const { roomId, userId } = req.params;
    try {
        const room = await query(`SELECT * FROM rooms WHERE id = $1`, [roomId]);
        if (room.rows.length === 0)
            return res.status(404).json({ success: false });

        const r = room.rows[0];
        if (req.user.role !== 'admin' && r.created_by !== req.user.id)
            return res.status(403).json({ success: false, error: 'Only admin or room creator can remove members.' });

        await query(`DELETE FROM room_members WHERE room_id = $1 AND user_id = $2`, [roomId, userId]);
        req.io.emit('member_removed', { roomId: Number(roomId), userId: Number(userId) });
        return res.json({ success: true });

    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 15. SET DEADLINE =========================
router.post('/rooms/:id/deadline', verifyToken, async (req, res) => {
    const { id } = req.params;
    const { deadline } = req.body;

    try {
        const room = await query(`SELECT * FROM rooms WHERE id = $1`, [id]);
        if (room.rows.length === 0)
            return res.status(404).json({ success: false });

        const r = room.rows[0];
        if (req.user.role !== 'admin' && r.created_by !== req.user.id)
            return res.status(403).json({ success: false, error: 'Only admin or room creator can set deadline.' });

        const result = await query(
            `UPDATE rooms SET deadline = $1, deadline_set_by = $2 WHERE id = $3 RETURNING *`,
            [deadline, req.user.id, id]
        );

        req.io.emit('room_updated', result.rows[0]);
        return res.json({ success: true, data: result.rows[0] });

    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ========================= 16. LAN PATH OPENER =========================
router.post('/open-path', verifyToken, (req, res) => {
    const { path } = req.body;
    if (!path) return res.status(400).json({ error: 'Path required' });

    const { exec } = require('child_process');
    const safePath = path.replace(/"/g, '');
    exec(`explorer "${safePath}"`, (err) => {
        if (err) exec(`cmd /c start "" "${safePath}"`, () => {});
    });

    return res.json({ success: true });
});

// ========================= 16. DISABLE USER =========================
router.post('/admin/disable-user', verifyToken, async (req, res) => {
    if (req.user.role !== 'admin')
        return res.status(403).json({ error: 'Access denied' });

    const { userId } = req.body;

    try {
        // Admin ko disable nahi kar sakte
        const userCheck = await query(
            `SELECT role, username FROM users WHERE id = $1`, [userId]
        );
        if (userCheck.rows.length === 0)
            return res.status(404).json({ success: false, error: 'User not found' });

        if (userCheck.rows[0].role === 'admin')
            return res.status(403).json({ success: false, error: 'Cannot disable admin account.' });

        await query(
            `UPDATE users SET is_active = false, status = 'offline' WHERE id = $1`,
            [userId]
        );

        // Force disconnect karo agar online hai
        req.io.emit('force_logout', { userId: Number(userId) });

        return res.json({ success: true, message: `${userCheck.rows[0].username} disabled.` });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});


// ========================= 17. ENABLE USER =========================
router.post('/admin/enable-user', verifyToken, async (req, res) => {
    if (req.user.role !== 'admin')
        return res.status(403).json({ error: 'Access denied' });

    const { userId } = req.body;

    try {
        await query(
            `UPDATE users SET is_active = true WHERE id = $1`, [userId]
        );
        return res.json({ success: true, message: 'User enabled successfully.' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;