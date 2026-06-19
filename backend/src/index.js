const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const app = express();
const PORT = process.env.PORT || 3001;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';

// Security middleware
app.use(helmet());
app.use(cors({
  origin: [FRONTEND_URL, 'http://localhost:3000'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});
app.use(limiter);

// ─── PUBLIC ENDPOINTS ────────────────────────────────────────────────────────

// Health check — no auth required
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    service: 'oauth-backend',
    version: '1.0.0',
  });
});

// OIDC config info for frontend (public, no secrets)
app.get('/api/config', (req, res) => {
  const KEYCLOAK_URL = process.env.KEYCLOAK_URL || 'http://localhost:8080';
  const KEYCLOAK_PUBLIC_URL = process.env.KEYCLOAK_PUBLIC_URL || 'http://localhost:8080';
  const REALM = process.env.KEYCLOAK_REALM || 'myrealm';
  res.json({
    authorizationEndpoint: `${KEYCLOAK_PUBLIC_URL}/realms/${REALM}/protocol/openid-connect/auth`,
    tokenEndpoint: `${KEYCLOAK_PUBLIC_URL}/realms/${REALM}/protocol/openid-connect/token`,
    userinfoEndpoint: `${KEYCLOAK_PUBLIC_URL}/realms/${REALM}/protocol/openid-connect/userinfo`,
    endSessionEndpoint: `${KEYCLOAK_PUBLIC_URL}/realms/${REALM}/protocol/openid-connect/logout`,
    clientId: 'frontend-pkce',
    realm: REALM,
  });
});

// ─── SECURED ENDPOINTS ───────────────────────────────────────────────────────

app.use('/api/me', require('./routes/me'));
app.use('/api/products', require('./routes/products'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/admin', require('./routes/admin'));

// JWT error handler
app.use((err, req, res, next) => {
  if (err.name === 'UnauthorizedError') {
    return res.status(401).json({
      error: 'Invalid or missing token',
      details: err.message,
    });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found` });
});

app.listen(PORT, () => {
  console.log(`✅ Backend running on http://localhost:${PORT}`);
  console.log(`   Keycloak: ${process.env.KEYCLOAK_URL}/realms/${process.env.KEYCLOAK_REALM}`);
});