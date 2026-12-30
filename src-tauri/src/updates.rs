//! New versions, from the public releases of the project on GitHub.
//!
//! A release carries the setup and `atualizacao.json`, made and signed by the build
//! (`tools/atualizacao/assinar.mjs`). Nothing is installed unless that signature was made with the
//! key of the project. A build without the key still tells that there is a new version and opens its page.

use std::fs::{self, File};
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine as _;
use ring::signature::{UnparsedPublicKey, ED25519};
use semver::Version;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::engine::{data_folder, Reply};
use crate::online::{ask_json, fetch};

type Outcome<T> = Result<T, String>;

const PROJECT: &str = "https://github.com/Kbytetheprogrammer/Edit_Master/";
/// The newest published release. Drafts and pre-releases are left out by GitHub.
const LATEST: &str = "https://api.github.com/repos/Kbytetheprogrammer/Edit_Master/releases/latest";
const LARGEST: u64 = 1024 * 1024 * 1024;
const PAPER: &str = "atualizacao.json";
const REFUSED: &str = "A assinatura desta atualização não confere. O arquivo foi descartado.";
/// Public half of the key, put here by the build. It is not a secret.
const PUBLIC_KEY: &str = env!("EDIT_MASTER_UPDATE_KEY");

/// What the build signed about a setup.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
struct Paper { version: String, build: u64, sha256: String, size: u64, name: String, signature: String }

fn genuine(paper: &Paper, key: &str) -> Outcome<()> {
    let open = |text: &str| base64::engine::general_purpose::STANDARD.decode(text.trim()).map_err(|_| REFUSED.to_string());
    if key.is_empty() || paper.sha256.len() != 64 { return Err(REFUSED.into()); }
    let told = format!("edit-master-update\n{}\n{}\n{}\n{}", paper.version, paper.build, paper.sha256, paper.size);
    UnparsedPublicKey::new(&ED25519, open(key)?).verify(told.as_bytes(), &open(&paper.signature)?).map_err(|_| REFUSED.into())
}

/// A higher version, or a later build of the same one. A developer's build has no number and is left alone.
fn newer(version: &str, build: u64, current: &str, current_build: u64) -> bool {
    let read = |text: &str| Version::parse(text.trim().trim_start_matches(['v', 'V'])).ok();
    match (read(version), read(current)) {
        (Some(found), Some(here)) => found > here || (found == here && current_build > 0 && build > current_build),
        _ => false,
    }
}

fn address<'a>(release: &'a Value, name: &str) -> Option<&'a str> {
    release["assets"].as_array()?.iter().find(|asset| asset["name"] == name)?["browser_download_url"].as_str().filter(|place| place.starts_with(PROJECT))
}

struct Here<'a> { version: &'a str, build: u64, key: &'a str }
fn here() -> Here<'static> { Here { version: env!("CARGO_PKG_VERSION"), build: env!("EDIT_MASTER_BUILD").parse().unwrap_or(0), key: PUBLIC_KEY } }

/// The newest release, compared with this program. The paper only comes back when it is genuine.
fn look(ask: impl Fn(&str) -> Outcome<Value>, here: &Here) -> Outcome<(Value, Option<(Paper, String)>)> {
    let release = match ask(LATEST) {
        Err(error) if error.contains("404") => return Ok((json!({ "available": false }), None)),
        answer => answer?,
    };
    let paper = address(&release, PAPER).and_then(|place| ask(place).ok()).and_then(|paper| serde_json::from_value::<Paper>(paper).ok()).filter(|paper| genuine(paper, here.key).is_ok());
    let setup = paper.and_then(|paper| address(&release, &paper.name).map(String::from).map(|place| (paper, place)));
    let (version, build) = match &setup { Some((paper, _)) => (paper.version.clone(), paper.build), None => (release["tag_name"].as_str().unwrap_or_default().trim_start_matches(['v', 'V']).to_string(), 0) };
    let told = json!({
        "available": newer(&version, build, here.version, here.build),
        "version": version, "build": build,
        "notes": release["body"].as_str().unwrap_or_default().chars().take(6000).collect::<String>(),
        "page": release["html_url"].as_str().filter(|page| page.starts_with(PROJECT)).unwrap_or(PROJECT),
        "size": setup.as_ref().map_or(0, |(paper, _)| paper.size),
        "installs": setup.is_some(),
    });
    Ok((told, setup))
}

