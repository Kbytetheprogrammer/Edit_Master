//! Which assistants this computer has, and connecting them to `edit-master.exe --claude`.
//!
//! Looking only reads names of folders and our own entry; nothing is changed until the person asks.
//! Claude receives an extension, which it asks the person to confirm (claude.rs). ChatGPT reads the
//! file it shares with Codex, `~/.codex/config.toml`: only our entry is written there, the rest stays
//! byte by byte, and the first time a copy of the file is kept beside it. Claude Code is in claude_code.rs.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use toml_edit::{value, Array, DocumentMut, Item, Table};

use crate::claude_code;

type Outcome<T> = Result<T, String>;
const NAME: &str = "edit-master";

/// The folders of the person where the assistants leave traces.
struct Places { local: PathBuf, roaming: PathBuf, codex: PathBuf }
fn places() -> Places {
    let from = |name: &str| std::env::var_os(name).map(PathBuf::from).unwrap_or_default();
    let home = from(if cfg!(windows) { "USERPROFILE" } else { "HOME" });
    Places { local: from("LOCALAPPDATA"), roaming: from("APPDATA"), codex: Some(from("CODEX_HOME")).filter(|folder| folder.is_absolute()).unwrap_or(home.join(".codex")) }
}
fn inside(folder: &Path) -> Vec<PathBuf> { if folder.is_absolute() { fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| entry.path()).collect() } else { Vec::new() } }
fn called(path: &Path, start: &str) -> bool { path.file_name().is_some_and(|name| name.to_string_lossy().to_ascii_lowercase().starts_with(start)) }

/// Programs of the Microsoft Store have one folder here for each person who has them.
fn packages(places: &Places, start: &str) -> Vec<PathBuf> { inside(&places.local.join("Packages")).into_iter().filter(|path| called(path, start)).collect() }

/// Does this command belong to an Edit Master that is no longer where it was?
pub fn lost(command: Option<&str>) -> bool {
    command.is_some_and(|command| { let name = command.rsplit(['/', '\\']).next().unwrap_or(""); name.eq_ignore_ascii_case("edit-master.exe") && !Path::new(command).exists() })
}
/// The extension keeps the place of the program inside it. One that cannot be read counts as good.
fn points_here(extension: &Path, program: &str) -> bool {
    let manifest: Option<Value> = fs::read(extension.join("manifest.json")).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok());
    let place = manifest.as_ref().and_then(|manifest| manifest["server"]["mcp_config"]["env"]["EDIT_MASTER"].as_str());
    place.is_none_or(|place| place.eq_ignore_ascii_case(program) || !lost(Some(place)))
}

fn claude(places: &Places, program: &str) -> Value {
    let store = packages(places, "claude_");
    let installed = !store.is_empty() || places.local.join("AnthropicClaude").join("claude.exe").is_file();
    // Claude keeps each extension in a folder that ends with its name.
    let homes = std::iter::once(places.roaming.clone()).chain(store.iter().map(|folder| folder.join("LocalCache").join("Roaming")));
    let connected = homes.flat_map(|home| inside(&home.join("Claude").join("Claude Extensions"))).any(|path| path.file_name().is_some_and(|name| name.to_string_lossy().ends_with(NAME)) && points_here(&path, program));
    json!({ "installed": installed, "connected": installed && connected })
}

fn entry(text: &str) -> Option<Item> { text.parse::<DocumentMut>().ok()?.get("mcp_servers")?.get(NAME).cloned() }
fn chatgpt(places: &Places, program: &str) -> Value {
    let installed = !packages(places, "openai.").is_empty() || places.local.join("Programs").join("ChatGPT").is_dir();
    // The command line and the editors use the same file, so they count as well.
    let codex = places.codex.is_dir();
    let own = fs::read_to_string(places.codex.join("config.toml")).ok().and_then(|text| entry(&text));
    let connected = own.is_some_and(|own| own.get("command").and_then(Item::as_str) == Some(program) && own.get("enabled").and_then(Item::as_bool) != Some(false));
    json!({ "installed": installed || codex, "desktop": installed, "connected": connected })
}

/// Put our entry in the file, or take it out, without touching anything else.
fn write(places: &Places, program: &str, connect: bool) -> Outcome<()> {
    let failed = |error: std::io::Error| format!("Não foi possível mudar a configuração do ChatGPT: {error}");
    let file = places.codex.join("config.toml");
    let before = match fs::read_to_string(&file) { Ok(text) => text, Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(), Err(error) => return Err(failed(error)) };
    let strange = "O arquivo de configuração do ChatGPT tem um erro e não foi mexido. Abra o ChatGPT e confira a página de servidores MCP.";
    let mut document = before.parse::<DocumentMut>().map_err(|_| strange)?;
    if connect {
        let servers = document.entry("mcp_servers").or_insert_with(|| { let mut table = Table::new(); table.set_implicit(true); Item::Table(table) }).as_table_like_mut().ok_or(strange)?;
        let mut own = Table::new();
        own["command"] = value(program);
        own["args"] = value(Array::from_iter(["--claude"]));
        // Opening the program and exporting a frame take longer than the usual limits.
        own["startup_timeout_sec"] = value(30);
        own["tool_timeout_sec"] = value(180);
        servers.insert(NAME, Item::Table(own));
    } else if let Some(servers) = document.get_mut("mcp_servers").and_then(Item::as_table_like_mut) { servers.remove(NAME); }
    let after = document.to_string();
    if after == before { return Ok(()); }
    fs::create_dir_all(&places.codex).map_err(failed)?;
    let copy = places.codex.join("config.toml.antes-do-edit-master");
    if !before.is_empty() && !copy.exists() { fs::write(&copy, &before).map_err(failed)?; }
    let fresh = places.codex.join(format!(".edit-master-{}.tmp", uuid::Uuid::new_v4()));
    fs::write(&fresh, after).and_then(|()| fs::rename(&fresh, &file)).map_err(|error| { let _ = fs::remove_file(&fresh); failed(error) })
}

