import Toybox.Lang;
import Toybox.Math;
import Toybox.System;

// The house's play, as in public/vitrine-rules.js. Gently, it takes a win
// three times in four and hands over a random vase about one time in three.
// Sharply, it never hands a win over while a safe vase remains, and once
// seven niches or fewer are left it searches to the end of the game; a
// search still going after SOLVE_MS gives way to the plainer play.
//
// The watch stops an app whose callback runs too many instructions (in the
// simulator, about 260 positions of the search), so the house thinks in
// steps of at most STEP_NODES positions: the view calls step() on a timer
// until it returns a move. Of thirty endgames measured, the worst with seven
// niches left took about 6,000 positions; most take a few hundred.
module House {
    const GENTLE = 1;
    const SHARP = 2;
    const EXACT_FROM = 7;       // empty niches at or below which the sharp house searches to the end
    const SOLVE_MS = 6000;      // the longest it searches before playing safe instead
    const STEP_MS = 40;         // the most one step may compute
    const STEP_NODES = 80;      // the most positions one step may search

    function random() as Float {
        return (Math.rand() % 10000) / 10000.0;
    }

    function pickBit(mask as Number) as Number {
        var n = Rules.bitCount(mask);
        if (n == 0) { return Rules.NONE; }
        var k = Math.rand() % n;
        for (var i = 0; i < 16; i++) {
            if ((mask & (1 << i)) != 0) {
                if (k == 0) { return i; }
                k--;
            }
        }
        return Rules.NONE;
    }

    // The vases on the shelf the other side could not win with.
    function safeVases(board as Array<Number>, pool as Number, squares as Boolean) as Number {
        var threat = Rules.threats(board, squares);
        var safe = 0;
        for (var p = 0; p < 16; p++) {
            if ((pool & (1 << p)) != 0 && !Rules.meets(threat, p)) { safe |= 1 << p; }
        }
        return safe;
    }

    function chooseGive(game as Game, level as Number) as Number {
        if (level == GENTLE && random() < 0.35) { return pickBit(game.pool); }
        var safe = safeVases(game.board, game.pool, game.squares);
        return pickBit(safe != 0 ? safe : game.pool);
    }
}

// One turn's thinking about where to set the vase in hand, and for the sharp
// house what to hand over next.
class HouseMove {
    var cell as Number = Rules.NONE;
    var give as Number = Rules.NONE;    // a vase chosen with the cell, or NONE

    private var _game as Game;
    private var _level as Number;
    private var _board as Array<Number>;
    private var _solver as Solver?;
    private var _giveUpAt as Number = 0;
    private var _next as Number = 0;          // the next niche the heuristic weighs
    private var _bestScore as Float = -1.0;
    private var _best as Number = 0;          // the niches that scored best

    function initialize(game as Game, level as Number) {
        _game = game;
        _level = level;
        _board = game.board.slice(0, null);
        var wins = Rules.winningCells(_board, game.hand, game.squares);
        if (wins != 0 && !(level == House.GENTLE && House.random() < 0.25)) {
            cell = House.pickBit(wins);
            return;
        }
        var empty = 0;
        for (var i = 0; i < 16; i++) { if (_board[i] == Rules.EMPTY) { empty++; } }
        if (level == House.SHARP && empty <= House.EXACT_FROM && game.pool != 0) {
            _solver = new Solver(_board, game.hand, game.pool, game.squares);
            _giveUpAt = System.getTimer() + House.SOLVE_MS;
        }
    }

    // Thinks a little; true once `cell` is decided.
    function step() as Boolean {
        if (cell != Rules.NONE) { return true; }
        var until = System.getTimer() + House.STEP_MS;
        if (_solver != null) {
            var solver = _solver as Solver;
            if (!solver.step(until)) {
                if (System.getTimer() < _giveUpAt) { return false; }
                solver.value = -1;      // out of time: as good as lost, play safe
            }
            _solver = null;
            if (solver.value >= 0) {
                cell = solver.bestCell;
                give = solver.bestGive;
                return true;
            }
            // Every line of play loses against perfect play: fall back on
            // keeping the most safe vases, in case the other side errs, from
            // the next step on so this one stays short.
            return false;
        }
        // Keep as many safe vases on the shelf as possible.
        while (_next < 16 && System.getTimer() < until) {
            var c = _next;
            _next++;
            if (_board[c] != Rules.EMPTY) { continue; }
            _board[c] = _game.hand;
            var safe = Rules.bitCount(House.safeVases(_board, _game.pool, _game.squares));
            _board[c] = Rules.EMPTY;
            var score = safe + House.random() * (_level == House.GENTLE ? 3.0 : 0.5);
            if (score > _bestScore) {
                _bestScore = score;
                _best = 1 << c;
            } else if (score == _bestScore) {
                _best |= 1 << c;
            }
        }
        if (_next < 16) { return false; }
        cell = House.pickBit(_best);
        return true;
    }
}

