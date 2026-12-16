/* Sign-in helpers: password hashing (scrypt, built into Node) and a signed session cookie. */
'use strict';
const crypto = require('crypto');

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
function hashPassword(pw) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(String(pw), salt, 32, SCRYPT, (err, key) => (err ? reject(err) : resolve({ salt: salt.toString('base64'), hash: key.toString('base64') })));
  });
}
function checkPassword(pw, rec) {
  return new Promise((resolve) => {
    if (!rec || !rec.salt || !rec.hash) return resolve(false);
    crypto.scrypt(String(pw), Buffer.from(rec.salt, 'base64'), 32, SCRYPT, (err, key) => {
      if (err) return resolve(false);
      const want = Buffer.from(rec.hash, 'base64');
      resolve(want.length === key.length && crypto.timingSafeEqual(want, key));
    });
  });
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
module.exports = { hashPassword, checkPassword, signSession, readSession };
