/* Small key-value store.
   With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set, data lives in Upstash Redis (free tier) and is kept for good.
   Without them, data goes to a JSON file (fine for testing; on Render's free plan the file resets when the service restarts). */
'use strict';
const fs = require('fs');
const path = require('path');

function fileStore(file) {
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { data = {}; }
  let timer = null;
  const flush = () => {
    timer = null;
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(data)); fs.renameSync(file + '.tmp', file); }
    catch (e) { console.warn('[store] could not save:', e.message); }
  };
  return {
    kind: 'file',
    async get(k) { return data[k] === undefined ? null : JSON.parse(JSON.stringify(data[k])); },
    async set(k, v, ttlSec) { data[k] = v; if (!timer) timer = setTimeout(flush, 400); },
    async del(k) { delete data[k]; if (!timer) timer = setTimeout(flush, 400); },
    async add(k, v) { if (data[k] !== undefined) return false; data[k] = v; if (!timer) timer = setTimeout(flush, 400); return true; }, // set only if new
    flush
  };
}

function upstashStore(url, token, prefix) {
  url = url.replace(/\/+$/, '');
  const cmd = async (arr) => {
    const r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(arr) });
    if (!r.ok) throw new Error('upstash ' + r.status);
    return (await r.json()).result;
  };
  return {
    kind: 'upstash',
    async get(k) { const v = await cmd(['GET', prefix + k]); return v == null ? null : JSON.parse(v); },
    async set(k, v, ttlSec) { await cmd(ttlSec ? ['SET', prefix + k, JSON.stringify(v), 'EX', String(ttlSec)] : ['SET', prefix + k, JSON.stringify(v)]); },
    async del(k) { await cmd(['DEL', prefix + k]); },
    async add(k, v) { return (await cmd(['SET', prefix + k, JSON.stringify(v), 'NX'])) === 'OK'; }, // set only if new
    flush() {}
  };
}

function makeStore(env) {
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) return upstashStore(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN, 'sat:');
  return fileStore(env.DATA_FILE || path.join(__dirname, 'data', 'store.json'));
}
module.exports = { makeStore };
