'use strict';

// Draws the watch's sixteen vases with the site's own drawing (vase() in
// public/vitrine.js, with the gradients of public/vitrine.html) and renders
// them to PNG with headless Chrome into resources/drawables:
//
//   node art/build-art.cjs            (CHROME=/path/to/chrome to choose one)
//
// vase_0 … vase_15 are 42 x 66 (the site's 100 x 156 view box), sized for a
// 68 px niche; launcher_icon is the 70 px app icon, a tall jade faceted vase
// with a lily on velvet.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(__dirname, '..', 'resources', 'drawables');
const CHROME = process.env.CHROME || 'google-chrome';

// Lift vase() out of the page script rather than keep a second copy.
const page = fs.readFileSync(path.join(ROOT, 'public', 'vitrine.js'), 'utf8');
const from = page.indexOf('  const f = n =>'), to = page.indexOf('  // The key in');
if (from < 0 || to < from) throw new Error('vase() not found in public/vitrine.js: update the markers in build-art.cjs');
const R = require(path.join(ROOT, 'public', 'vitrine-rules.js'));
const vase = new Function('R', `${page.slice(from, to)}\nreturn vase;`)(R);
const html = fs.readFileSync(path.join(ROOT, 'public', 'vitrine.html'), 'utf8');
const defs = html.match(/<defs>[\s\S]*?<\/defs>/)[0];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vitrine-art-'));
function render(name, w, h, body, background = 'transparent') {
  const file = path.join(tmp, `${name}.html`);
  fs.writeFileSync(file, `<!doctype html><html><body style="margin:0;background:${background}">
    <svg width="0" height="0" style="position:absolute">${defs}</svg>${body}</body></html>`);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${w},${h}`,
    '--default-background-color=00000000', `--screenshot=${path.join(OUT, `${name}.png`)}`, `file://${file}`], { stdio: 'ignore' });
  console.log(`${name}.png ${w}x${h}`);
}

const sized = (piece, w, h) => vase(piece, { label: false }).replace('<svg ', `<svg width="${w}" height="${h}" style="display:block" `);
for (const piece of R.PIECES) render(`vase_${piece}`, 42, 66, sized(piece, 42, 66));
render('launcher_icon', 70, 70, `<div style="width:70px;height:70px;border-radius:50%;background:radial-gradient(circle at 50% 40%,#23382d,#172820 70%);display:flex;align-items:center;justify-content:center;box-shadow:inset 0 0 0 2px #c9ab6a">${sized(15, 38, 60)}</div>`);
fs.rmSync(tmp, { recursive: true, force: true });
