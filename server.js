const http = require('http');
const { createClient } = require('redis');
const db = createClient({ url: process.env.REDIS_URL });
db.on('error', e => console.error('redis: ' + e.message)); // keeps a short redis hiccup from stopping the server
const ADMIN = process.env.ADMIN_KEY || '';
const EXPLORE = 0.15;
const TRAITS = ['lines', 'icons', 'colors', 'buttons'];
const getAds = async () => JSON.parse((await db.get('ads')) || '[]');
async function score(k) {
  const [v, t] = await Promise.all([db.hGet('v', k), db.hGet('t', k)]);
  return (Number(t || 0) + 1) / (Number(v || 0) + 2);
}
async function best(keys) {
  if (Math.random() < EXPLORE) return Math.floor(Math.random() * keys.length);
  let bi = 0, bs = -1;
  for (let i = 0; i < keys.length; i++) {
    const s = (await score(keys[i])) + Math.random() * 0.02;
    if (s > bs) { bs = s; bi = i; }
  }
  return bi;
}
// PURPLE EDIT: the ad list that ships in ads.json loads itself, until a list is published with the admin key.
async function seed() {
  const file = require('fs').readFileSync(require('path').join(__dirname, 'ads.json'), 'utf8');
  const now = await db.get('ads'), mine = await db.get('ads:file');
  if ((!now || now === '[]' || mine === now) && now !== JSON.stringify(JSON.parse(file))) { const list = JSON.stringify(JSON.parse(file)); await db.set('ads', list); await db.set('ads:file', list); console.log('loaded ads.json'); }
}
// PURPLE EDIT: a game whose page is gone is skipped until it comes back.
const dead = new Set();
async function check() {
  for (const a of await getAds()) {
    try { const r = await fetch(a.url, { signal: AbortSignal.timeout(15000) }); r.body?.cancel(); if (r.status === 404 || r.status === 410 || r.status === 402 || r.status === 451) dead.add(a.url); else if (r.ok) dead.delete(a.url); } catch {}
  }
  console.log('ads with a dead page: ' + ([...dead].join(' ') || 'none'));
}
async function serve(site) {
  const ads = (await getAds()).filter(a => a.site !== site && !dead.has(a.url));
  if (!ads.length) return null;
  const ad = ads[await best(ads.map(a => 'ad|' + a.id))];
  const out = { id: ad.id, title: ad.title, url: ad.url };
  const v = [];
  for (const t of TRAITS) {
    const list = ad[t] || [];
    if (!list.length) { v.push(-1); continue; }
    const i = await best(list.map((_, n) => ad.id + '|' + t + '|' + n));
    out[t.slice(0, -1)] = list[i];
    v.push(i);
  }
  out.v = v.join('.');
  return out;
}
async function record(hash, ip, body) {
  const id = String(body.id || '').slice(0, 60);
  if (!id) return;
  const ok = await db.set('seen:' + hash + ':' + ip + ':' + id, '1', { NX: true, EX: 600 });
  if (!ok) return;
  if (!(await getAds()).some(a => a.id === id)) return;
  const v = String(body.v || '').split('.').map(Number);
  const jobs = [db.hIncrBy(hash, 'ad|' + id, 1)];
  TRAITS.forEach((t, k) => { if (v[k] >= 0) jobs.push(db.hIncrBy(hash, id + '|' + t + '|' + v[k], 1)); });
  await Promise.all(jobs);
}
async function stats() {
  const [ads, v, t] = await Promise.all([getAds(), db.hGetAll('v'), db.hGetAll('t')]);
  return ads.map(a => {
    const k = 'ad|' + a.id, views = Number(v[k] || 0), taps = Number(t[k] || 0);
    return { id: a.id, title: a.title, views, taps, rate: views ? taps / views : 0, off: dead.has(a.url) };
  }).sort((x, y) => y.rate - x.rate);
}
function send(res, code, data) {
  res.writeHead(code, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, x-admin-key'
  });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise(r => {
    let b = '';
    req.on('data', c => { b += c; if (b.length > 200000) req.destroy(); });
    req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } });
  });
}
http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (req.method === 'OPTIONS') return send(res, 200, {});
    if (req.method === 'GET' && u.pathname === '/') return send(res, 200, { ok: true });
    if (req.method === 'GET' && u.pathname === '/ad') return send(res, 200, await serve(u.searchParams.get('site') || ''));
    if (req.method === 'POST' && u.pathname === '/view') { await record('v', ip, await readBody(req)); return send(res, 200, { ok: true }); }
    if (req.method === 'POST' && u.pathname === '/tap') { await record('t', ip, await readBody(req)); return send(res, 200, { ok: true }); }
    if (req.method === 'GET' && u.pathname === '/stats') return send(res, 200, await stats());
    if (req.method === 'POST' && u.pathname === '/ads') {
      if (!ADMIN || req.headers['x-admin-key'] !== ADMIN) return send(res, 401, { error: 'bad key' });
      const body = await readBody(req);
      if (!Array.isArray(body.ads)) return send(res, 400, { error: 'ads must be a list' });
      await db.set('ads', JSON.stringify(body.ads));
      return send(res, 200, { ok: true, count: body.ads.length });
    }
    send(res, 404, { error: 'not found' });
  } catch (e) { send(res, 500, { error: 'server error' }); }
}).listen(process.env.PORT || 3000);
db.connect().then(seed).then(check).catch(e => console.error(e.message));
setInterval(() => check().catch(() => {}), 6 * 36e5);
