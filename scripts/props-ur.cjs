'use strict';

// Property checks for the Royal Game of Ur's shared board, and for the house's
// socket server it runs on: each fixed bug written as a rule that must hold
// for whatever a client sends. It talks to a server of its own over
// socket.io, as the pages do (socket.io-client from the test tools folder),
// and starts a fresh one whenever a case stops it, so each case is judged alone.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { fc, need, prop, finish, freePort } = require('./props-tools.cjs');

let PORT = 0;
const { io } = need('socket.io-client');
let server = null, exited = null, stderr = '', sockets = [];

async function boot() {
  for (const s of sockets) s.close();
  sockets = [];
  if (server && exited === null) server.kill();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ur-props-'));
  exited = null; stderr = ''; PORT = await freePort();
  // The house's server mounts Maïa too: give it a data folder of its own and no reminders.
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), MAIA_DATA: scratch, MAIA_SECRETS: path.join(scratch, 'none.json'), MAIA_PUSH: 'off', INVOCATION_ID: '' }, stdio: ['ignore', 'ignore', 'pipe'] });
  server.stderr.on('data', d => { stderr += d; });
  server.on('exit', code => { exited = code; });
  const ping = () => new Promise((ok, no) => http.get(`http://127.0.0.1:${PORT}/`, r => { r.resume(); ok(); }).on('error', no));
  for (let i = 0; i < 80; i++) { try { await ping(); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
}
const connect = () => new Promise((ok, no) => { const s = io(`http://127.0.0.1:${PORT}`, { transports: ['websocket'], reconnection: false, forceNew: true }); s.on('connect', () => { sockets.push(s); ok(s); }); s.on('connect_error', no); });
const why = () => (stderr.split('\n').find(l => /Error/.test(l)) || stderr.slice(-300)).trim();
const alive = () => assert.equal(exited, null, `the server stopped: ${why()}`);
const pieces = s => new Promise((ok, no) => {
  const t = setTimeout(() => no(new Error(`no answer${exited !== null ? `: the server stopped (${why()})` : ''}`)), 2000);
  s.once('getUrPieces', p => { clearTimeout(t); ok(p); }); s.emit('getUrPieces');
});
// A running server and two players, fresh after a case that stopped it.
let players = null;
async function ready() {
  if (!players || exited !== null) { await boot(); players = [await connect(), await connect()]; }
  return players;
}
const inside = p => typeof p.x === 'number' && typeof p.y === 'number' && p.x >= 0 && p.x <= 800 && p.y >= 0 && p.y <= 800;

(async () => {
  console.log('Ur and the house socket server, whatever a client sends');

  // 25cf730: a player could drag a pawn off the board. Whatever a client
  // sends, every pawn stays on the 800 × 800 board, the one it named is the
  // only one that moves, and the server keeps running. (A fractional index
  // used to stop the whole server: pieceArray[1.5] is undefined.)
  const coord = fc.oneof(fc.integer({ min: -5000, max: 5000 }), fc.double(), fc.constantFrom(0, 800, -0, 1e308), fc.string({ maxLength: 4 }), fc.constant(null), fc.boolean(), fc.array(fc.integer(), { maxLength: 2 }));
  const index = fc.oneof(fc.integer({ min: -2, max: 16 }), fc.double({ min: -1, max: 15 }), fc.constantFrom('1', '0x1', '', null, '__proto__', 'length'));
  await prop('every pawn stays on the board, whatever a client sends', fc.asyncProperty(index, coord, coord, async (i, x, y) => {
    const [mover, watcher] = await ready();
    const before = await pieces(watcher);
    const heard = new Promise(ok => { watcher.once('movingUrPiece', d => ok(d)); setTimeout(() => ok(null), 60); });
    mover.emit('movingUrPiece', { index: i, x, y });
    const said = await heard;
    const after = await pieces(watcher).catch(e => { alive(); throw e; });
    for (const p of after) assert.ok(inside(p), `a pawn at ${JSON.stringify([p.x, p.y])}`);
    if (said) assert.ok(inside(said), `the other player is told ${JSON.stringify([said.x, said.y])}`);
    const moved = after.map((p, k) => (p.x !== before[k].x || p.y !== before[k].y ? k : -1)).filter(k => k >= 0);
    assert.ok(moved.length <= 1, `${moved.length} pawns moved`);
  }), 300);

  // The same fault anywhere: no message any client sends, to any event of the
  // house's socket server (Ur, the Valentine pages, Glyphs and Vitrine duels),
  // with or without a reply callback, stops the server.
  const events = ['mouse', 'movingUrPiece', 'getUrPieces', 'rollingUrDices', 'camera', 'marvinMove', 'jocelynMove',
    'glyphs:create', 'glyphs:join', 'glyphs:cast', 'glyphs:again', 'glyphs:leave',
    'vitrine:create', 'vitrine:join', 'vitrine:rejoin', 'vitrine:give', 'vitrine:place', 'vitrine:again', 'vitrine:leave'];
  const payload = fc.oneof(fc.constant(undefined), fc.constant(null), fc.anything({ maxDepth: 2 }), fc.record({ index: fc.integer({ min: -1, max: 20 }), isRolling: fc.boolean(), code: fc.string({ maxLength: 5 }), seat: fc.string({ maxLength: 8 }) }, { requiredKeys: [] }));
  await prop('no message from a client stops the server', fc.asyncProperty(fc.array(fc.tuple(fc.constantFrom(...events), fc.array(payload, { maxLength: 2 }), fc.boolean()), { minLength: 1, maxLength: 4 }), async calls => {
    const [client] = await ready();
    for (const [event, args, withAck] of calls) client.emit(event, ...args, ...(withAck ? [() => {}] : []));
    // The messages are handled in order: if the server still answers, none of them stopped it.
    const answered = await pieces(client).then(() => true, () => false);
    if (!answered) await new Promise(r => setTimeout(r, 300));
    alive();
  }), 200);

  for (const s of sockets) s.close();
  if (server) server.kill();
  finish('Ur properties');
})().catch(error => { console.error(error); if (server) server.kill(); process.exit(1); });
