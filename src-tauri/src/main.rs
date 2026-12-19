// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

#[cfg(not(feature = "mas"))]
use std::net::TcpListener;
#[cfg(not(feature = "mas"))]
use std::process::{Child, Stdio};
#[cfg(not(feature = "mas"))]
use std::sync::Mutex;
#[cfg(not(feature = "mas"))]
use tauri::RunEvent;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(not(feature = "mas"))]
#[derive(Default)]
struct AiServerState {
    child: Mutex<Option<Child>>,
    url: Mutex<Option<String>>,
    error: Mutex<Option<String>>,
    ffmpeg_path: Mutex<Option<String>>,
}

#[derive(Serialize)]
struct AppEditionInfo {
    edition: &'static str,
    supports_local_cli: bool,
    supports_computer_use: bool,
    supports_http_ai: bool,
    bundled_ffmpeg: bool,
}

#[derive(Serialize)]
struct AiServerInfo {
    url: Option<String>,
    running: bool,
    error: Option<String>,
    ffmpeg_path: Option<String>,
}

#[derive(Serialize)]
struct MasMediaProbe {
    duration: f64,
    width: u32,
    height: u32,
    codec: String,
    size_bytes: u64,
}

#[derive(Serialize)]
struct MasMergedVideoInfo {
    merged_path: String,
    work_dir: String,
    duration: f64,
    width: u32,
    height: u32,
    codec: String,
}

#[derive(Serialize)]
struct MasExtractedFrame {
    index: usize,
    timestamp_sec: f64,
    file_name: String,
    base64_jpeg: String,
}

#[derive(Serialize)]
struct MasClipResult {
    output_path: String,
    requested_start: f64,
    actual_duration: f64,
    width: u32,
    height: u32,
    codec: String,
    size_bytes: u64,
}

#[derive(Serialize)]
struct MasShotResult {
    output_path: String,
    timestamp_sec: f64,
    width: u32,
    height: u32,
    size_bytes: u64,
}

#[tauri::command]
fn write_binary_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    if path.trim().is_empty() {
        return Err("missing file path".to_string());
    }
    std::fs::write(&path, bytes).map_err(|e| format!("write file failed: {e}"))
}

#[tauri::command]
fn get_app_edition() -> AppEditionInfo {
    let has_ffmpeg = find_bundled_ffmpeg().is_some();
    #[cfg(feature = "mas")]
    {
        AppEditionInfo {
            edition: "mas",
            supports_local_cli: false,
            supports_computer_use: false,
            supports_http_ai: true,
            bundled_ffmpeg: has_ffmpeg,
        }
    }
    #[cfg(not(feature = "mas"))]
    {
        AppEditionInfo {
            edition: "direct",
            supports_local_cli: true,
            supports_computer_use: true,
            supports_http_ai: true,
            bundled_ffmpeg: has_ffmpeg,
        }
    }
}

#[cfg(not(feature = "mas"))]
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

#[cfg(feature = "mas")]
#[tauri::command]
fn get_ai_server_info() -> AiServerInfo {
    AiServerInfo {
        url: None,
        running: false,
        error: None,
        ffmpeg_path: find_bundled_ffmpeg().and_then(|p| p.to_str().map(|s| s.to_string())),
    }
}

