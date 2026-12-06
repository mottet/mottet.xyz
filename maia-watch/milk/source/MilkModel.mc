import Toybox.Application;
import Toybox.Attention;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// Words for the milk, worded like the phone's Milk tab.
(:glance)
module MilkFmt {
    // 40 min left, 5 h left, 3 days left, expired
    function until(s as Number) as String {
        var left = s - Time.now().value();
        if (left <= 0) {
            return "expired";
        }
        var m = (left + 30) / 60;
        if (m < 60) {
            return m + " min left";
        }
        if (m < 48 * 60) {
            return (m / 60) + " h left";
        }
        return (m / 1440) + " days left";
    }

    // Red once past, sun in its last twelve hours, grey before.
    function untilColour(s as Number) as Number {
        var left = s - Time.now().value();
        return left <= 0 ? Pal.DANGER : left < 12 * 3600 ? Pal.SUN : Pal.INK2;
    }

    // Out · 3 h left, or Thawing · ready 08:00 while frozen milk thaws
    function state(c as Dictionary) as String {
        if (c["ready"] instanceof Number) {
            return "Thawing · ready " + Fmt.dayTime(c["ready"] as Number);
        }
        return placeName(c["place"]) + " · " + until(c["until"] as Number);
    }

    function place(p) as String {
        if ("room".equals(p)) {
            return "out";
        }
        return p instanceof String ? p : "";
    }

    function placeName(p) as String {
        var s = place(p);
        return s.length() > 0 ? s.substring(0, 1).toUpper() + s.substring(1, s.length()) : s;
    }

    function moveLabel(to) as String {
        if ("fridge".equals(to)) {
            return "Into the fridge";
        }
        if ("freezer".equals(to)) {
            return "Into the freezer";
        }
        if ("room".equals(to)) {
            return "Take it out";
        }
        return "Thaw it (fridge, 12 h)";
    }

    // #3 #1
    function nos(list) as String {
        var out = "";
        if (list instanceof Array) {
            for (var i = 0; i < list.size(); i++) {
                out += (i > 0 ? " " : "") + "#" + list[i];
            }
        }
        return out;
    }

    // Storage keeps no nulls inside a dictionary: drop them, one level down too.
    function strip(d as Dictionary) as Dictionary {
        var out = {};
        var keys = d.keys();
        for (var i = 0; i < keys.size(); i++) {
            var v = d[keys[i]];
            if (v instanceof Dictionary) {
                v = strip(v);
            }
            if (v != null) {
                out.put(keys[i], v);
            }
        }
        return out;
    }

    // What the glance keeps: the totals, the milk to use first and any feed.
    function brief(d as Dictionary) as Dictionary {
        var out = {};
        var keys = ["now", "total", "usable", "soon", "running"];
        for (var i = 0; i < keys.size(); i++) {
            if (d[keys[i]] != null) {
                out.put(keys[i], d[keys[i]]);
            }
        }
        out.put("fetchedAt", Time.now().value());
        return out;
    }
}

// The milk the site knows, and talking to it. One copy for all the screens;
// each answer from the site carries a fresh summary, kept for next time.
class MilkModel {
    const SAID_MS = 6000;

    var summary as Dictionary? = null;
    var busy as Boolean = false;
    var message as String? = null; // what went wrong, in red
    var said as String? = null;    // what the site did, in moss, for a few seconds
    hidden var saidAt as Number = 0;
    hidden var acting as Boolean = false;

    function initialize() {
        var s = Application.Storage.getValue("milk");
        summary = s instanceof Dictionary ? s : null;
    }

    function refresh() as Void {
        if (busy) {
            return;
        }
        if (!System.getDeviceSettings().phoneConnected) {
            message = "Phone not connected";
            WatchUi.requestUpdate();
            return;
        }
        busy = true;
        acting = false;
        Api.milkFetch(false, method(:onReply));
        WatchUi.requestUpdate();
    }

    function send(body as Dictionary) as Void {
        if (busy) {
            return;
        }
        if (!System.getDeviceSettings().phoneConnected) {
            message = "Phone not connected";
            WatchUi.requestUpdate();
            return;
        }
        busy = true;
        acting = true;
        message = null;
        said = null;
        Api.milkSend(body, method(:onReply));
        WatchUi.requestUpdate();
    }

    function onReply(code as Number, data as Dictionary or String or Null) as Void {
        busy = false;
        if (data instanceof Dictionary && data["now"] != null) {
            var keep = MilkFmt.strip(data);
            keep.remove("said");
            keep.remove("message");
            keep.put("fetchedAt", Time.now().value());
            Application.Storage.setValue("milk", keep);
            Application.Storage.setValue("milkGlance", MilkFmt.brief(keep));
            summary = keep;
        }
        if (code == 200) {
            message = null;
            if (acting) {
                said = data instanceof Dictionary && data["said"] instanceof String ? data["said"] as String : "Done";
                saidAt = System.getTimer();
                if (Attention has :vibrate) {
                    Attention.vibrate([new Attention.VibeProfile(60, 150)]);
                }
            }
        } else if (code == 401) {
            message = "Wrong watch token";
        } else if (data instanceof Dictionary && data["message"] instanceof String) {
            message = data["message"] as String;
        } else if (code == Communications.BLE_CONNECTION_UNAVAILABLE) {
            message = "Phone not connected";
        } else if (code == Communications.SECURE_CONNECTION_REQUIRED) {
            message = "Site must use HTTPS";
        } else if (code == Communications.NETWORK_REQUEST_TIMED_OUT) {
            message = "No answer, try again";
        } else if (code == 404) {
            message = "Site too old for milk";
        } else {
            message = "Error " + code;
        }
        acting = false;
        WatchUi.requestUpdate();
    }

    // The word from the site, while it is fresh.
    function saying() as String? {
        if (said != null && System.getTimer() - saidAt > SAID_MS) {
            said = null;
        }
        return said;
    }

    function num(key as String, fallback as Number) as Number {
        var v = summary != null ? summary[key] : null;
        return v instanceof Number ? v : fallback;
    }

    function list(key as String) as Array {
        var v = summary != null ? summary[key] : null;
        return v instanceof Array ? v : [];
    }

    // Any feed running, bottle or breast.
    function running() as Dictionary? {
        var r = summary != null ? summary["running"] : null;
        return r instanceof Dictionary ? r : null;
    }

    function bottle() as Dictionary? {
        var r = running();
        return r != null && "bottle".equals(r["side"]) ? r : null;
    }

    function fetchedAt() as Number {
        return num("fetchedAt", Time.now().value());
    }

    // ---- the actions ----------------------------------------------------

    function pump(ml as Number, into as String) as Void {
        send({ "action" => "pump", "ml" => ml, "into" => into });
    }

    // `fill`: "stock", "formula" or "stock+formula" (the stock, the rest formula).
    function giveBottle(ml as Number, fill as String) as Void {
        send({ "action" => "bottle", "ml" => ml, "fill" => fill });
    }

    function stopBottle(drunk as Number?) as Void {
        var run = bottle();
        var body = { "action" => "stop-bottle" };
        if (run != null) {
            body.put("feed", run["id"]);
        }
        if (drunk != null) {
            body.put("drunk", drunk);
        }
        send(body);
    }

    function move(c as String, to as String) as Void {
        send({ "action" => "move", "c" => c, "to" => to });
    }

    function throwAway(c as String, ml as Number) as Void {
        send({ "action" => "throw", "c" => c, "ml" => ml });
    }
}
