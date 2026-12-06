import Toybox.Lang;
import Toybox.WatchUi;

// The steps behind each button: an amount, then where it goes or what it
// comes from, then one request to the site. Each step's screen is taken off
// before the next comes on, so back always returns to the milk screen.
class MilkFlow {
    hidden var model as MilkModel;
    hidden var pumped as Number = 0;  // the amount chosen for a pumping, while choosing where
    hidden var given as Number = 0;   // the amount chosen for a bottle, while choosing what is in it
    hidden var picked as Dictionary? = null; // the container chosen in the stock list

    function initialize(m as MilkModel) {
        model = m;
    }

    function act(action as String) as Void {
        if (action.equals("bottle")) {
            startBottle();
        } else if (action.equals("stop")) {
            stopBottle();
        } else if (action.equals("pump")) {
            startPump();
        } else if (action.equals("stock")) {
            openStock();
        } else if (action.equals("refresh")) {
            model.refresh();
        }
    }

    function openMenu() as Void {
        var menu = new WatchUi.Menu2({ :title => "Milk" });
        if (model.bottle() != null) {
            menu.addItem(new WatchUi.MenuItem("Stop the bottle", null, "stop", {}));
        } else if (model.running() == null) {
            menu.addItem(new WatchUi.MenuItem("Give", "a bottle, " + model.num("usable", 0) + " ml ready", "bottle", {}));
        }
        menu.addItem(new WatchUi.MenuItem("Add", "a pumping", "pump", {}));
        menu.addItem(new WatchUi.MenuItem("Stock", model.num("total", 0) + " ml in " + model.num("count", 0), "stock", {}));
        menu.addItem(new WatchUi.MenuItem("Refresh", null, "refresh", {}));
        WatchUi.pushView(menu, new MilkMenuDelegate(method(:onMenu)), WatchUi.SLIDE_UP);
    }

    function onMenu(id) as Void {
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        act(id as String);
    }

    // ---- a bottle -----------------------------------------------------------

    function startBottle() as Void {
        if (model.running() != null) {
            model.message = "A feed is running";
            WatchUi.requestUpdate();
            return;
        }
        // What she drinks per bottle lately, as the Milk tab counts it.
        var average = model.num("average", 0), of = model.num("averageOf", 0);
        var hint = average > 0 ? "She drinks " + average + " ml (last " + of + ")" : "First bottle";
        var ready = model.num("usable", 0);
        var title = ready > 0 ? "GIVE · " + ready + " ML READY" : "GIVE · NONE IN STOCK";
        push(new AmountView(title, model.num("usual", 90), 10, 500, hint, "Start", Pal.BOTTLE, method(:onBottle)));
    }

    // Then what is in it: the stock (oldest first), formula, or the stock topped up.
    function onBottle(ml as Number) as Void {
        given = ml;
        var ready = model.num("usable", 0);
        var menu = new WatchUi.Menu2({ :title => ml + " ml of" });
        if (ready >= ml) {
            menu.addItem(new WatchUi.MenuItem("Milk from the stock", "oldest first", "stock", {}));
        } else if (ready > 0) {
            menu.addItem(new WatchUi.MenuItem("Stock + formula", ready + " ml + " + (ml - ready) + " formula", "stock+formula", {}));
            menu.addItem(new WatchUi.MenuItem("Stock + other milk", ready + " ml from the stock", "stock", {}));
        } else {
            menu.addItem(new WatchUi.MenuItem("Other milk", "not from the stock", "stock", {}));
        }
        menu.addItem(new WatchUi.MenuItem("Formula", "all of it", "formula", {}));
        WatchUi.pushView(menu, new MilkMenuDelegate(method(:onFill)), WatchUi.SLIDE_LEFT);
    }

    function onFill(id) as Void {
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
        model.giveBottle(given, id as String);
    }

    function stopBottle() as Void {
        var run = model.bottle();
        if (run == null) {
            return;
        }
        if (!(run["ml"] instanceof Number)) {
            model.stopBottle(null);
            return;
        }
        var ml = run["ml"] as Number;
        push(new AmountView("SHE DRANK, OF " + ml + " ML", ml, 0, ml, "What she left is thrown", "Stop", Pal.BARK, method(:onDrunk)));
    }

    function onDrunk(ml as Number) as Void {
        model.stopBottle(ml);
    }

    // ---- a pumping ----------------------------------------------------------

    function startPump() as Void {
        push(new AmountView("MILK PUMPED", 100, 5, 1000, null, "Next", Pal.MOSS, method(:onPumped)));
    }

