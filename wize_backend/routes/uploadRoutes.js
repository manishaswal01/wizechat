// backend/routes/uploadRoutes.js
const express = require('express');
const router = express.Router();
const fileUploader = require('../middleware/fileUpload'); // Tumhara banaya hua multer config
const verifyToken = require('../middleware/auth');
const { query } = require('../config/db');

// Route: File Upload aur DB me metadata save karna
router.post('/file', verifyToken, fileUploader.single('chatAttachment'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, error: 'No file attached' });
        }

        const { room_id } = req.body;
        const sender_id = req.user.id;

        if (!room_id) {
            return res.status(400).json({ success: false, error: 'Room ID is required to bind file attachment.' });
        }

        // Local LAN path URL create karo
        const fileUrl = `/uploads/${req.file.filename}`;
        const fileName = req.file.originalname;

        // DB me file metadata record save karo
        const result = await query(
            `INSERT INTO messages (room_id, sender_id, message_text, file_url, file_name)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [room_id, sender_id, `Shared a file: ${fileName}`, fileUrl, fileName]
        );

        // 🔥 WebSockets ke jariye room me live broadcast karo
        req.io.to(room_id.toString()).emit('receive_message', result.rows[0]);

        return res.status(201).json({
            success: true,
            message: 'File uploaded and shared successfully 📄',
            data: result.rows[0]
        });
    } catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;