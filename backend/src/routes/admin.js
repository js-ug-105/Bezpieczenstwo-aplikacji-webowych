const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate, requireRole, extractUser } = require('../middleware/auth');

// GET /api/admin/audit — admin only
router.get('/audit', authenticate, requireRole('admin'), async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const offset = parseInt(req.query.offset) || 0;

    const result = await db.query(
      `SELECT * FROM audit_log ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    const count = await db.query('SELECT COUNT(*) FROM audit_log');
    res.json({
      logs: result.rows,
      total: parseInt(count.rows[0].count),
      limit,
      offset,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/admin/users — admin only, list synced users
router.get('/users', authenticate, requireRole('admin'), async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM app_users ORDER BY created_at DESC'
    );
    res.json({ users: result.rows, total: result.rowCount });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;