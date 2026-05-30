// backend/config/db.js
const { Pool } = require('pg');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') }); 

// Configure connection credentials pulling securely from your local .env file
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
});

// Verify connection health on startup
pool.on('connect', () => {
    console.log('PostgreSQL Database connected successfully onto WizeChat instance.');
});

pool.on('error', (err) => {
    console.error('Unexpected database connection loss:', err.message);
});

module.exports = {
    query: (text, params) => pool.query(text, params),
    pool
};