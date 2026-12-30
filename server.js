const http = require('http');
const { createClient } = require('redis');
const db = createClient({ url: process.env.REDIS_URL });
db.on('error', e => console.error('redis: ' + e.message)); // keeps a short redis hiccup from stopping the server
const ADMIN = process.env.ADMIN_KEY || '';
const EXPLORE = 0.15;
const TRAITS = ['lines', 'icons', 'colors', 'buttons', 'links']; // links is the store the ad opens, tested like any other piece
const getBase = async () => JSON.parse((await db.get('ads')) || '[]');
// PURPLE EDIT: campaigns. ClipRig publishes its ad list and calendar to one file, and this server reads it every 5 minutes.
const HOUSE_URL = process.env.HOUSE_URL || 'https://raw.githubusercontent.com/sudosilo/2026-11-25-blue-cliprig/main/ad-footer/ads.json';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const web = u => /^https:\/\/[^\s"'<>]+$/.test(u || '');
const today = () => process.env.TODAY || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
let house = { ads: [], camps: [], loaded: '' };
function readHouse(text) {
  const f = JSON.parse(text);
  if (!Array.isArray(f.ads)) throw new Error('no ads list');
  const ads = f.ads.filter(a => a && a.id && a.name && web(a.url) && !a.off).map(a => ({
    id: String(a.id).slice(0, 60), site: a.site || '', title: String(a.name), url: a.url,
    lines: [a.tagline, ...(a.lines || [])].filter(Boolean).map(String), icons: a.icon ? [a.icon] : [],
    colors: /^#[0-9a-f]{6}$/i.test(a.color) ? [a.color] : [], buttons: a.cta ? [a.cta] : [],
    links: Object.entries(a.links || {}).filter(([, u]) => web(u)).map(([store, url]) => ({ store, url }))
  }));
  const ids = new Set(ads.map(a => a.id));
  const camps = (f.campaigns || []).filter(c => c && c.id && DAY.test(c.start)).map(c => ({
    id: String(c.id).slice(0, 60), name: String(c.name || c.id), goal: String(c.goal || ''), start: c.start, end: DAY.test(c.end) ? c.end : '',
    share: Math.min(100, Math.max(0, Number(c.share) || 0)), off: !!c.off, ads: (c.ads || []).filter(i => ids.has(i))
  }));
  return { ads, camps, loaded: new Date().toISOString() };
}
async function pullHouse() {
  try {
    const r = await fetch(HOUSE_URL, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
    if (!r.ok) throw new Error('status ' + r.status);
    const text = await r.text();
    house = readHouse(text);
    await db.set('house', text);
  } catch (e) {
    console.error('campaign file: ' + e.message);
    if (!house.loaded) { const old = await db.get('house'); if (old) house = readHouse(old); }
  }
}
const state = c => c.off ? 'off' : today() < c.start ? 'scheduled' : c.end && today() > c.end ? 'ended' : 'running';
// A site is named by its address, its short name, or the way the footer writes it. All three come down to the same name.
const siteName = s => String(s || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^sudosilo[.-]github[.-]io[/-]/, '').split(/[/?#]/)[0].replace(/\.vercel\.app$/, '');
const own = (a, site) => !!site && (siteName(a.site) === site || siteName(a.id) === site || siteName(a.url) === site);
// Everything that can run: ClipRig's ads, then the games in ads.json that ClipRig does not already cover.
async function getAds() {
  const base = await getBase(), mine = new Set(house.ads.flatMap(a => [a.id, siteName(a.url), siteName(a.site)]));
  return [...house.ads, ...base.filter(a => !mine.has(a.id) && !mine.has(siteName(a.url)))];
}
// PURPLE EDIT: an ad now takes 3 database reads (ad list, views, taps) instead of two for every game.
const score = (k, V, T) => (Number(T[k] || 0) + 1) / (Number(V[k] || 0) + 2);
function best(keys, V, T) {
  if (Math.random() < EXPLORE) return Math.floor(Math.random() * keys.length);
  let bi = 0, bs = -1;
  for (let i = 0; i < keys.length; i++) {
    const s = score(keys[i], V, T) + Math.random() * 0.02;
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
  for (const url of new Set((await getAds()).flatMap(a => (a.links || []).length ? a.links.map(l => l.url) : [a.url]))) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(15000) }); r.body?.cancel(); if (r.status === 404 || r.status === 410 || r.status === 402 || r.status === 451) dead.add(url); else if (r.ok) dead.delete(url); } catch {}
  }
  console.log('ads with a dead page: ' + ([...dead].join(' ') || 'none'));
}
// Store links are counted by store name, so changing their order in ClipRig does not mix up the counts.
const key = (ad, t, n) => ad.id + '|' + t + '|' + (t === 'links' ? ad.links[n].store : n);
const up = a => (a.links || []).length ? a.links.some(l => !dead.has(l.url)) : !dead.has(a.url);
async function serve(site) {
  const [all, V, T] = await Promise.all([getAds(), db.hGetAll('v'), db.hGetAll('t')]);
  const here = siteName(site), ok = all.filter(a => !own(a, here) && up(a));
  // Each running campaign gets its share of the turns. What is left goes to the ads that are in no campaign.
  const inCamp = new Set(house.camps.flatMap(c => c.ads));
  const live = house.camps.filter(c => state(c) === 'running').map(c => ({ c, ads: ok.filter(a => c.ads.includes(a.id)) })).filter(x => x.ads.length && x.c.share);
  const rest = ok.filter(a => !inCamp.has(a.id));
  const total = live.reduce((n, x) => n + x.c.share, 0);
  let roll = Math.random() * (rest.length ? Math.max(100, total) : total), camp = null, ads = rest;
  for (const x of live) { if (roll < x.c.share) { camp = x.c; ads = x.ads; break; } roll -= x.c.share; }
  if (!ads.length) return null;
  const ad = ads[best(ads.map(a => 'ad|' + a.id), V, T)];
  const out = { id: ad.id, title: ad.title, url: ad.url };
  const v = [];
  for (const t of TRAITS) {
    const list = t === 'links' ? (ad.links || []).map(l => dead.has(l.url) ? null : l) : ad[t] || [];
    if (!list.some(Boolean)) { v.push(-1); continue; }
    let i = best(list.map((_, n) => key(ad, t, n)), V, T);
    if (!list[i]) i = list.findIndex(Boolean);
    if (t === 'links') { out.url = list[i].url; out.store = list[i].store; } else out[t.slice(0, -1)] = list[i];
    v.push(i);
  }
  out.v = v.join('.');
  if (camp) {
    out.c = camp.id;
    const u = new URL(out.url); // the stores that show visitor sources can name the site and the campaign
    u.searchParams.set('utm_source', here || 'unknown'); u.searchParams.set('utm_medium', 'footer'); u.searchParams.set('utm_campaign', camp.id);
    out.url = u.href;
  }
  return out;
}
async function record(hash, ip, body) {
  const id = String(body.id || '').slice(0, 60);
  if (!id) return;
  const ok = await db.set('seen:' + hash + ':' + ip + ':' + id, '1', { NX: true, EX: 600 });
  if (!ok) return;
  const ad = (await getAds()).find(a => a.id === id);
  if (!ad) return;
  const v = String(body.v || '').split('.').map(Number);
  const jobs = [db.hIncrBy(hash, 'ad|' + id, 1)];
  TRAITS.forEach((t, k) => { if ((ad[t] || [])[v[k]]) jobs.push(db.hIncrBy(hash, key(ad, t, v[k]), 1)); });
  const camp = house.camps.find(c => c.id === body.c && c.ads.includes(id));
  if (camp) jobs.push(db.hIncrBy(hash, 'camp|' + camp.id, 1));
  // Which site the view or tap came from, kept apart so picking an ad still takes 3 reads.
  const from = siteName(body.site);
  if (/^[a-z0-9._-]{1,80}$/.test(from) && ((await db.hExists(hash + ':from', from)) || (await db.hLen(hash + ':from')) < 1000)) jobs.push(db.hIncrBy(hash + ':from', from, 1));
  await Promise.all(jobs);
}
async function stats() {
  const [ads, v, t] = await Promise.all([getAds(), db.hGetAll('v'), db.hGetAll('t')]);
  return ads.map(a => {
    const k = 'ad|' + a.id, views = Number(v[k] || 0), taps = Number(t[k] || 0);
    return { id: a.id, title: a.title, url: a.url, views, taps, rate: views ? taps / views : 0, off: !up(a) };
  }).sort((x, y) => y.rate - x.rate);
}
// PURPLE EDIT: the numbers ClipRig shows on its calendar page.
async function campaigns() {
  const [v, t, vf, tf] = await Promise.all([db.hGetAll('v'), db.hGetAll('t'), db.hGetAll('v:from'), db.hGetAll('t:from')]);
  const row = k => { const views = Number(v[k] || 0), taps = Number(t[k] || 0); return { views, taps, rate: views ? taps / views : 0 }; };
  const stores = {};
  for (const a of house.ads) for (const l of a.links) { const r = row(a.id + '|links|' + l.store), s = stores[l.store] ||= { store: l.store, views: 0, taps: 0 }; s.views += r.views; s.taps += r.taps; }
  return {
    today: today(), loaded: house.loaded,
    campaigns: house.camps.map(c => ({ id: c.id, name: c.name, goal: c.goal, start: c.start, end: c.end, share: c.share, state: state(c), ads: c.ads.length, ...row('camp|' + c.id) })),
    ads: house.ads.map(a => ({ id: a.id, title: a.title, ...row('ad|' + a.id) })).sort((a, b) => b.taps - a.taps || b.views - a.views),
    stores: Object.values(stores).sort((a, b) => b.taps - a.taps),
    from: Object.keys({ ...vf, ...tf }).map(site => ({ site, views: Number(vf[site] || 0), taps: Number(tf[site] || 0) })).sort((a, b) => b.taps - a.taps).slice(0, 50)
  };
}
// PURPLE EDIT: the page people see at the front address. Programs asking for json still get ok.
const PAGE = require('fs').readFileSync(require('path').join(__dirname, 'index.html'));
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
// PURPLE EDIT: no ads in anything that is sold. That covers the web copies of the games for sale, copies running on a game
// store, and downloaded copies. A copy that can not be identified gets no ad.
const STORE = /(^|[.-])(itch[.-](io|zone)|hwcdn|crazygames|fbsbx|localhost|127[.-]0[.-]0[.-]1)([.:/-]|$)/i;
const ALSO_SOLD = ['stackloom-meta', 'ascend']; // Full Meta Packet and Ascend also go by these names
function blocked(site, req) {
  const origin = String(req.headers.origin || ''), host = req.headers.host || '-';
  const from = origin || String(req.headers.referer || '');
  let fromHost = '';
  try { fromHost = new URL(from).host; } catch {}
  if (!site && fromHost === host) return false; // the sample on this server's own front page
  if (!house.loaded) return true; // the list of games for sale has not been read yet
  if (origin && !/^https?:\/\//i.test(origin)) return true; // a downloaded file says "null" or "file://"
  if (!siteName(site) || /^file:/i.test(site) || STORE.test(site) || STORE.test(fromHost)) return true;
  const sold = new Set([...ALSO_SOLD, ...house.ads.filter(a => a.links.length).flatMap(a => [siteName(a.site), siteName(a.id).replace(/^kit-/, '')])]);
  return sold.has(siteName(site)) || (!!fromHost && sold.has(siteName(fromHost)));
}
http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (req.method === 'OPTIONS') return send(res, 200, {});
    if (req.method === 'GET' && (u.pathname === '/index.html' || (u.pathname === '/' && !String(req.headers.accept || '').includes('application/json')))) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', vary: 'accept' }); return res.end(PAGE); }
    if (req.method === 'GET' && u.pathname === '/') return send(res, 200, { ok: true });
    if (req.method === 'GET' && u.pathname === '/ad') { const site = u.searchParams.get('site') || ''; return send(res, 200, blocked(site, req) ? null : await serve(site)); }
    if (req.method === 'POST' && u.pathname === '/view') { await record('v', ip, await readBody(req)); return send(res, 200, { ok: true }); }
    if (req.method === 'POST' && u.pathname === '/tap') { await record('t', ip, await readBody(req)); return send(res, 200, { ok: true }); }
    if (req.method === 'GET' && u.pathname === '/stats') return send(res, 200, await stats());
    if (req.method === 'GET' && u.pathname === '/campaigns') return send(res, 200, await campaigns());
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
db.connect().then(seed).then(pullHouse).then(check).catch(e => console.error(e.message));
setInterval(() => check().catch(() => {}), 6 * 36e5);
setInterval(() => pullHouse(), 5 * 6e4);
