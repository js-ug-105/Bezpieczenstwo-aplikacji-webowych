const { expressjwt: expressJwt } = require('express-jwt');
const jwksRsa = require('jwks-rsa');

const KEYCLOAK_URL = process.env.KEYCLOAK_URL || 'http://localhost:8080';
const REALM = process.env.KEYCLOAK_REALM || 'myrealm';
const ISSUER = process.env.KEYCLOAK_ISSUER || `${KEYCLOAK_URL}/realms/${REALM}`;
const JWKS_URI = `${KEYCLOAK_URL}/realms/${REALM}/protocol/openid-connect/certs`;

// JWT verification middleware
const authenticate = expressJwt({
  secret: jwksRsa.expressJwtSecret({
    cache: true,
    rateLimit: true,
    jwksRequestsPerMinute: 10,
    jwksUri: JWKS_URI,
  }),
  issuer: ISSUER,
  algorithms: ['RS256'],
});

// Role-based access control middleware
const requireRole = (...roles) => {
  return (req, res, next) => {
    const token = req.auth;
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized: no token' });
    }

    // Keycloak stores realm roles in realm_access.roles
    const userRoles = token.realm_access?.roles || [];
    const hasRole = roles.some(role => userRoles.includes(role));

    if (!hasRole) {
      return res.status(403).json({
        error: 'Forbidden: insufficient permissions',
        required: roles,
        current: userRoles.filter(r => !r.startsWith('default-roles') && r !== 'offline_access' && r !== 'uma_authorization'),
      });
    }
    next();
  };
};

// Extract user info from token
const extractUser = (token) => ({
  id: token.sub,
  username: token.preferred_username,
  email: token.email,
  firstName: token.given_name,
  lastName: token.family_name,
  roles: (token.realm_access?.roles || []).filter(
    r => !r.startsWith('default-roles') && r !== 'offline_access' && r !== 'uma_authorization'
  ),
});

module.exports = { authenticate, requireRole, extractUser };