fn find_bundled_ffmpeg() -> Option<PathBuf> {
    let exe_dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    #[cfg(target_os = "windows")]
    let names = ["ffmpeg.exe", "ffmpeg-x86_64-pc-windows-msvc.exe"];
    #[cfg(target_os = "macos")]
    let names = [
        "ffmpeg",
        "ffmpeg-universal-apple-darwin",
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

fn resolve_sandbox_safe_ffmpeg() -> Result<PathBuf, String> {
    if let Some(p) = find_bundled_ffmpeg() {
        return Ok(p);
    }
    #[cfg(not(feature = "mas"))]
    {
        // Dev-mode fallback outside MAS sandbox
        let enriched = build_enriched_path();
        if let Some(p) = find_binary_in_path(&enriched, "ffmpeg") {
            return Ok(p);
        }
    }
    Err("未找到应用内置 FFmpeg 组件".to_string())
}

fn run_ffmpeg(args: &[String]) -> Result<(i32, String), String> {
    let bin = resolve_sandbox_safe_ffmpeg()?;
    let mut cmd = Command::new(&bin);
    cmd.args(args);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(0x08000000);
    }
    let output = cmd
        .output()
        .map_err(|e| format!("无法执行内置 FFmpeg: {e}"))?;
    let code = output.status.code().unwrap_or(-1);
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    Ok((code, stderr))
}

fn parse_ffmpeg_probe(stderr: &str, size_bytes: u64) -> MasMediaProbe {
    let mut duration = 0.0_f64;
    if let Some(idx) = stderr.find("Duration:") {
        let rest = &stderr[idx + 9..];
        let token = rest.trim_start().split(',').next().unwrap_or("").trim();
        let parts: Vec<&str> = token.split(':').collect();
        if parts.len() == 3 {
            let h: f64 = parts[0].parse().unwrap_or(0.0);
            let m: f64 = parts[1].parse().unwrap_or(0.0);
            let s: f64 = parts[2].parse().unwrap_or(0.0);
            duration = h * 3600.0 + m * 60.0 + s;
        }
    }

    let mut codec = "unknown".to_string();
    let mut width = 0_u32;
    let mut height = 0_u32;
    for line in stderr.lines() {
        if let Some(v_idx) = line.find("Video:") {
            let after = line[v_idx + 6..].trim();
            if let Some(c) = after.split(|ch: char| ch == ',' || ch.is_whitespace()).next() {
                if !c.is_empty() {
                    codec = c.to_lowercase();
                }
            }
            for part in after.split(',') {
                let p = part.trim().split_whitespace().next().unwrap_or("");
                if let Some((w_s, h_s)) = p.split_once('x') {
                    if let (Ok(w), Ok(h)) = (w_s.parse::<u32>(), h_s.parse::<u32>()) {
                        if w >= 64 && h >= 64 {
                            width = w;
                            height = h;
                            break;
                        }
                    }
                }
            }
            break;
        }
    }

    MasMediaProbe {
        duration,
        width,
        height,
        codec,
        size_bytes,
    }
}

fn probe_with_bundled_ffmpeg(path: &Path) -> Result<MasMediaProbe, String> {
    let size_bytes = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let args = vec![
        "-hide_banner".to_string(),
        "-i".to_string(),
        path.to_string_lossy().to_string(),
    ];
    let (_code, stderr) = run_ffmpeg(&args)?;
    Ok(parse_ffmpeg_probe(&stderr, size_bytes))
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn create_sandbox_work_dir(app: &tauri::AppHandle, prefix: &str) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法获取应用缓存目录: {e}"))?;
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let dir = base.join("tdashcam-mas-work").join(format!("{prefix}_{ts}"));
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建临时工作目录失败: {e}"))?;
    Ok(dir)
}

#[tauri::command]
fn mas_prepare_merged_video(
    app: tauri::AppHandle,
    file_paths: Vec<String>,
) -> Result<MasMergedVideoInfo, String> {
    if file_paths.is_empty() {
        return Err("没有可合并的视频片段".to_string());
    }
    let work_dir = create_sandbox_work_dir(&app, "job")?;
    let merged_path = if file_paths.len() == 1 {
        PathBuf::from(&file_paths[0])
    } else {
        let list_path = work_dir.join("concat.txt");
        let list_content: String = file_paths
            .iter()
            .map(|p| {
                let norm = p.replace('\\', "/").replace('\'', "'\\''");
                format!("file '{norm}'\n")
            })
            .collect();
        std::fs::write(&list_path, list_content)
            .map_err(|e| format!("写入 concat 清单失败: {e}"))?;

        let out = work_dir.join("merged.mp4");
        let args = vec![
            "-y".to_string(),
            "-hide_banner".to_string(),
            "-loglevel".to_string(),
            "error".to_string(),
            "-f".to_string(),
            "concat".to_string(),
            "-safe".to_string(),
            "0".to_string(),
            "-i".to_string(),
            list_path.to_string_lossy().to_string(),
            "-c".to_string(),
            "copy".to_string(),
            "-movflags".to_string(),
            "+faststart".to_string(),
            out.to_string_lossy().to_string(),
        ];
        let (code, stderr) = run_ffmpeg(&args)?;
        if code != 0 || !out.is_file() {
            return Err(format!("无损拼接原片失败: {}", stderr.trim()));
        }
        out
    };

    let probe = probe_with_bundled_ffmpeg(&merged_path)?;
    Ok(MasMergedVideoInfo {
        merged_path: merged_path.to_string_lossy().to_string(),
        work_dir: work_dir.to_string_lossy().to_string(),
        duration: probe.duration,
        width: probe.width,
        height: probe.height,
        codec: probe.codec,
    })
}

#[tauri::command]
fn mas_extract_frames(
    app: tauri::AppHandle,
    merged_path: String,
    start_sec: f64,
    end_sec: f64,
    interval_sec: f64,
    max_width: u32,
) -> Result<Vec<MasExtractedFrame>, String> {
    let src = PathBuf::from(&merged_path);
    let probe = probe_with_bundled_ffmpeg(&src)?;
    if probe.duration <= 0.2 {
        return Err("源视频时长无效".to_string());
    }

    let safe_start = start_sec.max(0.0).min((probe.duration - 0.1).max(0.0));
    let safe_end = end_sec.max(safe_start + 0.2).min(probe.duration);
    let step = interval_sec.max(0.4);
    let frame_dir = create_sandbox_work_dir(&app, "frames")?;

    let mut timestamps = Vec::new();
    let mut t = safe_start;
    while t <= safe_end + 0.001 && timestamps.len() < 24 {
        timestamps.push(t.min((probe.duration - 0.05).max(0.0)));
        t += step;
    }

    let mut frames = Vec::new();
    for (idx, ts) in timestamps.into_iter().enumerate() {
        let fname = format!("frame_{idx:03}_t{ts:.2}s.jpg");
        let fpath = frame_dir.join(&fname);
        let mut args = vec![
            "-y".to_string(),
            "-hide_banner".to_string(),
            "-loglevel".to_string(),
            "error".to_string(),
            "-ss".to_string(),
            format!("{ts:.3}"),
            "-i".to_string(),
            merged_path.clone(),
            "-frames:v".to_string(),
            "1".to_string(),
        ];
        if max_width > 0 {
            args.push("-vf".to_string());
            args.push(format!("scale='min({max_width},iw)':-2"));
        }
        args.push("-q:v".to_string());
        args.push(if max_width > 0 { "4" } else { "2" }.to_string());
        args.push(fpath.to_string_lossy().to_string());

        let (code, _) = run_ffmpeg(&args)?;
        if code == 0 && fpath.is_file() {
            if let Ok(bytes) = std::fs::read(&fpath) {
                frames.push(MasExtractedFrame {
                    index: idx,
                    timestamp_sec: (ts * 100.0).round() / 100.0,
                    file_name: fname,
                    base64_jpeg: encode_base64(&bytes),
                });
            }
        }
    }
    let _ = std::fs::remove_dir_all(&frame_dir);
    Ok(frames)
}

#[tauri::command]
fn mas_cut_lossless_clip(
    app: tauri::AppHandle,
    merged_path: String,
    start_sec: f64,
    end_sec: f64,
    output_path: Option<String>,
) -> Result<MasClipResult, String> {
    let src = PathBuf::from(&merged_path);
    let meta = probe_with_bundled_ffmpeg(&src)?;
    let total = meta.duration;
    if total <= 0.5 {
        return Err("源视频时长无效，无法截取原片".to_string());
    }

    let min_dur = 10.0_f64;
    let max_dur = 15.0_f64;
    let req_dur = if (end_sec - start_sec).is_finite() && end_sec > start_sec {
        end_sec - start_sec
    } else {
        12.5
    };
    let target_dur = req_dur.clamp(min_dur, max_dur).min(total);
    let center = (start_sec + end_sec) / 2.0;
    let mut cut_start = (center - target_dur / 2.0)
        .max(0.0)
        .min((total - target_dur).max(0.0));

    let out_path = match output_path {
        Some(p) if !p.trim().is_empty() => PathBuf::from(p),
        _ => create_sandbox_work_dir(&app, "clip")?.join("clip_original.mp4"),
    };
    if let Some(parent) = out_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建输出目录失败: {e}"))?;
    }

    let do_cut = |ss: f64, dur: f64| -> Result<MasMediaProbe, String> {
        let args = vec![
            "-y".to_string(),
            "-hide_banner".to_string(),
            "-loglevel".to_string(),
            "error".to_string(),
            "-ss".to_string(),
            format!("{ss:.3}"),
            "-i".to_string(),
            merged_path.clone(),
            "-t".to_string(),
            format!("{dur:.3}"),
            "-c".to_string(),
            "copy".to_string(),
            "-avoid_negative_ts".to_string(),
            "make_zero".to_string(),
            "-movflags".to_string(),
            "+faststart".to_string(),
            out_path.to_string_lossy().to_string(),
        ];
        let (code, stderr) = run_ffmpeg(&args)?;
        if code != 0 || !out_path.is_file() {
            return Err(format!("无损截取原片失败: {}", stderr.trim()));
        }
        probe_with_bundled_ffmpeg(&out_path)
    };

    let mut out_meta = do_cut(cut_start, target_dur)?;
    if total >= min_dur && out_meta.duration > max_dur + 0.15 {
        let overshoot = out_meta.duration - (max_dur - 0.4);
        let adj = (target_dur - overshoot).max(min_dur - 0.5);
        out_meta = do_cut(cut_start, adj)?;
    }
    if total >= min_dur && out_meta.duration < min_dur - 0.15 {
        let deficit = (min_dur + 0.8) - out_meta.duration;
        cut_start = (cut_start - deficit / 2.0).max(0.0);
        let adj = (target_dur + deficit).min(max_dur - 0.3);
        out_meta = do_cut(cut_start, adj)?;
    }

    Ok(MasClipResult {
        output_path: out_path.to_string_lossy().to_string(),
        requested_start: (cut_start * 100.0).round() / 100.0,
        actual_duration: (out_meta.duration * 100.0).round() / 100.0,
        width: out_meta.width,
        height: out_meta.height,
        codec: out_meta.codec,
        size_bytes: out_meta.size_bytes,
    })
}

