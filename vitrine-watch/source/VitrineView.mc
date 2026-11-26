import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// Two players pass the watch, or one plays the house (always the second
// side). Two screens, a swipe apart: the cabinet, where the vase in hand is
// set, and the shelf, where the next one is chosen. The watch turns to the
// one the move needs. A tap picks, a second tap on the pick (or the top
// button) confirms, a tap elsewhere or the back button lets go of it.
class VitrineView extends WatchUi.View {
    // The 4 x 4 grid: 68 px niches inside the round 416 px screen.
    const CELL = 68;
    const X0 = 72;
    const Y0 = 66;
    const GRID = 272;

    // The site's cabinet colours, darkened for the black screen.
    const WALNUT = 0x5a3d27;
    const WALNUT_DEEP = 0x3a271a;
    const NICHE = 0x140d08;
    const BRASS = 0xc9ab6a;
    const BRASS_DEEP = 0x8c7349;
    const GLOW = 0xf3d98f;
    const WIN_NICHE = 0x4a3816;
    const SIDE_COLORS = [0xe0b867, 0xe39a9e];   // brass for the first player, rose for the second

    const CABINET = 0;
    const SHELF = 1;

    var game as Game;
    var screen as Number = SHELF;
    var choice as Number = Rules.NONE;
    var score as Array<Number> = [0, 0];
    var first as Number = 0;
    var squaresNext as Boolean = false;
    var opponent as Number = 0;          // 0 a friend, else House.GENTLE or House.SHARP

    // The house's turn: its thinking, the vase it plans to hand over, the
    // niche it just set (lit for a moment), and when it may act next.
    private var _house as HouseMove?;
    private var _planned as Number = Rules.NONE;
    private var _shown as Number = Rules.NONE;
    private var _houseAt as Number = 0;
    private var _houseTimer as Timer.Timer?;

    private var _vases as Array<WatchUi.BitmapResource> = [] as Array<WatchUi.BitmapResource>;
    private var _timer as Timer.Timer?;

    function initialize() {
        View.initialize();
        var saved = Application.Storage.getValue("game");
        var g = saved instanceof Array ? Game.load(saved as Array<Number>) : null;
        var s = Application.Storage.getValue("score");
        if (s instanceof Array && s.size() == 2) { score = s as Array<Number>; }
        var f = Application.Storage.getValue("first");
        if (f instanceof Number) { first = f; }
        var q = Application.Storage.getValue("squares");
        if (q instanceof Boolean) { squaresNext = q; }
        var o = Application.Storage.getValue("opponent");
        if (o instanceof Number) { opponent = o; }
        game = g != null ? g : new Game(squaresNext, first);
        screen = game.phase == Rules.GIVE ? SHELF : CABINET;
    }

    function onLayout(dc as Graphics.Dc) as Void {
        var ids = [
            Rez.Drawables.Vase0, Rez.Drawables.Vase1, Rez.Drawables.Vase2, Rez.Drawables.Vase3,
            Rez.Drawables.Vase4, Rez.Drawables.Vase5, Rez.Drawables.Vase6, Rez.Drawables.Vase7,
            Rez.Drawables.Vase8, Rez.Drawables.Vase9, Rez.Drawables.Vase10, Rez.Drawables.Vase11,
            Rez.Drawables.Vase12, Rez.Drawables.Vase13, Rez.Drawables.Vase14, Rez.Drawables.Vase15
        ];
        _vases = [] as Array<WatchUi.BitmapResource>;
        for (var i = 0; i < 16; i++) {
            _vases.add(WatchUi.loadResource(ids[i]) as WatchUi.BitmapResource);
        }
    }

    function onShow() as Void {
        startHouse();
    }

    function onHide() as Void {
        stopTimer();
        stopHouse();
        save();
    }

    function save() as Void {
        Application.Storage.setValue("game", game.save());
        Application.Storage.setValue("score", score);
        Application.Storage.setValue("first", first);
        Application.Storage.setValue("squares", squaresNext);
        Application.Storage.setValue("opponent", opponent);
    }

    // ------------------------------------------------------------ playing

