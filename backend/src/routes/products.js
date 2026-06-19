const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate, requireRole, extractUser } = require('../middleware/auth');

// GET /api/products — secured, all authenticated users
router.get('/', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM products ORDER BY created_at DESC'
    );
    res.json({ products: result.rows, total: result.rowCount });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/products/:id — secured, all authenticated users
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM products WHERE id = $1',
      [req.params.id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/products — secured, admin or moderator only
router.post('/', authenticate, requireRole('admin', 'moderator'), async (req, res) => {
  const { name, description, price, stock } = req.body;
  const user = extractUser(req.auth);

  if (!name || price == null) {
    return res.status(400).json({ error: 'name and price are required' });
  }

  try {
    const result = await db.query(
      `INSERT INTO products (name, description, price, stock, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [name, description || '', parseFloat(price), parseInt(stock) || 0, user.username]
    );

    // Audit log
    await db.query(
      `INSERT INTO audit_log (user_keycloak_id, action, resource, details)
       VALUES ($1, $2, $3, $4)`,
      [user.id, 'CREATE_PRODUCT', 'products', JSON.stringify({ productId: result.rows[0].id, name })]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// DELETE /api/products/:id — admin only
router.delete('/:id', authenticate, requireRole('admin'), async (req, res) => {
  const user = extractUser(req.auth);
  try {
    const result = await db.query(
      'DELETE FROM products WHERE id = $1 RETURNING *',
      [req.params.id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }

    await db.query(
      `INSERT INTO audit_log (user_keycloak_id, action, resource, details)
       VALUES ($1, $2, $3, $4)`,
      [user.id, 'DELETE_PRODUCT', 'products', JSON.stringify({ productId: req.params.id })]
    );

    res.json({ message: 'Product deleted', product: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;