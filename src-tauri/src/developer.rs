//! The developer mode: takes good pictures of the screens of the program, and nothing else.
//!
//! It opens with a key that exists only on one computer, in `modo-desenvolvedor.txt` beside the
//! settings. The key is made there, is not part of the program and never leaves the computer.
//! Without a file there is no key that works.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};

use crate::engine::lock;

type Outcome<T> = Result<T, String>;
const FILE: &str = "modo-desenvolvedor.txt";
/// Shorter than this could be guessed.
const SHORTEST: usize = 24;
const CLOSED: &str = "O modo desenvolvedor está fechado.";

static OPEN: AtomicBool = AtomicBool::new(false);
static DATA: Mutex<Option<PathBuf>> = Mutex::new(None);
/// Where this series of pictures goes. Chosen here, never by the interface.
static ALBUM: Mutex<Option<PathBuf>> = Mutex::new(None);
static PICTURES: Mutex<Option<PathBuf>> = Mutex::new(None);

pub fn set_folders(data: PathBuf, pictures: PathBuf) { *lock(&DATA) = Some(data); *lock(&PICTURES) = Some(pictures); }

fn key_of(folder: &Path) -> Option<String> { fs::read_to_string(folder.join(FILE)).ok().map(|text| text.trim().to_string()).filter(|key| key.len() >= SHORTEST) }
fn same(a: &str, b: &str) -> bool { a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |sum, (x, y)| sum | (x ^ y)) == 0 }
fn fits(folder: &Path, key: &str) -> bool { key_of(folder).is_some_and(|own| same(&own, key.trim())) }

/// Make the key of this computer. One that already exists stays.
fn make(folder: &Path) -> Outcome<PathBuf> {
    let file = folder.join(FILE);
    if key_of(folder).is_none() {
        let key = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
        fs::create_dir_all(folder).and_then(|()| fs::write(&file, key)).map_err(|error| format!("Não foi possível guardar a chave: {error}"))?;
    }
    Ok(file)
}

/// A folder with no pictures yet: `Imagens\Edit Master\1.0.2\Prints`, then `Prints (2)`.
fn album(pictures: &Path) -> Outcome<PathBuf> {
    let home = pictures.join("Edit Master").join(env!("CARGO_PKG_VERSION"));
    let folder = (1..1000).map(|index| home.join(if index == 1 { "Prints".into() } else { format!("Prints ({index})") })).find(|folder| fs::read_dir(folder).map_or(true, |mut inside| inside.next().is_none())).ok_or("Há pastas demais de prints.")?;
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta das prints: {error}"))?;
    Ok(folder)
}

/// The folder of the last pictures, or the one of this version, in the Explorer.
fn show(pictures: &Path) -> Outcome<Value> {
    let folder = lock(&ALBUM).clone().unwrap_or_else(|| pictures.join("Edit Master").join(env!("CARGO_PKG_VERSION")));
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta das prints: {error}"))?;
    #[cfg(target_os = "windows")]
    crate::system::shell_open(&folder.to_string_lossy())?;
    Ok(Value::Null)
}

pub fn is_open() -> bool { OPEN.load(Ordering::SeqCst) }

/// The place of one picture: only letters, numbers and dashes, never over another one.
pub fn place(name: &str) -> Outcome<PathBuf> {
    if !is_open() { return Err(CLOSED.into()); }
    let folder = { let mut chosen = lock(&ALBUM); if chosen.is_none() { *chosen = Some(album(lock(&PICTURES).as_deref().ok_or(CLOSED)?)?); } chosen.clone().ok_or(CLOSED)? };
    let clean: String = name.chars().filter(|letter| letter.is_ascii_alphanumeric() || *letter == '-').take(60).collect();
    let clean = if clean.is_empty() { "print".to_string() } else { clean };
    (1..1000).map(|index| folder.join(if index == 1 { format!("{clean}.png") } else { format!("{clean}-{index}.png") })).find(|path| !path.exists()).ok_or_else(|| "Há prints demais com esse nome.".into())
}

pub fn call(operation: &str, input: &Value) -> Option<Outcome<Value>> {
    if !operation.starts_with("dev_") { return None; }
    let data = lock(&DATA).clone();
    let Some(data) = data else { return Some(Err(CLOSED.into())) };
    Some(match operation {
        "dev_state" => Ok(json!({ "key": key_of(&data).is_some(), "on": is_open() })),
        "dev_make_key" => make(&data).map(|path| json!({ "path": path })),
        "dev_open" => {
            if fits(&data, input["key"].as_str().unwrap_or("")) { OPEN.store(true, Ordering::SeqCst); Ok(json!({ "on": true })) } else { std::thread::sleep(Duration::from_millis(700)); Err("Esta não é a chave deste computador.".into()) }
        }
        "dev_folder" => match (is_open(), lock(&PICTURES).clone()) { (true, Some(pictures)) => show(&pictures), _ => Err(CLOSED.into()) },
        "dev_close" => { OPEN.store(false, Ordering::SeqCst); *lock(&ALBUM) = None; Ok(Value::Null) }
        // The next pictures go to a new folder.
        "dev_album" => { *lock(&ALBUM) = None; if is_open() { Ok(Value::Null) } else { Err(CLOSED.into()) } }
        _ => return None,
    })
}

/// `edit-master.exe --prints <key> [--idioma en] [--tema laranja] [--tamanho 1600x900] [--escala 2]`:
/// take all the pictures alone and close.
pub fn request(arguments: impl Iterator<Item = String>) -> Option<Value> {
    let list: Vec<String> = arguments.collect();
    let after = |name: &str| list.iter().position(|item| item == name).and_then(|at| list.get(at + 1)).cloned();
    let key = after("--prints")?;
    let size = after("--tamanho").and_then(|text| { let (width, height) = text.split_once('x')?; Some((width.parse::<u32>().ok()?, height.parse::<u32>().ok()?)) });
    Some(json!({ "key": key, "language": after("--idioma"), "theme": after("--tema"), "width": size.map(|size| size.0), "height": size.map(|size| size.1), "scale": after("--escala").and_then(|text| text.parse::<f64>().ok()) }))
}