/// Compare a file with its paper. The file stays open, and on Windows nobody can change it meanwhile.
fn matching(file: &Path, paper: &Paper, key: &str) -> Outcome<File> {
    genuine(paper, key)?;
    let mut options = File::options();
    options.read(true);
    #[cfg(target_os = "windows")]
    { use std::os::windows::fs::OpenOptionsExt; options.share_mode(1); } // FILE_SHARE_READ
    let mut open = options.open(file).map_err(|_| "Baixe a atualização de novo.")?;
    let (mut sum, mut buffer, mut size) = (Sha256::new(), vec![0_u8; 1 << 20], 0_u64);
    loop {
        let count = open.read(&mut buffer).map_err(|error| format!("Não foi possível ler a atualização: {error}"))?;
        if count == 0 { break; }
        size += count as u64; sum.update(&buffer[..count]);
    }
    if size != paper.size || !format!("{:x}", sum.finalize()).eq_ignore_ascii_case(&paper.sha256) { return Err(REFUSED.into()); }
    let _ = open.rewind();
    Ok(open)
}

fn folder() -> PathBuf { data_folder().join("atualizacao") }
/// Our own name: the one in the paper comes from outside.
const SETUP: &str = "Edit-Master-Setup.exe";

fn bring(folder: &Path, ask: impl Fn(&str) -> Outcome<Value>, get: impl Fn(&str, &Path, &str) -> Outcome<()>, here: &Here) -> Outcome<Value> {
    let (told, setup) = look(ask, here)?;
    if told["available"] != json!(true) { return Err("O Edit Master já está na versão mais nova.".into()); }
    let Some((paper, place)) = setup else { return Err("Esta versão precisa ser baixada na página do GitHub.".into()) };
    let file = folder.join(SETUP);
    let _ = fs::remove_dir_all(folder);
    fs::create_dir_all(folder).map_err(|error| format!("Não foi possível criar a pasta: {error}"))?;
    let done = get(&place, &file, &paper.sha256).and_then(|()| matching(&file, &paper, here.key).map(drop))
        .and_then(|()| fs::write(folder.join(PAPER), serde_json::to_vec(&paper).unwrap_or_default()).map_err(|error| format!("Não foi possível guardar o arquivo: {error}")));
    if let Err(error) = done { let _ = fs::remove_dir_all(folder); return Err(error); }
    Ok(told)
}

fn waiting_in(folder: &Path, here: &Here) -> Option<Paper> {
    let paper: Paper = serde_json::from_slice(&fs::read(folder.join(PAPER)).ok()?).ok()?;
    let good = genuine(&paper, here.key).is_ok() && newer(&paper.version, paper.build, here.version, here.build) && fs::metadata(folder.join(SETUP)).is_ok_and(|file| file.len() == paper.size);
    if !good { let _ = fs::remove_dir_all(folder); return None; }
    Some(paper)
}

/// The downloaded setup, checked again right before it runs. Keep the file open until it started.
pub fn ready() -> Outcome<(PathBuf, File)> {
    let paper = waiting_in(&folder(), &here()).ok_or("Baixe a atualização de novo.")?;
    let file = folder().join(SETUP);
    matching(&file, &paper, PUBLIC_KEY).map(|open| (file, open))
}

