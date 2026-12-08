'use strict';

// Property checks for the board home page (/board.html): each fixed bug
// written as a rule that must hold for any journey. The page lends its
// journeys to the checks as window.HouseBoard.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { fc, need, prop, finish, freePort } = require('./props-tools.cjs');

(async () => {
  const { chromium } = need('playwright');
  const PORT = await freePort(), scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'board-props-'));
  // The house's server mounts Maïa too: give it a data folder of its own and no reminders.
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), MAIA_DATA: scratch, MAIA_SECRETS: path.join(scratch, 'none.json'), MAIA_PUSH: 'off', INVOCATION_ID: '' }, stdio: 'ignore' });
  const ping = () => new Promise((ok, no) => http.get(`http://127.0.0.1:${PORT}/`, r => { r.resume(); ok(); }).on('error', no));
  for (let i = 0; i < 80; i++) { try { await ping(); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  const b = await chromium.launch();
  try {
    const page = await b.newPage({ viewport: { width: 1200, height: 800 } });
    await page.goto(`http://127.0.0.1:${PORT}/board.html`);
    await page.waitForFunction(() => window.HouseBoard);
    const places = ['hall', ...Object.keys(await page.evaluate(() => window.HouseBoard.routes))];
    console.log('The board, any journey');
    // What the page says of one journey, and of going by the hall instead.
    const trip = (from, to) => page.evaluate(([from, to]) => {
      const B = window.HouseBoard, j = B.journey(from, to);
      const dist = (p, c) => Math.hypot(p[0] - c[0], p[1] - c[1]);
      // The pawn crosses the hall's floor or a landing's straight; anywhere else a jump is a break in the walk.
      const floors = [[B.hall, B.hallR], ...Object.values(B.landings).map(c => [c, B.landingR])];
      const onFloor = p => floors.some(([c, r]) => dist(p, c) <= r + 5);
      const breaks = j.samples.slice(1).map((p, k) => [j.samples[k], p]).filter(([a, z]) => dist(a, z) > 40 && !(onFloor(a) && onFloor(z)));
      return {
        length: j.length, breaks: breaks.length, nearHall: Math.min(...j.samples.map(p => dist(p, B.hall))), hallR: B.hallR,
        viaHall: B.journey(from, 'hall').length + B.journey('hall', to).length, back: B.journey(to, from).length,
        shared: from !== 'hall' && to !== 'hall' && B.routes[from][0] === B.routes[to][0],
      };
    }, [from, to]);
    const pairs = fc.tuple(fc.constantFrom(...places), fc.constantFrom(...places)).filter(([a, z]) => a !== z);

    // 7c6bd25: a journey between two rooms went back to the hall even when
    // they share a way, so Musical Mining to Vitrine walked down the stairs
    // and up again. It turns at the fork it shares: shorter than by the hall
    // and never near it; rooms that share nothing meet in the hall.
    await prop('a journey turns at the fork it shares with the destination, never further back', fc.asyncProperty(pairs, async ([from, to]) => {
      const t = await trip(from, to);
      if (t.shared) {
        assert.ok(t.length < t.viaHall - 1, `${from} → ${to}: ${Math.round(t.length)} px, by the hall ${Math.round(t.viaHall)}`);
        assert.ok(t.nearHall > t.hallR + 100, `${from} → ${to} comes within ${Math.round(t.nearHall)} px of the hall`);
      } else assert.ok(t.nearHall <= t.hallR + 5, `${from} → ${to} never reaches the hall`);
    }), 120);
    await prop('a journey is one unbroken walk, the same length both ways', fc.asyncProperty(pairs, async ([from, to]) => {
      const t = await trip(from, to);
      assert.equal(t.breaks, 0, `${from} → ${to} jumps ${t.breaks} times off the floors`);
      assert.ok(Math.abs(t.length - t.back) < 1, `${from} → ${to} is ${Math.round(t.length)} px, back ${Math.round(t.back)}`);
    }), 120);
  } finally { await b.close(); server.kill(); }
  finish('Board properties');
})().catch(error => { console.error(error); process.exit(1); });
