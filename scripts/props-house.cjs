'use strict';

// Property checks for the hall (the house's home page): each fixed bug written
// as a rule that must hold at any screen size, on either floor.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { fc, need, prop, finish, freePort } = require('./props-tools.cjs');

(async () => {
  const { chromium } = need('playwright');
  const PORT = await freePort(), scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'house-props-'));
  // The house's server mounts Maïa too: give it a data folder of its own and no reminders.
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), MAIA_DATA: scratch, MAIA_SECRETS: path.join(scratch, 'none.json'), MAIA_PUSH: 'off', INVOCATION_ID: '' }, stdio: 'ignore' });
  const ping = () => new Promise((ok, no) => http.get(`http://127.0.0.1:${PORT}/`, r => { r.resume(); ok(); }).on('error', no));
  for (let i = 0; i < 80; i++) { try { await ping(); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  const b = await chromium.launch();
  try {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const cameras = { landscape: '0 0 1200 680', portrait: '0 0 760 940' };
    let floorShown = null;
    console.log('The hall, any screen');
    // abff12b: the visit card was not sized from the screen, so the hall was
    // cut off. At any size from 700 px tall, on either floor, the whole hall
    // shows without scrolling, keeps its proportions and never scrolls sideways.
    await prop('at any size the whole hall shows, in proportion, without scrolling', fc.asyncProperty(
      fc.integer({ min: 320, max: 2200 }), fc.integer({ min: 700, max: 1400 }), fc.constantFrom('ground', 'first'),
      async (width, height, floor) => {
        await page.setViewportSize({ width, height });
        if (floor !== floorShown) { await page.goto(`http://127.0.0.1:${PORT}/#${floor}-floor`); floorShown = floor; }
        const camera = width < height ? 'portrait' : 'landscape';
        await page.waitForFunction(viewBox => document.querySelector('#house-illustration > svg')?.getAttribute('viewBox') === viewBox, cameras[camera], { timeout: 3000 });
        const s = await page.evaluate(() => {
          const stage = document.querySelector('.house-stage').getBoundingClientRect();
          const m = document.querySelector('#house-illustration > svg').getScreenCTM();
          return { ratio: stage.width / stage.height, sx: m.a, sy: m.d, bottom: document.querySelector('.house-visit').getBoundingClientRect().bottom, inner: innerHeight, sideways: document.documentElement.scrollWidth - innerWidth };
        });
        const [, , w, h] = cameras[camera].split(' ').map(Number);
        assert.ok(s.bottom <= s.inner + 0.5, `${width}×${height} ${floor}: the hall ends at ${Math.round(s.bottom)} px, below the screen`);
        assert.ok(Math.abs(s.ratio - w / h) < 0.0005 && Math.abs(s.sx - s.sy) < 1e-5, `${width}×${height}: the ${camera} hall is stretched`);
        assert.ok(s.sideways <= 0, `${width}×${height}: scrolls ${s.sideways} px sideways`);
      }), 60);
    assert.deepEqual(errors, [], 'no page errors');
  } finally { await b.close(); server.kill(); }
  finish('Hall properties');
})().catch(error => { console.error(error); process.exit(1); });
