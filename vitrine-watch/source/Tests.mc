import Toybox.Lang;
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