#[tauri::command]
fn mas_extract_original_screenshot(
    app: tauri::AppHandle,
    source_path: String,
    timestamp_sec: f64,
    output_path: Option<String>,
) -> Result<MasShotResult, String> {
    let safe_ts = timestamp_sec.max(0.0);
    let out_path = match output_path {
        Some(p) if !p.trim().is_empty() => PathBuf::from(p),
        _ => create_sandbox_work_dir(&app, "shot")?.join("shot.jpg"),
    };
    if let Some(parent) = out_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建截图目录失败: {e}"))?;
    }

    let args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-ss".to_string(),
        format!("{safe_ts:.3}"),
        "-i".to_string(),
        source_path,
        "-frames:v".to_string(),
        "1".to_string(),
        "-q:v".to_string(),
        "2".to_string(),
        out_path.to_string_lossy().to_string(),
    ];
    let (code, stderr) = run_ffmpeg(&args)?;
    if code != 0 || !out_path.is_file() {
        return Err(format!("原始截图提取失败: {}", stderr.trim()));
    }
    let meta = probe_with_bundled_ffmpeg(&out_path).unwrap_or(MasMediaProbe {
        duration: 0.0,
        width: 0,
        height: 0,
        codec: "mjpeg".to_string(),
        size_bytes: std::fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0),
    });

    Ok(MasShotResult {
        output_path: out_path.to_string_lossy().to_string(),
        timestamp_sec: (safe_ts * 100.0).round() / 100.0,
        width: meta.width,
        height: meta.height,
        size_bytes: meta.size_bytes,
    })
}

