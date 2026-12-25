#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod key;
mod store;
use std::collections::BTreeMap;
use std::os::windows::fs::OpenOptionsExt;
use store::{Res, Store};
use tauri::{http, ipc, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::*};

type S<'a> = State<'a, Store>;
type Files = BTreeMap<String, String>;

#[tauri::command(async)]
fn state(s: S) -> serde_json::Value {
    s.state()
}
#[tauri::command(async)]
fn pull(s: S, app: tauri::AppHandle) -> Res<serde_json::Value> {
    s.pull(&|a, b| {
        let _ = app.emit("progress", (a, b));
    })
}
#[tauri::command(async)]
fn read(s: S) -> Res<Files> {
    s.read()
}
#[tauri::command(async)]
fn write(s: S, path: String, text: Option<String>) -> Res<()> {
    s.write(&path, text.as_deref())
}
#[tauri::command(async)]
fn put(s: S, request: ipc::Request) -> Res<()> {
    let p = request.headers().get("path").and_then(|v| v.to_str().ok()).ok_or("path")?;
    match request.body() {
        ipc::InvokeBody::Raw(b) => s.put(p, b),
        _ => Err("path".into()),
    }
}
#[tauri::command(async)]
fn copy(s: S, from: String, to: String) -> Res<()> {
    s.copy(&from, &to)
}
#[tauri::command(async)]
fn remove_mine(s: S, path: String) -> Res<()> {
    s.remove_mine(&path)
}
#[tauri::command(async)]
fn changes(s: S) -> Res<serde_json::Value> {
    s.changes()
}
#[tauri::command(async)]
fn publish(s: S, message: String, pages: Files, copy: Vec<String>) -> Res<String> {
    s.publish(&message, &pages, &copy)
}
#[tauri::command(async)]
fn live(s: S) -> Res<String> {
    s.live()
}
#[tauri::command(async)]
fn history(s: S) -> Res<serde_json::Value> {
    s.history()
}
#[tauri::command(async)]
fn version(s: S, sha: String) -> Res<Files> {
    s.version(&sha)
}
#[tauri::command(async)]
fn set_key(s: S, key: String) -> Res<()> {
    s.set_key(&key)
}
#[tauri::command(async)]
fn drop_key(s: S) -> Res<()> {
    s.drop_key()
}
/// A web page in the browser, or one of her PDFs in the normal PDF program.
#[tauri::command(async)]
fn open(s: S, target: String) -> Res<()> {
    let t = if target.starts_with("https://") {
        target
    } else {
        store::safe(&target, &["mine/files/", "public/files/"])?;
        if !target.ends_with(".pdf") {
            return Err("path".into());
        }
        s.root(&target).display().to_string()
    };
    if !s.test {
        unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(t), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL) };
    }
    Ok(())
}

fn mime(p: &str) -> &'static str {
    match p.rsplit('.').next().unwrap_or("") {
        "js" | "mjs" => "text/javascript",
        "css" => "text/css",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

fn main() {
    let store = Store::new();
    // One window at a time: two would overwrite each other's edits.
    let lock = std::fs::OpenOptions::new().create(true).truncate(false).write(true).share_mode(0).open(store.dir.join("lock"));
    if lock.is_err() {
        unsafe {
            if let Ok(h) = FindWindowW(None, w!("نفيسة")) {
                let _ = ShowWindow(h, SW_RESTORE);
                let _ = SetForegroundWindow(h);
            }
        }
        return;
    }
    let test = store.test;
    let data = store.dir.join("window");
    tauri::Builder::default()
        .manage(store)
        .register_asynchronous_uri_scheme_protocol("site", |ctx, req, reply| {
            let app = ctx.app_handle().clone();
            std::thread::spawn(move || {
                let p = req.uri().path().replace("%20", " ");
                let r = http::Response::builder().header("Access-Control-Allow-Origin", "*").header("Cache-Control", "no-cache");
                reply.respond(match app.state::<Store>().serve(&p) {
                    Ok(b) => r.header("Content-Type", mime(&p)).body(b).unwrap(),
                    Err(_) => r.status(404).body(vec![]).unwrap(),
                })
            });
        })
        .invoke_handler(tauri::generate_handler![state, pull, read, write, put, copy, remove_mine, changes, publish, live, history, version, set_key, drop_key, open])
        .setup(move |app| {
            let mut w = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("نفيسة")
                .inner_size(1320.0, 820.0)
                .min_inner_size(960.0, 600.0)
                .data_directory(data.clone())
                .disable_drag_drop_handler()
                .on_navigation(|u| matches!(u.host_str(), Some("tauri.localhost") | None));
            if test {
                // Tests drive the real window through its debug port, off the screen.
                let port = std::env::var("HORIA_TEST_PORT").unwrap_or("9333".into());
                w = w.position(-4000.0, 100.0).skip_taskbar(true).focused(false).additional_browser_args(&format!("--remote-debugging-port={port} --remote-allow-origins=* --disable-features=CalculateNativeWinOcclusion"));
            } else {
                w = w.center().maximized(true);
            }
            w.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("window");
    drop(lock);
}
