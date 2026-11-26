import Toybox.Lang;
import Toybox.System;
import Toybox.Test;

function boardOf(cells as Dictionary<Number, Number>) as Array<Number> {
    var b = new [16] as Array<Number>;
    for (var i = 0; i < 16; i++) { b[i] = cells.hasKey(i) ? cells[i] as Number : Rules.EMPTY; }
    return b;
}

(:test)
function testSharedTraits(logger as Logger) as Boolean {
    // Tall and empty, like public/vitrine-rules.js's own check.
    var b = boardOf({ 0 => 1, 1 => 3, 2 => 5, 3 => 7 });
    var wins = Rules.winsAt(b, 3, false);
    Test.assertEqual(wins[0], 0xf);
    Test.assertEqual(wins[1], 1 | (8 << 4));
    // A column of round empties.
    b = boardOf({ 0 => 0, 4 => 1, 8 => 2, 12 => 3 });
    Test.assertEqual(Rules.winsAt(b, 12, false)[1], (4 | 8) << 4);
    // Nothing shared, nothing won.
    b = boardOf({ 0 => 0, 1 => 15, 2 => 3, 3 => 12 });
    Test.assertEqual(Rules.winsAt(b, 3, false)[0], 0);
    // A line with a gap does not count.
    b = boardOf({ 0 => 1, 1 => 3, 2 => 5 });
    Test.assertEqual(Rules.winsAt(b, 2, false)[0], 0);
    return true;
}

(:test)
function testDiagonalsAndSquares(logger as Logger) as Boolean {
    var b = boardOf({ 3 => 2, 6 => 3, 9 => 6, 12 => 14 });
    Test.assertEqual(Rules.winsAt(b, 9, false)[0], (1 << 3) | (1 << 6) | (1 << 9) | (1 << 12));
    b = boardOf({ 5 => 8, 6 => 9, 9 => 10, 10 => 12 });
    Test.assertEqual(Rules.winsAt(b, 10, false)[0], 0);
    Test.assertEqual(Rules.winsAt(b, 10, true)[0], (1 << 5) | (1 << 6) | (1 << 9) | (1 << 10));
    Test.assertEqual(Rules.winsAt(b, 10, true)[1], 8);
    return true;
}

(:test)
function testWinningCells(logger as Logger) as Boolean {
    var b = boardOf({ 0 => 1, 1 => 3, 2 => 5 });
    Test.assertEqual(Rules.winningCells(b, 7, false), 1 << 3);
    Test.assertEqual(Rules.winningCells(b, 14, false), 0);  // short, with a lily: nothing in common
    Test.assertEqual(b[3], Rules.EMPTY);
    return true;
}

(:test)
function testTurns(logger as Logger) as Boolean {
    var g = new Game(false, 0);
    Test.assertEqual(g.place(0), false);       // nothing in hand yet
    Test.assertEqual(g.give(5), true);
    Test.assertEqual(g.turn, 1);
    Test.assertEqual(g.phase, Rules.PLACE);
    Test.assertEqual(g.give(6), false);        // one vase at a time
    Test.assertEqual(g.onShelf(5), false);
    Test.assertEqual(g.place(10), true);
    Test.assertEqual(g.turn, 1);               // the placer now chooses
    Test.assertEqual(g.phase, Rules.GIVE);
    Test.assertEqual(g.give(5), false);        // already on the board
    Test.assertEqual(g.give(6), true);
    Test.assertEqual(g.place(10), false);      // that niche is taken
    return true;
}

(:test)
function testWinAndDraw(logger as Logger) as Boolean {
    var g = new Game(false, 0);
    // Four tall vases along the top row.
    var plays = [[1, 0], [3, 1], [5, 2], [7, 3]];
    for (var i = 0; i < plays.size(); i++) {
        g.give(plays[i][0]);
        g.place(plays[i][1]);
    }
    Test.assertEqual(g.phase, Rules.OVER);
    Test.assertEqual(g.winner, 0);             // the sides alternate: 1, 0, 1, then 0 sets the fourth
    Test.assertEqual(g.winCells, 0xf);

    // A full cabinet with no four alike anywhere is a draw. This filling
    // shares nothing on any line (found by check in public/vitrine-rules.js).
    var order = [7, 6, 2, 9, 8, 15, 1, 13, 5, 11, 0, 10, 14, 4, 12, 3];
    var d = new Game(false, 0);
    for (var j = 0; j < 16; j++) {
        d.give(order[j]);
        d.place(j);
        if (d.phase == Rules.OVER) { break; }
    }
    Test.assertEqual(d.phase, Rules.OVER);
    Test.assertEqual(d.winner, Rules.DRAW);
    Test.assertEqual(d.moves, 32);
    return true;
}

