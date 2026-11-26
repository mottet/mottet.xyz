import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

class VitrineApp extends Application.AppBase {
    private var _view as VitrineView?;

    function initialize() {
        AppBase.initialize();
    }

    function onStart(state as Dictionary?) as Void {}

    function onStop(state as Dictionary?) as Void {
        if (_view != null) { (_view as VitrineView).save(); }
    }

    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        var view = new VitrineView();
        _view = view;
        return [view, new VitrineDelegate(view)];
    }
}
