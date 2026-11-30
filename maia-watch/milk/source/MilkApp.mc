import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

// Maïa's milk on the watch: the stock of pumped milk, a pumping into a new or
// recent container, moving or throwing a container, and a bottle from the
// oldest usable milk. The rules stay on the site (/api/watch/milk), which
// writes the same records as the phone's Milk tab. Every request goes
// through Garmin Connect on the phone, so the phone must be near.
// (:background) only because shared/ holds the widget's background job.
(:background :glance)
class MilkApp extends Application.AppBase {
    function initialize() {
        AppBase.initialize();
    }

    function getInitialView() {
        var model = new MilkModel();
        var view = new MilkView(model);
        return [view, new MilkDelegate(model, view)];
    }

    (:glance)
    function getGlanceView() {
        return [new MilkGlance()];
    }
}
