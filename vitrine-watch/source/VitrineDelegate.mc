import Toybox.Lang;
import Toybox.WatchUi;

const OPPONENTS = [Rez.Strings.Friend, Rez.Strings.HouseGentle, Rez.Strings.HouseSharp];

class VitrineDelegate extends WatchUi.BehaviorDelegate {
    private var _view as VitrineView;

    function initialize(view as VitrineView) {
        BehaviorDelegate.initialize();
        _view = view;
    }

    function onTap(event as WatchUi.ClickEvent) as Boolean {
        var xy = event.getCoordinates();
        if (_view.onMenuButton(xy[0], xy[1])) { return onMenu(); }
        _view.tap(xy[0], xy[1]);
        return true;
    }

    // The top button confirms the pick. A tap on a touch screen also comes as
    // onSelect before onTap, so the button is taken here, by its key, and
    // onSelect declines to let every tap reach onTap with its place.
    function onKey(event as WatchUi.KeyEvent) as Boolean {
        if (event.getKey() == WatchUi.KEY_ENTER) {
            _view.confirm();
            return true;
        }
        return false;
    }

    function onSelect() as Boolean {
        return false;
    }

    // The bottom button lets go of a pick, else leaves.
    function onBack() as Boolean {
        return _view.cancel();
    }

    // A swipe up or down turns between the cabinet and the shelf.
    function onNextPage() as Boolean {
        _view.toggleScreen();
        return true;
    }

    function onPreviousPage() as Boolean {
        _view.toggleScreen();
        return true;
    }

    // The menu button on the left edge, or holding the bottom button: a new
    // game, the square rule, the score.
    function onMenu() as Boolean {
        var menu = new WatchUi.Menu2({ :title => WatchUi.loadResource(Rez.Strings.AppName) as String });
        menu.addItem(new WatchUi.MenuItem(WatchUi.loadResource(Rez.Strings.NewGame) as String, null, :newGame, {}));
        menu.addItem(new WatchUi.MenuItem(WatchUi.loadResource(Rez.Strings.Opponent) as String,
            WatchUi.loadResource(OPPONENTS[_view.opponent]) as String, :opponent, {}));
        menu.addItem(new WatchUi.ToggleMenuItem(WatchUi.loadResource(Rez.Strings.Squares) as String,
            WatchUi.loadResource(Rez.Strings.SquaresHint) as String, :squares, _view.squaresNext, {}));
        menu.addItem(new WatchUi.MenuItem(WatchUi.loadResource(Rez.Strings.ResetScore) as String,
            _view.score[0] + " – " + _view.score[1], :resetScore, {}));
        WatchUi.pushView(menu, new VitrineMenuDelegate(_view), WatchUi.SLIDE_UP);
        return true;
    }
}

class VitrineMenuDelegate extends WatchUi.Menu2InputDelegate {
    private var _view as VitrineView;

    function initialize(view as VitrineView) {
        Menu2InputDelegate.initialize();
        _view = view;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if (id == :squares) {
            _view.setSquares((item as WatchUi.ToggleMenuItem).isEnabled());
            return;
        }
        if (id == :opponent) {
            var menu = new WatchUi.Menu2({ :title => WatchUi.loadResource(Rez.Strings.Opponent) as String });
            for (var i = 0; i < OPPONENTS.size(); i++) {
                menu.addItem(new WatchUi.MenuItem(WatchUi.loadResource(OPPONENTS[i]) as String,
                    i == _view.opponent ? WatchUi.loadResource(Rez.Strings.Current) as String : null, i, {}));
            }
            WatchUi.pushView(menu, new OpponentMenuDelegate(_view), WatchUi.SLIDE_LEFT);
            return;
        }
        if (id == :newGame) {
            _view.newGame();
        } else if (id == :resetScore) {
            _view.resetScore();
        }
        WatchUi.popView(WatchUi.SLIDE_DOWN);
    }
}

// Choosing the opponent starts a new game with the score at nothing.
class OpponentMenuDelegate extends WatchUi.Menu2InputDelegate {
    private var _view as VitrineView;

    function initialize(view as VitrineView) {
        Menu2InputDelegate.initialize();
        _view = view;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        _view.setOpponent(item.getId() as Number);
    }
}
