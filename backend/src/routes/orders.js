const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticate, requireRole, extractUser } = require('../middleware/auth');

// GET /api/orders — secured, users see their own orders; admins see all
router.get('/', authenticate, async (req, res) => {
  const user = extractUser(req.auth);
  const isAdmin = user.roles.includes('admin');

  try {
    let result;
    if (isAdmin) {
      result = await db.query(
        `SELECT o.*, 
          json_agg(json_build_object(
            'product_id', oi.product_id,
            'quantity', oi.quantity,
            'price', oi.price,
            'product_name', p.name
          )) AS items
         FROM orders o
         LEFT JOIN order_items oi ON oi.order_id = o.id
         LEFT JOIN products p ON p.id = oi.product_id
         GROUP BY o.id
         ORDER BY o.created_at DESC`
      );
    } else {
      result = await db.query(
        `SELECT o.*,
          json_agg(json_build_object(
            'product_id', oi.product_id,
            'quantity', oi.quantity,
            'price', oi.price,
            'product_name', p.name
          )) AS items
         FROM orders o
         LEFT JOIN order_items oi ON oi.order_id = o.id
         LEFT JOIN products p ON p.id = oi.product_id
         WHERE o.user_keycloak_id = $1
         GROUP BY o.id
         ORDER BY o.created_at DESC`,
        [user.id]
      );
    }
    res.json({ orders: result.rows, total: result.rowCount, isAdmin });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/orders — secured, any authenticated user
router.post('/', authenticate, async (req, res) => {
  const user = extractUser(req.auth);
  const { items } = req.body; // [{ product_id, quantity }]

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'items array is required' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    let total = 0;
    const resolvedItems = [];

    for (const item of items) {
      const prodResult = await client.query(
        'SELECT * FROM products WHERE id = $1 FOR UPDATE',
        [item.product_id]
      );
      if (prodResult.rowCount === 0) {
        throw new Error(`Product ${item.product_id} not found`);
      }
      const product = prodResult.rows[0];
      if (product.stock < item.quantity) {
        throw new Error(`Insufficient stock for ${product.name}`);
      }
      await client.query(
        'UPDATE products SET stock = stock - $1 WHERE id = $2',
        [item.quantity, item.product_id]
      );
      const lineTotal = product.price * item.quantity;
      total += lineTotal;
      resolvedItems.push({ product_id: item.product_id, quantity: item.quantity, price: product.price });
    }

    const orderResult = await client.query(
      `INSERT INTO orders (user_keycloak_id, total_amount, status) VALUES ($1, $2, 'confirmed') RETURNING *`,
      [user.id, total]
    );
    const order = orderResult.rows[0];

    for (const item of resolvedItems) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, quantity, price) VALUES ($1, $2, $3, $4)`,
        [order.id, item.product_id, item.quantity, item.price]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ order, items: resolvedItems, total });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

module.exports = router;