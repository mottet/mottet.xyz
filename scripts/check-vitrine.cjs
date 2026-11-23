'use strict';

// Vitrine checks. `--unit` runs the rules and the house's play in Node alone;
// without it the browser check follows, against a running server
// (HOUSE_BASE_URL, default http://127.0.0.1:8080, which must have
// vitrine-server.js attached) with Playwright resolved from HOUSE_TEST_TOOLS.
const assert = require('node:assert/strict');
const path = require('node:path');
const R = require('../public/vitrine-rules.js');

function seeded(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}

function unit() {
  // Sixteen distinct vases, every pair of traits present eight times.
  assert.equal(new Set(R.PIECES.map(R.name)).size, 16);
  for (const t of R.TRAITS) assert.equal(R.PIECES.filter(p => p & t.bit).length, 8);

  // A line wins on a shared "yes" trait and on a shared "no" trait.
  const board = Array(16).fill(null);
  [1, 3, 5].forEach((p, i) => { board[i] = p; }); // tall and empty, like the fourth
  board[3] = 7;
  assert.deepEqual(R.winsAt(board, 3, false)[0].traits, ['tall', 'empty']);
  const empties = Array(16).fill(null);
  [0, 1, 2, 3].forEach((p, i) => { empties[i * 4] = p; }); // a column: all round, none with a lily
  assert.deepEqual(R.winsAt(empties, 12, false)[0].traits.sort(), ['empty', 'round'].sort());
  // Nothing shared, nothing won.
  const mixed = Array(16).fill(null);
  [0, 15, 3, 12].forEach((p, i) => { mixed[i] = p; });
  assert.equal(R.winsAt(mixed, 3, false).length, 0);
  // Squares only count under the house rule.
  const square = Array(16).fill(null);
  [[0, 1], [1, 3], [4, 5], [5, 7]].forEach(([cell, p]) => { square[cell] = p; });
  assert.equal(R.winsAt(square, 5, false).length, 0);
  assert.deepEqual(R.winsAt(square, 5, true)[0].cells, [0, 1, 4, 5]);

  // The turn order and refusals.
  const g = R.newGame({ first: 1 });
  assert.ok(R.give(g, 0, 3), 'out of turn');
  assert.equal(R.give(g, 1, 3), null);
  assert.ok(R.give(g, 0, 4), 'the placer cannot also choose first');
  assert.ok(R.place(g, 1, 0), 'the giver does not place');
  assert.equal(R.place(g, 0, 6), null);
  assert.equal(g.phase, 'give'); assert.equal(g.turn, 0);
  assert.ok(R.give(g, 0, 3), 'a vase that is gone cannot be given again');
  assert.ok(R.place({ ...g, phase: 'place', hand: 2, turn: 0 }, 0, 6), 'a taken niche');

  // The house takes a win when it has one and never hands one over while a
  // safe vase remains.
  const random = seeded(7);
  for (let game = 0; game < 40; game++) {
    const s = R.newGame({ squares: game % 2 === 1, first: game % 2 });
    let planned = null;
    while (s.phase !== 'over') {
      if (s.phase === 'give') {
        const safe = s.pool.filter(p => !R.winningCells(s.board.slice(), p, s.squares).length);
        const piece = s.turn === 0 && planned != null && s.pool.includes(planned) ? planned : s.turn === 0 ? R.chooseGive(s, 'sharp', random) : s.pool[Math.floor(random() * s.pool.length)];
        if (s.turn === 0 && safe.length) assert.ok(safe.includes(piece), 'the sharp house handed over a win');
        planned = null;
        R.give(s, s.turn, piece);
      } else if (s.turn === 0) {
        const wins = R.winningCells(s.board.slice(), s.hand, s.squares);
        const move = R.choosePlace(s, 'sharp', random);
        if (wins.length) assert.ok(wins.includes(move.cell), 'the sharp house missed a win');
        planned = move.give;
        R.place(s, 0, move.cell);
      } else {
        const open = s.board.map((p, i) => p == null ? i : -1).filter(i => i >= 0);
        R.place(s, 1, open[Math.floor(random() * open.length)]);
      }
    }
  }

  // The exact search finds the forced line at the end and stays quick.
  const late = R.newGame({ first: 0 });
  const order = [0, 15, 3, 12, 5, 10, 6, 9, 1, 14];
  const random2 = seeded(3);
  for (const piece of order) {
    R.give(late, late.turn, piece);
    const open = late.board.map((p, i) => p == null ? i : -1).filter(i => i >= 0);
    const safe = open.filter(cell => { late.board[cell] = piece; const won = R.winsAt(late.board, cell, false).length; late.board[cell] = null; return !won; });
    R.place(late, late.turn, safe.length ? safe[Math.floor(random2() * safe.length)] : open[0]);
    if (late.phase === 'over') break;
  }
  if (late.phase === 'give') {
    R.give(late, late.turn, late.pool[0]);
    const started = Date.now();
    const move = R.choosePlace(late, 'sharp');
    assert.ok(Date.now() - started < 3000, 'the house thinks in under three seconds');
    assert.ok(Number.isInteger(move.cell));
  }
  console.log('PASS rules: traits, lines, squares, turn order, refusals; the house takes wins and never hands one over while a safe vase remains');
}

