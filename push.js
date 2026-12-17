/* Web push for SAT math mock, with no extra packages.
   It signs each message with the app's own VAPID key (RFC 8292) and encrypts it for the student's browser (RFC 8291, aes128gcm).
   The key pair is made once and kept in the store, so nothing has to be set on Render. */
'use strict';
const crypto = require('crypto');

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');

// only the real push services are ever contacted (a subscription comes from the browser, so its address is checked)
const PUSH_HOSTS = [/(^|\.)fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.microsoft\.com$/];
function okEndpoint(endpoint, allowAny) {
  let u; try { u = new URL(String(endpoint)); } catch (e) { return false; }
  if (allowAny) return /^https?:$/.test(u.protocol);
  return u.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(u.hostname));
}
function cleanSub(s, allowAny) {
  if (!s || typeof s !== 'object' || !s.keys) return null;
  const endpoint = String(s.endpoint || '').slice(0, 1000);
  if (!okEndpoint(endpoint, allowAny)) return null;
  const p256dh = String(s.keys.p256dh || ''), auth = String(s.keys.auth || '');
  if (unb64u(p256dh).length !== 65 || unb64u(auth).length !== 16) return null;
  return { endpoint, keys: { p256dh, auth }, at: Date.now() };
}

function hmac(key, data) { return crypto.createHmac('sha256', key).update(data).digest(); }
// RFC 8291 message encryption, one record
function encrypt(sub, payload, fixed) { // `fixed` (sender key + salt) is only for checking against the RFC's worked example
  const uaPublic = unb64u(sub.keys.p256dh), authSecret = unb64u(sub.keys.auth);
  const ecdh = crypto.createECDH('prime256v1'); let asPublic;
  if (fixed) { ecdh.setPrivateKey(unb64u(fixed.priv)); asPublic = ecdh.getPublicKey(); } else asPublic = ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPublic);
  const prkKey = hmac(authSecret, shared);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]));
  const salt = fixed ? unb64u(fixed.salt) : crypto.randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head, 0); head.writeUInt32BE(4096, 16); head[20] = 65;
  return Buffer.concat([head, asPublic, body]);
}

function makePush({ store, env }) {
  const allowAny = env.PUSH_ALLOW_ANY_ENDPOINT === '1'; // for tests only
  let keys = null; // { pub (65 bytes, base64url), d (32 bytes, base64url) }
  const subject = () => String(env.VAPID_SUBJECT || env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || 'mailto:noreply@example.com').replace(/\/+$/, '');
  async function init() {
    if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) { keys = { pub: env.VAPID_PUBLIC_KEY.trim(), d: env.VAPID_PRIVATE_KEY.trim() }; return; }
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const j = publicKey.export({ format: 'jwk' }), pj = privateKey.export({ format: 'jwk' });
    await store.add('config:vapid', { pub: b64u(Buffer.concat([Buffer.from([4]), unb64u(j.x), unb64u(j.y)])), d: pj.d });
    keys = await store.get('config:vapid');
  }
  function privateKey() {
    const pub = unb64u(keys.pub);
    return crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), d: keys.d } });
  }
  function vapidHeader(endpoint) {
    const aud = new URL(endpoint).origin;
    const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    const body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject() }));
    const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: privateKey(), dsaEncoding: 'ieee-p1363' });
    return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.pub}`;
  }
  // returns 'ok', 'gone' (the browser dropped the subscription, so forget it) or 'error'
  async function send(sub, message, ttl) {
    if (!keys || !okEndpoint(sub.endpoint, allowAny)) return 'gone';
    try {
      const r = await fetch(sub.endpoint, { method: 'POST', headers: { Authorization: vapidHeader(sub.endpoint), TTL: String(ttl || 6 * 3600), Urgency: 'normal',
        'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' }, body: encrypt(sub, JSON.stringify(message)) });
      if (r.status === 404 || r.status === 410) return 'gone';
      if (!r.ok) { console.warn('push', r.status, (await r.text().catch(() => '')).slice(0, 200)); return 'error'; }
      return 'ok';
    } catch (e) { console.warn('push', e.message); return 'error'; }
  }
  return { init, send, publicKey: () => (keys ? keys.pub : null), cleanSub: (s) => cleanSub(s, allowAny) };
}
module.exports = { makePush, encrypt, okEndpoint };