#[tauri::command]
fn mas_export_bundle_to_dir(
    clip_path: String,
    shot_paths: Vec<String>,
    report_text: String,
    report_json: String,
    dest_dir: String,
) -> Result<String, String> {
    let target = PathBuf::from(&dest_dir);
    std::fs::create_dir_all(&target).map_err(|e| format!("无法创建目标目录: {e}"))?;

    let clip_src = PathBuf::from(&clip_path);
    if clip_src.is_file() {
        std::fs::copy(&clip_src, target.join("clip_original.mp4"))
            .map_err(|e| format!("复制原片失败: {e}"))?;
    }
    let names = ["shot_1_context.jpg", "shot_2_violation.jpg", "shot_3_plate.jpg"];
    for (idx, sp) in shot_paths.iter().take(3).enumerate() {
        let p = PathBuf::from(sp);
        if p.is_file() {
            std::fs::copy(&p, target.join(names[idx]))
                .map_err(|e| format!("复制截图 {} 失败: {e}", idx + 1))?;
        }
    }
    std::fs::write(target.join("深圳随手拍填写信息.txt"), report_text)
        .map_err(|e| format!("写入举报文案失败: {e}"))?;
    std::fs::write(target.join("report_form.json"), report_json)
        .map_err(|e| format!("写入结构化表单失败: {e}"))?;

    Ok(target.to_string_lossy().to_string())
}