/// The program was moved to another folder: our entry follows it.
fn repair(places: &Places, program: &str) -> bool {
    let own = fs::read_to_string(places.codex.join("config.toml")).ok().and_then(|text| entry(&text));
    let Some(own) = own else { return false };
    own.get("enabled").and_then(Item::as_bool) != Some(false) && lost(own.get("command").and_then(Item::as_str)) && write(places, program, true).is_ok()
}

fn look() -> Value {
    let (places, program) = (places(), crate::claude::program());
    json!({ "claude": claude(&places, &program), "code": claude_code::look(&claude_code::places(), &program), "chatgpt": chatgpt(&places, &program) })
}

/// Operations of this file. `None` when the operation belongs to someone else.
pub fn call(operation: &str, input: &Value) -> Option<Outcome<Value>> {
    Some(match operation {
        "assistants" => Ok(look()),
        "code_connect" => claude_code::connect(&claude_code::places(), &crate::claude::program(), input["connect"] != false).map(|()| look()),
        "assistants_repair" => { let program = crate::claude::program(); Ok(json!({ "code": claude_code::repair(&claude_code::places(), &program), "chatgpt": repair(&places(), &program) })) }
        "chatgpt_connect" => write(&places(), &crate::claude::program(), input["connect"] != false).map(|()| look()),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch() -> (PathBuf, Places) {
        let root = std::env::temp_dir().join(format!("edit-master-assistentes-{}", uuid::Uuid::new_v4()));
        let places = Places { local: root.join("Local"), roaming: root.join("Roaming"), codex: root.join(".codex") };
        fs::create_dir_all(places.local.join("Packages")).unwrap();
        (root, places)
    }
    const PROGRAM: &str = r"C:\Program Files\Edit Master\edit-master.exe";

    #[test]
    fn recognises_what_is_installed_and_connected() {
        let (root, places) = scratch();
        assert_eq!(claude(&places, PROGRAM), json!({ "installed": false, "connected": false }));
        assert_eq!(chatgpt(&places, PROGRAM)["installed"], false);
        let store = places.local.join("Packages").join("Claude_pzs8sxrjxfjjc");
        fs::create_dir_all(&store).unwrap();
        fs::create_dir_all(places.local.join("Packages").join("OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0")).unwrap();
        assert_eq!(claude(&places, PROGRAM), json!({ "installed": true, "connected": false }));
        assert_eq!(chatgpt(&places, PROGRAM), json!({ "installed": true, "desktop": true, "connected": false }));
        fs::create_dir_all(store.join("LocalCache/Roaming/Claude/Claude Extensions/local.mcpb.kbytetheprogrammer.edit-master")).unwrap();
        assert_eq!(claude(&places, PROGRAM)["connected"], true);
        // An extension made by a program that is no longer in that place has to be installed again.
        let manifest = store.join("LocalCache/Roaming/Claude/Claude Extensions/local.mcpb.kbytetheprogrammer.edit-master/manifest.json");
        fs::write(&manifest, json!({ "server": { "mcp_config": { "env": { "EDIT_MASTER": r"Z:\Longe\edit-master.exe" } } } }).to_string()).unwrap();
        assert_eq!(claude(&places, PROGRAM)["connected"], false);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn keeps_everything_else_of_the_file() {
        let (root, places) = scratch();
        let mine = "# meu arquivo\nmodel = \"x\"   # fica\n\n[mcp_servers.outro]\ncommand = \"npx\"\n\n[tui]\ntheme = \"dark\"\n";
        fs::create_dir_all(&places.codex).unwrap();
        let file = places.codex.join("config.toml");
        fs::write(&file, mine).unwrap();
        write(&places, PROGRAM, true).unwrap();
        let text = fs::read_to_string(&file).unwrap();
        for line in mine.lines() { assert!(text.contains(line), "{line}"); }
        assert_eq!(entry(&text).unwrap().get("command").and_then(Item::as_str), Some(PROGRAM));
        assert_eq!(chatgpt(&places, PROGRAM)["connected"], true);
        // The program moved to another folder: it has to be connected again.
        assert_eq!(chatgpt(&places, r"D:\Edit Master\edit-master.exe")["connected"], false);
        write(&places, r"Z:\Longe\edit-master.exe", true).unwrap();
        assert!(repair(&places, PROGRAM));
        assert_eq!(chatgpt(&places, PROGRAM)["connected"], true);
        write(&places, PROGRAM, false).unwrap();
        assert!(!repair(&places, PROGRAM));
        assert_eq!(fs::read_to_string(&file).unwrap(), mine);
        assert_eq!(fs::read_to_string(places.codex.join("config.toml.antes-do-edit-master")).unwrap(), mine);
        fs::write(&file, "isto = = nao").unwrap();
        assert!(write(&places, PROGRAM, true).is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "isto = = nao");
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn makes_the_file_when_there_is_none() {
        let (root, places) = scratch();
        write(&places, PROGRAM, true).unwrap();
        assert!(fs::read_to_string(places.codex.join("config.toml")).unwrap().starts_with("[mcp_servers.edit-master]"));
        let _ = fs::remove_dir_all(root);
    }
}
