/* Google sign-in: checks the ID token that the "Sign in with Google" button returns,
   using Google's public keys (no extra packages), and signs our own session cookie. */
'use strict';
const crypto = require('crypto');

let certs = null, certsUntil = 0;
async function googleKeys() {
  if (certs && Date.now() < certsUntil) return certs;
  const r = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!r.ok) throw new Error('could not load Google keys');
  const j = await r.json();
  const m = /max-age=(\d+)/.exec(r.headers.get('cache-control') || '');
  certs = {}; for (const k of j.keys) certs[k.kid] = crypto.createPublicKey({ key: k, format: 'jwk' });
  certsUntil = Date.now() + (m ? Number(m[1]) * 1000 : 3600e3);
  return certs;
}
const b64u = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

async function verifyGoogleIdToken(token, clientId) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('bad token');
  const header = JSON.parse(b64u(parts[0]).toString('utf8'));
  const payload = JSON.parse(b64u(parts[1]).toString('utf8'));
  if (header.alg !== 'RS256') throw new Error('bad alg');
  let keys = await googleKeys();
  if (!keys[header.kid]) { certsUntil = 0; keys = await googleKeys(); }
  const key = keys[header.kid]; if (!key) throw new Error('unknown key');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, b64u(parts[2]));
  if (!ok) throw new Error('bad signature');
  if (payload.aud !== clientId) throw new Error('wrong audience');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss)) throw new Error('wrong issuer');
  if (payload.exp * 1000 < Date.now() - 60e3) throw new Error('expired');
  if (payload.email && payload.email_verified === false) throw new Error('email not verified');
  return { sub: payload.sub, email: payload.email || '', name: payload.name || payload.given_name || 'Student', picture: payload.picture || '' };
}

// session cookie: base64url(json).hmac
function signSession(obj, secret) {
  const body = Buffer.from(JSON.stringify(obj)).toString('base64url');
  const mac = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return body + '.' + mac;
}
function readSession(cookie, secret) {
  if (!cookie) return null;
  const [body, mac] = cookie.split('.');
  if (!body || !mac) return null;
  const want = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (want.length !== mac.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(mac))) return null;
  try { const o = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); if (o.exp && o.exp < Date.now()) return null; return o; } catch (e) { return null; }
}
module.exports = { verifyGoogleIdToken, signSession, readSession };
