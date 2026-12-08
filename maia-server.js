'use strict';

// Maïa's site at maia.mottet.xyz: a journal, a feeding log and care notes for
// her parents, and news for the family. It lives in the same process as the
// house and is mounted only for its own host names, so nothing of it answers
// on mottet.xyz. Records are one JSON line each in data/maia/records.jsonl
// (the latest line per id wins, `deleted: true` hides one), photos are files
// beside it, and two passwords in .maia-secrets.json give the two roles.
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const createPush = require('./maia-push.js');

const FACTS = { born: '2026-11-04T20:44:00+01:00', weight: 3500, height: 49, timezone: 'Europe/Paris' };
const HOSTS = new Set(['maia.mottet.xyz', 'maia.localhost'].concat((process.env.MAIA_HOSTS || '').split(',').filter(Boolean)));
const ROLES = ['parents', 'family'];
const TYPES = ['feed', 'care', 'appointment', 'journal', 'news', 'photo', 'reaction', 'pump', 'milk'];
// Where a container of pumped milk can be: out, in the fridge, in the freezer,
// thawed (in the fridge, never frozen again) or out again after the cold. The
// rules live on the page and in maia-push.js.
const PLACES = ['room', 'fridge', 'freezer', 'thawed'];
// The reactions a news post can get. A phone gives each at most once.
const EMOJI = ['❤️', '🥰', '😂', '🥹', '👏', '🎉'];
const COOKIE = 'maia';
const COOKIE_DAYS = 365;
const ID = /^[a-z0-9]{8,32}$/;
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const LOGIN_TRIES = 10; // failures per address before a quarter hour's wait
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const newId = () => crypto.randomBytes(8).toString('hex');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const sign = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('base64url');

// The family sees news, the photos attached to it and the reactions to it, nothing else.
const forFamily = rec => rec.type === 'news' || rec.type === 'reaction' || (rec.type === 'photo' && rec.audience === 'family');
// A phone is known by a random id it keeps; records only carry a keyed hash of
// it, so nobody reading the reactions can act as another phone.
const DEVICE = /^[a-f0-9]{16,64}$/;
const hashOf = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('hex');
const whoOf = (secrets, device) => hashOf(secrets.cookieSecret, `who|${device}`).slice(0, 16);

function openStore(dir) {
  const file = path.join(dir, 'records.jsonl');
  const photos = path.join(dir, 'photos');
  const records = new Map();
  let rev = 0;
  try {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let rec;
      try { rec = JSON.parse(line); } catch { continue; } // a torn last line is skipped, never fatal
      if (rec && ID.test(rec.id || '')) { records.set(rec.id, rec); rev = Math.max(rev, rec.rev || 0); }
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const ready = () => { fs.mkdirSync(photos, { recursive: true }); };
  const put = rec => {
    ready();
    rec.rev = ++rev;
    fs.appendFileSync(file, JSON.stringify(rec) + '\n');
    records.set(rec.id, rec);
    return rec;
  };
  const visible = role => {
    const out = [];
    for (const rec of records.values()) if (!rec.deleted && (role === 'parents' || forFamily(rec))) out.push(rec);
    return out.sort((a, b) => a.rev - b.rev);
  };
  return { dir, file, photos, records, put, visible, get rev() { return rev; } };
}

// Secrets are read on each use, like the glyphs token, so they can be set or
// changed without a restart.
function readSecrets(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (ROLES.every(r => typeof s[r] === 'string' && s[r].length >= 8) && typeof s.cookieSecret === 'string' && s.cookieSecret.length >= 16) return s;
  } catch { /* missing or malformed: saving and logging in are off */ }
  return null;
}

