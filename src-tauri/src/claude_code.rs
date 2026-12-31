//! Claude Code, the assistant that writes code, connected to `edit-master.exe --claude`.
//!
//! Its servers for every folder live in `~/.claude.json`. The entry is made by Claude Code's own
//! command when it is found; without it (inside Claude for Windows, inside an editor) only our entry
//! of the file is written, and the rest keeps the order and the values it had.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant, SystemTime};

use serde_json::{json, Map, Value};

type Outcome<T> = Result<T, String>;
const NAME: &str = "edit-master";
/// The command answers in about two seconds; an old computer may need a lot more.
const PATIENCE: Duration = Duration::from_secs(40);

/// Where Claude Code may be. `settings` is its folder, `file` the one that keeps the servers.
pub struct Places { pub settings: PathBuf, pub file: PathBuf, pub programs: Vec<PathBuf> }

pub fn places() -> Places {
    let from = |name: &str| std::env::var_os(name).map(PathBuf::from).filter(|path| path.is_absolute());
    let home = from(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap_or_default();
    let chosen = from("CLAUDE_CONFIG_DIR");
    let mut programs = Vec::new();
    if cfg!(windows) {
        programs.push(home.join(".local").join("bin").join("claude.exe"));
        if let Some(local) = from("LOCALAPPDATA") { programs.push(local.join("Microsoft").join("WinGet").join("Links").join("claude.exe")); }
        if let Some(roaming) = from("APPDATA") { programs.push(roaming.join("npm").join("claude.cmd")); }
    }
    let names: &[&str] = if cfg!(windows) { &["claude.exe", "claude.cmd"] } else { &["claude"] };
    // The Microsoft Store puts an alias of Claude for Windows in WindowsApps with the same name: that one opens a window.
    let path = std::env::var_os("PATH").unwrap_or_default();
    programs.extend(std::env::split_paths(&path).filter(|folder| folder.is_absolute() && !folder.ends_with("WindowsApps")).flat_map(|folder| names.iter().map(move |name| folder.join(name))));
    Places { file: chosen.clone().unwrap_or_else(|| home.clone()).join(".claude.json"), settings: chosen.unwrap_or_else(|| home.join(".claude")), programs }
}

fn command(places: &Places) -> Option<&PathBuf> { places.programs.iter().find(|path| path.is_file()) }
fn read(file: &Path) -> Option<Value> { serde_json::from_slice(&fs::read(file).ok()?).ok() }
fn entry(places: &Places) -> Option<Value> { read(&places.file)?.get("mcpServers")?.get(NAME).cloned() }

/// Windows does not tell capital letters apart, and both bars work.
fn same_file(a: &str, b: &str) -> bool { let plain = |text: &str| text.replace('/', "\\").to_lowercase(); a == b || (cfg!(windows) && plain(a) == plain(b)) }
fn ours(own: &Value, program: &str) -> bool { own["command"].as_str().is_some_and(|path| same_file(path, program)) && own["args"] == json!(["--claude"]) }

pub fn look(places: &Places, program: &str) -> Value {
    let installed = command(places).is_some() || places.file.is_file() || places.settings.is_dir();
    json!({ "installed": installed, "connected": installed && entry(places).is_some_and(|own| ours(&own, program)) })
}

fn run(tool: &Path, arguments: &[&str]) -> bool {
    let Ok(mut child) = crate::system::quiet_command(tool).args(arguments).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() else { return false };
    let limit = Instant::now() + PATIENCE;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) if Instant::now() < limit => std::thread::sleep(Duration::from_millis(60)),
            _ => { let _ = child.kill(); let _ = child.wait(); return false; }
        }
    }
}

/// The folder that Claude Code makes while it writes the file, so two programs do not write together.
struct Turn(PathBuf);
impl Turn {
    fn take(file: &Path) -> Turn {
        let lock = PathBuf::from(format!("{}.lock", file.display()));
        let limit = Instant::now() + Duration::from_secs(4);
        while fs::create_dir(&lock).is_err() {
            // Left by a program that was closed in a hurry.
            let old = fs::metadata(&lock).and_then(|data| data.modified()).ok().and_then(|time| SystemTime::now().duration_since(time).ok()).is_some_and(|age| age > Duration::from_secs(12));
            if old || Instant::now() > limit { break; }
            std::thread::sleep(Duration::from_millis(80));
        }
        Turn(lock)
    }
}
impl Drop for Turn { fn drop(&mut self) { let _ = fs::remove_dir(&self.0); } }

