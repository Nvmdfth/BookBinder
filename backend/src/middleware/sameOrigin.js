/**
 * Accept requests only from BookBinder's own pages.
 *
 * The session cookie is SameSite=strict, which stops other sites but not other
 * apps on a sibling subdomain. Sec-Fetch-Site is set by the browser, cannot be
 * forged by a page, and survives reverse proxies that rewrite Host. Requests
 * without it (curl, n8n, plain-http pages) are not browsers acting for another
 * site and pass through.
 *
 * CORS_ORIGIN, a comma-separated list, names any other origin to allow.
 */
const allowedOrigins = () =>
  (process.env.CORS_ORIGIN || '').split(',').map((o) => o.trim()).filter(Boolean);

function sameOriginOnly(req, res, next) {
  const from = req.get('Sec-Fetch-Site');
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !['cross-site', 'same-site'].includes(from)) return next();
  if (allowedOrigins().includes(req.get('Origin'))) return next();
  return res.status(403).json({ error: 'This request came from another website and was blocked.' });
}

module.exports = { sameOriginOnly, allowedOrigins };
