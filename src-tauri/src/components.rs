//! The parts that a person may leave out of the setup and bring later: FFmpeg, Whisper and
//! the video lessons. What is downloaded here goes to a folder of the person, so it needs no
//! administrator, and every file is checked against its known SHA-256.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use serde_json::{json, Value};

use crate::engine::{lock, set_ffmpeg};
use crate::online::{client, fetch};
use crate::system::{find_media_tool, media_tool_roots};

type Outcome<T> = Result<T, String>;

include!(concat!(env!("OUT_DIR"), "/aulas.rs"));

const FFMPEG_SITE: &str = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest";
const FFMPEG_PACKAGE: &str = "ffmpeg-n8.1-latest-win64-gpl-shared-8.1.zip";
const MODEL: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin";
const MODEL_SHA256: &str = "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21";
const LESSONS_SITE: &str = "https://raw.githubusercontent.com/Kbytetheprogrammer/Edit_Master";
const LARGEST: u64 = 600 * 1024 * 1024;

/// Folder of the program, where the setup put its parts.
static PROGRAM: LazyLock<Mutex<PathBuf>> = LazyLock::new(Default::default);
/// One installation at a time.
static BUSY: Mutex<()> = Mutex::new(());

pub fn set_program(folder: PathBuf) { *lock(&PROGRAM) = folder; }
fn program() -> PathBuf { lock(&PROGRAM).clone() }

/// Where the parts brought from inside the program are.
pub fn folder() -> PathBuf { crate::places::work("componentes") }

const fn exe(windows: &'static str, other: &'static str) -> &'static str { if cfg!(windows) { windows } else { other } }
const FFMPEG_EXE: &str = exe("ffmpeg/ffmpeg.exe", "ffmpeg/ffmpeg");
const FFPROBE_EXE: &str = exe("ffmpeg/ffprobe.exe", "ffmpeg/ffprobe");
const WHISPER_EXE: &str = exe("whisper/whisper-cli.exe", "whisper/whisper-cli");
const WHISPER_MODEL: &str = "whisper/ggml-tiny.bin";

/// The copy of the person first: it was asked for later, perhaps because the other one was damaged.
fn roots() -> Vec<PathBuf> {
    let mut roots = vec![folder()];
    roots.extend(media_tool_roots(Some(program())));
    roots
}
pub fn tool(relative: &str) -> Option<PathBuf> { find_media_tool(&roots(), relative) }
pub fn ffmpeg() -> Option<PathBuf> { tool(FFMPEG_EXE) }

/// Paths of the tools, for the interface.
pub fn tools() -> Value {
    let path = |relative: &str| tool(relative).map(|path| path.to_string_lossy().into_owned());
    json!({ "ffmpegPath": path(FFMPEG_EXE), "ffprobePath": path(FFPROBE_EXE), "whisperExecutable": path(WHISPER_EXE), "whisperModelPath": path(WHISPER_MODEL) })
}

fn lesson_folders() -> [PathBuf; 2] { [folder().join("aulas"), program().join("aulas")] }
/// The file of a lesson, whole. One cut short by a failed copy does not count.
pub fn lesson_file(name: &str) -> Option<PathBuf> {
    let (_, _, size) = LESSON_FILES.iter().find(|(file, ..)| *file == name)?;
    lesson_folders().iter().map(|folder| folder.join(name)).find(|path| fs::metadata(path).is_ok_and(|data| data.len() == *size))
}
/// Where each lesson is on this computer. `null` when it is missing.
fn lessons() -> Value {
    json!(LESSON_FILES.iter().map(|(name, ..)| ((*name).to_string(), json!(lesson_file(name).map(|path| path.to_string_lossy().into_owned())))).collect::<serde_json::Map<_, _>>())
}
fn lesson_bytes(name: &str) -> Outcome<Vec<u8>> {
    let path = lesson_file(name).ok_or("Esta aula não está neste computador.")?;
    fs::read(path).map_err(|error| format!("Não foi possível ler a aula: {error}"))
}

fn size_of(folder: &Path) -> u64 {
    fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| if entry.path().is_dir() { size_of(&entry.path()) } else { entry.metadata().map_or(0, |data| data.len()) }).sum()
}

