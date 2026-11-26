import Toybox.Lang;

// Vitrine's rules, as in public/vitrine-rules.js. Sixteen vases, numbered 0 to
// 15: bit 1 tall (else short), 2 jade (else amber), 4 faceted (else round),
// 8 with a lily (else empty). You set the vase the other player chose for you,
// then choose one from the shelf for them; four alike in a row, a column or a
// long diagonal win, and with the house rule a two-by-two square too.
module Rules {
    const EMPTY = -1;
    const NONE = -1;

    // Phases: the side to act chooses a vase for the other, or sets the one in
    // hand; then the game is over.
    const GIVE = 0;
    const PLACE = 1;
    const OVER = 2;

    // winner when OVER: 0 or 1, or DRAW.
    const DRAW = -1;

    const LINES = [
        [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15],
        [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15],
        [0, 5, 10, 15], [3, 6, 9, 12]
    ];
    const SQUARES = [
        [0, 1, 4, 5], [1, 2, 5, 6], [2, 3, 6, 7],
        [4, 5, 8, 9], [5, 6, 9, 10], [6, 7, 10, 11],
        [8, 9, 12, 13], [9, 10, 13, 14], [10, 11, 14, 15]
    ];

    // The traits four vases share: the low nibble for the "yes" traits (tall,
    // jade, faceted, lily), the high nibble for the "no" ones (short, amber,
    // round, empty). 0 when a niche is empty or nothing is shared.
    function shared(board as Array<Number>, line as Array<Number>) as Number {
        var yes = 15;
        var no = 15;
        for (var i = 0; i < 4; i++) {
            var p = board[line[i]];
            if (p < 0) { return 0; }
            yes &= p;
            no &= ~p;
        }
        return yes | ((no & 15) << 4);
    }

    // The lines the vase just set in `cell` completes, as a mask of their
    // cells and a mask of the traits they share.
    function winsAt(board as Array<Number>, cell as Number, squares as Boolean) as [Number, Number] {
        var cells = 0;
        var traits = 0;
        var sets = squares ? [LINES, SQUARES] : [LINES];
        for (var s = 0; s < sets.size(); s++) {
            var lines = sets[s] as Array<Array<Number>>;
            for (var i = 0; i < lines.size(); i++) {
                var line = lines[i];
                if (line.indexOf(cell) < 0) { continue; }
                var mask = shared(board, line);
                if (mask != 0) {
                    traits |= mask;
                    for (var j = 0; j < 4; j++) { cells |= 1 << line[j]; }
                }
            }
        }
        return [cells, traits];
    }

    // The empty niches where `piece` would win.
    function winningCells(board as Array<Number>, piece as Number, squares as Boolean) as Number {
        var cells = 0;
        for (var cell = 0; cell < 16; cell++) {
            if (board[cell] != EMPTY) { continue; }
            board[cell] = piece;
            if (winsAt(board, cell, squares)[0] != 0) { cells |= 1 << cell; }
            board[cell] = EMPTY;
        }
        return cells;
    }

    function bitCount(n as Number) as Number {
        var c = 0;
        while (n != 0) { n &= n - 1; c++; }
        return c;
    }
}

// One game at the cabinet. `turn` is the side who acts now.
class Game {
    var board as Array<Number>;
    var pool as Number = 0xffff;     // the vases still on the shelf
    var turn as Number = 0;
    var phase as Number = Rules.GIVE;
    var hand as Number = Rules.NONE;
    var squares as Boolean = false;
    var winner as Number = Rules.DRAW;
    var winCells as Number = 0;
    var winTraits as Number = 0;
    var last as Number = Rules.NONE;
    var moves as Number = 0;

    function initialize(squares as Boolean, first as Number) {
        board = new [16] as Array<Number>;
        for (var i = 0; i < 16; i++) { board[i] = Rules.EMPTY; }
        self.squares = squares;
        turn = first;
    }

    function onShelf(piece as Number) as Boolean {
        return piece >= 0 && piece < 16 && (pool & (1 << piece)) != 0;
    }

    // The side to act hands `piece` to the other. False if not allowed.
    function give(piece as Number) as Boolean {
        if (phase != Rules.GIVE || !onShelf(piece)) { return false; }
        pool &= ~(1 << piece);
        hand = piece;
        turn = 1 - turn;
        phase = Rules.PLACE;
        moves++;
        return true;
    }

    // The side to act sets the vase in hand in `cell`. False if not allowed.
    function place(cell as Number) as Boolean {
        if (phase != Rules.PLACE || cell < 0 || cell > 15 || board[cell] != Rules.EMPTY) { return false; }
        board[cell] = hand;
        hand = Rules.NONE;
        last = cell;
        moves++;
        var wins = Rules.winsAt(board, cell, squares);
        if (wins[0] != 0) {
            winCells = wins[0];
            winTraits = wins[1];
            winner = turn;
            phase = Rules.OVER;
        } else if (pool == 0) {
            winner = Rules.DRAW;
            phase = Rules.OVER;
        } else {
            phase = Rules.GIVE;
        }
        return true;
    }

    // For Application.Storage, which keeps plain arrays.
    function save() as Array<Number> {
        var a = board.slice(0, null);
        a.addAll([pool, turn, phase, hand, squares ? 1 : 0, winner, winCells, winTraits, last, moves]);
        return a;
    }

    static function load(a as Array<Number>?) as Game? {
        if (a == null || a.size() != 26) { return null; }
        var g = new Game(a[20] == 1, 0);
        for (var i = 0; i < 16; i++) { g.board[i] = a[i]; }
        g.pool = a[16];
        g.turn = a[17];
        g.phase = a[18];
        g.hand = a[19];
        g.winner = a[21];
        g.winCells = a[22];
        g.winTraits = a[23];
        g.last = a[24];
        g.moves = a[25];
        return g;
    }
}
