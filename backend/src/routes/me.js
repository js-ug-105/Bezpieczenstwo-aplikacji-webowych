const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate, extractUser } = require('../middleware/auth');

// GET /api/me — secured, returns current user profile and syncs to DB
router.get('/', authenticate, async (req, res) => {
  const user = extractUser(req.auth);
  try {
    // Upsert user into local DB
    await db.query(
      `INSERT INTO app_users (keycloak_id, username, email, last_login)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (keycloak_id) DO UPDATE
         SET username = EXCLUDED.username,
             email = EXCLUDED.email,
             last_login = NOW()`,
      [user.id, user.username, user.email || '']
    );
    res.json({ user });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;