/// The recorder uses FFmpeg and brings no file of its own: installing it is turning it on.
/// What was chosen here wins over what was chosen in the setup.
fn recorder_wanted() -> bool {
    if let Ok(choice) = fs::read_to_string(folder().join("gravador.txt")) { return choice.trim() == "1"; }
    let setup = fs::read_to_string(program().join("componentes.ini")).unwrap_or_default();
    !setup.lines().any(|line| line.trim().eq_ignore_ascii_case("gravador=0"))
}
fn want_recorder(yes: bool) -> Outcome<Value> {
    fs::create_dir_all(folder()).and_then(|()| fs::write(folder().join("gravador.txt"), if yes { "1" } else { "0" })).map_err(|error| format!("Não foi possível guardar a escolha: {error}"))?;
    Ok(status())
}

/// What is here, where it came from and how much there is to download.
fn status() -> Value {
    let describe = |id: &str, installed: bool, download: u64| {
        let own = folder().join(id);
        json!({ "id": id, "installed": installed, "own": own.is_dir(), "bytes": size_of(&own), "download": download })
    };
    let lessons_size: u64 = LESSON_FILES.iter().map(|(_, _, size)| size).sum();
    json!([
        describe("ffmpeg", tool(FFMPEG_EXE).is_some() && tool(FFPROBE_EXE).is_some(), 93_000_000),
        describe("whisper", tool(WHISPER_EXE).is_some() && tool(WHISPER_MODEL).is_some(), 77_700_000),
        describe("gravador", recorder_wanted(), 0),
        describe("aulas", LESSON_FILES.iter().all(|(name, ..)| lesson_file(name).is_some()), lessons_size),
    ])
}

/// Everything is prepared beside the final folder and takes its place only when complete.
fn replace(ready: &Path, target: &Path) -> Outcome<()> {
    if target.exists() { fs::remove_dir_all(target).map_err(|error| format!("Não foi possível trocar os arquivos antigos. Feche outros programas e tente de novo: {error}"))?; }
    fs::rename(ready, target).map_err(|error| format!("Não foi possível guardar os arquivos: {error}"))
}

fn install_ffmpeg(ready: &Path, job: Option<&str>) -> Outcome<()> {
    if cfg!(not(windows)) { return Err("O FFmpeg só é instalado pelo programa no Windows.".into()); }
    let sums = ready.join("lista.txt");
    fetch(&format!("{FFMPEG_SITE}/checksums.sha256"), &sums, None, None, LARGEST, (0.0, 0.01))?;
    let list = fs::read_to_string(&sums).map_err(|error| error.to_string())?;
    let expected = expected_sum(&list, FFMPEG_PACKAGE).ok_or("A lista de verificação do FFmpeg veio incompleta.")?;
    let package = ready.join("pacote.zip");
    fetch(&format!("{FFMPEG_SITE}/{FFMPEG_PACKAGE}"), &package, Some(&expected), job, LARGEST, (0.01, 0.94))?;
    unpack_ffmpeg(&package, ready)?;
    let _ = fs::remove_file(package);
    let _ = fs::remove_file(sums);
    Ok(())
}

/// The line of a file in a `sha256sum` list.
fn expected_sum(list: &str, name: &str) -> Option<String> {
    list.lines().filter_map(|line| line.split_once(char::is_whitespace)).find(|(_, file)| file.trim().trim_start_matches('*') == name)
        .map(|(sum, _)| sum.to_ascii_lowercase()).filter(|sum| sum.len() == 64)
}

