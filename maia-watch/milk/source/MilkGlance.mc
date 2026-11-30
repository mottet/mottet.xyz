import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.Timer;
import Toybox.WatchUi;

// In the glance list: "Milk" over "420 ml · #12 5 h left", or "Bottle · 6 min"
// while one runs. It asks the site for the short summary each time it comes
// on screen (when its copy is more than half a minute old) and once a minute
// while it stays there.
(:glance)
class MilkGlance extends WatchUi.GlanceView {
    const STALE_S = 30;
    hidden var timer as Timer.Timer? = null;
    hidden var asking as Boolean = false;

    function initialize() {
        GlanceView.initialize();
    }

    function onShow() as Void {
        var s = load();
        if (s == null || Time.now().value() - (s["fetchedAt"] as Number) >= STALE_S) {
            ask();
        }
        timer = new Timer.Timer();
        timer.start(method(:onTick), 60000, true);
    }

    function onHide() as Void {
        if (timer != null) {
            timer.stop();
            timer = null;
        }
    }

    function onTick() as Void {
        ask();
        WatchUi.requestUpdate();
    }

    function load() as Dictionary? {
        var s = Application.Storage.getValue("milkGlance");
        return s instanceof Dictionary ? s : null;
    }

    function ask() as Void {
        if (asking || !System.getDeviceSettings().phoneConnected) {
            return;
        }
        asking = true;
        Api.milkFetch(true, method(:onReply));
    }

    function onReply(code as Number, data as Dictionary or String or Null) as Void {
        asking = false;
        if (code == 200 && data instanceof Dictionary) {
            Application.Storage.setValue("milkGlance", MilkFmt.brief(MilkFmt.strip(data)));
            WatchUi.requestUpdate();
        }
    }

    // The one line, and its colour.
    function line(s as Dictionary?) as Array {
        if (s == null) {
            return ["Open to load", Pal.INK2];
        }
        var run = s["running"];
        if (run instanceof Dictionary && "bottle".equals(run["side"])) {
            return ["Bottle · " + Fmt.span(Fmt.active(run, s["fetchedAt"] as Number)), Pal.BOTTLE];
        }
        var total = s["total"] instanceof Number ? s["total"] as Number : 0;
        if (total == 0) {
            return ["No milk in stock", Pal.INK2];
        }
        var soon = s["soon"];
        if (soon instanceof Dictionary) {
            var until = soon["until"] as Number;
            return [total + " ml · #" + soon["no"] + " " + MilkFmt.until(until), until - Time.now().value() < 12 * 3600 ? MilkFmt.untilColour(until) : Pal.INK2];
        }
        return [total + " ml, none for a bottle", Pal.INK2];
    }

    function onUpdate(dc as Dc) as Void {
        var h = dc.getHeight();
        var left = Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER;
        dc.setColor(Pal.INK, Graphics.COLOR_TRANSPARENT);
        dc.drawText(0, h / 4, Graphics.FONT_GLANCE, "Milk", left);
        var l = line(load());
        dc.setColor(l[1] as Number, Graphics.COLOR_TRANSPARENT);
        var font = dc.getTextWidthInPixels(l[0] as String, Graphics.FONT_GLANCE) > dc.getWidth() ? Graphics.FONT_XTINY : Graphics.FONT_GLANCE;
        dc.drawText(0, h * 3 / 4, font, l[0] as String, left);
    }
}