async function browser() {
  const tools = process.env.HOUSE_TEST_TOOLS;
  const { chromium } = require(tools ? path.join(tools, 'playwright') : 'playwright');
  const base = (process.env.HOUSE_BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
  const run = await chromium.launch();
  const errors = [];
  const open = async viewport => {
    const page = await (await run.newContext({ viewport })).newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('dialog', dialog => dialog.accept());
    return page;
  };
  // Plays whatever move the page offers: a vase from the shelf, or a niche.
  const act = async page => {
    const slot = await page.$('.v-slot.is-open');
    if (slot) { await slot.click(); await page.click('#confirm'); return true; }
    const niche = await page.$('.v-niche.is-open');
    if (niche) { await niche.click(); await page.click('#confirm'); return true; }
    return false;
  };
  const over = page => page.$eval('#again', e => !e.hidden);
  try {
    // Against the house: the house answers every move until the game ends.
    const solo = await open({ width: 1280, height: 900 });
    await solo.goto(base + '/vitrine.html');
    await solo.locator('.house-room-nav').waitFor();
    await solo.click('[data-start=house][data-level=gentle]');
    for (let i = 0; i < 80 && !(await over(solo)); i++) if (!(await act(solo))) await solo.waitForTimeout(250);
    assert.ok(await over(solo), 'a game against the house ends');
    assert.match(await solo.$eval('#status', e => e.textContent), /win|draw/i);

    // Two at one cabinet, on a phone.
    const phone = await open({ width: 390, height: 844 });
    await phone.goto(base + '/vitrine.html');
    await phone.click('[data-start=local]');
    for (let i = 0; i < 40 && !(await over(phone)); i++) await act(phone);
    assert.ok(await over(phone));
    const width = await phone.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(width <= 390, `no sideways scroll on a phone (${width}px)`);

    // Online: one opens a table, the other follows the link; a reload mid-game
    // takes the seat back; both see the same winner.
    const host = await open({ width: 1280, height: 900 }), guest = await open({ width: 390, height: 844 });
    await host.goto(base + '/vitrine.html');
    await host.click('#host');
    await host.waitForFunction(() => /^[A-Z]{4}$/.test(document.getElementById('online-code').textContent));
    const code = await host.$eval('#online-code', e => e.textContent);
    await guest.goto(`${base}/vitrine.html#table=${code}`);
    await guest.waitForSelector('#play:not([hidden])');
    await host.waitForSelector('#play:not([hidden])');
    let reloaded = false;
    for (let i = 0; i < 80 && !(await over(host)); i++) {
      const moved = (await act(host)) | (await act(guest));
      if (i === 3 && !reloaded) { reloaded = true; await guest.reload(); await guest.waitForSelector('#play:not([hidden])'); }
      if (!moved) await host.waitForTimeout(200);
    }
    await guest.waitForFunction(() => !document.getElementById('again').hidden);
    const [said, heard] = [await host.$eval('#status', e => e.textContent), await guest.$eval('#status', e => e.textContent)];
    assert.ok(/^You win/.test(said) ? /^Your friend wins/.test(heard) : /^You win/.test(heard) ? /^Your friend wins/.test(said) : /draw/.test(said) && /draw/.test(heard), `both sides agree: "${said}" / "${heard}"`);
    await guest.click('#newgame');
    await host.waitForFunction(() => /left/.test(document.getElementById('online-status').textContent));
    assert.deepEqual(errors, []);
    console.log('PASS browser: a game against the house, two at one cabinet on a phone with no sideways scroll, an online game with a reload mid-game, and no JavaScript errors');
  } finally {
    await run.close();
  }
}

(async () => {
  unit();
  if (!process.argv.includes('--unit')) await browser();
})().catch(error => { console.error(error); process.exitCode = 1; });
