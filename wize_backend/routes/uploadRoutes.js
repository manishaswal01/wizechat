// backend/routes/uploadRoutes.js
const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const { fileUploader, resolveUploadedFilePath } = require('../middleware/fileUpload');
const { verifyToken, verifyTokenAllowQuery } = require('../middleware/auth');
const { query } = require('../config/db');
const { canUserAccessRoom } = require('../utils/helpers');

/**
 * Wraps multer middleware so upload errors return clean 400 JSON instead of unhandled 500s.
 */
const handleSingleUpload = (req, res, next) => {
    fileUploader.single('chatAttachment')(req, res, (err) => {
        if (err) {
            return res.status(400).json({ success: false, error: err.message || 'File upload rejected.' });
        }
        next();
    });
};

// ======================= UPLOAD FILE TO ROOM =======================
router.post('/file', verifyToken, handleSingleUpload, async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, error: 'No file attached.' });
        }

        const { room_id } = req.body;
        const sender_id = req.user.id;

        if (!room_id) {
            fs.unlink(req.file.path, () => {});
            return res.status(400).json({ success: false, error: 'Room ID is required to bind file attachment.' });
        }

        // Security: verify room membership BEFORE recording the message
        const access = await canUserAccessRoom(room_id, sender_id, req.user.role);
        if (!access.allowed) {
            fs.unlink(req.file.path, () => {});
            return res.status(403).json({ success: false, error: access.reason || 'Unauthorized room access.' });
        }

        const fileUrl = `/uploads/${req.file.filename}`;
        const fileName = req.file.originalname;

        const result = await query(
            `INSERT INTO messages (room_id, sender_id, message_text, file_url, file_name)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [room_id, sender_id, `Shared a file: ${fileName}`, fileUrl, fileName]
        );

        const message = result.rows[0];
        message.username = req.user.username;

        req.io.to(room_id.toString()).emit('receive_message', message);

        return res.status(201).json({
            success: true,
            message: 'File uploaded and shared successfully.',
            data: message
        });
    } catch (err) {
        if (req.file?.path) fs.unlink(req.file.path, () => {});
        console.error('Upload error:', err);
        return res.status(500).json({ success: false, error: 'Failed to upload file.' });
    }
});

// ======================= SECURE FILE ACCESS / DOWNLOAD =======================
// Handles both /api/upload/file/:filename and mounted /uploads/:filename
const serveProtectedFile = async (req, res) => {
    try {
        const filename = req.params.filename;
        const filePath = resolveUploadedFilePath(filename);

        if (!filePath) {
            return res.status(404).json({ success: false, error: 'File not found.' });
        }

        const expectedUrl = `/uploads/${path.basename(filename)}`;

        // 1. Check if it is a user's profile avatar (allowed for authenticated company members)
        const avatarCheck = await query(`SELECT id FROM users WHERE avatar_url = $1 LIMIT 1`, [expectedUrl]);
        let authorized = avatarCheck.rows.length > 0;

        // 2. Check if attached to a chat message
        if (!authorized) {
            const msgRes = await query(`SELECT room_id FROM messages WHERE file_url = $1 LIMIT 1`, [expectedUrl]);
            if (msgRes.rows.length > 0) {
                const access = await canUserAccessRoom(msgRes.rows[0].room_id, req.user.id, req.user.role);
                authorized = access.allowed;
            }
        }

        // 3. Check if attached to a project submission
        if (!authorized) {
            const subRes = await query(`SELECT room_id FROM project_submissions WHERE file_url = $1 LIMIT 1`, [expectedUrl]);
            if (subRes.rows.length > 0) {
                const access = await canUserAccessRoom(subRes.rows[0].room_id, req.user.id, req.user.role);
                authorized = access.allowed;
            }
        }

        // 4. Legacy fallback: allow admins to view unreferenced legacy files
        if (!authorized && req.user.role === 'admin') {
            authorized = true;
        }

        if (!authorized) {
            return res.status(403).json({ success: false, error: 'Unauthorized: You do not have permission to access this file.' });
        }

        const ext = path.extname(filePath).toLowerCase();
        const inlinePreviewExts = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.pdf']);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader(
            'Content-Disposition',
            inlinePreviewExts.has(ext) && req.query.download !== '1'
                ? `inline; filename="${path.basename(filename)}"`
                : `attachment; filename="${path.basename(filename)}"`
        );

        return res.sendFile(path.resolve(filePath));
    } catch (err) {
        console.error('Serve file error:', err);
        return res.status(500).json({ success: false, error: 'Failed to retrieve file.' });
    }
};

router.get('/download/:filename', verifyTokenAllowQuery, serveProtectedFile);

module.exports = router;
module.exports.serveProtectedFile = serveProtectedFile;