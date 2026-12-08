'use strict';

// Runs every property check, one after another, each in its own process with
// the same seed. Exits 1 if any of them fails. Arguments go to each script
// (`--unit` keeps to the parts that need no browser where a script has them).
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const seed = process.env.PROPS_SEED || String(Date.now() % 2147483647);
const scripts = ['props-maia.cjs', 'props-flux.cjs', 'props-ur.cjs', 'props-board.cjs', 'props-glyphs.cjs', 'props-house.cjs'];
const failed = [];
for (const name of scripts) {
  const r = spawnSync(process.execPath, [path.join(__dirname, name), ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, PROPS_SEED: seed } });
  if (r.status !== 0) failed.push(name);
}
console.log(failed.length ? `FAIL properties in ${failed.join(', ')} (PROPS_SEED=${seed})` : `PASS every property (seed ${seed})`);
process.exitCode = failed.length ? 1 : 0;