function cookieOf(req) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return '';
}
function roleOf(req, secrets) {
  if (!secrets) return null;
  const [role, expires, sig] = cookieOf(req).split('.');
  if (!ROLES.includes(role) || !/^\d+$/.test(expires || '') || !sig) return null;
  if (Number(expires) < Date.now()) return null;
  return same(sign(secrets.cookieSecret, `${role}.${expires}`), sig) ? role : null;
}
function cookieFor(role, secrets, secure) {
  const expires = Date.now() + COOKIE_DAYS * 86400000;
  const value = `${role}.${expires}.${sign(secrets.cookieSecret, `${role}.${expires}`)}`;
  return `${COOKIE}=${value}; Path=/; Max-Age=${COOKIE_DAYS * 86400}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}
const clearCookie = secure => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;

const str = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
const text3 = (v, max) => { const o = {}; for (const l of ['fr', 'en', 'zh']) if (v && typeof v[l] === 'string') o[l] = v[l].slice(0, max); return o; };
const iso = v => (typeof v === 'string' && !Number.isNaN(Date.parse(v))) ? new Date(v).toISOString() : null;
const day = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) ? v : null;
const num = v => (typeof v === 'number' && Number.isFinite(v)) ? v : null;
const ids = v => Array.isArray(v) ? v.filter(x => typeof x === 'string' && ID.test(x)).slice(0, 12) : [];
const ml = v => { const n = num(v); return n === null ? null : Math.max(0, Math.min(2000, Math.round(n))); };
// Millilitres taken from (or put into) containers of milk: [{c: container id, ml}].
const portions = v => Array.isArray(v) ? v.slice(0, 8).map(p => ({ c: p && typeof p.c === 'string' && ID.test(p.c) ? p.c : null, ml: ml(p && p.ml) })).filter(p => p.c && p.ml !== null) : [];

// What each type keeps of a record the phone sends. Anything else is dropped.
const SHAPES = {
  // A bottle is a feed too, with what was in it (`ml`), what she drank (`drunk`,
  // null until known: all of it), the containers it came from (`from`) and
  // how much of it was formula (`formula`, null for none).
  feed: r => ({ side: ['left', 'right', 'both', 'bottle'].includes(r.side) ? r.side : 'left', ...(r.side === 'bottle' ? { ml: ml(r.ml), drunk: ml(r.drunk), from: portions(r.from), formula: ml(r.formula) || null } : {}), start: iso(r.start) || new Date().toISOString(), end: iso(r.end), note: str(r.note, 500), pauses: Array.isArray(r.pauses) ? r.pauses.slice(0, 30).map(p => ({ start: iso(p && p.start), end: iso(p && p.end) })).filter(p => p.start) : [], switches: Array.isArray(r.switches) ? r.switches.slice(0, 30).map(x => ({ at: iso(x && x.at), to: x && ['left', 'right'].includes(x.to) ? x.to : null })).filter(x => x.at && x.to) : [] }),
  care: r => ({ kind: r.kind === 'medicine' ? 'medicine' : 'vitamin', name: str(r.name, 80) || 'Vitamin D', dose: str(r.dose, 80), at: iso(r.at) || new Date().toISOString(), note: str(r.note, 500) }),
  appointment: r => ({ title: str(r.title, 120), at: iso(r.at), place: str(r.place, 120), note: str(r.note, 1000), done: Boolean(r.done) }),
  journal: r => ({ on: day(r.on) || new Date().toISOString().slice(0, 10), title: str(r.title, 120), text: str(r.text, 8000), photos: ids(r.photos), weight: num(r.weight), height: num(r.height), head: num(r.head) }),
  news: r => ({ on: day(r.on) || new Date().toISOString().slice(0, 10), title: text3(r.title, 120), text: text3(r.text, 8000), photos: ids(r.photos) }),
  photo: r => ({ audience: r.audience === 'family' ? 'family' : 'parents' }),
  // A pumping session, and the containers its milk went into.
  pump: r => ({ at: iso(r.at) || new Date().toISOString(), minutes: ml(r.minutes), side: ['left', 'right', 'both'].includes(r.side) ? r.side : 'both', into: portions(r.into), note: str(r.note, 500) }),
  // A numbered container: where it is, when it moved, what was thrown out of it.
  milk: r => ({ no: Math.max(1, Math.min(99999, Math.round(num(r.no) || 1))), place: PLACES.includes(r.place) ? r.place : 'fridge', moves: Array.isArray(r.moves) ? r.moves.slice(0, 10).map(m => ({ at: iso(m && m.at), to: m && PLACES.includes(m.to) ? m.to : null, ...(m && PLACES.includes(m.from) ? { from: m.from } : {}) })).filter(m => m.at && m.to) : [], thrown: Array.isArray(r.thrown) ? r.thrown.slice(0, 10).map(t => ({ at: iso(t && t.at), ml: ml(t && t.ml) })).filter(t => t.at && t.ml !== null) : [], note: str(r.note, 500) }),
};

// ---- the watch's view of the feeds ------------------------------------------
// The same rules as the phone (maia/maia.js): pauses do not count, a switch
// keeps the same feed and `side` is the side she is on now.
const feedsOf = store => [...store.records.values()].filter(r => r.type === 'feed' && !r.deleted).sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
const pausesOf = f => (Array.isArray(f.pauses) ? f.pauses : []);
const switchesOf = f => (Array.isArray(f.switches) ? f.switches : []);
const otherSide = s => (s === 'left' ? 'right' : 'left');
const isPaused = f => !f.end && pausesOf(f).some(p => !p.end);
function activeMs(f, now, upTo = Infinity) {
  const end = Math.min(upTo, f.end ? Date.parse(f.end) : now), start = Date.parse(f.start);
  const paused = pausesOf(f).reduce((s, p) => s + Math.max(0, Math.min(end, p.end ? Date.parse(p.end) : end) - Math.max(start, Date.parse(p.start))), 0);
  return Math.max(0, end - start - paused);
}
const secs = iso => Math.floor(Date.parse(iso) / 1000);
function watchSummary(store, now = Date.now()) {
  const feeds = feedsOf(store);
  const run = feeds.find(f => !f.end), last = feeds.find(f => f.end);
  const firstSide = f => { const w = switchesOf(f); return w.length ? otherSide(w[0].to) : f.side; };
  const brief = f => ({ id: f.id, side: f.side, first: firstSide(f), switches: switchesOf(f).length, start: secs(f.start), active: Math.floor(activeMs(f, now) / 1000) });
  const w = run && switchesOf(run);
  return {
    ok: true,
    now: Math.floor(now / 1000),
    // `turns`: seconds at the breast when each switch came, for the watch's ring of leaves.
    running: run ? { ...brief(run), paused: isPaused(run), sideSince: w.length ? secs(w[w.length - 1].at) : secs(run.start), turns: w.map(x => Math.floor(activeMs(run, now, Date.parse(x.at)) / 1000)) } : null,
    last: last ? { ...brief(last), end: secs(last.end) } : null,
    // The finished feeds before, newest first, for the watch's list.
    recent: feeds.filter(f => f.end).slice(0, 5).map(f => ({ ...brief(f), end: secs(f.end) })),
    // The side to offer first, as on the phone: the other one from where the
    // last feed ended, or either (null) after none or one on both sides.
    // Bottles say nothing about which breast is next.
    next: (b => (b && b.side !== 'both' ? otherSide(b.side) : null))(feeds.find(f => f.end && f.side !== 'bottle')),
  };
}
// One button press from the watch: the record to write, or why not. `feed` is
// the running feed the watch saw, so a stale screen cannot stop or switch a
// feed someone started since on a phone.
function watchAction(store, action, seen, now = new Date()) {
  const at = now.toISOString();
  const run = feedsOf(store).find(f => !f.end);
  if (action === 'start-left' || action === 'start-right') {
    if (run) return { status: 409, error: 'A feed is already running.' };
    return { rec: { id: newId(), type: 'feed', at, ...SHAPES.feed({ side: action.slice(6), start: at, end: null }) } };
  }
  if (!['switch', 'stop', 'pause', 'resume'].includes(action)) return { status: 400, error: 'Unknown action.' };
  if (!run) return { status: 409, error: 'No feed is running.' };
  if (seen && seen !== run.id) return { status: 409, error: 'The running feed changed on a phone.' };
  const closePauses = () => pausesOf(run).map(p => (p.end ? p : { ...p, end: at }));
  if (action === 'stop') return { rec: { ...run, end: at, pauses: closePauses() } };
  if (action === 'pause') return isPaused(run) ? { status: 409, error: 'Already paused.' } : { rec: { ...run, pauses: [...pausesOf(run), { start: at, end: null }] } };
  if (action === 'resume') return isPaused(run) ? { rec: { ...run, pauses: closePauses() } } : { status: 409, error: 'Not paused.' };
  if (run.side === 'both') return { status: 409, error: 'This feed is on both sides.' };
  if (run.side === 'bottle') return { status: 409, error: 'This feed is a bottle.' };
  const to = otherSide(run.side);
  return { rec: { ...run, side: to, switches: [...switchesOf(run), { at, to }] } };
}

// ---- the watch's view of the milk -------------------------------------------
// The Milk tab's rules (maia/maia.js), for the watch's milk app: the stock
// from maia-push.js's milkStock, oldest first; a bottle filled from what is
// not frozen, thawed through and not past its time, oldest first; fresh milk
// into a new container or one pumped in the last day that is still out (never
// taken out of the cold) or in the fridge.
const MILK_DAY = 86400000;
const MILK_SAID = { fridge: 'in the fridge', freezer: 'in the freezer', thawed: 'thawing', room: 'taken out' };
const MILK_SHOWN = 24; // containers in the watch's list, soonest to expire first
const liveOf = store => [...store.records.values()].filter(r => !r.deleted);
const milkOf = (store, now) => {
  const stock = createPush.milkStock(liveOf(store)).sort((a, b) => a.until - b.until);
  return {
    stock,
    usable: stock.filter(l => l.c.place !== 'freezer' && l.ready <= now && l.until > now),
    joinable: stock.filter(l => ['room', 'fridge'].includes(l.c.place) && !createPush.takenOut(l.c) && now - Date.parse(l.at) < MILK_DAY).sort((a, b) => b.c.no - a.c.no),
    nextNo: liveOf(store).filter(r => r.type === 'milk').reduce((m, c) => Math.max(m, c.no || 0), 0) + 1,
  };
};
function milkSummary(store, now = Date.now()) {
  const { stock, usable, joinable, nextNo } = milkOf(store, now);
  const feeds = feedsOf(store);
  const run = feeds.find(f => !f.end);
  const usual = (feeds.find(f => f.side === 'bottle' && f.ml) || {}).ml || 90;
  // What she drinks per bottle, as the Milk tab counts it: the bottles of the
  // last three days, or the last five if that is more.
  const done = feeds.filter(f => f.side === 'bottle' && f.end);
  const lately = done.filter(f => Date.parse(f.start) > now - 3 * MILK_DAY), sample = lately.length >= 5 ? lately : done.slice(0, 5);
  const average = sample.length ? Math.round(sample.reduce((s, f) => s + (f.drunk ?? f.ml ?? 0), 0) / sample.length) : null;
  const noOf = id => { const c = store.records.get(id); return c && !c.deleted ? c.no : 0; };
  const sum = list => list.reduce((s, l) => s + l.left, 0);
  return {
    ok: true,
    now: Math.floor(now / 1000),
    total: sum(stock),
    count: stock.length,
    usable: sum(usable),
    places: Object.fromEntries(PLACES.map(p => [p, sum(stock.filter(l => l.c.place === p))]).filter(([, v]) => v > 0)),
    usual,
    average,
    averageOf: sample.length,
    next: nextNo,
    // The milk to use first: the soonest to expire of what a bottle may take.
    soon: usable[0] ? { no: usable[0].c.no, place: usable[0].c.place, left: usable[0].left, until: Math.floor(usable[0].until / 1000) } : null,
    // `moves` leaves out taking it out, which `out` says: a watch built before
    // that would offer it under the wrong name. `ready` is there while it thaws.
    stock: stock.slice(0, MILK_SHOWN).map(l => {
      const moves = createPush.milkMoves(l.c);
      return { id: l.c.id, no: l.c.no, place: l.c.place, left: l.left, until: Math.floor(l.until / 1000), moves: moves.filter(m => m !== 'room'), ...(moves.includes('room') ? { out: true } : {}), ...(l.ready > now ? { ready: Math.floor(l.ready / 1000) } : {}) };
    }),
    joinable: joinable.slice(0, 4).map(l => ({ id: l.c.id, no: l.c.no, left: l.left })),
    // Any feed running: a bottle shows its clock, a breastfeed only keeps the bottle button off.
    running: run ? { id: run.id, side: run.side, start: secs(run.start), active: Math.floor(activeMs(run, now) / 1000), paused: isPaused(run), ...(run.side === 'bottle' ? { ml: run.ml ?? null, from: (run.from || []).map(p => noOf(p.c)), ...(run.formula ? { formula: run.formula } : {}) } : {}) } : null,
  };
}
// One milk action from the watch: the records to write and a word to show, or why not.
function milkAction(store, body, now = new Date()) {
  const at = now.toISOString(), t = now.getTime();
  const { stock, usable, joinable, nextNo } = milkOf(store, t);
  const action = str(body.action, 20), amount = ml(body.ml);
  const container = id => stock.find(l => l.c.id === id);
  if (action === 'pump') {
    if (!(amount > 0)) return { status: 400, error: 'Say how many ml.' };
    const into = str(body.into, 40);
    if (into.startsWith('new:')) {
      const place = into.slice(4);
      if (!['fridge', 'freezer', 'room'].includes(place)) return { status: 400, error: 'Not a place for milk.' };
      const c = { id: newId(), type: 'milk', at, ...SHAPES.milk({ no: nextNo, place, moves: [], thrown: [], note: '' }) };
      return { recs: [c, { id: newId(), type: 'pump', at, ...SHAPES.pump({ at, side: 'both', into: [{ c: c.id, ml: amount }] }) }], said: `Write #${c.no} on it` };
    }
    const l = joinable.find(j => j.c.id === into);
    if (!l) return { status: 409, error: 'That container takes no more.' };
    return { recs: [{ id: newId(), type: 'pump', at, ...SHAPES.pump({ at, side: 'both', into: [{ c: l.c.id, ml: amount }] }) }], said: `Into #${l.c.no}` };
  }
  if (action === 'move' || action === 'throw') {
    const l = container(str(body.c, 32));
    if (!l) return { status: 409, error: 'That container is empty or gone.' };
    if (action === 'move') {
      const to = str(body.to, 10);
      if (!createPush.milkMoves(l.c).includes(to)) return { status: 409, error: 'It cannot go there.' };
      return { recs: [{ ...l.c, place: to, moves: [...(l.c.moves || []), { at, to, from: l.c.place }] }], said: `#${l.c.no} ${MILK_SAID[to]}` };
    }
    if (!(amount > 0)) return { status: 400, error: 'Say how many ml.' };
    const gone = Math.min(amount, l.left);
    return { recs: [{ ...l.c, thrown: [...(l.c.thrown || []), { at, ml: gone }] }], said: `${gone} ml thrown` };
  }
  const run = feedsOf(store).find(f => !f.end);
  if (action === 'bottle') {
    if (run) return { status: 409, error: 'A feed is already running.' };
    if (!(amount > 0)) return { status: 400, error: 'Say how many ml.' };
    // `fill`: 'formula' is all formula; otherwise, as the phone fills it, the oldest
    // usable milk first, and what the stock lacks is formula ('stock+formula') or
    // other milk ('stock', and a watch that does not say).
    const fill = ['formula', 'stock+formula'].includes(body.fill) ? body.fill : 'stock';
    const from = []; let need = amount;
    if (fill !== 'formula') for (const l of usable) { if (need <= 0) break; const take = Math.min(l.left, need); from.push({ c: l.c.id, ml: take }); need -= take; }
    const formula = fill === 'stock' ? 0 : need;
    const rec = { id: newId(), type: 'feed', at, ...SHAPES.feed({ side: 'bottle', ml: amount, drunk: null, from, formula, start: at, end: null }) };
    const nos = from.map(p => `#${store.records.get(p.c).no}`).join(' ');
    const rest = need > 0 ? (formula ? `${need} ml formula` : `${need} ml`) : '';
    return { recs: [rec], said: from.length ? `From ${nos}${rest ? ` + ${rest}` : ''}` : formula ? 'Formula' : 'Not from the stock' };
  }
  if (action === 'stop-bottle') {
    if (!run || run.side !== 'bottle') return { status: 409, error: 'No bottle is running.' };
    if (body.feed && body.feed !== run.id) return { status: 409, error: 'The bottle changed on a phone.' };
    const drunk = ml(body.drunk);
    const rec = { ...run, end: at, drunk: drunk === null || run.ml == null ? null : Math.min(run.ml, drunk), pauses: pausesOf(run).map(p => (p.end ? p : { ...p, end: at })) };
    return { recs: [rec], said: rec.drunk === null ? 'Bottle done' : `${rec.drunk} ml drunk` };
  }
  return { status: 400, error: 'Unknown action.' };
}