// Exact negamax over the rest of the game, for the side about to set `piece`:
// +1 a win, 0 a draw, -1 a loss, with alpha-beta cut-offs: a position stops
// being searched once it is good enough that the side before would not let
// it happen. An explicit stack instead of recursion, so the search can stop
// at any point and go on at the next step. The niches and
// vases at the root are tried in a shuffled order, so equal moves vary.
class Solver {
    var value as Number = -2;
    var bestCell as Number = Rules.NONE;
    var bestGive as Number = Rules.NONE;
    var nodes as Number = 0;

    private var _board as Array<Number>;
    private var _squares as Boolean;
    private var _depth as Number = 0;
    // Per depth: the vase to set, the vases left after it, the index of the
    // niche and of the vase being tried, the best value so far (at least the
    // window's floor), and the window's ceiling.
    private var _piece as Array<Number> = new [17] as Array<Number>;
    private var _rest as Array<Number> = new [17] as Array<Number>;
    private var _ci as Array<Number> = new [17] as Array<Number>;
    private var _qi as Array<Number> = new [17] as Array<Number>;
    private var _best as Array<Number> = new [17] as Array<Number>;
    private var _beta as Array<Number> = new [17] as Array<Number>;
    private var _threat as Array<Number> = new [17] as Array<Number>;   // of the board once the vase is set
    private var _rootCells as Array<Number>;
    private var _rootVases as Array<Number>;
    private var _natural as Array<Number>;

    function initialize(board as Array<Number>, piece as Number, pool as Number, squares as Boolean) {
        _board = board.slice(0, null);
        _squares = squares;
        _natural = new [16] as Array<Number>;
        for (var i = 0; i < 16; i++) { _natural[i] = i; }
        _rootCells = shuffled();
        _rootVases = shuffled();
        _piece[0] = piece;
        _rest[0] = pool;
        _ci[0] = -1;
        _qi[0] = 16;
        _best[0] = -2;   // so the root keeps some move even when all lose
        _beta[0] = 1;
    }

    private function shuffled() as Array<Number> {
        var a = _natural.slice(0, null);
        for (var i = 15; i > 0; i--) {
            var j = Math.rand() % (i + 1);
            var t = a[i];
            a[i] = a[j];
            a[j] = t;
        }
        return a;
    }

    // Searches until the time `until` (System.getTimer()); true when done.
    function step(until as Number) as Boolean {
        if (value != -2) { return true; }
        var count = 0;
        while (true) {
            count++;
            if (count >= House.STEP_NODES || ((count & 15) == 0 && System.getTimer() >= until)) { return false; }
            var d = _depth;
            var q = next(d);
            if (q < 0) {
                // This position is settled: hand its value up.
                var v = _best[d];
                if (d == 0) {
                    value = v;
                    return true;
                }
                _depth = d - 1;
                settle(d - 1, -v);
                continue;
            }
            nodes++;
            var rest = _rest[d] & ~(1 << q);
            if (Rules.meets(_threat[d], q)) {
                settle(d, -1);          // the other side wins at once with q
            } else if (rest == 0) {
                settle(d, 0);           // q fills the last niche: a draw
            } else {
                var e = d + 1;
                _piece[e] = q;
                _rest[e] = rest;
                _ci[e] = -1;
                _qi[e] = 16;
                var floor = -_beta[d];
                var ceiling = -_best[d];
                _best[e] = floor > -1 ? floor : -1;
                _beta[e] = ceiling < 1 ? ceiling : 1;
                _depth = e;
            }
        }
        return false;
    }

    // A child's value seen from depth d.
    private function settle(d as Number, v as Number) as Void {
        if (v <= _best[d]) { return; }
        _best[d] = v;
        var cells = d == 0 ? _rootCells : _natural;
        var vases = d == 0 ? _rootVases : _natural;
        if (d == 0) {
            bestCell = cells[_ci[d]];
            bestGive = vases[_qi[d]];
        }
        if (v >= _beta[d]) {
            // Good enough to settle it: take the vase back and close.
            _board[cells[_ci[d]]] = Rules.EMPTY;
            _ci[d] = 16;
        }
    }

    // The next vase to hand over at depth d, moving to the next niche when
    // the vases run out; -1 when every niche has been tried.
    private function next(d as Number) as Number {
        var cells = d == 0 ? _rootCells : _natural;
        var vases = d == 0 ? _rootVases : _natural;
        if (_ci[d] >= 16) { return -1; }
        while (true) {
            if (_ci[d] >= 0) {
                var qi = _qi[d] + 1;
                while (qi < 16 && (_rest[d] & (1 << vases[qi])) == 0) { qi++; }
                if (qi < 16) {
                    _qi[d] = qi;
                    return vases[qi];
                }
                _board[cells[_ci[d]]] = Rules.EMPTY;
            }
            var ci = _ci[d] + 1;
            while (ci < 16 && _board[cells[ci]] != Rules.EMPTY) { ci++; }
            _ci[d] = ci;
            if (ci >= 16) { return -1; }
            _board[cells[ci]] = _piece[d];
            _threat[d] = Rules.threats(_board, _squares);
            _qi[d] = -1;
        }
        return -1;
    }
}
