mod hardware;
mod ryzen;
mod telemetry;

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

use hardware::{
    preset_curve, CoolingConfig, HardwareController, LightingConfig, VirtualBridgeController,
};
use ryzen::{set_pid_affinity, EnforceResult, ProcessAffinityInfo, X3dOptimizerConfig};
use telemetry::{TelemetryCollector, TelemetrySnapshot};

pub struct AppState {
    collector: Arc<Mutex<TelemetryCollector>>,
    controller: Arc<dyn HardwareController>,
    cooling: Arc<Mutex<CoolingConfig>>,
    lighting: Arc<Mutex<LightingConfig>>,
    x3d_optimizer: Arc<Mutex<X3dOptimizerConfig>>,
    minimize_to_tray: Arc<AtomicBool>,
}

#[tauri::command]
fn get_telemetry(state: State<'_, AppState>) -> Result<TelemetrySnapshot, String> {
    let cooling = state.cooling.lock().map_err(|e| e.to_string())?.clone();
    let mut collector = state.collector.lock().map_err(|e| e.to_string())?;
    Ok(collector.sample(state.controller.as_ref(), &cooling))
}

#[tauri::command]
fn get_cooling_config(state: State<'_, AppState>) -> Result<CoolingConfig, String> {
    state
        .cooling
        .lock()
        .map(|c| c.clone())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn update_cooling_config(
    config: CoolingConfig,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<CoolingConfig, String> {
    let mut guard = state.cooling.lock().map_err(|e| e.to_string())?;
    *guard = config.clone();
    let _ = app.emit("cooling-updated", &config);
    Ok(config)
}

#[tauri::command]
fn get_lighting_config(state: State<'_, AppState>) -> Result<LightingConfig, String> {
    state
        .lighting
        .lock()
        .map(|l| l.clone())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn update_lighting_config(
    config: LightingConfig,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<LightingConfig, String> {
    let mut guard = state.lighting.lock().map_err(|e| e.to_string())?;
    *guard = config.clone();
    let _ = app.emit("lighting-updated", &config);
    Ok(config)
}

#[tauri::command]
fn get_minimize_to_tray(state: State<'_, AppState>) -> bool {
    state.minimize_to_tray.load(Ordering::Relaxed)
}

#[tauri::command]
fn set_minimize_to_tray(enabled: bool, state: State<'_, AppState>) -> bool {
    state.minimize_to_tray.store(enabled, Ordering::Relaxed);
    enabled
}

/// Spawns an independent frameless, transparent Rainmeter-style HUD desktop widget window.
#[tauri::command]
fn spawn_hud_widget(
    widget_id: String,
    width: f64,
    height: f64,
    always_on_top: bool,
    app: AppHandle,
) -> Result<(), String> {
    let label = format!("hud-{}", widget_id);
    if let Some(existing) = app.get_webview_window(&label) {
        existing.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }

    let url = WebviewUrl::App(format!("index.html?widget={}", widget_id).into());
    WebviewWindowBuilder::new(&app, &label, url)
        .title(format!("Seer Monitor HUD — {}", widget_id.to_uppercase()))
        .inner_size(width, height)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(always_on_top)
        .skip_taskbar(true)
        .build()
        .map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
fn close_hud_widget(widget_id: String, app: AppHandle) -> Result<(), String> {
    let label = format!("hud-{}", widget_id);
    if let Some(win) = app.get_webview_window(&label) {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn set_widget_clickthrough(
    widget_id: String,
    clickthrough: bool,
    app: AppHandle,
) -> Result<(), String> {
    let label = format!("hud-{}", widget_id);
    if let Some(win) = app.get_webview_window(&label) {
        win.set_ignore_cursor_events(clickthrough)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn reveal_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn setup_system_tray(app: &tauri::App, cooling_arc: Arc<Mutex<CoolingConfig>>) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "tray-show", "Show Seer Monitor", true, None::<&str>)?;
    let hide_item = MenuItem::with_id(app, "tray-hide", "Minimize to Tray", true, None::<&str>)?;
    let sep_1 = PredefinedMenuItem::separator(app)?;

    let preset_zero = MenuItem::with_id(app, "preset-zero_rpm", "Zero RPM", true, None::<&str>)?;
    let preset_quiet = MenuItem::with_id(app, "preset-quiet", "Quiet", true, None::<&str>)?;
    let preset_balanced = MenuItem::with_id(app, "preset-balanced", "Balanced", true, None::<&str>)?;
    let preset_extreme = MenuItem::with_id(app, "preset-extreme", "Extreme", true, None::<&str>)?;
    let cooling_submenu = Submenu::with_items(
        app,
        "Cooling Profile",
        true,
        &[&preset_zero, &preset_quiet, &preset_balanced, &preset_extreme],
    )?;

    let check_updates =
        MenuItem::with_id(app, "tray-check-updates", "Check for Updates…", true, None::<&str>)?;
    let sep_2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "tray-quit", "Quit Seer Monitor", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &hide_item,
            &sep_1,
            &cooling_submenu,
            &check_updates,
            &sep_2,
            &quit_item,
        ],
    )?;

    let mut tray_builder = TrayIconBuilder::with_id("seer-monitor-tray")
        .menu(&menu)
        .tooltip("Seer Monitor — Desktop Telemetry & Cooling")
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| {
            let id = event.id().as_ref();
            match id {
                "tray-show" => reveal_main_window(app),
                "tray-hide" => {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.hide();
                    }
                }
                "tray-check-updates" => {
                    reveal_main_window(app);
                    let _ = app.emit("tray-check-updates", ());
                }
                "tray-quit" => {
                    app.exit(0);
                }
                preset if preset.starts_with("preset-") => {
                    let key = preset.trim_start_matches("preset-");
                    if let Ok(mut guard) = cooling_arc.lock() {
                        guard.active_preset = key.to_string();
                        guard.curve = preset_curve(key);
                        let _ = app.emit("cooling-updated", guard.clone());
                    }
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    if win.is_visible().unwrap_or(false) {
                        let _ = win.hide();
                    } else {
                        reveal_main_window(app);
                    }
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        tray_builder = tray_builder.icon(icon.clone());
    }

    tray_builder.build(app)?;
    Ok(())
}

#[tauri::command]
fn list_running_processes(state: State<'_, AppState>) -> Result<Vec<ProcessAffinityInfo>, String> {
    let mut collector = state.collector.lock().map_err(|e| e.to_string())?;
    Ok(collector.list_processes_with_affinity())
}

#[tauri::command]
fn set_process_affinity(
    pid: u32,
    target: String,
    custom_logical_ids: Option<Vec<usize>>,
    state: State<'_, AppState>,
) -> Result<u64, String> {
    let collector = state.collector.lock().map_err(|e| e.to_string())?;
    let ids = collector
        .topology()
        .logical_ids_for_target(&target, custom_logical_ids.as_deref());
    set_pid_affinity(pid, &ids)
}

#[tauri::command]
fn reset_process_affinity(pid: u32, state: State<'_, AppState>) -> Result<u64, String> {
    let collector = state.collector.lock().map_err(|e| e.to_string())?;
    let ids = collector.topology().logical_ids_for_target("all_cores", None);
    set_pid_affinity(pid, &ids)
}

#[tauri::command]
fn get_x3d_optimizer_config(state: State<'_, AppState>) -> Result<X3dOptimizerConfig, String> {
    state
        .x3d_optimizer
        .lock()
        .map(|cfg| cfg.clone())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn update_x3d_optimizer_config(
    config: X3dOptimizerConfig,
    state: State<'_, AppState>,
) -> Result<EnforceResult, String> {
    {
        let mut guard = state.x3d_optimizer.lock().map_err(|e| e.to_string())?;
        *guard = config.clone();
    }
    if config.auto_enforce {
        let collector = state.collector.lock().map_err(|e| e.to_string())?;
        Ok(collector.enforce_x3d_rules(&config))
    } else {
        Ok(EnforceResult {
            applied_count: 0,
            matched_count: 0,
            errors: Vec::new(),
        })
    }
}

#[tauri::command]
fn apply_x3d_rules_now(state: State<'_, AppState>) -> Result<EnforceResult, String> {
    let cfg = state
        .x3d_optimizer
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let collector = state.collector.lock().map_err(|e| e.to_string())?;
    Ok(collector.enforce_x3d_rules(&cfg))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Windows hardware discovery can initialize multithreaded COM. Keep it
    // off the UI thread, which needs single-threaded OLE for drag and drop.
    #[cfg(windows)]
    let initial = std::thread::spawn(TelemetryCollector::new)
        .join()
        .expect("telemetry initialization failed");
    #[cfg(not(windows))]
    let initial = TelemetryCollector::new();
    let collector = Arc::new(Mutex::new(initial));
    let controller: Arc<dyn HardwareController> = Arc::new(VirtualBridgeController);
    let cooling = Arc::new(Mutex::new(CoolingConfig::default()));
    let lighting = Arc::new(Mutex::new(LightingConfig::default()));
    let x3d_optimizer = Arc::new(Mutex::new(X3dOptimizerConfig::default()));
    let minimize_to_tray = Arc::new(AtomicBool::new(true));

    let state = AppState {
        collector: Arc::clone(&collector),
        controller: Arc::clone(&controller),
        cooling: Arc::clone(&cooling),
        lighting: Arc::clone(&lighting),
        x3d_optimizer: Arc::clone(&x3d_optimizer),
        minimize_to_tray: Arc::clone(&minimize_to_tray),
    };

    let minimize_flag_win = Arc::clone(&minimize_to_tray);
    let cooling_for_tray = Arc::clone(&cooling);

    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .manage(state);

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_autostart::init(
                tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                Some(vec!["--minimized"]),
            ))
            .plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .on_window_event(move |window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    if minimize_flag_win.load(Ordering::Relaxed) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .setup(move |app| {
            // Start silently in system tray when launched at OS login with --minimized
            let start_minimized = std::env::args().any(|arg| arg == "--minimized");
            if start_minimized {
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.hide();
                }
            }

            let _ = setup_system_tray(app, cooling_for_tray);

            let handle = app.handle().clone();
            let collector_bg = Arc::clone(&collector);
            let controller_bg = Arc::clone(&controller);
            let cooling_bg = Arc::clone(&cooling);
            let x3d_bg = Arc::clone(&x3d_optimizer);

            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_millis(1000));
                let mut tick_count: u64 = 0;
                loop {
                    interval.tick().await;
                    tick_count = tick_count.wrapping_add(1);
                    let cooling_snap = cooling_bg.lock().map(|c| c.clone()).unwrap_or_default();
                    let x3d_snap = x3d_bg.lock().map(|x| x.clone()).unwrap_or_default();
                    if let Ok(mut col) = collector_bg.lock() {
                        let snap = col.sample(controller_bg.as_ref(), &cooling_snap);
                        if x3d_snap.auto_enforce && tick_count % 2 == 0 {
                            let res = col.enforce_x3d_rules(&x3d_snap);
                            if res.applied_count > 0 {
                                let _ = handle.emit("x3d-rules-applied", res);
                            }
                        }
                        let _ = handle.emit("telemetry-update", snap);
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_telemetry,
            get_cooling_config,
            update_cooling_config,
            get_lighting_config,
            update_lighting_config,
            get_minimize_to_tray,
            set_minimize_to_tray,
            spawn_hud_widget,
            close_hud_widget,
            set_widget_clickthrough,
            list_running_processes,
            set_process_affinity,
            reset_process_affinity,
            get_x3d_optimizer_config,
            update_x3d_optimizer_config,
            apply_x3d_rules_now,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Seer Monitor");
}
