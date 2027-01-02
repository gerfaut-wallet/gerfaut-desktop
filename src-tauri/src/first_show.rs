//! On Linux, the window is made out of sight and shown once its page is
//! loaded.
//!
//! Under X11, a window in sight before its page is there stays black for
//! half a second: to draw it, the app and the process of the page wait for
//! each other until the app gives up, and only then does the page load.
//! Made out of sight, the window comes up with its page in it. Under
//! Wayland there is no such wait, and the two ways take as long.
//!
//! A page that never says it is loaded must not leave the app running with
//! no window: the window is shown after [`PATIENCE`] whatever happens.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::webview::{PageLoadEvent, PageLoadPayload};
use tauri::{AppHandle, Manager, Runtime};

/// How long the page is waited for. It is loaded within half a second as a
/// rule, and in two and a half on a fifth of a processor.
const PATIENCE: Duration = Duration::from_secs(3);

/// Whether the window was shown: it is once, so that one the user hid or
/// minimised meanwhile does not come back by itself.
static SHOWN: AtomicBool = AtomicBool::new(false);

/// The plugin that shows the window as its page is loaded.
pub(crate) fn with_its_page<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("first-show")
        .on_page_load(|webview, page: &PageLoadPayload<'_>| {
            if webview.label() == "main" && page.event() == PageLoadEvent::Finished {
                show(webview.app_handle());
            }
        })
        .build()
}

/// Shows the window once [`PATIENCE`] has passed, if nothing did before.
pub(crate) fn at_the_latest<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(PATIENCE);
        show(&app);
    });
}

fn show<R: Runtime>(app: &AppHandle<R>) {
    if cfg!(target_os = "linux")
        && let Some(window) = app.get_webview_window("main")
        && first(&SHOWN)
    {
        let _ = window.show();
    }
}

/// Whether `shown` was not set yet; it is from here on.
fn first(shown: &AtomicBool) -> bool {
    !shown.swap(true, Ordering::Relaxed)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The page and the clock both show the window, whichever comes first,
    /// and the other does nothing.
    #[test]
    fn the_window_is_shown_once() {
        let shown = AtomicBool::new(false);
        assert!(first(&shown));
        assert!(!first(&shown));
    }
}