// Reminders go out only from the systemd service (which sets INVOCATION_ID), from a
// check that catches them itself (`send`), or when MAIA_PUSH=on says so; MAIA_PUSH=off
// silences even those. A server started by hand on the live data never sends.
const remindersLive = (options, env) => Boolean(options.send || env.INVOCATION_ID || env.MAIA_PUSH === 'on') && env.MAIA_PUSH !== 'off';

module.exports = function maia(options = {}) {
  // MAIA_DATA and MAIA_SECRETS let a check run against a folder of its own.
  const dir = options.dir || process.env.MAIA_DATA || path.join(__dirname, 'data', 'maia');
  const secretsFile = options.secrets || process.env.MAIA_SECRETS || path.join(__dirname, '.maia-secrets.json');
  const site = options.site || path.join(__dirname, 'maia');
  const fonts = options.fonts || path.join(__dirname, 'public', 'assets', 'fonts');
  const store = openStore(dir);
  // Reminders by Web Push; a check passes its own `send` to catch what goes out.
  const live = remindersLive(options, process.env);
  const push = createPush({ dir, store, timezone: FACTS.timezone, send: options.send, live, log: options.log || (m => console.error(`[maia] ${m}`)) });
  const router = express.Router();
  const failures = new Map(); // address -> [timestamps]
  let nsp = null;

  const isHost = req => HOSTS.has(req.hostname);
  const secure = req => req.secure || req.get('x-forwarded-proto') === 'https';
  const off = res => res.status(503).json({ ok: false, message: 'Logging in is off on this server: write a .maia-secrets.json beside server.js with "parents", "family" and "cookieSecret".' });

  router.use((req, res, next) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Content-Type-Options', 'nosniff');
    req.secrets = readSecrets(secretsFile);
    req.role = roleOf(req, req.secrets);
    next();
  });
  router.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));

  // The gate.
  router.post('/api/login', express.json({ limit: '2kb' }), (req, res) => {
    if (!req.secrets) return off(res);
    const address = req.ip;
    const now = Date.now();
    const recent = (failures.get(address) || []).filter(t => now - t < LOGIN_WINDOW_MS);
    if (recent.length >= LOGIN_TRIES) return res.status(429).json({ ok: false, message: 'Too many tries. Wait a quarter of an hour.' });
    const password = str(req.body && req.body.password, 200);
    const role = ROLES.find(r => password && same(password, req.secrets[r]));
    if (!role) { failures.set(address, recent.concat(now)); return res.status(401).json({ ok: false, message: 'wrong' }); }
    failures.delete(address);
    res.set('Set-Cookie', cookieFor(role, req.secrets, secure(req)));
    res.json({ ok: true, role });
  });
  // A link to share with the family: /?key=<family password> lets the reader in
  // as family, then sends them on to / so the password leaves the address bar.
  // Only the family password works this way, and a parent who opens the link
  // stays a parent. A wrong key counts as a failed try and lands on the gate.
  router.get('/', (req, res, next) => {
    if (typeof req.query.key !== 'string') return next();
    res.set('Cache-Control', 'no-store');
    if (!req.secrets || req.role === 'parents') return res.redirect(303, '/');
    const address = req.ip, now = Date.now();
    const recent = (failures.get(address) || []).filter(t => now - t < LOGIN_WINDOW_MS);
    const key = str(req.query.key, 200);
    if (recent.length < LOGIN_TRIES && key && same(key, req.secrets.family)) {
      failures.delete(address);
      res.set('Set-Cookie', cookieFor('family', req.secrets, secure(req)));
    } else if (recent.length < LOGIN_TRIES) failures.set(address, recent.concat(now));
    res.redirect(303, '/');
  });
  // The parents copy that link from the News tab.
  router.get('/api/family-link', (req, res) => {
    if (!needParents(req, res)) return;
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, url: `${secure(req) ? 'https' : 'http'}://${req.get('host')}/?key=${encodeURIComponent(req.secrets.family)}` });
  });
  router.post('/api/logout', (req, res) => { res.set('Set-Cookie', clearCookie(secure(req))); res.json({ ok: true }); });
  router.get('/api/me', (req, res) => {
    if (!req.secrets) return off(res);
    res.json({ ok: true, role: req.role, facts: FACTS });
  });

  const needRole = (req, res) => { if (req.role) return true; res.status(401).json({ ok: false, message: 'Log in first.' }); return false; };
  const needParents = (req, res) => { if (req.role === 'parents') return true; res.status(req.role ? 403 : 401).json({ ok: false, message: 'Only the parents write here.' }); return false; };

  // Records: everything visible to the role, and writes from the parents.
  router.get('/api/records', (req, res) => {
    if (!needRole(req, res)) return;
    res.set('Cache-Control', 'no-store');
    const device = str(req.get('x-maia-device'), 64);
    res.json({ ok: true, rev: store.rev, records: store.visible(req.role), me: DEVICE.test(device) ? whoOf(req.secrets, device) : null });
  });

  // Reactions: anyone let in may give or take back an emoji on a news post.
  router.post('/api/react', express.json({ limit: '2kb' }), (req, res) => {
    if (!needRole(req, res)) return;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const post = store.records.get(str(body.news, 32));
    const device = str(body.device, 64);
    if (!post || post.type !== 'news' || post.deleted) return res.status(404).json({ ok: false, message: 'That news is gone.' });
    if (!EMOJI.includes(body.emoji)) return res.status(400).json({ ok: false, message: 'Not one of the reactions.' });
    if (!DEVICE.test(device)) return res.status(400).json({ ok: false, message: 'Bad device.' });
    const id = hashOf(req.secrets.cookieSecret, `reaction|${post.id}|${device}|${body.emoji}`).slice(0, 24);
    const existing = store.records.get(id);
    const on = Boolean(body.on);
    if (existing && Boolean(!existing.deleted) === on) return res.json({ ok: true, record: existing });
    const rec = store.put({ id, type: 'reaction', news: post.id, emoji: body.emoji, who: whoOf(req.secrets, device), by: req.role, at: new Date().toISOString(), ...(on ? {} : { deleted: true }) });
    broadcast(rec);
    res.json({ ok: true, record: rec });
  });
  router.post('/api/records', express.json({ limit: '64kb' }), (req, res) => {
    if (!needParents(req, res)) return;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const id = typeof body.id === 'string' ? body.id : newId();
    if (!ID.test(id)) return res.status(400).json({ ok: false, message: 'Bad id.' });
    const existing = store.records.get(id);
    const type = existing ? existing.type : body.type;
    if (!TYPES.includes(type) || type === 'photo' || type === 'reaction') return res.status(400).json({ ok: false, message: 'Bad type.' });
    const rec = body.deleted
      ? { id, type, deleted: true, at: new Date().toISOString(), by: req.role }
      : { id, type, at: existing ? existing.at : new Date().toISOString(), by: req.role, ...SHAPES[type](body) };
    store.put(rec);
    if (type === 'journal' && !existing) push.journal(rec, str(req.get('x-maia-push'), 32));
    // Photos that go into news become visible to the family.
    if (type === 'news' && !rec.deleted) for (const pid of rec.photos) {
      const photo = store.records.get(pid);
      if (photo && photo.type === 'photo' && photo.audience !== 'family') broadcast(store.put({ ...photo, audience: 'family' }));
    }
    broadcast(rec);
    res.json({ ok: true, record: rec });
  });

  // The watch: a Connect IQ widget on a Garmin, which cannot keep the cookie,
  // so it sends the `watch` token from .maia-secrets.json as a Bearer header.
  // It reads a short summary and sends button presses; the feed logic stays
  // here and writes the same records the phones write, so the watch never
  // drifts from them. Times are Unix seconds, which a watch reads directly.
  const watchOk = (req, res) => {
    const token = req.secrets && typeof req.secrets.watch === 'string' && req.secrets.watch.length >= 24 ? req.secrets.watch : '';
    if (!token) { res.status(503).json({ ok: false, message: 'No watch token on this server: add "watch" (24 characters or more) to .maia-secrets.json.' }); return false; }
    const address = req.ip, now = Date.now();
    const recent = (failures.get(address) || []).filter(t => now - t < LOGIN_WINDOW_MS);
    if (recent.length >= LOGIN_TRIES) { res.status(429).json({ ok: false, message: 'Too many tries. Wait a quarter of an hour.' }); return false; }
    const [kind, given] = (req.get('authorization') || '').split(' ');
    if (kind === 'Bearer' && given && same(given, token)) return true;
    failures.set(address, recent.concat(now));
    res.status(401).json({ ok: false, message: 'wrong' });
    return false;
  };
  router.get('/api/watch', (req, res) => {
    if (!watchOk(req, res)) return;
    res.set('Cache-Control', 'no-store');
    res.json(watchSummary(store));
  });
  router.post('/api/watch', express.json({ limit: '1kb' }), (req, res) => {
    if (!watchOk(req, res)) return;
    res.set('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = watchAction(store, str(body.action, 20), str(body.feed, 32));
    if (result.error) return res.status(result.status).json({ ...watchSummary(store), ok: false, message: result.error });
    const rec = store.put({ ...result.rec, by: 'parents', via: 'watch' });
    broadcast(rec);
    res.json(watchSummary(store));
  });
  // The watch's milk app: the stock, pumping into it, moving or throwing a
  // container, and giving a bottle from it.
  router.get('/api/watch/milk', (req, res) => {
    if (!watchOk(req, res)) return;
    res.set('Cache-Control', 'no-store');
    const sum = milkSummary(store);
    // The glance has little memory: the totals, the milk to use first and any feed, no list.
    res.json(req.query.glance ? { ok: true, now: sum.now, total: sum.total, usable: sum.usable, soon: sum.soon, running: sum.running } : sum);
  });
  router.post('/api/watch/milk', express.json({ limit: '1kb' }), (req, res) => {
    if (!watchOk(req, res)) return;
    res.set('Cache-Control', 'no-store');
    const result = milkAction(store, req.body && typeof req.body === 'object' ? req.body : {});
    if (result.error) return res.status(result.status).json({ ...milkSummary(store), ok: false, message: result.error });
    for (const rec of result.recs) broadcast(store.put({ ...rec, by: 'parents', via: 'watch' }));
    res.json({ ...milkSummary(store), said: result.said });
  });

  // Reminders: each parents' phone leaves its subscription and its choices.
  router.post('/api/push/state', express.json({ limit: '4kb' }), (req, res) => {
    if (!needParents(req, res)) return;
    const sub = typeof req.body.endpoint === 'string' ? push.find(req.body.endpoint) : null;
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, key: push.publicKey(), id: sub ? sub.id : null, settings: sub ? sub.settings : null, defaults: createPush.DEFAULTS });
  });
  router.post('/api/push/subscribe', express.json({ limit: '8kb' }), (req, res) => {
    if (!needParents(req, res)) return;
    const sub = push.subscribe(req.role, req.body.subscription, req.body.settings);
    if (!sub) return res.status(400).json({ ok: false, message: 'That is not a push subscription.' });
    res.json({ ok: true, id: sub.id, settings: sub.settings });
  });
  router.post('/api/push/unsubscribe', express.json({ limit: '4kb' }), (req, res) => {
    if (!needParents(req, res)) return;
    res.json({ ok: true, gone: typeof req.body.endpoint === 'string' && push.unsubscribe(req.body.endpoint) });
  });

  // Photos: the phone resizes before sending; the server keeps the bytes as they come.
  router.post('/api/photos', express.raw({ type: Object.keys(IMAGE_TYPES), limit: '8mb' }), (req, res) => {
    if (!needParents(req, res)) return;
    const ext = IMAGE_TYPES[(req.get('content-type') || '').split(';')[0].trim()];
    if (!ext || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ ok: false, message: 'Send a JPEG, PNG or WebP body.' });
    const id = newId();
    let rec;
    try {
      fs.mkdirSync(store.photos, { recursive: true });
      fs.writeFileSync(path.join(store.photos, `${id}.${ext}`), req.body);
      rec = store.put({ id, type: 'photo', at: new Date().toISOString(), by: req.role, ext, w: num(Number(req.query.w)), h: num(Number(req.query.h)), bytes: req.body.length, ...SHAPES.photo(req.query) });
    } catch (error) { return res.status(500).json({ ok: false, message: `Could not keep the photo: ${error.message}` }); }
    broadcast(rec);
    res.json({ ok: true, record: rec });
  });
  router.get('/photos/:id', (req, res) => {
    if (!needRole(req, res)) return;
    const rec = store.records.get(req.params.id);
    if (!rec || rec.type !== 'photo' || rec.deleted || (req.role !== 'parents' && !forFamily(rec))) return res.status(404).end();
    res.set('Cache-Control', 'private, max-age=31536000, immutable');
    res.sendFile(path.join(store.photos, `${rec.id}.${rec.ext}`));
  });

  // The site itself. The page is never cached; tagged css and js may be.
  router.use('/assets/fonts', express.static(fonts, { immutable: true, maxAge: '1y' }));
  router.use(express.static(site, { index: 'index.html', setHeaders: (res, file) => { if (file.endsWith('.html') || file.endsWith('.webmanifest') || file.endsWith('sw.js')) res.set('Cache-Control', 'no-cache'); } }));
  router.use((req, res) => res.status(404).type('text/plain').send('Not here.'));

  function broadcast(rec) {
    if (!nsp) return;
    nsp.to('parents').emit('maia:record', rec);
    if (forFamily(rec)) nsp.to('family').emit('maia:record', rec);
  }
  // Live updates between the two phones, on the socket.io namespace /maia.
  function attach(io) {
    nsp = io.of('/maia');
    nsp.use((socket, next) => {
      const role = roleOf(socket.request, readSecrets(secretsFile));
      if (!role) return next(new Error('unauthorized'));
      socket.data.role = role;
      next();
    });
    nsp.on('connection', socket => { socket.join(socket.data.role); });
    push.start();
    return nsp;
  }

  const middleware = (req, res, next) => (isHost(req) ? router(req, res, next) : next());
  return { middleware, router, attach, store, push, isHost, FACTS, HOSTS, readSecrets: () => readSecrets(secretsFile), roleOf: req => roleOf(req, readSecrets(secretsFile)), cookieFor: role => cookieFor(role, readSecrets(secretsFile), true) };
};

module.exports.FACTS = FACTS;
module.exports.openStore = openStore;
module.exports.forFamily = forFamily;
module.exports.SHAPES = SHAPES;
module.exports.PLACES = PLACES;
module.exports.sign = sign;
module.exports.EMOJI = EMOJI;
module.exports.watchSummary = watchSummary;
module.exports.watchAction = watchAction;
module.exports.milkSummary = milkSummary;
module.exports.milkAction = milkAction;
module.exports.remindersLive = remindersLive;
