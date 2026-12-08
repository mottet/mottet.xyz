'use strict';

// Property checks for Maïa: each fixed bug written as a rule that must hold for
// any records, times or amounts, tried on many made-up cases. The commit that
// fixed it is named beside each. `--unit` runs the Node rules alone; the
// browser part starts its own server with its own data (never the live one).
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { fc, need, prop, finish, freePort } = require('./props-tools.cjs');
const Maia = require('../maia-server.js');
const Push = require('../maia-push.js');

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T0 = Date.parse('2026-11-10T08:00:00Z');
const iso = t => new Date(t).toISOString();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'maia-props-'));
const parents = [{ id: 'p1', role: 'parents', settings: { ...Push.DEFAULTS, vitamin: false, appointments: false, milk: false } }];
const recs = list => new Map(list.map(r => [r.id, r]));
const id = (k, i) => `${k}${String(i).padStart(8, '0')}`;

// ---- made-up records ---------------------------------------------------------

// Pauses as a feed gets them: one after another, each closed before the next,
// the last perhaps still open; offsets in minutes from the start.
const pausesArb = fc.array(fc.tuple(fc.integer({ min: 0, max: 60 }), fc.integer({ min: 1, max: 60 })), { maxLength: 4 })
  .chain(gaps => fc.boolean().map(open => ({ gaps, open })));
function withPauses(start, { gaps, open }) {
  const pauses = []; let at = start;
  gaps.forEach(([before, length], i) => {
    const s = at + before * MIN, e = s + length * MIN;
    pauses.push({ start: iso(s), end: open && i === gaps.length - 1 ? null : iso(e) });
    at = e;
  });
  return { pauses, after: at };
}

// The milk: containers walked through the moves the page allows, pumpings into
// them, bottles from them and milk thrown out, then a moment to look at it all.
const containerArb = fc.record({
  place: fc.constantFrom('room', 'fridge', 'freezer'),
  pumpedAt: fc.integer({ min: 0, max: 3 * DAY }),
  pumps: fc.array(fc.integer({ min: 5, max: 250 }), { minLength: 1, maxLength: 2 }),
  steps: fc.array(fc.tuple(fc.nat(), fc.integer({ min: MIN, max: 5 * DAY })), { maxLength: 4 }),
  thrown: fc.array(fc.integer({ min: 1, max: 150 }), { maxLength: 2 }),
});
const milkArb = fc.record({
  containers: fc.array(containerArb, { minLength: 1, maxLength: 4 }),
  bottles: fc.array(fc.record({ pick: fc.array(fc.tuple(fc.nat(), fc.integer({ min: 1, max: 200 })), { minLength: 1, maxLength: 2 }), at: fc.integer({ min: 0, max: 10 * DAY }) }), { maxLength: 3 }),
  now: fc.integer({ min: 0, max: 150 * DAY }),
});
function milkWorld({ containers, bottles, now }) {
  const out = [];
  const cs = containers.map((k, i) => {
    const c = { id: id('cont', i), type: 'milk', no: i + 1, place: k.place, moves: [], thrown: [], note: '' };
    let t = T0 + k.pumpedAt;
    k.pumps.forEach((ml, j) => out.push({ id: id(`pum${j}`, i), type: 'pump', at: iso(T0 + k.pumpedAt + j * HOUR), side: 'both', into: [{ c: c.id, ml }], note: '' }));
    for (const [pick, wait] of k.steps) {
      const can = Push.milkMoves(c);
      if (!can.length) break;
      t += wait;
      const to = can[pick % can.length];
      c.moves.push({ at: iso(t), to, from: c.place });
      c.place = to;
    }
    k.thrown.forEach((ml, j) => c.thrown.push({ at: iso(t + (j + 1) * MIN), ml }));
    out.push(c);
    return c;
  });
  bottles.forEach((b, i) => {
    const from = b.pick.map(([n, ml]) => ({ c: cs[n % cs.length].id, ml }));
    const ml = from.reduce((s, p) => s + p.ml, 0);
    out.push({ id: id('bott', i), type: 'feed', side: 'bottle', ml, drunk: null, from, formula: null, start: iso(T0 + b.at), end: iso(T0 + b.at + 10 * MIN), pauses: [], switches: [], note: '' });
  });
  return { records: out, now: T0 + now };
}
const usableAt = (l, now) => l.c.place !== 'freezer' && l.ready <= now && l.until > now;