/// Write only our entry in the file, or take it out.
fn write(places: &Places, own: Option<Value>) -> Outcome<()> {
    let failed = |error: std::io::Error| format!("Não foi possível mudar a configuração do Claude Code: {error}");
    let strange = "O arquivo de configuração do Claude Code tem um erro e não foi mexido. Abra o Claude Code para ele consertar o arquivo e tente de novo.";
    if let Some(folder) = places.file.parent() { fs::create_dir_all(folder).map_err(failed)?; }
    let _turn = Turn::take(&places.file);
    let before = match fs::read(&places.file) { Ok(bytes) => bytes, Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(), Err(error) => return Err(failed(error)) };
    let mut document: Value = if before.is_empty() { Value::Object(Map::new()) } else { serde_json::from_slice(&before).map_err(|_| strange)? };
    let all = document.as_object_mut().ok_or(strange)?;
    match own {
        Some(own) => { all.entry("mcpServers").or_insert_with(|| json!({})).as_object_mut().ok_or(strange)?.insert(NAME.into(), own); }
        None => match all.get_mut("mcpServers").and_then(Value::as_object_mut) { Some(servers) if servers.contains_key(NAME) => { servers.shift_remove(NAME); } _ => return Ok(()) },
    }
    let fresh = PathBuf::from(format!("{}.edit-master-{}.tmp", places.file.display(), uuid::Uuid::new_v4()));
    let bytes = serde_json::to_vec_pretty(&document).map_err(|error| error.to_string())?;
    // Copied first so the new file is born with the same permissions of the old one.
    if !before.is_empty() { fs::copy(&places.file, &fresh).map_err(failed)?; }
    fs::write(&fresh, bytes).and_then(|()| fs::rename(&fresh, &places.file)).map_err(|error| { let _ = fs::remove_file(&fresh); failed(error) })
}

pub fn connect(places: &Places, program: &str, on: bool) -> Outcome<()> {
    if let Some(tool) = command(places) {
        if entry(places).is_some() { run(tool, &["mcp", "remove", "--scope", "user", NAME]); }
        if on { run(tool, &["mcp", "add", "--scope", "user", NAME, "--", program, "--claude"]); }
    }
    // What counts is what is in the file, whatever the command said.
    let own = entry(places);
    if on && !own.is_some_and(|own| ours(&own, program)) { return write(places, Some(json!({ "type": "stdio", "command": program, "args": ["--claude"], "env": {} }))); }
    if !on { return write(places, None); }
    Ok(())
}

/// The program was moved to another folder: the entry follows it. An entry the person took out stays out.
pub fn repair(places: &Places, program: &str) -> bool {
    let Some(mut own) = entry(places) else { return false };
    if ours(&own, program) || !crate::assistants::lost(own["command"].as_str()) { return false; }
    own["command"] = program.into();
    write(places, Some(own)).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch() -> (PathBuf, Places) {
        let root = std::env::temp_dir().join(format!("edit-master-claude-code-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        (root.clone(), Places { settings: root.join(".claude"), file: root.join(".claude.json"), programs: vec![root.join("claude")] })
    }
    const PROGRAM: &str = r"C:\Program Files\Edit Master\edit-master.exe";

    #[test]
    fn writes_only_its_own_entry() {
        let (root, places) = scratch();
        assert_eq!(look(&places, PROGRAM), json!({ "installed": false, "connected": false }));
        let mine = "{\n  \"numStartups\": 12,\n  \"zebra\": 0.1234567890123,\n  \"mcpServers\": {\n    \"outro\": {\n      \"command\": \"npx\"\n    }\n  },\n  \"abelha\": [\n    \"ação\"\n  ]\n}";
        fs::write(&places.file, mine).unwrap();
        assert_eq!(look(&places, PROGRAM), json!({ "installed": true, "connected": false }));
        connect(&places, PROGRAM, true).unwrap();
        assert_eq!(look(&places, PROGRAM)["connected"], true);
        assert_eq!(read(&places.file).unwrap()["mcpServers"]["outro"]["command"], "npx");
        connect(&places, PROGRAM, false).unwrap();
        assert_eq!(fs::read_to_string(&places.file).unwrap(), mine);
        // A file with an error stays as it is.
        fs::write(&places.file, "{ nao").unwrap();
        assert!(connect(&places, PROGRAM, true).is_err());
        assert_eq!(fs::read_to_string(&places.file).unwrap(), "{ nao");
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1, "nothing is left behind");
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn follows_the_program_to_another_folder() {
        let (root, places) = scratch();
        fs::create_dir_all(&places.settings).unwrap();
        let (old, new) = (root.join("old").join("edit-master.exe"), root.join("new").join("edit-master.exe"));
        for file in [&old, &new] { fs::create_dir_all(file.parent().unwrap()).unwrap(); fs::write(file, "x").unwrap(); }
        let (old_name, new_name) = (old.to_string_lossy().into_owned(), new.to_string_lossy().into_owned());
        assert!(!repair(&places, &new_name), "nobody asked for it");
        connect(&places, &old_name, true).unwrap();
        // Two copies of the program: the entry belongs to the other one.
        assert!(!repair(&places, &new_name));
        fs::remove_file(&old).unwrap();
        assert!(repair(&places, &new_name));
        assert_eq!(look(&places, &new_name)["connected"], true);
        let _ = fs::remove_dir_all(root);
    }
}