    // A tap at (x, y). Returns true when it did something.
    function tap(x as Number, y as Number) as Boolean {
        if (game.phase == Rules.OVER) {
            newGame();
            return true;
        }
        if (houseTurn()) { return false; }
        var slot = slotAt(x, y);
        if (screen != (game.phase == Rules.PLACE ? CABINET : SHELF)) {
            show(game.phase == Rules.PLACE ? CABINET : SHELF);
            return true;
        }
        // With a pick up, a tap on it confirms and a tap anywhere else lets go.
        if (choice != Rules.NONE) {
            return slot == choice ? confirm() : cancel();
        }
        if (slot < 0) { return false; }
        if (game.phase == Rules.PLACE ? game.board[slot] != Rules.EMPTY : !game.onShelf(slot)) { return false; }
        choice = slot;
        WatchUi.requestUpdate();
        return true;
    }

    // The top button, or a second tap on the pick.
    function confirm() as Boolean {
        if (game.phase == Rules.OVER) { newGame(); return true; }
        if (choice == Rules.NONE || houseTurn()) { return false; }
        var pick = choice;
        choice = Rules.NONE;
        if (game.phase == Rules.GIVE) {
            game.give(pick);
            screen = CABINET;
        } else {
            game.place(pick);
            if (game.phase == Rules.OVER) {
                if (game.winner >= 0) { score[game.winner] += 1; }
            } else {
                // Let the vase just set be seen before the shelf comes up.
                stopTimer();
                _timer = new Timer.Timer();
                (_timer as Timer.Timer).start(method(:toShelf), 900, false);
            }
        }
        save();
        WatchUi.requestUpdate();
        startHouse();
        return true;
    }

    function toShelf() as Void {
        _timer = null;
        if (game.phase == Rules.GIVE) { show(SHELF); }
    }

    // The back button lets go of a pick; false when there is none.
    function cancel() as Boolean {
        if (choice == Rules.NONE) { return false; }
        choice = Rules.NONE;
        WatchUi.requestUpdate();
        return true;
    }

    // The menu button: three brass bars in the free band left of the grid.
    function onMenuButton(x as Number, y as Number) as Boolean {
        return x < X0 - 10 && (y - (Y0 + GRID / 2)).abs() < 56;
    }

    function toggleScreen() as Void {
        show(screen == CABINET ? SHELF : CABINET);
    }

    function show(which as Number) as Void {
        stopTimer();
        screen = which;
        WatchUi.requestUpdate();
    }

    // The other side chooses first next time.
    function newGame() as Void {
        stopTimer();
        stopHouse();
        first = 1 - first;
        game = new Game(squaresNext, first);
        choice = Rules.NONE;
        screen = SHELF;
        save();
        WatchUi.requestUpdate();
        startHouse();
    }

    // A new opponent starts afresh: score to nothing, and you choose first.
    function setOpponent(which as Number) as Void {
        opponent = which;
        score = [0, 0];
        first = 1;
        newGame();
    }

    // ------------------------------------------------------------ the house

    function houseTurn() as Boolean {
        return opponent != 0 && game.phase != Rules.OVER && game.turn == 1;
    }

    // Starts the house's timer when it is the house's turn; it waits a
    // moment first, so its move does not land the instant yours does.
    private function startHouse() as Void {
        if (!houseTurn() || _houseTimer != null) { return; }
        _houseAt = System.getTimer() + 700;
        _houseTimer = new Timer.Timer();
        (_houseTimer as Timer.Timer).start(method(:houseTick), 60, true);
    }

    private function stopHouse() as Void {
        if (_houseTimer != null) {
            (_houseTimer as Timer.Timer).stop();
            _houseTimer = null;
        }
        _house = null;
        _planned = Rules.NONE;
        _shown = Rules.NONE;
    }

    function houseTick() as Void {
        if (!houseTurn()) { stopHouse(); WatchUi.requestUpdate(); return; }
        if (System.getTimer() < _houseAt) { return; }
        if (game.phase == Rules.PLACE) {
            if (_house == null) { _house = new HouseMove(game, opponent); }
            var move = _house as HouseMove;
            if (!move.step()) { return; }
            _house = null;
            _planned = move.give;
            game.place(move.cell);
            _shown = move.cell;
            screen = CABINET;
            if (game.phase == Rules.OVER) {
                if (game.winner >= 0) { score[game.winner] += 1; }
                stopHouse();
            } else {
                _houseAt = System.getTimer() + 900;   // let its vase be seen
            }
        } else {
            var piece = game.onShelf(_planned) ? _planned : House.chooseGive(game, opponent);
            stopHouse();
            game.give(piece);
            screen = CABINET;
        }
        save();
        WatchUi.requestUpdate();
    }

