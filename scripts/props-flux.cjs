'use strict';

// Property checks for Flux: each fixed bug written as a rule that must hold
// for any view of the committed release (flux/graph), tried on many made-up
// views. The commit that fixed it is named beside each.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { fc, need, prop, finish, freePort } = require('./props-tools.cjs');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const dir = path.join(ROOT, 'flux', 'graph');
const read = file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));

(async () => {
  if (!fs.existsSync(path.join(dir, 'index.json'))) { console.log('No release in flux/graph: build one with npm run flux:build.'); process.exit(1); }
  const { Model } = await import(path.join(ROOT, 'flux', 'js', 'model.js'));
  const { buildView } = await import(path.join(ROOT, 'flux', 'js', 'view.js'));
  const index = read('index.json');
  const model = new Model(read(index.shards.nodes));
  const keys = Object.keys(index.shards.edges);
  for (const key of keys) model.addEdges(key, read(index.shards.edges[key]));
  const rootOf = basis => (index.bases[basis] && index.bases[basis].root) || 'S13';
  // The hub nodes of a key that carry totals: what a view may expand or focus.
  const hubNodes = new Map(keys.map(key => {
    const basis = key.split('/')[1], root = rootOf(basis);
    return [key, [...model.nodes.values()].filter(n => n.totals && n.totals[key] && model.isHub(n.id, root) && !model.isPool(n.id)).map(n => n.id)];
  }));

  // Any view the page can ask for: a year and basis of the release, a hub
  // level, some branches open, operations shown or not, perhaps a focus.
  const viewArb = fc.constantFrom(...keys).chain(key => {
    const nodes = hubNodes.get(key);
    return fc.record({
      key: fc.constant(key),
      hubLevel: fc.integer({ min: 0, max: 3 }),
      expanded: fc.subarray(nodes, { maxLength: 5 }),
      ops: fc.boolean(),
      focus: fc.option(fc.constantFrom(...nodes), { freq: 3 }),
    });
  });
  const viewOf = v => {
    const [year, basis] = v.key.split('/');
    const state = { year: Number(year), basis, hubLevel: v.hubLevel, expanded: v.expanded, ops: v.ops, focus: v.focus };
    return { state, view: buildView(model, state, { root: rootOf(basis), pooled: Boolean(index.bases[basis] && index.bases[basis].pooled) }) };
  };

  console.log('Flux, any view of the release');

  // 24444f2: a parent flipped from a surplus to a deficit misled the signs of
  // its children, and a pool under the hub passed for a refinement of it, so
  // some cuts did not add up. Any cut through the hub tree adds up to the
  // official totals: what flows in and out of each hub node. (The same rule
  // found the pool passing for a refinement again in the focus walk.)
  const balances = v => {
    const { state, view } = viewOf(v);
    assert.ok(view, 'the view builds');
    const key = `${state.year}/${state.basis}`;
    for (const n of view.nodes.filter(x => x.column === 1 && !x.unsplit && !x.synthetic)) {
      const stored = model.node(n.base).totals && model.node(n.base).totals[key]; if (!stored) continue;
      // A budget's receipts are not earmarked: any line below the State is paid what it spends.
      const t = index.bases[state.basis].pooled && n.base !== rootOf(state.basis) ? { in: stored.out, out: stored.out } : stored;
      // Its "non ventilé" block is part of it, unless the node pays it credits as a line of its own (an opened budget).
      const rest = `apu:${n.base}.*`, own = !view.ribbons.some(r => r.from === n.id && r.to === rest);
      const into = view.ribbons.filter(r => r.to === n.id || (own && r.to === rest));
      const outOf = view.ribbons.filter(r => r.from === n.id || (own && r.from === rest));
      const sum = list => list.reduce((s, r) => s + r.keur, 0);
      assert.ok(Math.abs(sum(into) - t.in) <= into.length, `${n.base}: in ${sum(into)} k€ drawn, ${t.in} stored`);
      assert.ok(Math.abs(sum(outOf) - t.out) <= outOf.length, `${n.base}: out ${sum(outOf)} k€ drawn, ${t.out} stored`);
    }
  };
  await prop('every hub node of any view gets in and gives out exactly its stored totals', fc.property(viewArb.map(v => ({ ...v, ops: false })), balances), 400);
  await prop('the same with operations shown', fc.property(viewArb.map(v => ({ ...v, ops: true })), balances), 200, {
    known: 'with operations, a consolidated edge is walked into its split by counterpart, which is gross: capital transfers (D9) to and from S13 in sna come out 15.8 Md€ too big in 2024. The pipeline needs a consolidation child, or the walk must not take that split at the consolidated level.',
  });

  if (!process.argv.includes('--unit')) await browser(index, hubNodes, keys);
  finish('Flux properties');
})().catch(error => { console.error(error); process.exit(1); });

