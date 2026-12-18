// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{Manager, RunEvent};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[derive(Default)]
struct AiServerState {
    child: Mutex<Option<Child>>,
    url: Mutex<Option<String>>,
    error: Mutex<Option<String>>,
    ffmpeg_path: Mutex<Option<String>>,
}

#[derive(Serialize)]
struct AiServerInfo {
    url: Option<String>,
    running: bool,
    error: Option<String>,
    ffmpeg_path: Option<String>,
}

#[tauri::command]
fn write_binary_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    if path.trim().is_empty() {
        return Err("missing file path".to_string());
    }

    std::fs::write(&path, bytes).map_err(|e| format!("write file failed: {e}"))
}

#[tauri::command]
fn get_ai_server_info(state: tauri::State<'_, AiServerState>) -> AiServerInfo {
    let url = state.url.lock().ok().and_then(|g| g.clone());
    let error = state.error.lock().ok().and_then(|g| g.clone());
    let ffmpeg_path = state.ffmpeg_path.lock().ok().and_then(|g| g.clone());
    let running = state
        .child
        .lock()
        .ok()
        .map(|mut g| match g.as_mut() {
            Some(c) => matches!(c.try_wait(), Ok(None)),
            None => false,
        })
        .unwrap_or(false);

    AiServerInfo {
        url,
        running,
        error,
        ffmpeg_path,
    }
}

fn find_free_local_port() -> Option<u16> {
    if let Ok(listener) = TcpListener::bind(("127.0.0.1", 18188)) {
        return listener.local_addr().ok().map(|a| a.port());
    }
    TcpListener::bind(("127.0.0.1", 0))
        .ok()
        .and_then(|l| l.local_addr().ok().map(|a| a.port()))
}

fn build_enriched_path() -> String {
    let existing = std::env::var("PATH").unwrap_or_default();
    #[cfg(target_os = "windows")]
    {
        let mut dirs: Vec<String> = Vec::new();
        if !existing.is_empty() {
            dirs.push(existing);
        }
        if let Ok(appdata) = std::env::var("APPDATA") {
            dirs.push(format!("{appdata}\\npm"));
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            dirs.push(format!("{local}\\Programs\\nodejs"));
        }
        if let Ok(profile) = std::env::var("USERPROFILE") {
            dirs.push(format!("{profile}\\.local\\bin"));
        }
        dirs.push("C:\\Program Files\\nodejs".to_string());
        dirs.join(";")
    }
    #[cfg(not(target_os = "windows"))]
    {
        let mut dirs: Vec<String> = Vec::new();
        if !existing.is_empty() {
            dirs.push(existing);
        }
        dirs.push("/opt/homebrew/bin".to_string());
        dirs.push("/usr/local/bin".to_string());
        if let Ok(home) = std::env::var("HOME") {
            dirs.push(format!("{home}/.local/bin"));
            dirs.push(format!("{home}/.npm-global/bin"));
            dirs.push(format!("{home}/.volta/bin"));
            let nvm_dir = PathBuf::from(&home).join(".nvm/versions/node");
            if let Ok(entries) = std::fs::read_dir(nvm_dir) {
                let mut versions: Vec<PathBuf> = entries
                    .flatten()
                    .map(|e| e.path().join("bin"))
                    .filter(|p| p.is_dir())
                    .collect();
                versions.sort();
                if let Some(latest) = versions.pop() {
                    if let Some(s) = latest.to_str() {
                        dirs.push(s.to_string());
                    }
                }
            }
        }
        dirs.join(":")
    }
}

fn find_node_binary(enriched_path: &str) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let sep = ';';
    #[cfg(not(target_os = "windows"))]
    let sep = ':';

    #[cfg(target_os = "windows")]
    let bin_name = "node.exe";
    #[cfg(not(target_os = "windows"))]
    let bin_name = "node";

    for dir in enriched_path.split(sep) {
        if dir.is_empty() {
            continue;
        }
        let candidate = Path::new(dir).join(bin_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn find_bundled_ffmpeg() -> Option<PathBuf> {
    let exe_dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    #[cfg(target_os = "windows")]
    let names = ["ffmpeg.exe", "ffmpeg-x86_64-pc-windows-msvc.exe"];
    #[cfg(target_os = "macos")]
    let names = [
        "ffmpeg",
        "ffmpeg-aarch64-apple-darwin",
        "ffmpeg-x86_64-apple-darwin",
    ];
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let names = ["ffmpeg", "ffmpeg-x86_64-unknown-linux-gnu"];

    for name in names {
        let p = exe_dir.join(name);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

fn find_server_script(app: &tauri::App) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("ai-server").join("server.js"));
        candidates.push(res_dir.join("server.js"));
        candidates.push(res_dir.join("_up_").join("server.js"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("server.js"));
        if let Some(parent) = cwd.parent() {
            candidates.push(parent.join("server.js"));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn spawn_local_ai_server(app: &tauri::App) {
    let state = app.state::<AiServerState>();
    let enriched_path = build_enriched_path();

    let Some(server_script) = find_server_script(app) else {
        if let Ok(mut e) = state.error.lock() {
            *e = Some("未找到内置 AI 伴生服务脚本 server.js".to_string());
        }
        return;
    };

    let Some(node_bin) = find_node_binary(&enriched_path) else {
        if let Ok(mut e) = state.error.lock() {
            *e = Some("未检测到 Node.js（运行本地 AI 违章分析需要 Node.js 18+）".to_string());
        }
        return;
    };

    let Some(port) = find_free_local_port() else {
        if let Ok(mut e) = state.error.lock() {
            *e = Some("无法分配本地空闲端口启动 AI 伴生服务".to_string());
        }
        return;
    };

    let mut cmd = Command::new(&node_bin);
    cmd.arg(&server_script)
        .env("PORT", port.to_string())
        .env("HOST", "0.0.0.0")
        .env("PATH", &enriched_path)
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    if let Some(ffmpeg) = find_bundled_ffmpeg() {
        if let Some(s) = ffmpeg.to_str() {
            cmd.env("TESLACAM_FFMPEG_BIN", s);
            if let Ok(mut f) = state.ffmpeg_path.lock() {
                *f = Some(s.to_string());
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        // CREATE_NO_WINDOW prevents flashing a console window on Windows
        cmd.creation_flags(0x08000000);
    }

    match cmd.spawn() {
        Ok(child) => {
            if let Ok(mut c) = state.child.lock() {
                *c = Some(child);
            }
            if let Ok(mut u) = state.url.lock() {
                *u = Some(format!("http://127.0.0.1:{port}"));
            }
        }
        Err(err) => {
            if let Ok(mut e) = state.error.lock() {
                *e = Some(format!("启动本地 AI 伴生服务失败: {err}"));
            }
        }
    }
}

fn stop_local_ai_server(app_handle: &tauri::AppHandle) {
    let state = app_handle.state::<AiServerState>();
    let maybe_child = state.child.lock().ok().and_then(|mut guard| guard.take());
    if let Some(mut child) = maybe_child {
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn main() {
    let app = tauri::Builder::default()
        .manage(AiServerState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            spawn_local_ai_server(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            write_binary_file,
            get_ai_server_info
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            stop_local_ai_server(app_handle);
        }
    });
}