async function unit() {
  console.log('Maïa, the rules in Node');

  // e943b6c, 84b6383: no feed for two and a half hours, then every thirty minutes
  // (it was every thirty-nine), and nothing after twelve hours.
  await prop('no-feed reminders: first at 2 h 30, then one per 30 min, none after 12 h', fc.property(
    fc.integer({ min: 0, max: 59 }), fc.integer({ min: 0, max: 13 * 60 }),
    (sec, minutes) => {
      const end = T0 + sec * 1000, now = end + minutes * MIN;
      const feed = { id: 'feed0001', type: 'feed', side: 'left', start: iso(end - 20 * MIN), end: iso(end) };
      const keys = Push.plan({ records: recs([feed]), subscriptions: parents, now }).map(r => r.key).filter(k => k.startsWith('nofeed'));
      const gap = now - end;
      const want = gap >= 2.5 * HOUR && gap < 12 * HOUR ? [`nofeed:feed0001:${Math.floor((gap - 2.5 * HOUR) / (30 * MIN))}`] : [];
      assert.deepEqual(keys, want);
    }), 300);

  // f13eb6e: a feed continued after a stop carries the gap as a finished pause;
  // the long-feed reminder rang at once because it counted it. An open pause counts.
  await prop('long-feed reminder: at 40 min of feeding, finished pauses left out, an open one counted', fc.property(
    pausesArb, fc.integer({ min: 0, max: 3 * 60 }),
    (p, minutes) => {
      const start = T0, { pauses, after } = withPauses(start, p), now = after + minutes * MIN;
      const feed = { id: 'feed0002', type: 'feed', side: 'right', start: iso(start), end: null, pauses };
      const rested = pauses.filter(x => x.end).reduce((s, x) => s + Date.parse(x.end) - Date.parse(x.start), 0);
      const rings = Push.plan({ records: recs([feed]), subscriptions: parents, now }).some(r => r.key === 'long:feed0002');
      assert.equal(rings, now - start - rested >= 40 * MIN);
    }), 300);

  // b95ffcc: a server started by hand on the live data kept reminding the
  // parents of a gap later feeds had closed. Only systemd, a check's own `send`
  // or MAIA_PUSH=on make one live, and MAIA_PUSH=off always wins.
  await prop('a hand-started server never sends reminders', fc.property(
    fc.record({ INVOCATION_ID: fc.option(fc.hexaString({ minLength: 1, maxLength: 8 }), { nil: undefined }), MAIA_PUSH: fc.option(fc.constantFrom('on', 'off', '', '1', 'ON', 'yes'), { nil: undefined }) }),
    fc.boolean(),
    (env, ownSend) => {
      const live = Maia.remindersLive(ownSend ? { send: () => {} } : {}, env);
      if (env.MAIA_PUSH === 'off') assert.equal(live, false, 'off wins');
      else if (!env.INVOCATION_ID && !ownSend && env.MAIA_PUSH !== 'on') assert.equal(live, false, 'a spare server stays quiet');
      else assert.equal(live, true);
    }), 300);
  {
    // What the server calls: start() (the half-minute timer) and journal(). A
    // direct tick() is the checks' own way in and is not gated.
    const dir = tmp(), store = Maia.openStore(dir); let sent = 0;
    await prop('a server that is not live sets no timer and tells no journal, whatever is due', fc.asyncProperty(
      fc.integer({ min: 0, max: 13 * 60 }), fc.boolean(), fc.boolean(),
      async (minutes, running, live) => {
        store.put({ id: 'feed0003', type: 'feed', side: 'left', start: iso(T0), end: running ? null : iso(T0 + 15 * MIN) });
        const push = Push({ dir, store, live, send: async () => { sent++; }, log: () => {} });
        push.subscribe('parents', { endpoint: 'https://push.example/spare-phone', keys: { p256dh: 'p', auth: 'a' } });
        const real = global.setInterval; let timers = 0;
        global.setInterval = (...a) => { timers++; return real(...a); };
        try { push.start(); } finally { global.setInterval = real; push.stop(); }
        sent = 0;
        await push.journal({ id: 'j1', title: 'x', text: '' }, 'someone'); await push.flush();
        assert.equal(timers, live ? 1 : 0, 'a timer only when live');
        assert.equal(sent, live ? 1 : 0, 'the journal told only when live');
      }), 60);
  }

  // aea1e78: thawing milk went into bottles; milk taken out of the cold could keep
  // longer than where it was. The watch and the reminders use these rules.
  await prop('a bottle from the watch only takes milk that is not frozen, thawed through and in date', fc.property(milkArb, fc.integer({ min: 10, max: 400 }), (w, ml) => {
    const { records, now } = milkWorld(w);
    const store = Maia.openStore(tmp());
    for (const r of records) store.put(r);
    const r = Maia.milkAction(store, { action: 'bottle', ml }, new Date(now));
    const stock = new Map(Push.milkStock(records).map(l => [l.c.id, l]));
    for (const p of r.recs[0].from) {
      const l = stock.get(p.c);
      assert.ok(l && usableAt(l, now), `#${l && l.c.no} in ${l && l.c.place}, ready ${l && iso(l.ready)}, until ${l && iso(l.until)}`);
      assert.ok(p.ml <= l.left);
    }
    assert.equal(r.recs[0].from.reduce((s, p) => s + p.ml, 0) <= ml, true);
  }), 200);
  await prop('taking milk out of the cold never makes it keep longer, and keeps 2 h at most', fc.property(milkArb, fc.integer({ min: 0, max: 3 * DAY }), (w, wait) => {
    const { records } = milkWorld(w);
    for (const c of records.filter(r => r.type === 'milk' && Push.milkMoves(r).includes('room'))) {
      const before = Push.milkStock(records.filter(r => r.type !== 'milk' || r.id === c.id).map(r => (r.id === c.id ? { ...r, thrown: [] } : r))).find(l => l.c.id === c.id);
      if (!before) continue;
      const last = Math.max(Date.parse(before.at), ...c.moves.map(m => Date.parse(m.at)));
      const t = last + wait;
      const out = { ...c, thrown: [], place: 'room', moves: [...c.moves, { at: iso(t), to: 'room', from: c.place }] };
      const after = Push.milkStock(records.filter(r => r.type !== 'milk' || r.id === c.id).map(r => (r.id === c.id ? out : r))).find(l => l.c.id === c.id);
      assert.ok(after.until <= before.until, 'never longer than where it was');
      assert.ok(after.until <= t + 2 * HOUR, 'two hours out');
      assert.ok(after.ready <= t, 'ready at once');
    }
  }), 200);
  await prop('thawing milk is ready exactly twelve hours after it left the freezer', fc.property(milkArb, w => {
    const { records } = milkWorld(w);
    for (const l of Push.milkStock(records)) {
      const thaw = [...l.c.moves].reverse().find(m => m.to === 'thawed');
      if (thaw && l.c.place === 'thawed') assert.equal(l.ready, Date.parse(thaw.at) + 12 * HOUR);
    }
  }), 200);
}

