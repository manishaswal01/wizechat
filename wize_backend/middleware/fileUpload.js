const multer = require('multer');
const fs = require('fs');
const path = require('path');

const basePath = process.pkg
  ? path.dirname(process.execPath)   // EXE location
  : __dirname;                       // normal dev

const uploadDir = path.join(basePath, 'uploads');

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// 1. Storage Configuration
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        // Prevent file name collisions by prepending a unique timestamp and random number
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        // Clean up filenames to replace spaces with dashes
        const cleanName = file.originalname.replace(/\s+/g, '-');
        cb(null, uniqueSuffix + '-' + cleanName);
    }
});

// 2. Strict Type Whitelisting
const ALLOWED_MIME_TYPES = [
    'image/jpeg', 
    'image/png', 
    'image/gif', 
    'application/pdf', 
    'application/msword', // .doc
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // .docx
    'application/vnd.ms-excel', // .xls
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' // .xlsx
];

const fileFilter = (req, file, cb) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
        cb(null, true); // Accept the file
    } else {
        cb(new Error('Security Error: Invalid file type extension. Upload rejected.'), false);
    }
};

// 3. Initialize Multer instance with constraints
const fileUploader = multer({
    storage: storage,
    fileFilter: fileFilter,
    limits: {
        fileSize: 25 * 1024 * 1024, // Strict max limit: 25 Megabytes per upload
        files: 1 // Only process 1 file attachment per chat bubble submission
    }
});

module.exports = fileUploader;