#[cfg(target_os = "windows")]
fn devtools(window: &tauri::WebviewWindow, method: &str, input: &Value) -> Outcome<Value> {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::HSTRING;
    let (send, receive) = std::sync::mpsc::channel::<Outcome<String>>();
    let (method, input) = (HSTRING::from(method), HSTRING::from(input.to_string()));
    window.with_webview(move |webview| {
        let later = send.clone();
        let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |status, answer| { let _ = later.send(status.map(|()| answer).map_err(|error| error.to_string())); Ok(()) }));
        // SAFETY: runs on the thread of the window, with the controller that Tauri keeps alive.
        let asked = unsafe { webview.controller().CoreWebView2().and_then(|view| view.CallDevToolsProtocolMethod(&method, &input, &handler)) };
        if let Err(error) = asked { let _ = send.send(Err(error.to_string())); }
    }).map_err(|error| error.to_string())?;
    let answer = receive.recv_timeout(Duration::from_secs(30)).map_err(|_| "A tela não respondeu.".to_string())??;
    Ok(serde_json::from_str(&answer).unwrap_or(Value::Null))
}
#[cfg(not(target_os = "windows"))]
fn devtools(_window: &tauri::WebviewWindow, _method: &str, _input: &Value) -> Outcome<Value> { Err("As prints só funcionam no Windows.".into()) }

/// Draw the interface at another size and with more pixels than the monitor has. Without a size, back to normal.
#[tauri::command(async)]
pub fn dev_stage(window: tauri::WebviewWindow, width: Option<u32>, height: Option<u32>, scale: Option<f64>) -> Outcome<()> {
    if let (Some(width), Some(height)) = (width, height) {
        if !is_open() { return Err(CLOSED.into()); }
        let input = json!({ "width": width.clamp(320, 3840), "height": height.clamp(320, 3840), "deviceScaleFactor": scale.unwrap_or(2.0).clamp(1.0, 4.0), "mobile": false });
        return devtools(&window, "Emulation.setDeviceMetricsOverride", &input).map(|_| ());
    }
    devtools(&window, "Emulation.clearDeviceMetricsOverride", &json!({})).map(|_| ())
}

/// Take a picture of what the interface shows. Returns where it was kept.
#[tauri::command(async)]
pub fn dev_shot(window: tauri::WebviewWindow, name: String) -> Outcome<PathBuf> {
    use base64::Engine;
    let path = place(&name)?;
    let answer = devtools(&window, "Page.captureScreenshot", &json!({ "format": "png", "fromSurface": true }))?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(answer["data"].as_str().unwrap_or("")).map_err(|error| error.to_string())?;
    if bytes.len() < 1000 { return Err("A print veio vazia.".into()); }
    fs::write(&path, bytes).map_err(|error| format!("Não foi possível guardar a print: {error}"))?;
    Ok(path)
}

/// What the command line asked for. The interface runs it and calls `dev_finish`.
#[tauri::command]
pub fn dev_request() -> Option<Value> { request(std::env::args().skip(1)) }
#[tauri::command]
pub fn dev_finish(app: tauri::AppHandle, problems: Vec<String>) {
    if request(std::env::args().skip(1)).is_none() { return; }
    for problem in &problems { eprintln!("{problem}"); }
    if let Some(data) = lock(&DATA).as_ref() { let _ = fs::write(data.join("prints.txt"), if problems.is_empty() { "ok".into() } else { problems.join("\n") }); }
    app.exit(if problems.is_empty() { 0 } else { 3 });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_key_of_this_computer_opens() {
        let root = std::env::temp_dir().join(format!("edit-master-dev-{}", uuid::Uuid::new_v4()));
        let (data, pictures) = (root.join("dados"), root.join("Imagens"));
        // Nobody made a key: nothing opens, not even an empty one.
        for key in ["", " ", "edit-master"] { assert!(!fits(&data, key)); }
        let file = make(&data).unwrap();
        let key = fs::read_to_string(&file).unwrap();
        assert_eq!(key.len(), 64); assert!(fits(&data, &format!(" {key}\n"))); assert!(!fits(&data, &key[1..])); assert!(!fits(&data, &key.to_uppercase()) || key.to_uppercase() == key);
        make(&data).unwrap(); assert_eq!(fs::read_to_string(&file).unwrap(), key, "a key that exists stays");
        fs::write(&file, "curta").unwrap(); assert!(!fits(&data, "curta"));
        let first = album(&pictures).unwrap(); fs::write(first.join("a.png"), "x").unwrap();
        assert!(album(&pictures).unwrap().ends_with("Prints (2)"));
        assert!(place("inicio").is_err(), "closed");
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn reads_the_command_line() {
        let list = |text: &str| request(text.split_whitespace().map(String::from));
        assert_eq!(list("--autoteste C:\\a.txt"), None); assert_eq!(list("--prints"), None);
        let asked = list("--prints abc --idioma en --tamanho 1600x900 --escala 1.5").unwrap();
        assert_eq!((asked["key"].as_str(), asked["language"].as_str(), asked["width"].as_u64(), asked["height"].as_u64(), asked["scale"].as_f64()), (Some("abc"), Some("en"), Some(1600), Some(900), Some(1.5)));
        assert_eq!(list("--prints abc --tamanho grande").unwrap()["width"], Value::Null);
    }
}
