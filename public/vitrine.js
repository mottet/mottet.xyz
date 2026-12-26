'use strict';

// Vitrine: the page. The rules live in vitrine-rules.js; online games are kept
// by vitrine-server.js and the house thinks in vitrine-worker.js.
(() => {
  const R = window.VitrineRules;
  const $ = id => document.getElementById(id);
  const cabinet = $('cabinet'), shelf = $('shelf'), statusLine = $('status'), scoreBox = $('score');
  const confirmButton = $('confirm'), againButton = $('again'), guide = $('guide'), squaresBox = $('squares');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ---- Drawing the vases -------------------------------------------------
  // Tall or short, amber or jade, round or faceted, a lily or empty. The four
  // traits stay legible at thumbnail size: height, colour and lightness,
  // silhouette, and what rises from the mouth.
  const f = n => Number(n.toFixed(1));
  function vase(piece, { className = '', label = true } = {}) {
    const tall = piece & 1, jade = piece & 2, faceted = piece & 4, lily = piece & 8;
    const H = tall ? 116 : 72, top = 136 - H;
    const fill = jade ? 'url(#v-jade)' : 'url(#v-amber)';
    const stroke = jade ? '#10291f' : '#5e3310';
    let body, details, rim, foot;
    if (faceted) {
      // A cut-glass prism: straight sides, sharp shoulders, three flat faces
      // lit left, plain front, shaded right.
      const w = 24, n = 11, neck = top + 8, shoulder = top + 22;
      body = `M${50 - n} ${top + 2}V${neck}L${50 - w} ${shoulder}V136H${50 + w}V${shoulder}L${50 + n} ${neck}V${top + 2}Z`;
      const l = 50 - w * .5, r = 50 + w * .5, nl = 50 - n * .45, nr = 50 + n * .45;
      details = `<path d="M${50 - n} ${neck}L${50 - w} ${shoulder}V136H${l}V${shoulder}L${nl} ${neck}Z" fill="#fff" opacity=".38"/>
        <path d="M${50 + n} ${neck}L${50 + w} ${shoulder}V136H${r}V${shoulder}L${nr} ${neck}Z" fill="#000" opacity=".28"/>
        <path d="M${nl} ${neck}L${l} ${shoulder}V136M${nr} ${neck}L${r} ${shoulder}V136M${50 - w} ${shoulder}H${50 + w}M${50 - n} ${neck}H${50 + n}" fill="none" stroke="${stroke}" stroke-width="1.3" stroke-linejoin="round"/>`;
      rim = n + 2; foot = w + 1;
    } else {
      // A globe on a neck: tall ones are bottles, short ones squat bowls.
      const radius = 30, n = 7, cy = 136 - radius, joint = f(cy - Math.sqrt(radius * radius - n * n));
      body = `M${50 - n} ${top + 2}V${joint}A${radius} ${radius} 0 1 0 ${50 + n} ${joint}V${top + 2}Z`;
      details = `<path d="M${50 - radius * .62} ${f(cy - radius * .42)}A${radius * .78} ${radius * .78} 0 0 0 ${50 - radius * .5} ${f(cy + radius * .55)}" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".5"/>
        <circle cx="${50 + radius * .35}" cy="${f(cy - radius * .45)}" r="2.6" fill="#fff" opacity=".55"/>
        <path d="M${50 - radius + 2} ${cy + 6}Q50 ${cy + 16} ${50 + radius - 2} ${cy + 6}" fill="none" stroke="url(#v-brass)" stroke-width="1.8" opacity=".9"/>`;
      rim = n + 3.5; foot = 18;
    }
    // A lily is a big white open flower above the mouth; an empty vase shows
    // its dark mouth and nothing else.
    const flower = lily ? `<g class="v-lily">
        <path d="M50 ${top + 2}V${top - 12}" stroke="#3f5a2e" stroke-width="3" stroke-linecap="round"/>
        <path d="M50 ${top + 1}C40 ${top - 1} 30 ${top - 6} 24 ${top - 14}C35 ${top - 12} 45 ${top - 7} 50 ${top + 1}ZM50 ${top + 1}C60 ${top - 1} 70 ${top - 6} 76 ${top - 14}C65 ${top - 12} 55 ${top - 7} 50 ${top + 1}Z" fill="#6f8f4f" stroke="#3f5a2e" stroke-width="1"/>
        <g transform="translate(50 ${top - 14})" stroke="#a9696d" stroke-width="1.6" fill="url(#v-petal)">
          ${[0, 60, 120, 180, 240, 300].map(a => `<path d="M0 0C-8-6-7-18 0-22C7-18 8-6 0 0Z" transform="rotate(${a + 30})"/>`).join('')}
          <circle r="5" fill="#e7b34a" stroke="#b8562a"/>
        </g></g>` : '';
    const title = label ? `<title>${R.name(piece)}</title>` : '';
    return `<svg class="v-vase ${className}" viewBox="0 -18 100 156" role="img" aria-label="${R.name(piece)}" data-piece="${piece}">${title}
      <ellipse cx="50" cy="136" rx="${foot}" ry="3.2" fill="#000" opacity=".3"/>
      <path d="${body}" fill="${fill}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="miter"/>
      ${details}
      <ellipse cx="50" cy="${top + 2}" rx="${rim}" ry="3.6" fill="${fill}" stroke="${stroke}" stroke-width="1.4"/>
      <ellipse cx="50" cy="${top + 2.3}" rx="${rim - 2.4}" ry="2.4" fill="#0d0805" opacity=".85"/>
      ${flower}</svg>`;
  }

  // The key in "How to play".
  $('key').innerHTML = R.TRAITS.map(t => `<li>${vase(t.bit, { label: false })}<span>${t.yes}</span>${vase(0, { label: false })}<span>${t.no}</span></li>`).join('');

  // ---- State -------------------------------------------------------------
  const NAMES = { house: ['You', 'The house'], local: ['First player', 'Second player'], online: ['You', 'Your friend'] };
  const state = {
    mode: null, level: 'sharp', game: null, me: 0, score: [0, 0], first: 0,
    choice: null, thinking: false, generation: 0, lastShown: null, handShown: null,
    online: { present: [true, true], again: [false, false], joined: false }
  };
  const names = () => NAMES[state.mode] || NAMES.local;
  // The name of a seat as this screen sees it: "You" for one's own.
  const who = side => state.mode === 'local' || !state.mode ? NAMES.local[side] : names()[side === state.me ? 0 : 1];
  const mine = () => {
    const g = state.game;
    if (!g || g.phase === 'over') return false;
    if (state.mode === 'local') return true;
    if (state.mode === 'online' && !state.online.joined) return false;
    return g.turn === state.me && !state.thinking;
  };

  // ---- The cabinet and the shelf -----------------------------------------
  const niches = Array.from({ length: 16 }, (_, cell) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'v-niche';
    button.dataset.cell = cell;
    button.setAttribute('role', 'gridcell');
    button.addEventListener('click', () => chooseCell(cell));
    cabinet.append(button);
    return button;
  });
  const slots = R.PIECES.map(piece => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'v-slot';
    button.dataset.piece = piece;
    button.addEventListener('click', () => choosePiece(piece));
    shelf.append(button);
    return button;
  });
  const winline = $('winline');

  function chooseCell(cell) {
    const g = state.game;
    if (!mine() || g.phase !== 'place' || g.board[cell] != null) return;
    if (state.choice === cell) return commit();
    state.choice = cell;
    render();
  }
  function choosePiece(piece) {
    const g = state.game;
    if (!mine() || g.phase !== 'give' || !g.pool.includes(piece)) return;
    if (state.choice === piece) return commit();
    state.choice = piece;
    render();
  }
  function commit() {
    const g = state.game, choice = state.choice;
    if (choice == null || !mine()) return;
    state.choice = null;
    if (state.mode === 'online') {
      net.socket.emit(g.phase === 'give' ? 'vitrine:give' : 'vitrine:place', choice);
      state.thinking = true; // until the server answers
      render();
      return;
    }
    if (g.phase === 'give') R.give(g, g.turn, choice);
    else R.place(g, g.turn, choice);
    afterMove();
  }
  confirmButton.addEventListener('click', commit);

  function afterMove() {
    const g = state.game;
    if (g.phase === 'over' && g.winner >= 0 && !g.scored) { g.scored = true; state.score[g.winner] += 1; }
    render();
    houseTurn();
  }

  // ---- The house ---------------------------------------------------------
  let worker = null;
  try { worker = new Worker('vitrine-worker.js?v=vitrine-3'); } catch { worker = null; }
  const think = (game, level) => new Promise(resolve => {
    const plain = JSON.parse(JSON.stringify(game));
    if (!worker) return resolve(R.choosePlace(plain, level));
    const done = event => { worker.removeEventListener('message', done); resolve(event.data); };
    worker.addEventListener('message', done);
    worker.postMessage({ state: plain, level });
  });
  const wait = ms => new Promise(resolve => setTimeout(resolve, reducedMotion.matches ? Math.min(ms, 150) : ms));
  async function houseTurn() {
    const g = state.game;
    if (state.mode !== 'house' || !g || g.phase === 'over' || g.turn !== 1 || state.thinking) return;
    const generation = state.generation;
    state.thinking = true;
    render();
    let planned = null;
    if (g.phase === 'place') {
      const [move] = await Promise.all([think(g, state.level), wait(750)]);
      if (generation !== state.generation) return;
      R.place(g, 1, move.cell);
      planned = move.give;
      if (g.phase === 'over' && g.winner >= 0) { state.thinking = false; return afterMove(); }
      if (g.phase === 'over') { state.thinking = false; return afterMove(); }
      render();
      await wait(650);
      if (generation !== state.generation) return;
    } else {
      await wait(700);
      if (generation !== state.generation) return;
    }
    const piece = planned != null && g.pool.includes(planned) ? planned : R.chooseGive(g, state.level);
    R.give(g, 1, piece);
    state.thinking = false;
    afterMove();
  }

  // ---- Words -------------------------------------------------------------
  const lineKind = cells => {
    const rows = new Set(cells.map(c => Math.floor(c / 4))), cols = new Set(cells.map(c => c % 4));
    if (rows.size === 1) return 'along a shelf';
    if (cols.size === 1) return 'in a column';
    if (rows.size === 2) return 'in a square';
    return 'on a diagonal';
  };
  const winPhrase = win => {
    const words = win.traits;
    const adjectives = words.filter(w => w !== 'with a lily');
    const lilies = words.includes('with a lily');
    const noun = adjectives.length ? `${adjectives.join(', ')} vases` : 'vases';
    return `four ${noun}${lilies ? ' with lilies' : ''} ${lineKind(win.cells)}`;
  };
  function statusText() {
    const g = state.game;
    if (!g) return 'Choose how to play.';
    if (state.mode === 'online' && !state.online.joined) return 'Waiting for your friend to arrive…';
    if (g.phase === 'over') {
      if (g.winner < 0) return 'The cabinet is full and no four agree. <em>A draw.</em>';
      const winner = who(g.winner);
      return `<em>${winner} ${winner === 'You' ? 'win' : 'wins'}</em>: ${winPhrase(g.wins[0])}.`;
    }
    const actor = who(g.turn), other = who(1 - g.turn);
    if (state.mode === 'local') {
      return g.phase === 'give' ? `${actor}, choose a vase for the ${other.toLowerCase()}.` : `${actor}, set this vase in a niche.`;
    }
    const away = state.mode === 'online' && !state.online.present[1 - state.me];
    if (away) return 'Your friend’s connection dropped. Their seat is kept for three minutes.';
    if (g.turn === state.me) {
      if (g.phase === 'give') return g.moves === 0 ? `You begin: choose a vase for ${other === 'The house' ? 'the house' : 'your friend'}.` : `Now choose a vase for ${other === 'The house' ? 'the house' : 'your friend'}.`;
      return `Set the vase ${other === 'The house' ? 'the house' : 'your friend'} chose for you.`;
    }
    const them = state.mode === 'house' ? 'The house' : 'Your friend';
    return g.phase === 'give' ? `${them} is choosing a vase for you…` : `${them} is setting the vase you chose…`;
  }

  // A mixed arrangement for the cabinet at rest, so that neighbours differ.
  const ON_SHOW = [9, 6, 0, 15, 4, 11, 13, 2, 3, 12, 10, 5, 14, 1, 7, 8];

  // ---- Rendering ---------------------------------------------------------
  function render() {
    const g = state.game;
    $('setup').hidden = !!g;
    document.body.classList.toggle('is-playing', !!g);
    $('play').hidden = !g;
    statusLine.innerHTML = statusText();
    if (!g) {
      scoreBox.innerHTML = '';
      // At rest the set is on show, one vase to a niche; a game empties the cabinet.
      niches.forEach((n, cell) => { n.className = 'v-niche'; n.innerHTML = `<span class="v-show" aria-hidden="true">${vase(ON_SHOW[cell], { label: false })}</span>`; n.setAttribute('aria-label', 'On show before a game'); });
      winline.innerHTML = '';
      return;
    }
    const turn = g.phase === 'over' ? -1 : g.turn;
    const near = state.mode === 'local' ? 0 : state.me, far = 1 - near;
    scoreBox.innerHTML = `<span class="${turn === near ? 'is-turn' : ''}">${who(near)}</span><span><b>${state.score[near]}</b>·<b>${state.score[far]}</b></span><span class="${turn === far ? 'is-turn' : ''}">${who(far)}</span>`;

    const canAct = mine();
    const winCells = new Set(g.wins.flatMap(w => w.cells));
    const showGuide = guide.checked && canAct;
    const threats = showGuide && g.phase === 'place' ? new Set(R.winningCells(g.board.slice(), g.hand, g.squares)) : new Set();
    niches.forEach((niche, cell) => {
      const piece = g.board[cell];
      const open = canAct && g.phase === 'place' && piece == null;
      const chosen = state.choice === cell && g.phase === 'place';
      niche.className = 'v-niche' + (open ? ' is-open' : '') + (chosen ? ' is-chosen' : '') + (g.last === cell && g.phase !== 'over' ? ' is-last' : '') + (winCells.has(cell) ? ' is-win' : '') + (threats.has(cell) ? ' is-danger' : '');
      const key = piece == null ? (chosen ? `ghost${g.hand}` : '') : `v${piece}`;
      if (niche.dataset.key !== key) {
        const dropped = piece != null && g.last === cell && state.lastShown !== `${cell}:${piece}`;
        niche.innerHTML = piece != null ? vase(piece, { className: dropped ? 'v-drop' : '' }) : chosen ? vase(g.hand, { className: 'is-ghost', label: false }) : '';
        niche.dataset.key = key;
        if (dropped) state.lastShown = `${cell}:${piece}`;
      }
      const row = Math.floor(cell / 4) + 1, col = cell % 4 + 1;
      niche.setAttribute('aria-label', `Shelf ${row}, niche ${col}: ${piece == null ? 'empty' : R.name(piece)}${threats.has(cell) ? ' (wins)' : ''}`);
      niche.disabled = !open;
    });

    const dangerous = showGuide && g.phase === 'give' ? new Set(g.pool.filter(p => R.winningCells(g.board.slice(), p, g.squares).length)) : new Set();
    slots.forEach((slot, piece) => {
      const there = g.pool.includes(piece);
      const open = there && canAct && g.phase === 'give';
      slot.className = 'v-slot' + (there ? '' : ' is-gone') + (open ? ' is-open' : '') + (state.choice === piece && g.phase === 'give' ? ' is-chosen' : '') + (dangerous.has(piece) ? ' is-danger' : '');
      const key = there ? 'v' : '';
      if (slot.dataset.key !== key) { slot.innerHTML = there ? vase(piece) : ''; slot.dataset.key = key; }
      slot.disabled = !open;
      slot.setAttribute('aria-label', there ? `${R.name(piece)}${dangerous.has(piece) ? ' (hands a win)' : ''}` : 'Gone from the shelf');
      slot.setAttribute('aria-pressed', String(state.choice === piece && g.phase === 'give'));
    });

    // The vase in hand.
    const hand = $('hand'), handVase = $('hand-vase');
    const handPiece = g.phase === 'place' ? g.hand : g.phase === 'give' && state.choice != null ? state.choice : null;
    if (state.handShown !== handPiece) {
      handVase.innerHTML = handPiece == null ? '' : vase(handPiece);
      hand.classList.toggle('is-new', handPiece != null && !reducedMotion.matches);
      state.handShown = handPiece;
    }
    $('hand-label').textContent = g.phase === 'place' ? (state.mode === 'local' ? `${who(g.turn)} sets` : g.turn === state.me ? 'Yours to set' : 'Handed over') : g.phase === 'give' && handPiece != null ? 'To hand over' : 'In hand';
    $('hand-name').textContent = handPiece == null ? (g.phase === 'over' ? 'The cabinet is closed.' : 'Nothing yet') : R.name(handPiece);

    confirmButton.hidden = !(canAct && state.choice != null);
    confirmButton.textContent = g.phase === 'give' ? 'Hand this vase over' : 'Set it here';

    // Another game.
    const over = g.phase === 'over';
    againButton.hidden = !over;
    if (state.mode === 'online') {
      const iAsked = state.online.again[state.me], theyAsked = state.online.again[1 - state.me];
      againButton.textContent = iAsked ? 'Waiting for your friend…' : theyAsked ? 'Your friend wants another game' : 'Another game';
      againButton.disabled = iAsked;
    } else { againButton.textContent = 'Another game'; againButton.disabled = false; }
    $('newgame').textContent = state.mode === 'online' ? 'Leave the table' : 'New game';
    drawWinline();
  }

  function drawWinline() {
    const g = state.game;
    if (!g || !g.wins.length) { winline.innerHTML = ''; return; }
    const box = cabinet.getBoundingClientRect();
    winline.setAttribute('viewBox', `0 0 ${f(box.width)} ${f(box.height)}`);
    const centre = cell => { const r = niches[cell].getBoundingClientRect(); return [f(r.left - box.left + r.width / 2), f(r.top - box.top + r.height * .55)]; };
    winline.innerHTML = g.wins.map(win => {
      const points = win.cells.map(centre);
      if (lineKind(win.cells) === 'in a square') { const [p0, p1, p2, p3] = points; return `<path d="M${p0}L${p1}L${p3}L${p2}Z"/>`; }
      const ends = [points[0], points[3]];
      return `<path d="M${ends[0]}L${ends[1]}"/>`;
    }).join('');
  }
  new ResizeObserver(() => drawWinline()).observe(cabinet);
  guide.addEventListener('change', () => { try { localStorage.setItem('vitrine-guide', guide.checked ? '1' : ''); } catch {} render(); });
  try { guide.checked = localStorage.getItem('vitrine-guide') === '1'; } catch {}

  // ---- Starting and ending games -----------------------------------------
  function startLocal(mode, level) {
    state.generation += 1;
    state.mode = mode;
    state.level = level || state.level;
    state.me = 0;
    state.thinking = false;
    state.choice = null;
    state.game = R.newGame({ squares: squaresBox.checked, first: state.first });
    render();
    houseTurn();
  }
  document.querySelectorAll('[data-start]').forEach(button => button.addEventListener('click', () => {
    state.score = [0, 0];
    state.first = 0;
    startLocal(button.dataset.start, button.dataset.level);
  }));
  againButton.addEventListener('click', () => {
    if (state.mode === 'online') { net.socket?.emit('vitrine:again'); return; }
    state.first = 1 - state.first;
    startLocal(state.mode);
  });
  $('newgame').addEventListener('click', () => {
    const g = state.game;
    const midGame = g && g.phase !== 'over' && g.moves > 0;
    if (state.mode === 'online') {
      if (midGame && !window.confirm('Leave the table? The game ends for both of you.')) return;
      leaveTable();
    } else if (midGame && !window.confirm('Put the vases back on the shelf and start again?')) return;
    state.generation += 1;
    state.thinking = false;
    state.game = null;
    state.mode = null;
    state.choice = null;
    render();
  });

  // ---- Online ------------------------------------------------------------
  const net = { socket: null, seat: null };
  const onlineBox = $('online'), onlineStatus = $('online-status'), invite = $('invite');
  const say = text => { onlineBox.hidden = false; onlineStatus.textContent = text; };
  const saveSeat = seat => { net.seat = seat; try { seat ? sessionStorage.setItem('vitrine-seat', JSON.stringify(seat)) : sessionStorage.removeItem('vitrine-seat'); } catch {} };
  const loadSocket = () => new Promise((resolve, reject) => {
    if (window.io) return resolve(window.io);
    const script = document.createElement('script');
    script.src = '/socket.io/socket.io.min.js';
    script.onload = () => resolve(window.io);
    script.onerror = () => reject(new Error('The online tables could not be reached.'));
    document.head.append(script);
  });
  async function connect() {
    if (net.socket) return net.socket;
    const io = await loadSocket();
    const socket = io();
    net.socket = socket;
    // After a dropped connection the seat key takes the seat back.
    socket.on('connect', () => { if (net.seat && state.mode === 'online') socket.emit('vitrine:rejoin', net.seat, reply => { if (reply.error) tableClosed(reply.error); }); });
    socket.on('vitrine:state', view => {
      const fresh = state.mode !== 'online' || !state.game || view.game.moves < (state.game.moves || 0);
      state.mode = 'online';
      state.me = view.side;
      state.score = view.score;
      state.online = { present: view.present, again: view.again, joined: view.joined };
      if (fresh || view.game.moves !== state.game.moves || view.game.phase !== state.game.phase) state.choice = null;
      state.game = view.game;
      state.thinking = false;
      if (!view.joined) {
        state.game = null;
        say('Send this code or link to your friend. The game starts when they arrive.');
        $('online-code').textContent = view.code;
        invite.hidden = false;
      } else { onlineBox.hidden = true; invite.hidden = true; }
      render();
    });
    socket.on('vitrine:refused', problem => { state.thinking = false; render(); statusLine.textContent = problem; });
    socket.on('vitrine:closed', ({ reason }) => tableClosed({ left: 'Your friend has left the table.', gone: 'Your friend did not come back.', lapsed: 'The table was closed: nobody came.', moved: 'This table is open in another tab.' }[reason] || 'The table was closed.'));
    socket.on('disconnect', () => { if (state.mode === 'online' && state.game) statusLine.textContent = 'Connection lost. Reconnecting…'; });
    return socket;
  }
  function tableClosed(message) {
    saveSeat(null);
    state.game = null; state.mode = null; state.choice = null;
    if (location.hash.startsWith('#table=')) history.replaceState(null, '', location.pathname);
    render();
    invite.hidden = true;
    say(message);
  }
  function leaveTable() {
    net.socket?.emit('vitrine:leave');
    saveSeat(null);
    if (location.hash.startsWith('#table=')) history.replaceState(null, '', location.pathname);
    onlineBox.hidden = true; invite.hidden = true;
  }
  const NO_TABLES = 'The online tables did not answer. Try again in a moment.';
  const tableLink = code => `${location.origin}${location.pathname}#table=${code}`;
  $('host').addEventListener('click', async () => {
    say('Setting up a table…');
    invite.hidden = true;
    try {
      const socket = await connect();
      state.mode = 'online';
      socket.timeout(8000).emit('vitrine:create', { squares: squaresBox.checked }, (late, reply) => {
        if (late) { state.mode = null; return say(NO_TABLES); }
        saveSeat({ code: reply.code, key: reply.key });
        history.replaceState(null, '', `#table=${reply.code}`);
      });
    } catch (error) { say(error.message); }
  });
  async function join(code) {
    code = String(code || '').trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) return say('A table code is four letters.');
    say(`Joining ${code}…`);
    try {
      const socket = await connect();
      socket.timeout(8000).emit('vitrine:join', code, (late, reply) => {
        if (late) { state.mode = null; return say(NO_TABLES); }
        if (reply.error) { state.mode = null; return say(reply.error); }
        state.mode = 'online';
        saveSeat({ code: reply.code, key: reply.key });
        history.replaceState(null, '', `#table=${reply.code}`);
      });
    } catch (error) { say(error.message); }
  }
  $('join-form').addEventListener('submit', event => { event.preventDefault(); join($('join-code').value); });
  $('share').addEventListener('click', async () => {
    const code = $('online-code').textContent, url = tableLink(code);
    try {
      if (navigator.share) await navigator.share({ title: 'Vitrine', text: `Join my Vitrine table: ${code}`, url });
      else { await navigator.clipboard.writeText(url); say('Link copied. Send it to your friend.'); }
    } catch { /* The code on screen still works. */ }
  });
  $('cancel-table').addEventListener('click', () => { leaveTable(); state.mode = null; render(); });

  // A link with #table=CODE joins; a reload takes the stored seat back.
  async function arrive() {
    let seat = null;
    try { seat = JSON.parse(sessionStorage.getItem('vitrine-seat')); } catch {}
    const linked = /^#table=([A-Za-z]{4})$/.exec(location.hash);
    if (seat && (!linked || linked[1].toUpperCase() === seat.code)) {
      net.seat = seat;
      say('Returning to your table…');
      try {
        const socket = await connect();
        state.mode = 'online';
        socket.emit('vitrine:rejoin', seat, reply => { if (reply.error) { state.mode = null; saveSeat(null); history.replaceState(null, '', location.pathname); say(reply.error); } });
      } catch (error) { say(error.message); }
    } else if (linked) join(linked[1]);
  }

  render();
  arrive();
})();
