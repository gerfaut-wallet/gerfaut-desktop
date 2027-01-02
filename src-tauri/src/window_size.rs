//! The size the window opens at, and that all of it is in sight.
//!
//! The size is the one of `tauri.conf.json`, which a laptop screen often has
//! no room for: 1920 x 1080 at 150 % leaves 1280 x 672 above the taskbar.
//! The bottom of the page would then open under it. There the window takes
//! the room there is instead, down to the smallest size it has. Where it
//! fits, the system places it as it does any other, and it is moved only
//! when that leaves a part of it under the taskbar.

use tauri::utils::config::WindowConfig;
use tauri::{PhysicalPosition, WebviewWindow, WebviewWindowBuilder};

use crate::first_show;

/// What the system draws around the page, in logical pixels: the page is
/// what a window is measured by when it is made. A little more than the
/// real thing, which changes with the scale and, on Linux, the desktop.
struct Frame {
    /// The title bar, and the line under the page.
    height: f64,
    /// The line on each side of the page.
    side: f64,
}

const WINDOWS: Frame = Frame {
    height: 32.0,
    side: 2.0,
};
const MACOS: Frame = Frame {
    height: 32.0,
    side: 0.0,
};
const LINUX: Frame = Frame {
    height: 40.0,
    side: 5.0,
};
const FRAME: Frame = if cfg!(windows) {
    WINDOWS
} else if cfg!(target_os = "macos") {
    MACOS
} else {
    LINUX
};

/// The size of the page when the one of the configuration does not fit in
/// `free`, the width and the height of the screen without its taskbar. None
/// when it does, or when the system does not say what is free. In logical
/// pixels.
fn fitted(config: &WindowConfig, free: (f64, f64), frame: &Frame) -> Option<(f64, f64)> {
    if free.0 <= 0.0 || free.1 <= 0.0 {
        return None;
    }
    let width = free.0 - 2.0 * frame.side;
    let height = free.1 - frame.height;
    if config.width <= width && config.height <= height {
        return None;
    }
    let (min_width, min_height) = (config.min_width, config.min_height);
    Some((
        config.width.min(width).max(min_width.unwrap_or(0.0)),
        config.height.min(height).max(min_height.unwrap_or(0.0)),
    ))
}

/// Where a stretch of `length` from `at` goes to be inside the one from
/// `start` to `end`, and where it is when it is already. Its beginning, the
/// title bar, is what stays in sight of one that is too long.
fn inside(at: i32, length: i32, start: i32, end: i32) -> i32 {
    at.min(end - length).max(start)
}

/// Opens the window of the configuration, no larger than the screen has
/// room for.
pub(crate) fn open(app: &tauri::App) -> tauri::Result<()> {
    let config = &app.config().app.windows[0];
    let mut window = WebviewWindowBuilder::from_config(app, config)?;
    // Wayland names no primary screen.
    let screen = match app.primary_monitor()? {
        Some(screen) => Some(screen),
        None => app.available_monitors()?.into_iter().next(),
    };
    let size = screen.and_then(|screen| {
        let scale = screen.scale_factor();
        let free = screen.work_area().size.to_logical::<f64>(scale);
        fitted(config, (free.width, free.height), &FRAME)
    });
    if let Some((width, height)) = size {
        window = window.inner_size(width, height);
    }
    if cfg!(target_os = "linux") {
        // The desktop places its windows, around its own panels, and not
        // before the page is there: see `first_show`.
        window.visible(false).build()?;
        first_show::at_the_latest(app.handle());
    } else {
        bring_inside(&window.build()?)?;
    }
    Ok(())
}

/// Moves the window off the taskbar and the edges of its screen, when the
/// system opened a part of it there. One a shortcut asks to open maximized
/// says it is for a moment, then is not: it is moved like any other.
fn bring_inside(window: &WebviewWindow) -> tauri::Result<()> {
    let Some(screen) = window.current_monitor()? else {
        return Ok(());
    };
    let (outer, page) = (window.outer_size()?, window.inner_size()?);
    let at = window.outer_position()?;
    // Around a window, Windows counts a strip that shows nothing, where the
    // mouse resizes it: all but a line of what there is beside the page.
    let unseen = (outer.width.saturating_sub(page.width) / 2 * 7 / 8) as i32;
    let (width, height) = (outer.width as i32, outer.height as i32);
    let free = screen.work_area();
    let (left, top) = (free.position.x, free.position.y);
    let (right, bottom) = (left + free.size.width as i32, top + free.size.height as i32);
    let to = PhysicalPosition::new(
        inside(at.x + unseen, width - 2 * unseen, left, right) - unseen,
        inside(at.y, height - unseen, top, bottom),
    );
    if to != at {
        window.set_position(to)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The window this app ships with.
    fn shipped() -> WindowConfig {
        let config: tauri::Config =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        config.app.windows[0].clone()
    }

    /// The screens of common laptops, without the taskbar of Windows: the
    /// page and what is drawn around it fit on each, and the page is no
    /// smaller than it is made for.
    #[test]
    fn the_window_opens_no_larger_than_the_screen() {
        let config = shipped();
        for (screen, free) in [
            ("1920 x 1080 at 150 %", (1280.0, 672.0)),
            ("1366 x 768", (1366.0, 720.0)),
            ("1280 x 800", (1280.0, 752.0)),
        ] {
            let (width, height) = fitted(&config, free, &WINDOWS).expect(screen);
            assert!(width + 4.0 <= free.0, "{screen}: {width}");
            assert!(height + 32.0 <= free.1, "{screen}: {height}");
            assert!(width >= 980.0 && height >= 640.0, "{screen}");
        }
        // A smaller one still has the smallest window.
        let tiny = fitted(&config, (900.0, 500.0), &WINDOWS);
        assert_eq!(tiny, Some((980.0, 640.0)));
    }

    /// With the room for it, the window has the size of the configuration;
    /// and Tauri opens none at that size by itself, before this is asked.
    #[test]
    fn a_window_that_fits_keeps_its_size() {
        let config = shipped();
        assert!(!config.create);
        for free in [(1284.0, 832.0), (1920.0, 1032.0)] {
            assert_eq!(fitted(&config, free, &WINDOWS), None, "{free:?}");
        }
        // Nor does a screen of no size make it the smallest one.
        assert_eq!(fitted(&config, (0.0, 0.0), &WINDOWS), None);
    }

    /// A window the system put half under the taskbar comes up by as much
    /// as it takes, on a screen left of the main one too; one in sight does
    /// not move; one too tall keeps its title bar.
    #[test]
    fn the_window_moves_only_to_be_in_sight() {
        assert_eq!(inside(26, 832, 0, 1032), 26);
        assert_eq!(inside(234, 832, 0, 1032), 200);
        assert_eq!(inside(-30, 1282, -1920, 0), -1282);
        assert_eq!(inside(-5, 1282, 0, 1920), 0);
        assert_eq!(inside(26, 672, 25, 525), 25);
    }
}
