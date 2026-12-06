import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// The milk screen. Idle: the stock in ml, where it is, the milk to use first
// and how long it keeps, then Give (a bottle) / Add (a pumping). While a bottle runs: its
// clock, what is in it and where from, then Stop. A tap above the buttons, or
// the action button, opens a menu with the stock list and a refresh; a swipe
// up opens the stock list.
class MilkView extends WatchUi.View {
    const REFETCH_TICKS = 30; // ask the site again every half minute while open

    hidden var model as MilkModel;
    hidden var timer as Timer.Timer? = null;
    hidden var ticks as Number = 0;

    function initialize(m as MilkModel) {
        View.initialize();
        model = m;
    }

    function onShow() as Void {
        model.refresh();
        timer = new Timer.Timer();
        timer.start(method(:onTick), 1000, true);
    }

    function onHide() as Void {
        if (timer != null) {
            timer.stop();
            timer = null;
        }
    }

    function onTick() as Void {
        ticks++;
        if (ticks % REFETCH_TICKS == 0) {
            model.refresh();
        }
        WatchUi.requestUpdate();
    }

    // The buttons at the bottom: [id, label, colour, filled, ink].
    function buttons() as Array {
        if (model.bottle() != null) {
            return [["stop", "Stop", Pal.BARK, true, Pal.PAPER]];
        }
        // A breastfeed running keeps the bottle off.
        var free = model.running() == null;
        return [
            ["bottle", "Give", free ? Pal.BOTTLE : Pal.LINE, true, Pal.PAPER],
            ["pump", "Add", Pal.MOSS, false, Pal.INK]
        ];
    }

    // Which button a tap at (x, y) lands on, or null: the lower third, split down the middle.
    function buttonAt(x as Number, y as Number) as String? {
        var w = System.getDeviceSettings().screenWidth, h = System.getDeviceSettings().screenHeight;
        if (y < h * 64 / 100) {
            return null;
        }
        var b = buttons();
        var hit = (b.size() == 1 || x < w / 2 ? b[0] : b[1]) as Array;
        return hit[0] as String;
    }

    function onUpdate(dc as Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight(), cx = w / 2;
        var center = Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER;
        if (dc has :setAntiAlias) {
            dc.setAntiAlias(true);
        }
        dc.setColor(Pal.INK, Pal.PAPER);
        dc.clear();
        dc.setColor(Pal.INK3, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 12 / 100, Graphics.FONT_XTINY, "MILK", center);

        var s = model.summary;
        var run = model.bottle();
        if (s == null) {
            dc.setColor(Pal.INK2, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 40 / 100, Graphics.FONT_SMALL, model.busy ? "Loading..." : "No data yet", center);
        } else if (run != null) {
            drawBottle(dc, run);
        } else {
            drawStock(dc);
        }

        // What is going on: sending, what the site did, or what went wrong.
        var said = model.saying();
        var status = model.message != null ? model.message : model.busy && s != null ? "Sending..." : said;
        if (status == null && run == null && model.running() != null) {
            status = "A feed is running";
        }
        if (status != null) {
            dc.setColor(model.message != null ? Pal.DANGER : said != null && !model.busy ? Pal.MOSS : Pal.INK3, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 63 / 100, Graphics.FONT_XTINY, status, center);
        }

        var b = buttons();
        var by = h * 68 / 100, bh = h * 14 / 100, gap = 10, half = w * 31 / 100;
        for (var i = 0; i < b.size(); i++) {
            var button = b[i] as Array;
            var x0 = b.size() == 1 ? cx - half / 2 - 10 : (i == 0 ? cx - half - gap / 2 : cx + gap / 2);
            var bw = b.size() == 1 ? half + 20 : half;
            Art.pill(dc, x0, by, bw, bh, model.busy ? Pal.LINE : button[2] as Number, button[3] as Boolean, button[1] as String, button[4] as Number);
        }
    }

