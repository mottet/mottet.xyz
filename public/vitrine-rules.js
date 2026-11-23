'use strict';

// Vitrine: sixteen glass vases on a four-by-four cabinet. Each vase is tall or
// short, amber or jade, round or faceted, and holds a lily or stands empty.
// You choose the vase your opponent must place; whoever completes a line of
// four that share a trait wins. Shared by the page and by vitrine-server.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VitrineRules = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  const TRAITS = [
    { bit: 1, yes: 'tall', no: 'short' },
    { bit: 2, yes: 'jade', no: 'amber' },
    { bit: 4, yes: 'faceted', no: 'round' },
    { bit: 8, yes: 'with a lily', no: 'empty' }
  ];
  const PIECES = Array.from({ length: 16 }, (_, i) => i);
  const ALL = 0xffff;

  const LINES = [];
  for (let r = 0; r < 4; r++) LINES.push([0, 1, 2, 3].map(c => r * 4 + c));
  for (let c = 0; c < 4; c++) LINES.push([0, 1, 2, 3].map(r => r * 4 + c));
  LINES.push([0, 5, 10, 15], [3, 6, 9, 12]);
  // The house rule: a two-by-two square of four alike also wins.
  const SQUARES = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) SQUARES.push([r * 4 + c, r * 4 + c + 1, r * 4 + c + 4, r * 4 + c + 5]);
  const linesFor = squares => squares ? LINES.concat(SQUARES) : LINES;
  const LINES_THROUGH = [false, true].map(squares => Array.from({ length: 16 }, (_, cell) => linesFor(squares).filter(line => line.includes(cell))));

  const describe = piece => TRAITS.map(t => piece & t.bit ? t.yes : t.no);
  const name = piece => {
    const [height, glass, form, lily] = describe(piece);
    return `${height} ${form} ${glass} vase, ${lily}`;
  };
  // The traits four vases share: a bit mask, the low nibble for "yes" traits
  // and the high nibble for "no" traits.
  const shared = pieces => {
    let yes = 15, no = 15;
    for (const p of pieces) { if (p == null) return 0; yes &= p; no &= ~p; }
    return yes | ((no & 15) << 4);
  };
  const sharedWords = mask => TRAITS.flatMap((t, i) => [mask & (1 << i) ? t.yes : null, mask & (16 << i) ? t.no : null]).filter(Boolean);

  // Lines completed by the vase just set in `cell`.
  function winsAt(board, cell, squares) {
    const wins = [];
    for (const line of LINES_THROUGH[squares ? 1 : 0][cell]) {
      const mask = shared(line.map(i => board[i]));
      if (mask) wins.push({ cells: line, mask, traits: sharedWords(mask) });
    }
    return wins;
  }
  function winningCells(board, piece, squares) {
    const cells = [];
    for (let cell = 0; cell < 16; cell++) {
      if (board[cell] != null) continue;
      board[cell] = piece;
      if (winsAt(board, cell, squares).length) cells.push(cell);
      board[cell] = null;
    }
    return cells;
  }

  // A game. `turn` is the side who acts: in 'give' they choose a vase for
  // the other side, in 'place' they set the vase in hand.
  function newGame({ squares = false, first = 0 } = {}) {
    return { board: Array(16).fill(null), pool: PIECES.slice(), turn: first, phase: 'give', hand: null, squares: !!squares, winner: null, wins: [], last: null, moves: 0 };
  }
  function give(state, side, piece) {
    if (state.phase !== 'give' || state.turn !== side) return 'Not your turn to choose.';
    if (!Number.isInteger(piece) || !state.pool.includes(piece)) return 'That vase is not on the shelf.';
    state.pool = state.pool.filter(p => p !== piece);
    state.hand = piece;
    state.turn = 1 - side;
    state.phase = 'place';
    state.moves += 1;
    return null;
  }
  function place(state, side, cell) {
    if (state.phase !== 'place' || state.turn !== side) return 'Not your turn to place.';
    if (!Number.isInteger(cell) || cell < 0 || cell > 15 || state.board[cell] != null) return 'That niche is taken.';
    state.board[cell] = state.hand;
    state.last = cell;
    state.hand = null;
    state.moves += 1;
    state.wins = winsAt(state.board, cell, state.squares);
    if (state.wins.length) { state.winner = side; state.phase = 'over'; return null; }
    if (state.board.every(p => p != null)) { state.winner = -1; state.phase = 'over'; return null; }
    state.phase = 'give';
    return null;
  }

  // The house's play. `level` 'gentle' takes a win and avoids handing one over;
  // 'sharp' also looks ahead to the end once few niches remain.
  function chooseGive(state, level = 'sharp', random = Math.random) {
    const safe = state.pool.filter(p => !winningCells(state.board.slice(), p, state.squares).length);
    const options = safe.length ? safe : state.pool;
    if (level === 'gentle' && random() < .35) return pick(state.pool, random);
    return pick(options, random);
  }
  function choosePlace(state, level = 'sharp', random = Math.random) {
    const board = state.board.slice(), piece = state.hand, pool = state.pool;
    const wins = winningCells(board, piece, state.squares);
    if (wins.length && !(level === 'gentle' && random() < .25)) return { cell: pick(wins, random), give: null };
    const empties = board.map((p, i) => p == null ? i : -1).filter(i => i >= 0);
    if (level === 'sharp' && empties.length <= 8) {
      const exact = solve(board, piece, pool, state.squares, 250000);
      if (exact && exact.value >= 0) return exact;
    }
    // Keep as many safe vases on the shelf as possible, then give one of them.
    let best = [], bestSafe = -1;
    for (const cell of empties) {
      board[cell] = piece;
      const safe = pool.filter(p => !winningCells(board, p, state.squares).length);
      board[cell] = null;
      const score = safe.length + (level === 'gentle' ? random() * 3 : random() * .5);
      if (score > bestSafe) { bestSafe = score; best = [cell]; } else if (score === bestSafe) best.push(cell);
    }
    return { cell: pick(best, random), give: null };
  }
  const pick = (list, random) => list[Math.floor(random() * list.length)];

  // Exact negamax with a node budget: the value is for the side placing
  // `piece`; +1 a win, 0 a draw, -1 a loss. Returns null when over budget.
  function solve(board, piece, pool, squares, budget) {
    const memo = new Map();
    let nodes = 0;
    const OVER = {};
    const keyOf = (b, p) => b.map(x => x == null ? 'z' : x.toString(16)).join('') + p.toString(16);
    function value(b, p, rest) {
      if (++nodes > budget) throw OVER;
      const key = keyOf(b, p);
      if (memo.has(key)) return memo.get(key);
      const empties = [];
      for (let i = 0; i < 16; i++) if (b[i] == null) empties.push(i);
      for (const cell of empties) {
        b[cell] = p;
        const won = winsAt(b, cell, squares).length > 0;
        b[cell] = null;
        if (won) { memo.set(key, 1); return 1; }
      }
      if (!rest.length) { memo.set(key, 0); return 0; }
      let best = -1;
      outer: for (const cell of empties) {
        b[cell] = p;
        for (const q of rest) {
          const v = -value(b, q, rest.filter(x => x !== q));
          if (v > best) best = v;
          if (best === 1) { b[cell] = null; break outer; }
        }
        b[cell] = null;
      }
      memo.set(key, best);
      return best;
    }
    try {
      const b = board.slice();
      const empties = b.map((x, i) => x == null ? i : -1).filter(i => i >= 0);
      let best = null, bestValue = -2;
      const order = empties.slice().sort(() => Math.random() - .5);
      for (const cell of order) {
        b[cell] = piece;
        if (!pool.length) { b[cell] = null; return { cell, give: null, value: 0 }; }
        for (const q of pool.slice().sort(() => Math.random() - .5)) {
          const v = -value(b, q, pool.filter(x => x !== q));
          if (v > bestValue) { bestValue = v; best = { cell, give: q, value: v }; }
          if (bestValue === 1) break;
        }
        b[cell] = null;
        if (bestValue === 1) break;
      }
      return best;
    } catch (error) {
      if (error === OVER) return null;
      throw error;
    }
  }

  return { TRAITS, PIECES, LINES, SQUARES, ALL, describe, name, shared, sharedWords, winsAt, winningCells, newGame, give, place, chooseGive, choosePlace, solve };
}));
