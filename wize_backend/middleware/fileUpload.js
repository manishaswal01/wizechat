// backend/middleware/fileUpload.js
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const basePath = process.pkg
    ? path.dirname(process.execPath)
    : path.join(__dirname, '..'); // FIX: Save to wize_backend/uploads (not middleware/uploads!)

const uploadDir = path.join(basePath, 'uploads');
const legacyUploadDir = path.join(__dirname, 'uploads');

if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const ALLOWED_MIME_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain',
    'text/csv',
    'application/zip',
    'application/x-zip-compressed'
]);

const ALLOWED_EXTENSIONS = new Set([
    '.jpg', '.jpeg', '.png', '.gif', '.webp',
    '.pdf', '.doc', '.docx', '.xls', '.xlsx',
    '.ppt', '.pptx', '.txt', '.csv', '.zip'
]);

const IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

const sanitizeFilename = (originalname) => {
    const base = path.basename(originalname || 'file');
    const ext = path.extname(base).toLowerCase();
    const stem = path.basename(base, ext)
        .replace(/[^a-zA-Z0-9._-]/g, '-')
        .replace(/-+/g, '-')
        .slice(0, 80) || 'attachment';
    return `${stem}${ext}`;
};

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const cleanName = sanitizeFilename(file.originalname);
        cb(null, `${uniqueSuffix}-${cleanName}`);
    }
});

const fileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ALLOWED_MIME_TYPES.has(file.mimetype) && ALLOWED_EXTENSIONS.has(ext)) {
        return cb(null, true);
    }
    return cb(new Error('Security Error: Unsupported or unsafe file type. Upload rejected.'), false);
};

const imageFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (IMAGE_MIME_TYPES.has(file.mimetype) && IMAGE_EXTENSIONS.has(ext)) {
        return cb(null, true);
    }
    return cb(new Error('Only image files (JPG, PNG, GIF, WEBP) are allowed.'), false);
};

const fileUploader = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 25 * 1024 * 1024, // 25 MB max
        files: 1
    }
});

const avatarUploader = multer({
    storage,
    fileFilter: imageFilter,
    limits: {
        fileSize: 5 * 1024 * 1024, // 5 MB max for profile pictures
        files: 1
    }
});

/**
 * Resolves a stored filename safely across both primary uploads/ and legacy middleware/uploads/.
 */
const resolveUploadedFilePath = (filename) => {
    const safeName = path.basename(filename || '');
    if (!safeName || safeName !== filename || safeName.includes('..')) {
        return null;
    }
    const primaryPath = path.join(uploadDir, safeName);
    if (fs.existsSync(primaryPath)) return primaryPath;

    const legacyPath = path.join(legacyUploadDir, safeName);
    if (fs.existsSync(legacyPath)) return legacyPath;

    return null;
};

module.exports = fileUploader;
module.exports.fileUploader = fileUploader;
module.exports.avatarUploader = avatarUploader;
module.exports.uploadDir = uploadDir;
module.exports.legacyUploadDir = legacyUploadDir;
module.exports.resolveUploadedFilePath = resolveUploadedFilePath;