/// Programs, libraries and the licence, without folders. ffplay is a player the editor does not use.
fn unpack_ffmpeg(package: &Path, target: &Path) -> Outcome<()> {
    let broken = |error: String| format!("O pacote do FFmpeg veio com defeito: {error}");
    let mut archive = zip::ZipArchive::new(fs::File::open(package).map_err(|error| broken(error.to_string()))?).map_err(|error| broken(error.to_string()))?;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|error| broken(error.to_string()))?;
        let path = entry.name().replace('\\', "/");
        let Some(name) = path.rsplit('/').next().filter(|name| !name.is_empty() && !name.contains(':')) else { continue };
        let wanted = (path.contains("/bin/") && name != "ffplay.exe" && (name.ends_with(".exe") || name.ends_with(".dll"))) || name == "LICENSE.txt";
        if !wanted || entry.is_dir() { continue; }
        let mut file = fs::File::create(target.join(name)).map_err(|error| format!("Não foi possível gravar o FFmpeg: {error}"))?;
        std::io::copy(&mut entry, &mut file).map_err(|error| broken(error.to_string()))?;
    }
    if target.join("ffmpeg.exe").is_file() && target.join("ffprobe.exe").is_file() { Ok(()) } else { Err(broken("faltam programas dentro dele".into())) }
}

fn install_whisper(ready: &Path, job: Option<&str>) -> Outcome<()> {
    // The program itself is small and always comes with the editor; only the model is downloaded.
    let program = program().join("componentes").join(Path::new(WHISPER_EXE).file_name().unwrap_or_default());
    let source = if program.is_file() { program } else { tool(WHISPER_EXE).ok_or("Falta uma parte do Whisper nesta instalação. Instale a versão atual do Edit Master.")? };
    fs::copy(&source, ready.join(source.file_name().unwrap_or_default())).map_err(|error| format!("Não foi possível copiar o Whisper: {error}"))?;
    let model = ready.join("ggml-tiny.bin");
    match tool(WHISPER_MODEL).filter(|path| crate::online::sum_of(path).is_ok_and(|sum| sum == MODEL_SHA256)) {
        Some(known) => fs::copy(known, model).map(|_| ()).map_err(|error| format!("Não foi possível copiar o Whisper: {error}")),
        None => fetch(MODEL, &model, Some(MODEL_SHA256), job, LARGEST, (0.0, 1.0)),
    }
}

fn install_lessons(ready: &Path, job: Option<&str>) -> Outcome<()> {
    let total: u64 = LESSON_FILES.iter().map(|(_, _, size)| size).sum();
    let mut done = 0;
    for (name, sum, size) in LESSON_FILES {
        let share = (done as f64 / total as f64, *size as f64 / total as f64);
        done += size;
        let target = ready.join(name);
        // What is already whole here does not need to come again.
        if let Some(known) = lesson_file(name).filter(|path| crate::online::sum_of(path).is_ok_and(|found| found == *sum)) {
            if fs::copy(known, &target).is_ok() { continue; }
        }
        let places = [env!("EDIT_MASTER_COMMIT"), "main"].into_iter().filter(|place| !place.is_empty()).collect::<Vec<_>>();
        let mut outcome = Err(String::new());
        for place in places {
            outcome = fetch(&format!("{LESSONS_SITE}/{place}/src-tauri/aulas/{name}"), &target, Some(sum), job, LARGEST, share);
            if outcome.is_ok() || outcome.as_ref().is_err_and(|error| error == "CANCELADO") { break; }
        }
        outcome?;
    }
    Ok(())
}

fn install(id: &str, job: Option<&str>) -> Outcome<Value> {
    if id == "gravador" { return want_recorder(true); }
    let _one = BUSY.try_lock().map_err(|_| "Outra instalação está em andamento. Espere ela terminar.")?;
    client(Duration::from_secs(5))?;
    let ready = folder().join(format!(".{id}"));
    let _ = fs::remove_dir_all(&ready);
    fs::create_dir_all(&ready).map_err(|error| format!("Não foi possível criar a pasta: {error}"))?;
    let outcome = match id { "ffmpeg" => install_ffmpeg(&ready, job), "whisper" => install_whisper(&ready, job), "aulas" => install_lessons(&ready, job), _ => Err("Componente desconhecido.".into()) }
        .and_then(|()| replace(&ready, &folder().join(id)));
    let _ = fs::remove_dir_all(&ready);
    outcome?;
    if id == "ffmpeg" { set_ffmpeg(ffmpeg()); }
    Ok(status())
}

