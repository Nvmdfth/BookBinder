const jwt = require('jsonwebtoken');
const { query } = require('../db/db');
const { watchBorrowedSession } = require('../services/audit');

const JWT_SECRET = process.env.JWT_SECRET || 'bookbinder_super_secret_key';

/**
 * Protect routes - Verifies JWT cookie and enforces active session checks
 */
async function authenticateToken(req, res, next) {
  const token = req.cookies.token;

  if (!token) {
    return res.status(401).json({ error: 'Access denied. No session token provided.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    
    // Query database to ensure user exists and verify if session has been revoked (e.g. via password change)
    const userRes = await query(
      'SELECT id, email, role, password_hash, is_disabled FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (userRes.rows.length === 0) {
      res.clearCookie('token');
      return res.status(401).json({ error: 'User no longer exists.' });
    }

    const dbUser = userRes.rows[0];

    // Disabling guard: Check if account is disabled (Req 38)
    if (dbUser.is_disabled) {
      console.log(`🔐 Blocked API access for disabled user ID ${dbUser.id}.`);
      res.clearCookie('token');
      return res.status(403).json({ error: 'Your account has been disabled by a system administrator. Please contact support.' });
    }
    
    // Revocation check: Extract last 10 characters of current password hash
    const currentSig = dbUser.password_hash.slice(-10);
    if (decoded.pwdSig !== currentSig) {
      console.log(`🔐 Session revoked for user ID ${dbUser.id} due to password change.`);
      res.clearCookie('token');
      return res.status(401).json({ error: 'Session expired due to credential changes. Please log in again.' });
    }

    // Set authenticated user context
    req.user = {
      id: dbUser.id,
      email: dbUser.email,
      role: dbUser.role,
    };

    if (decoded.impersonatorId) {
      const impRes = await query(
        'SELECT id, email, role, is_disabled FROM users WHERE id = $1',
        [decoded.impersonatorId]
      );
      const admin = impRes.rows[0];
      // Someone who is no longer an admin does not get to keep the session they borrowed
      if (!admin || admin.role !== 'admin' || admin.is_disabled) {
        res.clearCookie('token');
        return res.status(401).json({ error: 'Your admin access has ended. Please sign in again.' });
      }
      req.user.impersonator = { id: admin.id, email: admin.email, role: admin.role };
      watchBorrowedSession(req, res);
    }

    next();
  } catch (error) {
    console.error('JWT Authentication Error:', error.message);
    res.clearCookie('token');
    return res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

/**
 * Admin Role Guard - Enforces administrator tier capabilities
 */
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden. Administrative privileges required.' });
  }
  next();
}

module.exports = {
  authenticateToken,
  requireAdmin,
  JWT_SECRET,
};