/// Operations of this file. `None` when the operation belongs to someone else.
pub fn call(operation: &str, input: &Value) -> Option<Outcome<Reply>> {
    let ask = |place: &str| ask_json(place, Duration::from_secs(20));
    Some(match operation {
        // Brings nothing: only the number of the newest version. What was downloaded before is remembered.
        "update_check" => look(ask, &here()).map(|(mut told, _)| {
            told["ready"] = json!(waiting_in(&folder(), &here()).is_some_and(|paper| told["version"] == paper.version && told["build"] == paper.build));
            told
        }),
        // Only what is on the disk, without asking anyone: the opening cannot wait for the internet to know it.
        "update_waiting" => Ok(serde_json::to_value(waiting_in(&folder(), &here())).unwrap_or(Value::Null)),
        "update_download" => bring(&folder(), ask, |place, file, sum| fetch(place, file, Some(sum), input["job"].as_str(), LARGEST, (0.0, 1.0)), &here()),
        _ => return None,
    }.map(Reply::Json))
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};

    const SETUP_BYTES: &[u8] = b"instalador de teste";
    fn base64(bytes: &[u8]) -> String { base64::engine::general_purpose::STANDARD.encode(bytes) }
    fn signed(version: &str, build: u64, contents: &[u8], seed: u8) -> (Paper, String) {
        let pair = Ed25519KeyPair::from_seed_unchecked(&[seed; 32]).unwrap();
        let mut paper = Paper { version: version.into(), build, sha256: format!("{:x}", Sha256::digest(contents)), size: contents.len() as u64, name: "Edit-Master-Setup.exe".into(), signature: String::new() };
        paper.signature = base64(pair.sign(format!("edit-master-update\n{version}\n{build}\n{}\n{}", paper.sha256, paper.size).as_bytes()).as_ref());
        (paper, base64(pair.public_key().as_ref()))
    }
    fn release(paper: &Paper, site: &str) -> impl Fn(&str) -> Outcome<Value> {
        let asset = |name: &str| json!({ "name": name, "browser_download_url": format!("{site}releases/download/v9/{name}") });
        let release = json!({ "tag_name": format!("v{}", paper.version), "html_url": format!("{PROJECT}releases/tag/v9"), "body": "Novo", "assets": [asset(PAPER), asset(&paper.name)] });
        let paper = serde_json::to_value(paper).unwrap();
        move |place| Ok(if place == LATEST { release.clone() } else { paper.clone() })
    }
    fn scratch() -> PathBuf { std::env::temp_dir().join(format!("edit-master-atualizacao-{}", uuid::Uuid::new_v4())) }

    #[test]
    fn a_later_build_of_the_same_version_is_new() {
        assert!(newer("1.0.1", 0, "1.0.0", 90) && newer("v1.0.0", 91, "1.0.0", 90) && newer("1.0.0", 0, "0.9.7", 210));
        assert!(!newer("1.0.0", 90, "1.0.0", 90) && !newer("0.9.7", 999, "1.0.0", 90) && !newer("Beta", 99, "1.0.0", 90));
        assert!(!newer("1.0.0", 91, "1.0.0", 0), "a developer's build is not replaced");
    }

    #[test]
    fn downloads_checks_and_keeps_a_genuine_setup() {
        let (paper, key) = signed("1.1.0", 300, SETUP_BYTES, 7);
        let here = Here { version: "1.0.0", build: 200, key: &key };
        let (told, _) = look(release(&paper, PROJECT), &here).unwrap();
        assert_eq!((&told["available"], &told["installs"], &told["size"]), (&json!(true), &json!(true), &json!(SETUP_BYTES.len())));
        let folder = scratch();
        bring(&folder, release(&paper, PROJECT), |_, file, _| { fs::write(file, SETUP_BYTES).unwrap(); Ok(()) }, &here).unwrap();
        assert_eq!(waiting_in(&folder, &here).unwrap().build, 300);
        // Once installed it is no longer an update, and the folder is emptied.
        assert!(waiting_in(&folder, &Here { version: "1.1.0", build: 300, key: &key }).is_none() && !folder.exists());
    }

    #[test]
    fn refuses_a_changed_setup_another_key_and_another_site() {
        let (paper, key) = signed("1.1.0", 300, SETUP_BYTES, 7);
        let here = Here { version: "1.0.0", build: 200, key: &key };
        let folder = scratch();
        let changed = bring(&folder, release(&paper, PROJECT), |_, file, _| { fs::write(file, b"instalador de testE").unwrap(); Ok(()) }, &here);
        assert_eq!(changed.unwrap_err(), REFUSED);
        assert!(!folder.exists(), "the refused file does not stay");
        let mut lying = paper.clone(); lying.build = 301;
        assert!(genuine(&lying, &key).is_err() && genuine(&paper, &signed("1.1.0", 300, SETUP_BYTES, 8).1).is_err() && genuine(&paper, "").is_err());
        for (paper, site) in [(&lying, PROJECT), (&paper, "https://exemplo.org/")] {
            let (told, setup) = look(release(paper, site), &here).unwrap();
            assert!(setup.is_none() && told["installs"] == json!(false) && told["available"] == json!(true), "it is told, never installed");
        }
        let (old, key) = signed("0.9.9", 999, SETUP_BYTES, 7);
        assert!(bring(&folder, release(&old, PROJECT), |_, _, _| panic!("an older version must not be downloaded"), &Here { version: "1.0.0", build: 200, key: &key }).is_err());
        assert_eq!(look(|_| Err("O site respondeu com o erro 404.".into()), &here).unwrap().0["available"], json!(false));
    }

    /// Made by `tools/atualizacao/assinar.mjs` with a throw-away key: both sides speak the same way.
    #[test]
    fn reads_what_the_build_signs() {
        let paper: Paper = serde_json::from_str(include_str!("../testes/atualizacao.json")).unwrap();
        genuine(&paper, include_str!("../testes/chave-de-teste.txt")).unwrap();
    }

    /// Asks the real GitHub. Run with `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn asks_github() { let (told, _) = look(|place| ask_json(place, Duration::from_secs(20)), &here()).unwrap(); println!("{told}"); }
}
