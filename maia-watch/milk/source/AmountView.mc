import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// Choosing a number of ml: the amount large in the middle, -50 -10 +10 +50
// under it, and the button that goes on at the bottom. The back button
// leaves without doing anything.
class AmountView extends WatchUi.View {
    const STEPS = [-50, -10, 10, 50];

    var title as String;
    var value as Number;
    var low as Number;
    var high as Number;
    var hint as String?;
    var ok as String;
    var colour as Number;
    var done as Method; // called with the amount once the button is tapped

    function initialize(t as String, start as Number, lo as Number, hi as Number, h as String?, button as String, c as Number, then as Method) {
        View.initialize();
        title = t;
        low = lo;
        high = hi;
        value = clamp(start);
        hint = h;
        ok = button;
        colour = c;
        done = then;
    }

    function clamp(v as Number) as Number {
        return v < low ? low : v > high ? high : v;
    }

    function step(by as Number) as Void {
        value = clamp(value + by);
        WatchUi.requestUpdate();
    }

    // Where the step buttons and the main button are, for drawing and tapping.
    function stepBox(i as Number, w as Number, h as Number) as Array {
        var bw = w * 19 / 100, gap = w * 2 / 100;
        var x0 = w / 2 - 2 * bw - gap * 3 / 2;
        var x = x0 + i * (bw + gap) + (i >= 2 ? gap : 0);
        return [x, h * 52 / 100, bw, h * 11 / 100];
    }

    function okBox(w as Number, h as Number) as Array {
        return [w * 30 / 100, h * 70 / 100, w * 40 / 100, h * 14 / 100];
    }

    // What a tap at (x, y) does: a step, "ok", or null.
    function hit(x as Number, y as Number) as Object? {
        var w = System.getDeviceSettings().screenWidth, h = System.getDeviceSettings().screenHeight;
        var b = okBox(w, h);
        // the main button, generously: the whole width under the steps
        if (y >= (b[1] as Number) - h * 3 / 100) {
            return "ok";
        }
        for (var i = 0; i < STEPS.size(); i++) {
            var s = stepBox(i, w, h);
            if (x >= (s[0] as Number) - 4 && x <= (s[0] as Number) + (s[2] as Number) + 4 && y >= (s[1] as Number) - 10 && y <= (s[1] as Number) + (s[3] as Number) + 10) {
                return STEPS[i];
            }
        }
        return null;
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
        dc.drawText(cx, h * 15 / 100, Graphics.FONT_XTINY, title, center);
        if (hint != null) {
            dc.drawText(cx, h * 23 / 100, Graphics.FONT_XTINY, hint, center);
        }
        // the amount, with "ml" beside it in a smaller letter
        var number = value.toString();
        var nw = dc.getTextWidthInPixels(number, Graphics.FONT_NUMBER_MEDIUM);
        var uw = dc.getTextWidthInPixels(" ml", Graphics.FONT_SMALL);
        var x = cx - (nw + uw) / 2;
        dc.setColor(Pal.INK, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, h * 38 / 100, Graphics.FONT_NUMBER_MEDIUM, number, Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.setColor(Pal.INK2, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x + nw, h * 41 / 100, Graphics.FONT_SMALL, " ml", Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);

        for (var i = 0; i < STEPS.size(); i++) {
            var s = stepBox(i, w, h);
            var by = STEPS[i] as Number;
            var can = by < 0 ? value > low : value < high;
            Art.pill(dc, s[0] as Number, s[1] as Number, s[2] as Number, s[3] as Number, can ? Pal.INK3 : Pal.LINE, false, (by > 0 ? "+" : "") + by, Pal.INK);
        }
        var b = okBox(w, h);
        Art.pill(dc, b[0] as Number, b[1] as Number, b[2] as Number, b[3] as Number, colour, true, ok, Pal.PAPER);
    }
}

class AmountDelegate extends WatchUi.BehaviorDelegate {
    hidden var view as AmountView;

    function initialize(v as AmountView) {
        BehaviorDelegate.initialize();
        view = v;
    }

    function onTap(event as WatchUi.ClickEvent) as Boolean {
        var xy = event.getCoordinates();
        var what = view.hit(xy[0], xy[1]);
        if (what instanceof Number) {
            view.step(what);
        } else if ("ok".equals(what)) {
            WatchUi.popView(WatchUi.SLIDE_RIGHT);
            view.done.invoke(view.value);
        }
        return true;
    }

    function onSelect() as Boolean {
        return false;
    }

    // A swipe up adds ten, a swipe down takes ten away.
    function onNextPage() as Boolean {
        view.step(10);
        return true;
    }

    function onPreviousPage() as Boolean {
        view.step(-10);
        return true;
    }
}
