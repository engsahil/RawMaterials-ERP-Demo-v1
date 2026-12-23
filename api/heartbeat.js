/**
 * Online-authorization heartbeat. Plain Node (req, res) handler so it runs unchanged as a Vercel
 * Function (api/heartbeat), inside scripts/static.mjs, and in the Vite dev/preview server.
 *
 * It holds no secrets and touches no data. It proves that the server is reachable and still
 * authorizes access by echoing the caller's one-time nonce, which makes a cached, replayed or
 * proxied answer unusable. Environment (all optional):
 *   SERVIXA_ACCESS_DISABLED=true     answer 403 → every open tab locks (takes effect on next deploy)
 *   HEARTBEAT_ALLOWED_ORIGINS=a,b    CORS allow-list, needed only when this endpoint runs as a separate
 *                                    "control-plane" project on another origin
 */
const NONCE = /^[A-Za-z0-9_-]{8,64}$/;
const NO_STORE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
  Pragma: 'no-cache',
  Expires: '0',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Origin',
};
export default function heartbeat(req, res) {
  const send = (status, body, extra = {}) => {
    res.writeHead(status, { ...NO_STORE, ...extra });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body));
  };
  const origin = req.headers?.origin,
    allowed = (process.env.HEARTBEAT_ALLOWED_ORIGINS || '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);
  const cors = origin && allowed.includes(origin) ? { 'Access-Control-Allow-Origin': origin } : {};
  if (!['GET', 'HEAD'].includes(req.method))
    return send(405, { ok: false }, { ...cors, Allow: 'GET, HEAD' });
  if (/^(1|true|yes)$/i.test(process.env.SERVIXA_ACCESS_DISABLED || ''))
    return send(403, { ok: false, reason: 'disabled' }, cors);
  const n = new URL(req.url || '/', 'http://heartbeat.local').searchParams.get('n') || '';
  if (!NONCE.test(n)) return send(400, { ok: false, reason: 'nonce' }, cors);
  send(200, { ok: true, n, t: Date.now() }, cors);
}