fn remove(id: &str) -> Outcome<Value> {
    if id == "gravador" { return want_recorder(false); }
    if !["ffmpeg", "whisper", "aulas"].contains(&id) { return Err("Componente desconhecido.".into()); }
    let own = folder().join(id);
    if own.is_dir() { fs::remove_dir_all(&own).map_err(|error| format!("Não foi possível remover. Feche o que estiver usando e tente de novo: {error}"))?; }
    if id == "ffmpeg" { set_ffmpeg(ffmpeg()); }
    Ok(status())
}

/// Version, number of the build and date, to tell two builds of the same version apart.
fn about() -> Value { json!({ "version": env!("CARGO_PKG_VERSION"), "build": env!("EDIT_MASTER_BUILD"), "date": env!("EDIT_MASTER_DATE") }) }

/// Operations of this file. `None` when the operation belongs to someone else.
pub fn call(operation: &str, input: &Value) -> Option<Outcome<crate::engine::Reply>> {
    use crate::engine::Reply;
    let field = |name: &str| input[name].as_str().unwrap_or_default().to_string();
    Some(match operation {
        "about" => Ok(about()),
        "tools" => Ok(tools()),
        "components" => Ok(status()),
        "component_install" => install(&field("name"), input["job"].as_str()),
        "component_remove" => remove(&field("name")),
        "lessons" => Ok(lessons()),
        "lesson_bytes" => return Some(lesson_bytes(&field("name")).map(Reply::Bytes)),
        _ => return None,
    }.map(Reply::Json))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn finds_the_sum_of_a_package() {
        let sum = "585B3C48E7FBEBA641F2EA21DCDE9D1FC78D26FD5C2483A9F21EDF0A8D55B6A7";
        let list = format!("{}  outro.zip\n{sum} *{FFMPEG_PACKAGE}\n", "0".repeat(64));
        assert_eq!(expected_sum(&list, FFMPEG_PACKAGE), Some(sum.to_ascii_lowercase()));
        assert_eq!(expected_sum("abc  x.zip", "x.zip"), None);
    }

    #[test]
    fn unpacks_only_what_the_editor_uses() {
        let folder = std::env::temp_dir().join(format!("edit-master-pacote-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&folder).unwrap();
        let package = folder.join("p.zip");
        let mut zip = zip::ZipWriter::new(fs::File::create(&package).unwrap());
        for name in ["f/bin/ffmpeg.exe", "f/bin/ffprobe.exe", "f/bin/ffplay.exe", "f/bin/avcodec.dll", "f/LICENSE.txt", "f/doc/a.html", "../../fora.exe"] {
            zip.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(name.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
        let target = folder.join("pronto");
        fs::create_dir_all(&target).unwrap();
        unpack_ffmpeg(&package, &target).unwrap();
        let mut names = fs::read_dir(&target).unwrap().flatten().map(|entry| entry.file_name().to_string_lossy().into_owned()).collect::<Vec<_>>();
        names.sort();
        assert_eq!(names, ["LICENSE.txt", "avcodec.dll", "ffmpeg.exe", "ffprobe.exe"]);
        fs::write(&package, b"nada").unwrap();
        assert!(unpack_ffmpeg(&package, &target).is_err());
        let _ = fs::remove_dir_all(folder);
    }

    #[test]
    fn knows_the_lessons_by_heart() {
        for language in ["mp4", "en.mp4", "es.mp4"] { assert_eq!(LESSON_FILES.iter().filter(|(name, ..)| name.split_once('.').is_some_and(|(_, end)| end == language)).count(), 12, "{language}"); }
        assert!(LESSON_FILES.iter().all(|(_, sum, size)| sum.len() == 64 && *size > 1000));
    }

    /// Asks the real sites. Run with `cargo test -- --ignored brings`.
    #[test]
    #[ignore = "usa a internet"]
    fn brings_ffmpeg_from_the_official_site() {
        let folder = std::env::temp_dir().join(format!("edit-master-ffmpeg-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&folder).unwrap();
        if cfg!(windows) {
            install_ffmpeg(&folder, None).unwrap();
            assert!(std::process::Command::new(folder.join("ffmpeg.exe")).arg("-version").output().unwrap().status.success());
        }
        let _ = fs::remove_dir_all(folder);
    }
}