(:test)
function testSaveLoad(logger as Logger) as Boolean {
    var g = new Game(true, 1);
    g.give(9);
    g.place(4);
    var h = Game.load(g.save()) as Game;
    Test.assertEqual(h.board[4], 9);
    Test.assertEqual(h.pool, 0xffff & ~(1 << 9));
    Test.assertEqual(h.turn, g.turn);
    Test.assertEqual(h.phase, Rules.GIVE);
    Test.assertEqual(h.squares, true);
    Test.assertEqual(h.last, 4);
    Test.assert(Game.load(null) == null);
    Test.assert(Game.load([1, 2, 3]) == null);
    return true;
}

// Endgames solved by the site's own search (public/vitrine-rules.js): the
// board, the vase in hand, the shelf, the square rule, and the value for the
// side about to set the vase.
const SOLVED = [
    [[-1, 14, 3, 2, 1, 6, -1, 9, 7, -1, 5, -1, -1, 13, -1, -1], 0, 0x9d10, false, 0],
    [[-1, -1, -1, 2, 12, 4, 9, 14, -1, 5, 1, -1, 10, 7, 15, -1], 8, 0x2849, false, -1],
    [[6, 15, -1, 3, -1, 5, 7, 11, -1, -1, 12, -1, -1, -1, 10, 8], 4, 0x6207, false, -1],
    [[-1, 13, -1, 6, -1, 10, -1, 9, 8, 0, -1, 7, 5, -1, 11, -1], 15, 0x501e, false, 0],
    [[-1, 7, -1, 15, -1, 12, -1, 14, 0, 2, -1, -1, 11, 3, 6, 8], 4, 0x2622, false, 1],
    [[-1, -1, 15, -1, -1, 11, 3, -1, 8, 6, 4, 1, 10, -1, 14, 13], 5, 0x1285, false, 1]
];

(:test)
function testWouldWin(logger as Logger) as Boolean {
    // wouldWin agrees with winsAt on every empty niche of every solved board.
    for (var i = 0; i < SOLVED.size(); i++) {
        var b = (SOLVED[i][0] as Array<Number>).slice(0, null);
        for (var cell = 0; cell < 16; cell++) {
            if (b[cell] != Rules.EMPTY) { continue; }
            for (var p = 0; p < 16; p++) {
                b[cell] = p;
                var slow = Rules.winsAt(b, cell, true)[0] != 0;
                b[cell] = Rules.EMPTY;
                Test.assertEqual(Rules.wouldWin(b, cell, p, true), slow);
            }
        }
        // threats() tells the same as trying every niche.
        for (var sq = 0; sq < 2; sq++) {
            var threat = Rules.threats(b, sq == 1);
            for (var p = 0; p < 16; p++) {
                Test.assertEqual(Rules.meets(threat, p), Rules.canWin(b, p, sq == 1));
            }
        }
    }
    return true;
}

(:test)
function testSolverMatchesTheSite(logger as Logger) as Boolean {
    for (var i = 0; i < SOLVED.size(); i++) {
        var c = SOLVED[i];
        var board = c[0] as Array<Number>;
        var s = new Solver(board, c[1] as Number, c[2] as Number, c[3] as Boolean);
        var t0 = System.getTimer();
        var steps = 1;
        while (!s.step(System.getTimer() + 40)) { steps++; }
        logger.debug("case " + i + ": value " + s.value + " in " + s.nodes + " nodes, " + steps + " steps, " + (System.getTimer() - t0) + " ms");
        Test.assertEqual(s.value, c[4]);
        // The move it found is real: an empty niche, and a vase off the shelf.
        Test.assertEqual(board[s.bestCell], Rules.EMPTY);
        Test.assert(((c[2] as Number) & (1 << s.bestGive)) != 0);
        // And it keeps the value: after it, the other side cannot do better.
        var b = board.slice(0, null);
        b[s.bestCell] = c[1] as Number;
        var rest = (c[2] as Number) & ~(1 << s.bestGive);
        if (Rules.canWin(b, s.bestGive, false)) {
            Test.assertEqual(s.value, -1);
        } else if (rest != 0) {
            var t = new Solver(b, s.bestGive, rest, c[3] as Boolean);
            while (!t.step(System.getTimer() + 40)) {}
            Test.assertEqual(-t.value, s.value);
        }
    }
    return true;
}

(:test)
function testHouseTakesWinsAndHandsNoneOver(logger as Logger) as Boolean {
    var g = new Game(false, 0);
    var plays = [[1, 0], [3, 1], [5, 2]];        // three tall vases on the top row
    for (var i = 0; i < plays.size(); i++) {
        g.give(plays[i][0]);
        g.place(plays[i][1]);
    }
    // Every tall vase left would win in niche 3: the sharp house gives a short one.
    for (var k = 0; k < 20; k++) {
        var piece = House.chooseGive(g, House.SHARP);
        Test.assertEqual(piece & 1, 0);
    }
    // Handed a tall vase, it sets it in niche 3 and wins.
    g.give(7);
    var move = new HouseMove(g, House.SHARP);
    while (!move.step()) {}
    Test.assertEqual(move.cell, 3);
    return true;
}