    function onPumped(ml as Number) as Void {
        pumped = ml;
        var menu = new WatchUi.Menu2({ :title => ml + " ml into" });
        var n = model.num("next", 1);
        menu.addItem(new WatchUi.MenuItem("New, fridge", "#" + n, "new:fridge", {}));
        menu.addItem(new WatchUi.MenuItem("New, freezer", "#" + n, "new:freezer", {}));
        menu.addItem(new WatchUi.MenuItem("New, kept out", "#" + n + ", 4 h", "new:room", {}));
        var join = model.list("joinable");
        for (var i = 0; i < join.size(); i++) {
            var j = join[i] as Dictionary;
            menu.addItem(new WatchUi.MenuItem("Add to #" + j["no"], j["left"] + " ml in it", j["id"], {}));
        }
        WatchUi.pushView(menu, new MilkMenuDelegate(method(:onInto)), WatchUi.SLIDE_LEFT);
    }

    function onInto(id) as Void {
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
        model.pump(pumped, id as String);
    }

    // ---- the stock ----------------------------------------------------------

    function openStock() as Void {
        var stock = model.list("stock");
        var menu = new WatchUi.Menu2({ :title => "Stock · " + model.num("total", 0) + " ml" });
        if (stock.size() == 0) {
            menu.addItem(new WatchUi.MenuItem("Nothing stored", "Add milk from the menu", "none", {}));
        }
        for (var i = 0; i < stock.size(); i++) {
            var c = stock[i] as Dictionary;
            menu.addItem(new WatchUi.MenuItem("#" + c["no"] + " · " + c["left"] + " ml", MilkFmt.state(c), i, {}));
        }
        var more = model.num("count", 0) - stock.size();
        if (more > 0) {
            menu.addItem(new WatchUi.MenuItem("And " + more + " more", "on the phone", "none", {}));
        }
        WatchUi.pushView(menu, new MilkMenuDelegate(method(:onContainer)), WatchUi.SLIDE_UP);
    }

    function onContainer(id) as Void {
        if (!(id instanceof Number)) {
            return;
        }
        var c = model.list("stock")[id] as Dictionary;
        picked = c;
        var menu = new WatchUi.Menu2({ :title => "#" + c["no"] + " · " + c["left"] + " ml" });
        var moves = c["moves"] instanceof Array ? c["moves"] as Array : [];
        for (var i = 0; i < moves.size(); i++) {
            menu.addItem(new WatchUi.MenuItem(MilkFmt.moveLabel(moves[i]), null, "move:" + moves[i], {}));
        }
        if (c["out"] == true) {
            menu.addItem(new WatchUi.MenuItem(MilkFmt.moveLabel("room"), "keeps 2 h, stays out", "move:room", {}));
        }
        menu.addItem(new WatchUi.MenuItem("Throw it all away", c["left"] + " ml", "throw-all", {}));
        menu.addItem(new WatchUi.MenuItem("Throw some away", null, "throw-some", {}));
        WatchUi.pushView(menu, new MilkMenuDelegate(method(:onContainerAction)), WatchUi.SLIDE_LEFT);
    }

    function onContainerAction(id) as Void {
        var c = picked;
        if (c == null) {
            return;
        }
        // off with this menu and the list, back to the milk screen
        WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
        var what = id as String;
        if (what.find("move:") == 0) {
            model.move(c["id"] as String, what.substring(5, what.length()));
        } else if (what.equals("throw-all")) {
            WatchUi.pushView(new WatchUi.Confirmation("Throw away " + c["left"] + " ml of #" + c["no"] + "?"), new ThrowConfirm(method(:onThrowAll)), WatchUi.SLIDE_IMMEDIATE);
        } else {
            var left = c["left"] as Number;
            push(new AmountView("THROW AWAY FROM #" + c["no"], left / 2 > 10 ? left / 2 / 10 * 10 : left, 1, left, left + " ml in it", "Throw", Pal.DANGER, method(:onThrowSome)));
        }
    }

    function onThrowAll() as Void {
        if (picked != null) {
            model.throwAway(picked["id"] as String, picked["left"] as Number);
        }
    }

    function onThrowSome(ml as Number) as Void {
        if (picked != null) {
            model.throwAway(picked["id"] as String, ml);
        }
    }

    hidden function push(v as AmountView) as Void {
        WatchUi.pushView(v, new AmountDelegate(v), WatchUi.SLIDE_LEFT);
    }
}

// A Menu2 whose choice goes to one method, with the item's id.
class MilkMenuDelegate extends WatchUi.Menu2InputDelegate {
    hidden var then as Method;

    function initialize(m as Method) {
        Menu2InputDelegate.initialize();
        then = m;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if ("none".equals(id)) {
            return;
        }
        then.invoke(id);
    }
}

class ThrowConfirm extends WatchUi.ConfirmationDelegate {
    hidden var then as Method;

    function initialize(m as Method) {
        ConfirmationDelegate.initialize();
        then = m;
    }

    function onResponse(response as WatchUi.Confirm) as Boolean {
        if (response == WatchUi.CONFIRM_YES) {
            then.invoke();
        }
        return true;
    }
}