async function browser() {
  console.log('Maïa, the page');
  const { chromium } = need('playwright');
  const PORT = await freePort(), data = tmp(), secretsFile = path.join(tmp(), 'secrets.json');
  fs.writeFileSync(secretsFile, JSON.stringify({ parents: 'the-parents-word', family: 'the-family-word', cookieSecret: 'p'.repeat(40) }));
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), MAIA_DATA: data, MAIA_SECRETS: secretsFile, MAIA_PUSH: 'off', INVOCATION_ID: '' }, stdio: 'ignore' });
  const ping = () => new Promise((ok, no) => http.get(`http://127.0.0.1:${PORT}/`, r => { r.resume(); ok(); }).on('error', no));
  for (let i = 0; i < 60; i++) { try { await ping(); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  const b = await chromium.launch();
  try {
    const page = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://maia.localhost:${PORT}/`);
    await page.fill('input[name=password]', 'the-parents-word'); await page.click('[data-form=login] button[type=submit]');
    await page.waitForSelector('#view-today');
    // Runs a page action as a tap on a button carrying it would.
    const act = (action, recId) => page.evaluate(([a, i]) => { const btn = document.createElement('button'); btn.dataset.action = a; if (i) btn.dataset.id = i; btn.hidden = true; document.getElementById('app').append(btn); btn.click(); btn.remove(); }, [action, recId]);
    const post = rec => page.evaluate(r => fetch('/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) }).then(x => x.json()).then(x => x.record), rec);
    const closeDialogs = () => page.evaluate(() => document.querySelectorAll('dialog').forEach(d => d.close()));

    // 9efa54c: the strips drew the pauses as feeding. What a strip draws, the
    // sides it colours and the clock's minutes must be the same time.
    await prop('the strip draws exactly the time at the breast: no pause, nothing outside the feed, same total as the clock', fc.asyncProperty(
      pausesArb, fc.integer({ min: 1, max: 90 }), fc.integer({ min: -30, max: 30 }), fc.array(fc.integer({ min: 0, max: 200 }), { maxLength: 3 }), fc.boolean(),
      async (p, tail, startShift, switchAt, running) => {
        const start = T0, { pauses, after } = withPauses(start, p);
        const end = after + tail * MIN;
        // The start may have been edited later than a pause began, as the feed dialog allows.
        const f = { side: 'left', start: iso(start + startShift * MIN), end: running ? null : iso(end), pauses, switches: switchAt.sort((x, y) => x - y).map((m, i) => ({ at: iso(start + m * MIN), to: i % 2 ? 'left' : 'right' })) };
        if (!running && Date.parse(f.end) <= Date.parse(f.start)) return;
        const r = await page.evaluate(([feed, now]) => { const real = Date.now; Date.now = () => now; try { return { spans: window.MaiaApp.activeSpans(feed), sided: window.MaiaApp.sidedSpans(feed), ms: window.MaiaApp.feedMs(feed) }; } finally { Date.now = real; } }, [f, end]);
        const s = Date.parse(f.start), e = running ? end : Date.parse(f.end);
        const cuts = pauses.map(x => [Date.parse(x.start), x.end ? Date.parse(x.end) : e]);
        let last = -Infinity, total = 0;
        for (const [a, z] of r.spans) {
          assert.ok(a >= s && z <= e && a < z && a >= last, 'inside the feed, in order, apart');
          for (const [ps, pe] of cuts) assert.ok(z <= ps || a >= pe, 'no pause drawn');
          last = z; total += z - a;
        }
        assert.equal(total, r.ms, 'the strip and the clock agree');
        assert.equal(r.sided.reduce((x, [a, z]) => x + z - a, 0), total, 'the sides cover the same time');
      }), 300);

    // f0ddedb: the ml boxes took only multiples of 5, and a form that failed its
    // check did nothing on a phone. Every whole number in a box's range is taken,
    // and anything a form refuses is said.
    const bottleFeed = await post({ type: 'feed', side: 'bottle', ml: 62, drunk: null, from: [], formula: 62, start: iso(Date.now() - 20 * MIN), end: iso(Date.now() - 5 * MIN), note: '' });
    const cont = await post({ type: 'milk', no: 1, place: 'fridge', moves: [], thrown: [], note: '' });
    await post({ type: 'pump', at: iso(Date.now() - HOUR), side: 'both', into: [{ c: cont.id, ml: 120 }], note: '' });
    await page.evaluate(() => window.MaiaApp.render());
    const dialogs = [['add-pump'], ['start-bottle'], ['edit-feed', bottleFeed.id], ['edit-milk', cont.id], ['add-journal'], ['add-care'], ['add-appointment'], ['add-feed'], ['stop-feed', 'running']];
    let running = null;
    for (const [action, recId] of dialogs) {
      // Stopping a bottle of 62 ml asks what she drank, starting at 62: it could not be stopped at all.
      if (recId === 'running') running = await post({ type: 'feed', side: 'bottle', ml: 62, drunk: null, from: [], formula: 62, start: iso(Date.now() - 5 * MIN), end: null, note: '' });
      await page.evaluate(() => window.MaiaApp.render());
      await act(action, recId === 'running' ? running.id : recId);
      await page.waitForSelector('dialog');
      await prop(`${action}: every whole number within a number box's own range is accepted`, fc.asyncProperty(fc.double({ min: 0, max: 1, noNaN: true }), async u => {
        const bad = await page.evaluate(u => [...document.querySelectorAll('dialog input[type=number]:not([disabled])')].map(input => {
          const lo = Number(input.min || 0), hi = Number(input.max || 100000), v = Math.ceil(lo) + Math.floor(u * (Math.floor(hi) - Math.ceil(lo)));
          const old = input.value; input.value = String(v); const ok = input.checkValidity(); input.value = old;
          return ok ? null : `${input.name || input.dataset.k}=${v}: ${input.validationMessage}`;
        }).filter(Boolean), u);
        assert.deepEqual(bad, []);
      }), 60);
      await closeDialogs();
    }
    await post({ ...running, end: iso(Date.now()) });
    await prop('a form that will not save says why', fc.asyncProperty(fc.constantFrom(...dialogs.slice(0, 4)), fc.integer({ min: 2001, max: 99999 }), async ([action, recId], v) => {
      await act(action, recId); await page.waitForSelector('dialog');
      const said = await page.evaluate(async v => {
        document.querySelectorAll('.toast').forEach(t => t.remove());
        const input = document.querySelector('dialog input[type=number]:not([disabled])'); input.value = String(v);
        document.querySelector('dialog button[type=submit]').click();
        await new Promise(r => setTimeout(r, 50));
        return document.querySelector('.toast') ? document.querySelector('.toast').textContent : null;
      }, v);
      await closeDialogs();
      assert.ok(said, 'a toast says what is wrong');
    }), 20);

    // cae9228: an appointment's details could not shrink, so the page grew wider
    // than the phone and pushed the tab bar off screen. No text does that.
    const text = fc.oneof(fc.string({ unit: 'grapheme', maxLength: 120 }), fc.stringMatching(/^[A-Za-zéï]{30,90}$/), fc.webUrl());
    await prop('no title, place or note makes a tab wider than the phone', fc.asyncProperty(text, text, text, async (title, place, note) => {
      await post({ type: 'appointment', title: title || 'x', at: iso(Date.now() + DAY), place, note, done: false });
      await post({ type: 'milk', no: 7, place: 'fridge', moves: [], thrown: [], note, id: cont.id });
      await post({ ...bottleFeed, note });
      for (const tab of ['care', 'milk', 'feeds', 'today']) {
        await page.evaluate(t => { location.hash = `#${t}`; window.MaiaApp.render(); }, tab);
        // The page clips what overflows, so look for anything reaching past the edge.
        // A phone zooms out to fit a page wider than itself, so innerWidth grows with the fault: measure against the screen.
        const out = await page.evaluate(PHONE => {
          // Text that reaches past the edge is cut off; text in a box made to clip it (an ellipsis line) is meant to be.
          const clipped = el => { for (let e = el; e && e !== document.body; e = e.parentElement) if (getComputedStyle(e).overflowX !== 'visible') return true; return false; };
          const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), bad = [];
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            if (!n.textContent.trim() || clipped(n.parentElement) || n.parentElement.closest('dialog:not([open]),[hidden]')) continue;
            const range = document.createRange(); range.selectNodeContents(n);
            for (const r of range.getClientRects()) if (r.width && (r.right > PHONE + 1 || r.left < -1)) { bad.push(`"${n.textContent.slice(0, 40)}" to ${Math.round(r.right)}px`); break; }
          }
          // And no box past the edge: a row that will not shrink pushes the page wider than the phone.
          for (const el of document.querySelectorAll('body *')) {
            if (el.closest('svg,dialog:not([open]),[hidden]')) continue;
            const r = el.getBoundingClientRect();
            if (r.width && r.height && (r.right > PHONE + 1 || r.left < -1)) bad.push(`${el.tagName.toLowerCase()}.${el.className} to ${Math.round(r.right)}px`);
          }
          return bad.slice(0, 3);
        }, 390);
        assert.deepEqual(out, [], `#${tab} reaches past the phone's edge: ${out.join('; ')}`);
      }
    }), 15);

    // cae9228: the Feeds tab asked for an icon by a name the set did not have.
    // Every icon the page names is drawn.
    const names = [...new Set([...fs.readFileSync(path.join(__dirname, '..', 'maia', 'maia.js'), 'utf8').matchAll(/A\.icon\('([a-z-]+)'/g)].map(m => m[1]))];
    await prop('every icon the page asks for exists', fc.asyncProperty(fc.constantFrom(...names), async name => {
      assert.ok(await page.evaluate(n => /<path|<circle|<rect|<line|<polyline|<ellipse/.test(window.MaiaArt.icon(n)), name), name);
    }), names.length * 3);

    // aea1e78 and the rules being written twice: the page's stock and the
    // reminders' stock (maia-push.js, also the watch's) must say the same.
    await prop('the Milk tab and the watch and reminders count the same stock, and a bottle only takes usable milk', fc.asyncProperty(milkArb, async w => {
      const { records, now } = milkWorld(w);
      const page_ = await page.evaluate(([list, now]) => {
        const real = Date.now, saved = window.MaiaApp.state.records; Date.now = () => now;
        window.MaiaApp.state.records = new Map(list.map(r => [r.id, r]));
        try { return { stock: window.MaiaApp.stock().map(l => ({ id: l.c.id, left: l.left, ready: l.ready, until: l.until })), usable: window.MaiaApp.usable().map(l => l.c.id) }; } finally { Date.now = real; window.MaiaApp.state.records = saved; }
      }, [records, now]);
      const node = Push.milkStock(records).map(l => ({ id: l.c.id, left: l.left, ready: l.ready, until: l.until })).sort((a, z) => a.id.localeCompare(z.id));
      assert.deepEqual([...page_.stock].sort((a, z) => a.id.localeCompare(z.id)), node);
      assert.deepEqual([...page_.usable].sort(), Push.milkStock(records).filter(l => usableAt(l, now)).map(l => l.c.id).sort());
    }), 200);

    assert.deepEqual(errors, [], 'no page errors');
  } finally { await b.close(); server.kill(); }
}

(async () => {
  const which = process.argv.slice(2);
  if (!which.includes('--browser')) await unit();
  if (!which.includes('--unit')) await browser();
  finish('Maïa properties');
})().catch(error => { console.error(error); process.exit(1); });
