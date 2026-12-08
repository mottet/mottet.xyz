'use strict';

// Property checks for Glyphs: each fixed bug written as a rule that must hold
// at any screen size. One real round is played on a server of its own so the
// page draws its own badges; then the window takes many sizes.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { fc, need, prop, finish, freePort } = require('./props-tools.cjs');

(async () => {
  const { chromium } = need('playwright');
  const PORT = await freePort(), scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'glyphs-props-'));
  // The house's server mounts Maïa too: give it a data folder of its own and no reminders.
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), MAIA_DATA: scratch, MAIA_SECRETS: path.join(scratch, 'none.json'), MAIA_PUSH: 'off', INVOCATION_ID: '' }, stdio: 'ignore' });
  const ping = () => new Promise((ok, no) => http.get(`http://127.0.0.1:${PORT}/`, r => { r.resume(); ok(); }).on('error', no));
  for (let i = 0; i < 80; i++) { try { await ping(); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  const b = await chromium.launch();
  try {
    const page = await b.newPage({ viewport: { width: 1100, height: 1000 }, reducedMotion: 'reduce' });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${PORT}/glyphs.html`);
    await page.waitForFunction(() => window.glyphsDuel);
    // As the duel check does: the monster fumbles, the player casts a perfect Flame, the round shows its badges.
    await page.evaluate(() => {
      localStorage.setItem('glyphs-grimoire', JSON.stringify({ flame: { strokes: [[[.5, .1], [.9, .9], [.1, .9], [.5, .1]]], distance: 1.1, when: '2026-10-24T00:00:00.000Z' } }));
      window.GlyphsSpells.chooseSpell = () => 'fizzle';
      window.GlyphsSpells.monsterPower = () => 1;
      window.glyphsDuel.startDuel();
      window.GlyphsSpells.ROUND_SECONDS = 90;
    });
    await page.click('#begin');
    await page.waitForFunction(() => window.glyphsDuel.state.phase === 'drawing');
    const box = await page.locator('#sheet').boundingBox();
    const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
    const pts = [at(.5, .14), at(.86, .82), at(.14, .82), at(.5, .14)];
    await page.mouse.move(...pts[0]); await page.mouse.down();
    for (const p of pts.slice(1)) await page.mouse.move(...p, { steps: 5 });
    await page.mouse.up();
    await page.click('#cast');
    await page.waitForFunction(() => window.glyphsDuel.state.phase === 'between');
    assert.ok(await page.locator('#caster-foe [data-hits] li').count() > 0, 'the round drew its badges');
    // The page's own badges, to repeat for a round with more of them.
    const badges = await page.evaluate(() => [...document.querySelectorAll('[data-hits] li')].map(li => li.outerHTML));

    console.log('Glyphs, any screen');
    // ad4e161: the round's badges covered the casters' figures, and on a phone
    // the sound button floated over the arena. At any size, with up to four
    // badges a side, no badge covers a figure and the button keeps off the arena.
    await prop('at any size, no badge covers a figure and the sound button keeps off the arena', fc.asyncProperty(
      fc.integer({ min: 320, max: 1600 }), fc.integer({ min: 560, max: 1100 }), fc.integer({ min: 1, max: 4 }), fc.integer({ min: 1, max: 4 }), fc.double({ min: 0, max: 1, noNaN: true }),
      async (width, height, nYou, nFoe, scroll) => {
        await page.setViewportSize({ width, height });
        const bad = await page.evaluate(([badges, nYou, nFoe, scroll]) => {
          for (const [id, n] of [['caster-you', nYou], ['caster-foe', nFoe]]) document.querySelector(`#${id} [data-hits]`).innerHTML = Array.from({ length: n }, (_, k) => badges[k % badges.length]).join('');
          // Anywhere down the page: a button that stays put while the page scrolls ends up over the arena.
          scrollTo(0, scroll * (document.documentElement.scrollHeight - innerHeight));
          const out = [], meet = (a, z) => a.left < z.right - 1 && z.left < a.right - 1 && a.top < z.bottom - 1 && z.top < a.bottom - 1;
          const figures = [...document.querySelectorAll('.caster .portrait-figure')].map(f => f.getBoundingClientRect());
          for (const li of document.querySelectorAll('[data-hits] li')) {
            const r = li.getBoundingClientRect();
            if (!r.width) continue;
            figures.forEach((f, k) => { if (meet(r, f)) out.push(`badge "${li.textContent}" covers figure ${k} at ${innerWidth}×${innerHeight}`); });
          }
          const sound = document.getElementById('sound').getBoundingClientRect(), arena = document.querySelector('.arena').getBoundingClientRect();
          if (meet(sound, arena)) out.push(`the sound button sits on the arena at ${innerWidth}×${innerHeight}, scrolled ${Math.round(scrollY)} px`);
          return out.slice(0, 3);
        }, [badges, nYou, nFoe, scroll]);
        assert.deepEqual(bad, []);
      }), 80);
    assert.deepEqual(errors, [], 'no page errors');
  } finally { await b.close(); server.kill(); }
  finish('Glyphs properties');
})().catch(error => { console.error(error); process.exit(1); });