    // The square rule changes the game at once only before the first move.
    function setSquares(on as Boolean) as Void {
        squaresNext = on;
        if (game.moves == 0) { game.squares = on; }
        save();
        WatchUi.requestUpdate();
    }

    function resetScore() as Void {
        score = [0, 0];
        save();
        WatchUi.requestUpdate();
    }

    private function stopTimer() as Void {
        if (_timer != null) {
            (_timer as Timer.Timer).stop();
            _timer = null;
        }
    }

    // The niche or shelf place under (x, y), or NONE.
    private function slotAt(x as Number, y as Number) as Number {
        if (x < X0 || y < Y0 || x >= X0 + GRID || y >= Y0 + GRID) { return Rules.NONE; }
        return ((y - Y0) / CELL) * 4 + (x - X0) / CELL;
    }

    // ------------------------------------------------------------ drawing

    function onUpdate(dc as Graphics.Dc) as Void {
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();
        if (screen == CABINET) { drawCabinet(dc); } else { drawShelf(dc); }
        drawStatus(dc);
        drawDots(dc);
        drawMenuButton(dc);
    }

    private function drawCabinet(dc as Graphics.Dc) as Void {
        dc.setColor(WALNUT_DEEP, Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(X0 - 8, Y0 - 8, GRID + 16, GRID + 16, 12);
        dc.setColor(BRASS_DEEP, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(2);
        dc.drawRoundedRectangle(X0 - 5, Y0 - 5, GRID + 10, GRID + 10, 10);
        var over = game.phase == Rules.OVER;
        for (var cell = 0; cell < 16; cell++) {
            var x = X0 + (cell % 4) * CELL;
            var y = Y0 + (cell / 4) * CELL;
            var won = over && (game.winCells & (1 << cell)) != 0;
            dc.setColor(won ? WIN_NICHE : NICHE, Graphics.COLOR_TRANSPARENT);
            dc.fillRoundedRectangle(x + 3, y + 3, CELL - 6, CELL - 6, 7);
            var piece = game.board[cell];
            if (cell == choice) { piece = game.hand; }
            if (piece >= 0) { dc.drawBitmap(x + 13, y + 1, _vases[piece]); }
            if (cell == choice || cell == _shown || won) { ring(dc, x, y, GLOW, 3); }
        }
        dc.setPenWidth(1);
        // The vase in hand waits below the cabinet until it is set.
        if (game.phase == Rules.PLACE && choice == Rules.NONE) {
            dc.drawBitmap(dc.getWidth() / 2 - 21, Y0 + GRID + 12, _vases[game.hand]);
        }
    }

    // The shelf: four brass-edged boards, the vases standing on them in the
    // order of their numbers; a gap where one has gone.
    private function drawShelf(dc as Graphics.Dc) as Void {
        for (var row = 0; row < 4; row++) {
            var y = Y0 + row * CELL;
            dc.setColor(WALNUT, Graphics.COLOR_TRANSPARENT);
            dc.fillRectangle(X0 - 6, y + CELL - 6, GRID + 12, 5);
            dc.setColor(BRASS_DEEP, Graphics.COLOR_TRANSPARENT);
            dc.drawLine(X0 - 6, y + CELL - 6, X0 + GRID + 6, y + CELL - 6);
            for (var col = 0; col < 4; col++) {
                var piece = row * 4 + col;
                var x = X0 + col * CELL;
                if (game.onShelf(piece)) {
                    if (piece == choice) {
                        dc.setColor(WIN_NICHE, Graphics.COLOR_TRANSPARENT);
                        dc.fillRoundedRectangle(x + 3, y + 3, CELL - 6, CELL - 9, 7);
                    }
                    dc.drawBitmap(x + 13, y - 1, _vases[piece]);
                    if (piece == choice) { ring(dc, x, y, GLOW, 3); }
                } else {
                    dc.setColor(0x2a1d13, Graphics.COLOR_TRANSPARENT);
                    dc.fillEllipse(x + CELL / 2, y + CELL - 9, 12, 3);
                }
            }
        }
    }

    private function ring(dc as Graphics.Dc, x as Number, y as Number, color as Number, pen as Number) as Void {
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(pen);
        dc.drawRoundedRectangle(x + 2, y + 2, CELL - 4, CELL - 4, 8);
        dc.setPenWidth(1);
    }

    // Who acts, in their colour, above; the score or the winning traits below.
    private function drawStatus(dc as Graphics.Dc) as Void {
        var cx = dc.getWidth() / 2;
        var top = "";
        var color = SIDE_COLORS[game.turn];
        if (game.phase == Rules.OVER) {
            if (game.winner == Rules.DRAW) {
                top = text(Rez.Strings.Draw);
                color = Graphics.COLOR_LT_GRAY;
            } else {
                top = opponent == 0 ? Lang.format(text(Rez.Strings.Wins), [player(game.winner)])
                    : text(game.winner == 0 ? Rez.Strings.YouWin : Rez.Strings.HouseWins);
                color = SIDE_COLORS[game.winner];
            }
        } else if (choice != Rules.NONE) {
            top = text(Rez.Strings.Confirm);
        } else if (houseTurn()) {
            top = text(Rez.Strings.HouseThinks);
        } else if (opponent != 0) {
            top = text(game.phase == Rules.GIVE ? Rez.Strings.YouChoose : Rez.Strings.YouPlace);
        } else {
            top = Lang.format(text(game.phase == Rules.GIVE ? Rez.Strings.Chooses : Rez.Strings.Places), [player(game.turn)]);
        }
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, 30, Graphics.FONT_XTINY, top, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);

        var bottom = Y0 + GRID + 30;
        if (game.phase == Rules.OVER) {
            if (game.winner != Rules.DRAW) {
                dc.setColor(GLOW, Graphics.COLOR_TRANSPARENT);
                dc.drawText(cx, bottom, Graphics.FONT_XTINY, traitWords(game.winTraits), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            }
            dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, bottom + 32, Graphics.FONT_XTINY, score[0] + " – " + score[1], Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        } else if (screen == SHELF || game.phase == Rules.GIVE) {
            var a = score[0].toString();
            var b = score[1].toString();
            var dash = " – ";
            var wa = dc.getTextWidthInPixels(a, Graphics.FONT_XTINY);
            var wd = dc.getTextWidthInPixels(dash, Graphics.FONT_XTINY);
            var wb = dc.getTextWidthInPixels(b, Graphics.FONT_XTINY);
            var x = cx - (wa + wd + wb) / 2;
            dc.setColor(SIDE_COLORS[0], Graphics.COLOR_TRANSPARENT);
            dc.drawText(x, bottom, Graphics.FONT_XTINY, a, Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.setColor(Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
            dc.drawText(x + wa, bottom, Graphics.FONT_XTINY, dash, Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.setColor(SIDE_COLORS[1], Graphics.COLOR_TRANSPARENT);
            dc.drawText(x + wa + wd, bottom, Graphics.FONT_XTINY, b, Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
        }
        if (game.squares) {
            dc.setColor(BRASS_DEEP, Graphics.COLOR_TRANSPARENT);
            var s = 5;
            dc.drawRectangle(cx - s - 1, 48, s, s);
            dc.drawRectangle(cx + 1, 48, s, s);
        }
    }

    // Two dots on the right edge: which of the two screens is up.
    private function drawMenuButton(dc as Graphics.Dc) as Void {
        var y = Y0 + GRID / 2;
        dc.setColor(BRASS_DEEP, Graphics.COLOR_TRANSPARENT);
        for (var i = -1; i <= 1; i++) {
            dc.fillRoundedRectangle(22, y + i * 9 - 2, 22, 4, 2);
        }
    }

    private function drawDots(dc as Graphics.Dc) as Void {
        var x = dc.getWidth() - 14;
        var y = dc.getHeight() / 2;
        for (var i = 0; i < 2; i++) {
            dc.setColor(i == screen ? BRASS : 0x3a3a3a, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(x, y - 9 + i * 18, 4);
        }
    }

    private function text(id as ResourceId) as String {
        return WatchUi.loadResource(id) as String;
    }

    private function player(side as Number) as String {
        return text(side == 0 ? Rez.Strings.Player1 : Rez.Strings.Player2);
    }

    private function traitWords(mask as Number) as String {
        var ids = [
            Rez.Strings.Tall, Rez.Strings.Jade, Rez.Strings.Faceted, Rez.Strings.Lily,
            Rez.Strings.Short, Rez.Strings.Amber, Rez.Strings.Round, Rez.Strings.Empty
        ];
        var words = "";
        for (var i = 0; i < 8; i++) {
            if ((mask & (1 << i)) == 0) { continue; }
            if (words.length() > 0) { words += " · "; }
            words += text(ids[i]);
        }
        return words;
    }
}
