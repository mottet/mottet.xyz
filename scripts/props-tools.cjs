'use strict';

// What the property checks share. fast-check and Playwright live in the test
// tools folder (HOUSE_TEST_TOOLS, a node_modules folder), not in the site's own
// dependencies. PROPS_SEED replays a failure, PROPS_RUNS scales every property
// (1 is the default; 0.2 for a quick pass, 5 for a long hunt).
const path = require('node:path');

const tools = process.env.HOUSE_TEST_TOOLS || process.env.UR_BUILD_TOOLS;
function need(name) {
  try { return require(tools ? path.join(tools, name) : name); } catch (error) {
    throw new Error(`Set HOUSE_TEST_TOOLS to a node_modules folder holding ${name} (npm i ${name} there).`);
  }
}
const fc = need('fast-check');
const seed = process.env.PROPS_SEED ? Number(process.env.PROPS_SEED) : Date.now() % 2147483647;
const scale = process.env.PROPS_RUNS ? Number(process.env.PROPS_RUNS) : 1;

// One property: its name says which bug it keeps away. A failure prints the
// smallest case fast-check found and the seed to replay it. `known` marks a
// fault found and not fixed yet: its failure is reported but does not fail the
// run, and the day it holds the run says so, so the mark can go.
const results = [];
async function prop(name, property, runs = 100, { known = null } = {}) {
  const numRuns = Math.max(1, Math.round(runs * scale));
  const t = Date.now();
  try {
    await fc.assert(property, { seed, numRuns, endOnFailure: false });
    results.push({ name, ok: true });
    console.log(`  ok   ${name} (${numRuns} runs, ${Date.now() - t} ms)${known ? `\n       it holds now: take off its known mark (${known})` : ''}`);
  } catch (error) {
    if (known) { results.push({ name, ok: true, known }); console.log(`  KNOWN ${name}\n       ${known}\n       ${String(error.message).split('\n').find(l => l.startsWith('Got ')) || ''}`); return; }
    results.push({ name, ok: false });
    console.log(`  FAIL ${name}\n${String(error.message).split('\n').slice(0, 30).map(l => `       ${l}`).join('\n')}`);
  }
}
// Ends the process: 1 if any property failed.
function finish(title) {
  const bad = results.filter(r => !r.ok), known = results.filter(r => r.known).length;
  console.log(`${bad.length ? 'FAIL' : 'PASS'} ${title}: ${results.length - bad.length - known} of ${results.length} properties hold${known ? `, ${known} known to fail` : ''} (seed ${seed}${bad.length ? `, replay with PROPS_SEED=${seed}` : ''})`);
  process.exitCode = bad.length ? 1 : 0;
}

// A port nobody listens on, from the system: a fixed one may already be a
// service of this machine, and a check would then talk to it.
const freePort = () => new Promise((ok, no) => {
  const srv = require('node:net').createServer();
  srv.unref(); srv.on('error', no);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => ok(port)); });
});

module.exports = { fc, need, prop, finish, seed, freePort };