    // The stock: the ml in large, how many containers and where, then the milk to use first.
    hidden function drawStock(dc as Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight(), cx = w / 2;
        var center = Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER;
        var total = model.num("total", 0), count = model.num("count", 0);
        var number = total.toString();
        var nw = dc.getTextWidthInPixels(number, Graphics.FONT_NUMBER_MEDIUM);
        var uw = dc.getTextWidthInPixels(" ml", Graphics.FONT_SMALL);
        var x = cx - (nw + uw) / 2;
        dc.setColor(Pal.INK, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, h * 27 / 100, Graphics.FONT_NUMBER_MEDIUM, number, Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.setColor(Pal.INK2, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x + nw, h * 30 / 100, Graphics.FONT_SMALL, " ml", Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);

        // Fridge 300 · Freezer 120, as on the Milk tab
        var places = model.summary["places"];
        var where = "";
        var order = ["fridge", "thawed", "room", "freezer"];
        if (places instanceof Dictionary) {
            for (var i = 0; i < order.size(); i++) {
                var v = places[order[i]];
                if (v instanceof Number) {
                    where += (where.length() > 0 ? " · " : "") + MilkFmt.placeName(order[i]) + " " + v;
                }
            }
        }
        dc.setColor(Pal.INK3, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 40 / 100, Graphics.FONT_XTINY, count == 0 ? "Nothing stored" : count + (count == 1 ? " container" : " containers") + " in stock", center);
        if (where.length() > 0) {
            dc.setColor(Pal.INK2, Graphics.COLOR_TRANSPARENT);
            var font = dc.getTextWidthInPixels(where, Graphics.FONT_XTINY) > w * 80 / 100 ? Graphics.FONT_XTINY : Graphics.FONT_TINY;
            dc.drawText(cx, h * 47 / 100, font, where, center);
        }
        var soon = model.summary["soon"];
        if (soon instanceof Dictionary) {
            var until = soon["until"] as Number;
            dc.setColor(MilkFmt.untilColour(until), Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 55 / 100, Graphics.FONT_TINY, "#" + soon["no"] + " · " + soon["left"] + " ml · " + MilkFmt.until(until), center);
        } else if (count > 0) {
            dc.setColor(Pal.INK3, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 55 / 100, Graphics.FONT_XTINY, "None ready for a bottle", center);
        }
    }

    // A bottle running: its clock, what is in it, and where it came from.
    hidden function drawBottle(dc as Dc, run as Dictionary) as Void {
        var h = dc.getHeight(), cx = dc.getWidth() / 2;
        var center = Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER;
        var paused = run["paused"] == true;
        dc.setColor(paused ? Pal.INK3 : Pal.INK, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 30 / 100, Graphics.FONT_NUMBER_MEDIUM, Fmt.clock(Fmt.active(run, model.fetchedAt())), center);
        dc.setColor(Pal.BOTTLE, Graphics.COLOR_TRANSPARENT);
        var what = (paused ? "Resting · " : "") + "Bottle" + (run["ml"] instanceof Number ? " · " + run["ml"] + " ml" : "");
        dc.drawText(cx, h * 44 / 100, Graphics.FONT_TINY, what, center);
        var from = MilkFmt.nos(run["from"]);
        if (run["formula"] instanceof Number) {
            from += (from.length() > 0 ? " + " : "") + "formula";
        }
        dc.setColor(Pal.INK3, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 53 / 100, Graphics.FONT_XTINY, (from.length() > 0 ? "from " + from + " · " : "") + "since " + Fmt.time(run["start"] as Number), center);
    }
}

class MilkDelegate extends WatchUi.BehaviorDelegate {
    hidden var model as MilkModel;
    hidden var view as MilkView;
    hidden var flow as MilkFlow;

    function initialize(m as MilkModel, v as MilkView) {
        BehaviorDelegate.initialize();
        model = m;
        view = v;
        flow = new MilkFlow(m);
    }

    // A touchscreen turns a tap into onSelect before onTap, and onSelect has
    // no coordinates, so onSelect declines and the tap lands here: a button
    // acts (not while a request is out), anywhere else opens the menu.
    function onTap(event as WatchUi.ClickEvent) as Boolean {
        var xy = event.getCoordinates();
        var action = view.buttonAt(xy[0], xy[1]);
        if (action == null) {
            flow.openMenu();
        } else if (!model.busy) {
            flow.act(action);
        }
        return true;
    }

    function onSelect() as Boolean {
        return false;
    }

    function onNextPage() as Boolean {
        flow.openStock();
        return true;
    }

    function onKey(event as WatchUi.KeyEvent) as Boolean {
        if (event.getKey() == WatchUi.KEY_ENTER) {
            flow.openMenu();
            return true;
        }
        return false;
    }

    function onMenu() as Boolean {
        flow.openMenu();
        return true;
    }
}
