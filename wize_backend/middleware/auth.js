// backend/middleware/auth.js
const jwt = require('jsonwebtoken');

const verifyToken = (req, res, next) => {
    // Read the authorization header token from the client's request
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Splits "Bearer <TOKEN>"

    if (!token) {
        return res.status(401).json({ success: false, error: 'Access Denied: No authentication token provided.' });
    }

    try {
        // Validate the signature using the unique key stored in your local .env file
        const verifiedUser = jwt.verify(token, process.env.JWT_SECRET);
        req.user = verifiedUser; // Attach employee ID and role metadata to the request
        next(); // Pass control forward to the destination route
    } catch (err) {
        return res.status(403).json({ success: false, error: 'Session Expired or Invalid Token.' });
    }
};

module.exports = verifyToken;