// 33baea1: on a phone the labels had to fit inside the bars, so most were cut
// or missing. At any width, a bar tall enough for a label has one, and no
// label runs past the edge of the screen.
async function browser(index, hubNodes, keys) {
  console.log('Flux, the page at any width');
  const { chromium } = need('playwright');
  const PORT = await freePort(), scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'flux-props-'));
  // The house's server mounts Maïa too: give it a data folder of its own and no reminders.
  const server = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), MAIA_DATA: scratch, MAIA_SECRETS: path.join(scratch, 'none.json'), MAIA_PUSH: 'off', INVOCATION_ID: '' }, stdio: 'ignore' });
  const ping = () => new Promise((ok, no) => http.get(`http://127.0.0.1:${PORT}/`, r => { r.resume(); ok(); }).on('error', no));
  for (let i = 0; i < 60; i++) { try { await ping(); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  const b = await chromium.launch();
  try {
    const pageArb = fc.constantFrom(...keys).chain(key => fc.record({
      key: fc.constant(key), width: fc.integer({ min: 320, max: 1400 }), height: fc.integer({ min: 560, max: 1000 }),
      hubLevel: fc.integer({ min: 0, max: 2 }), zoom: fc.constantFrom(1, 1.5, 2.5),
      focus: fc.option(fc.constantFrom(...hubNodes.get(key).slice(0, 200)), { freq: 4 }),
    }));
    await prop('at any width, every bar tall enough for a label has one, inside the screen', fc.asyncProperty(pageArb, async v => {
      const [year, basis] = v.key.split('/');
      const ctx = await b.newContext({ viewport: { width: v.width, height: v.height }, isMobile: v.width < 700, hasTouch: v.width < 700 });
      const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
      const q = new URLSearchParams({ b: basis, a: year, h: String(v.hubLevel), ...(v.zoom > 1 ? { z: String(v.zoom) } : {}), ...(v.focus ? { f: v.focus } : {}) });
      await page.goto(`http://flux.localhost:${PORT}/?${q}`, { waitUntil: 'networkidle' });
      await page.waitForSelector('.chart .node'); await page.waitForTimeout(900);
      const bad = await page.evaluate(() => {
        const out = [], W = document.documentElement.clientWidth;
        for (const g of document.querySelectorAll('.chart .node')) {
          const bar = g.querySelector('.bar').getBoundingClientRect(), label = g.querySelector('.label');
          const name = g.getAttribute('aria-label');
          if (bar.height < 11 || bar.bottom < 0 || bar.top > innerHeight) continue; // too thin for a label, or scrolled away
          if (label.style.display === 'none' || !label.textContent.trim()) { out.push(`missing: ${name} (${Math.round(bar.height)} px)`); continue; }
          const r = label.getBoundingClientRect();
          if (r.left < -1 || r.right > W + 1) out.push(`cut: "${label.textContent}" from ${Math.round(r.left)} to ${Math.round(r.right)} of ${W}`);
        }
        return out.slice(0, 4);
      });
      await ctx.close();
      assert.deepEqual(errors, []);
      assert.deepEqual(bad, []);
    }), 25);
  } finally { await b.close(); server.kill(); }
}