// ============================================================================
// Direct Edition ONLY: Local Node.js AI Companion Server (CLI + Computer Use)
// ============================================================================
#[cfg(not(feature = "mas"))]
fn find_free_local_port() -> Option<u16> {
    if let Ok(listener) = TcpListener::bind(("127.0.0.1", 18188)) {
        return listener.local_addr().ok().map(|a| a.port());
    }
    TcpListener::bind(("127.0.0.1", 0))
        .ok()
        .and_then(|l| l.local_addr().ok().map(|a| a.port()))
}

#[cfg(not(feature = "mas"))]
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

#[cfg(not(feature = "mas"))]
fn find_binary_in_path(enriched_path: &str, name: &str) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let sep = ';';
    #[cfg(not(target_os = "windows"))]
    let sep = ':';

    #[cfg(target_os = "windows")]
    let bin_name = format!("{name}.exe");
    #[cfg(not(target_os = "windows"))]
    let bin_name = name.to_string();

    for dir in enriched_path.split(sep) {
        if dir.is_empty() {
            continue;
        }
        let candidate = Path::new(dir).join(&bin_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

#[cfg(not(feature = "mas"))]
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

#[cfg(not(feature = "mas"))]
fn spawn_local_ai_server(app: &tauri::App) {
    let state = app.state::<AiServerState>();
    let enriched_path = build_enriched_path();

    let Some(server_script) = find_server_script(app) else {
        if let Ok(mut e) = state.error.lock() {
            *e = Some("未找到内置 AI 伴生服务脚本 server.js".to_string());
        }
        return;
    };

    let Some(node_bin) = find_binary_in_path(&enriched_path, "node") else {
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

#[cfg(not(feature = "mas"))]
fn stop_local_ai_server(app_handle: &tauri::AppHandle) {
    let state = app_handle.state::<AiServerState>();
    let maybe_child = state.child.lock().ok().and_then(|mut guard| guard.take());
    if let Some(mut child) = maybe_child {
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn main() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init());

    #[cfg(not(feature = "mas"))]
    let builder = builder.manage(AiServerState::default()).setup(|app| {
        spawn_local_ai_server(app);
        Ok(())
    });

    let app = builder
        .invoke_handler(tauri::generate_handler![
            write_binary_file,
            get_app_edition,
            get_ai_server_info,
            mas_prepare_merged_video,
            mas_extract_frames,
            mas_cut_lossless_clip,
            mas_extract_original_screenshot,
            mas_export_bundle_to_dir
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    #[cfg(not(feature = "mas"))]
    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            stop_local_ai_server(app_handle);
        }
    });

    #[cfg(feature = "mas")]
    app.run(|_app_handle, _event| {});
}
