//! Where the big files live. The person may keep the videos and the working files (proxies,
//! treated copies, downloaded components and models) on another drive. The choice is in
//! `pastas.json`, beside the settings; the settings themselves never leave the profile.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::engine::{derived_folder, lock, report, set_derived, set_ffmpeg};

type Outcome<T> = Result<T, String>;

/// Folders of the working files. Only these are ever moved or erased.
const PARTS: [&str; 3] = ["processados", "componentes", "modelos"];
/// Name of the folder made inside the place that the person chose for the working files.
const WORK_NAME: &str = "Edit Master Trabalho";
const VIDEOS_NAME: &str = "Edit Master Videos";
const CHOICE: &str = "pastas.json";
/// What must be left free after a move, so that Windows and the program keep breathing.
const MARGIN: u64 = 300_000_000;

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(default)]
struct Choice {
    /// Empty: the usual place.
    videos: String,
    work: String,
    /// Old copies that Windows did not let us erase; tried again at the next start.
    leftovers: Vec<PathBuf>,
}
#[derive(Default, Clone)]
struct State {
    data: PathBuf,
    usual_videos: PathBuf,
    usual_derived: PathBuf,
    choice: Choice,
    /// The chosen place is on a drive that is not here now.
    videos_away: bool,
    work_away: bool,
}
static STATE: LazyLock<Mutex<State>> = LazyLock::new(Default::default);
static BUSY: Mutex<()> = Mutex::new(());
type Allow = Box<dyn Fn(&Path) + Send + Sync>;
static ALLOW: OnceLock<Allow> = OnceLock::new();

/// The program lets the interface read each folder that comes into use.
pub fn set_allow(allow: Allow) { let _ = ALLOW.set(allow); }
fn allow(folder: &Path) { if let Some(allow) = ALLOW.get() { allow(folder); } }

impl State {
    fn work_root(&self) -> Option<PathBuf> { (!self.choice.work.is_empty() && !self.work_away).then(|| PathBuf::from(&self.choice.work)) }
    fn part(&self, name: &str) -> PathBuf {
        match self.work_root() {
            Some(root) => root.join(name),
            None if name == PARTS[0] => self.usual_derived.clone(),
            None => self.data.join(name),
        }
    }
    fn videos(&self) -> PathBuf { if self.choice.videos.is_empty() || self.videos_away { self.usual_videos.clone() } else { PathBuf::from(&self.choice.videos) } }
    fn save(&self) -> Outcome<()> {
        let text = serde_json::to_vec_pretty(&self.choice).unwrap_or_default();
        let file = self.data.join(CHOICE); let beside = file.with_extension("novo");
        fs::write(&beside, text).and_then(|()| fs::rename(&beside, &file)).map_err(|error| format!("Não foi possível guardar a escolha: {error}"))
    }
}

/// Called once, after `engine::configure`. `data` keeps the settings.
pub fn start(data: PathBuf, usual_videos: PathBuf) {
    let mut choice: Choice = fs::read(data.join(CHOICE)).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
    let before = choice.leftovers.len();
    choice.leftovers.retain(|folder| ours(folder) && folder.exists() && fs::remove_dir_all(folder).is_err());
    let away = |path: &str| !path.is_empty() && !Path::new(path).is_dir();
    let state = State { videos_away: away(&choice.videos), work_away: away(&choice.work), usual_derived: derived_folder(), data, usual_videos, choice };
    if state.choice.leftovers.len() != before { let _ = state.save(); }
    *lock(&STATE) = state;
    apply();
}
/// Only a folder with one of our names is erased, whatever the file says.
fn ours(folder: &Path) -> bool { folder.is_absolute() && folder.file_name().is_some_and(|name| PARTS.iter().any(|part| name == *part)) }

fn apply() {
    let state = lock(&STATE).clone();
    let derived = state.part(PARTS[0]);
    let _ = fs::create_dir_all(&derived);
    set_derived(derived.clone());
    set_ffmpeg(crate::components::ffmpeg());
    allow(&derived); allow(&state.part("componentes").join("aulas"));
    crate::recorder::set_folder(state.videos());
}

/// Where one of the working folders is now.
pub fn work(name: &str) -> PathBuf {
    let state = lock(&STATE).clone();
    if state.data.as_os_str().is_empty() { crate::engine::data_folder().join(name) } else { state.part(name) }
}
/// Every folder that may hold a recording cut short.
pub fn video_folders() -> Vec<PathBuf> { let state = lock(&STATE).clone(); let mut list = vec![state.videos(), state.usual_videos]; list.dedup(); list.retain(|folder| !folder.as_os_str().is_empty()); list }

// ---------------------------------------------------------------------------
// Drives

/// Free and total space of the drive of a folder; the folder may not exist yet.
pub fn space(folder: &Path) -> Option<(u64, u64)> {
    let real = folder.ancestors().find(|path| path.is_dir())?;
    #[cfg(target_os = "windows")]
    {
        use windows::core::HSTRING;
        let (mut free, mut total) = (0_u64, 0_u64);
        unsafe { windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(&HSTRING::from(real.as_os_str()), Some(&raw mut free), Some(&raw mut total), None) }.ok()?;
        Some((free, total))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let answer = crate::system::quiet_command("df").args(["-k", "--output=avail,size"]).arg(real).output().ok()?;
        let text = String::from_utf8_lossy(&answer.stdout).into_owned();
        let mut numbers = text.lines().nth(1)?.split_whitespace().map(|word| word.parse::<u64>().unwrap_or(0) * 1024);
        Some((numbers.next()?, numbers.next()?))
    }
}
/// The drives where a person keeps files: fixed ones and external ones, no DVD and no network.
fn drives() -> Vec<Value> {
    #[cfg(target_os = "windows")]
    let roots: Vec<(PathBuf, bool)> = {
        use windows::core::HSTRING;
        use windows::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};
        let present = unsafe { GetLogicalDrives() };
        (0..26_u8).filter(|bit| present >> bit & 1 == 1).filter_map(|bit| {
            let root = format!("{}:\\", char::from(b'A' + bit));
            let kind = unsafe { GetDriveTypeW(&HSTRING::from(root.as_str())) };
            (kind == 3 || kind == 2).then(|| (PathBuf::from(root), kind == 2))
        }).collect()
    };
    #[cfg(not(target_os = "windows"))]
    let roots: Vec<(PathBuf, bool)> = vec![(PathBuf::from("/"), false)];
    roots.into_iter().filter_map(|(root, removable)| space(&root).filter(|(_, total)| *total > 0).map(|(free, total)| json!({ "root": root.to_string_lossy(), "free": free, "total": total, "removable": removable }))).collect()
}

// ---------------------------------------------------------------------------
// Choosing

fn size_of(folder: &Path) -> u64 { files(folder).iter().map(|(_, size)| size).sum() }
/// Every file inside, relative to the folder. Links are left alone.
fn files(folder: &Path) -> Vec<(PathBuf, u64)> {
    let mut found = Vec::new(); let mut open = vec![folder.to_path_buf()];
    while let Some(next) = open.pop() {
        for entry in fs::read_dir(&next).into_iter().flatten().flatten() {
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() { open.push(entry.path()); }
            else if kind.is_file() { if let Ok(inside) = entry.path().strip_prefix(folder) { found.push((inside.to_path_buf(), entry.metadata().map_or(0, |data| data.len()))); } }
        }
    }
    found
}

/// The one that moves the installed program, beside it since 1.0.2.
pub const ASSISTANT: &str = "EditMasterUninstaller.exe";
/// Folder of the installed program. None outside an installation: there is nothing to move.
pub fn program() -> Option<PathBuf> {
    let folder = std::env::current_exe().ok()?.parent().map(|folder| crate::system::plain_path(folder.to_path_buf()))?;
    folder.join(ASSISTANT).is_file().then_some(folder)
}
/// Where the program would go: always a folder with its name, never a path that breaks the command line.
pub fn program_target(chosen: &str) -> Outcome<PathBuf> {
    let target = inside(chosen, "Edit Master", true)?;
    if chosen.contains(['"', '%', '\n']) || chosen.starts_with("\\\\") { return Err("Escolha uma pasta deste computador.".into()); }
    if program().is_some_and(|now| target.starts_with(&now) || now.starts_with(&target)) { return Err("O Edit Master já está nesta pasta.".into()); }
    Ok(target)
}

fn situation() -> Value {
    let state = lock(&STATE).clone();
    let place = |folder: PathBuf, chosen: &str, away: bool| { let here = space(&folder); json!({ "folder": folder.to_string_lossy(), "chosen": !chosen.is_empty(), "away": away.then_some(chosen), "free": here.map(|space| space.0), "total": here.map(|space| space.1) }) };
    let root = state.work_root().or_else(|| state.usual_derived.parent().map(Path::to_path_buf)).unwrap_or_default();
    let mut work = place(root, &state.choice.work, state.work_away);
    work["bytes"] = json!(PARTS.iter().map(|part| size_of(&state.part(part))).sum::<u64>());
    let program = program().map(|folder| { let bytes = size_of(&folder); let mut now = place(folder, "", false); now["bytes"] = json!(bytes); now });
    json!({ "program": program, "videos": place(state.videos(), &state.choice.videos, state.videos_away), "work": work, "drives": drives() })
}

/// The folder has to exist and accept files before anything points to it.
fn try_writing(folder: &Path) -> Outcome<()> {
    let probe = folder.join(format!("edit-master-{}.teste", uuid::Uuid::new_v4()));
    fs::create_dir_all(folder).and_then(|()| fs::write(&probe, b"teste")).map_err(|error| format!("O Windows não deixou gravar nesta pasta. Escolha outra: {error}"))?;
    let _ = fs::remove_file(probe);
    Ok(())
}
/// A whole drive becomes a folder of ours inside it: nothing is scattered at the root.
fn inside(path: &str, name: &str, always: bool) -> Outcome<PathBuf> {
    let path = PathBuf::from(path);
    if !path.is_absolute() { return Err("Escolha uma pasta deste computador.".into()); }
    Ok(if path.file_name().is_some_and(|own| own == name) || !(always || path.parent().is_none()) { path } else { path.join(name) })
}

fn choose_videos(path: &str) -> Outcome<Value> {
    let _alone = BUSY.try_lock().map_err(|_| "Os arquivos já estão sendo mudados de lugar.")?;
    let folder = if path.is_empty() { None } else { let folder = inside(path, VIDEOS_NAME, false)?; try_writing(&folder)?; Some(folder) };
    { let mut state = lock(&STATE); let mut next = state.clone(); next.choice.videos = folder.map_or_else(String::new, |folder| folder.to_string_lossy().into_owned()); next.videos_away = false; next.save()?; *state = next; }
    apply();
    Ok(situation())
}

/// Copy, check, start using the new place and only then erase the old one.
fn move_work(path: &str, job: Option<&str>) -> Outcome<Value> {
    let _alone = BUSY.try_lock().map_err(|_| "Os arquivos já estão sendo mudados de lugar.")?;
    let before = lock(&STATE).clone();
    let mut next = before.clone();
    next.choice.work = if path.is_empty() { String::new() } else { inside(path, WORK_NAME, true)?.to_string_lossy().into_owned() };
    next.work_away = false;
    let pairs: Vec<(PathBuf, PathBuf)> = PARTS.iter().map(|part| (before.part(part), next.part(part))).collect();
    if pairs.iter().all(|(from, to)| from == to) { return Ok(situation()); }
    if pairs.iter().any(|(from, to)| to.starts_with(from) || from.starts_with(to)) { return Err("A pasta nova não pode ficar dentro da atual.".into()); }
    let root = next.work_root().unwrap_or_else(|| next.data.clone());
    let fresh = !root.exists();
    try_writing(&root)?;
    let lists: Vec<_> = pairs.iter().map(|(from, _)| files(from)).collect();
    let total: u64 = lists.iter().flatten().map(|(_, size)| size).sum();
    if space(&root).is_some_and(|(free, _)| free < total + MARGIN) {
        if fresh { let _ = fs::remove_dir(&root); }
        return Err("Não há espaço livre suficiente neste disco.".into());
    }
    let mut made = Vec::new();
    if let Err(error) = copy_all(&pairs, &lists, total, job, &mut made) {
        for file in made { let _ = fs::remove_file(file); }
        if fresh { for (_, to) in &pairs { let _ = fs::remove_dir_all(to); } let _ = fs::remove_dir(&root); }
        return Err(error);
    }
    next.choice.leftovers.retain(|old| !pairs.iter().any(|(_, to)| to == old));
    next.save()?;
    *lock(&STATE) = next;
    apply();
    let mut left: Vec<PathBuf> = pairs.iter().map(|(from, _)| from.clone()).filter(|from| from.exists() && ours(from) && fs::remove_dir_all(from).is_err()).collect();
    if let Some(old) = before.work_root() { let _ = fs::remove_dir(old); }
    if !left.is_empty() { let mut state = lock(&STATE); state.choice.leftovers.append(&mut left); let _ = state.save(); }
    Ok(situation())
}
fn copy_all(pairs: &[(PathBuf, PathBuf)], lists: &[Vec<(PathBuf, u64)>], total: u64, job: Option<&str>, made: &mut Vec<PathBuf>) -> Outcome<()> {
    use std::io::{Read, Write};
    let (mut done, mut buffer) = (0_u64, vec![0_u8; 1 << 20]);
    for ((from, to), list) in pairs.iter().zip(lists) {
        fs::create_dir_all(to).map_err(|error| format!("Não foi possível criar a pasta: {error}"))?;
        for (inside, size) in list {
            let (source, target) = (from.join(inside), to.join(inside));
            let broken = |error: std::io::Error| format!("Não foi possível copiar '{}': {error}", inside.display());
            if let Some(folder) = target.parent() { fs::create_dir_all(folder).map_err(broken)?; }
            let mut reader = fs::File::open(&source).map_err(broken)?;
            let mut writer = fs::File::create(&target).map_err(broken)?;
            made.push(target.clone());
            let mut copied = 0;
            loop {
                let count = reader.read(&mut buffer).map_err(broken)?;
                if count == 0 { break; }
                writer.write_all(&buffer[..count]).map_err(broken)?;
                copied += count as u64; done += count as u64;
                report(job, done as f64 / total.max(1) as f64)?;
            }
            writer.sync_all().map_err(broken)?;
            if copied != *size || fs::metadata(&target).map_or(0, |data| data.len()) != *size { return Err("Um arquivo mudou durante a cópia. Tente de novo.".into()); }
        }
    }
    Ok(())
}

/// A file made by the program before the working folder moved: where it is now.
fn find(path: &str) -> Value {
    let old = Path::new(path);
    if old.is_file() { return json!(path); }
    let made_here = old.parent().and_then(Path::file_name).is_some_and(|name| name == PARTS[0]);
    // A path of Windows is not taken apart by the other systems, and there is none of them here.
    json!(old.file_name().filter(|_| made_here).map(|name| work(PARTS[0]).join(name)).filter(|now| now.is_file()).map(|now| now.to_string_lossy().into_owned()))
}

/// Show one of the two folders in the Explorer.
fn open(which: &str) -> Outcome<Value> {
    let state = lock(&STATE).clone();
    let folder = if which == "work" { state.part(PARTS[0]) } else { state.videos() };
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta: {error}"))?;
    #[cfg(target_os = "windows")]
    crate::system::shell_open(&folder.to_string_lossy())?;
    Ok(Value::Null)
}

/// Show a finished video in the Explorer, already selected.
fn show(path: &Path) -> Outcome<Value> {
    if !path.is_absolute() || !path.is_file() { return Err("O arquivo não está mais nessa pasta.".into()); }
    #[cfg(target_os = "windows")]
    crate::system::show_file(path)?;
    Ok(Value::Null)
}

pub fn call(operation: &str, input: &Value) -> Option<Outcome<Value>> {
    let path = input["path"].as_str().unwrap_or_default();
    Some(match operation {
        "places" => Ok(situation()),
        "place_videos" => choose_videos(path),
        "place_work" => move_work(path, input["job"].as_str()),
        "place_show" => show(Path::new(path)),
        "place_open" => open(input["which"].as_str().unwrap_or_default()),
        "place_find" => Ok(find(path)),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_file_that_exists_is_shown() {
        assert!(show(Path::new("video.mp4")).is_err());
        assert!(show(&std::env::temp_dir().join("edit-master-nao-existe.mp4")).is_err());
        // The Explorer opens for real, so this part runs only on GitHub.
        if std::env::var_os("GITHUB_ACTIONS").is_some() {
            let file = std::env::temp_dir().join("Edit Master vídeo pronto.mp4");
            fs::write(&file, b"x").unwrap();
            assert!(show(&file).is_ok());
        }
    }

    #[test]
    fn a_drive_becomes_a_folder_of_ours() {
        let root = if cfg!(windows) { "D:\\" } else { "/" };
        assert_eq!(inside(root, VIDEOS_NAME, false).unwrap(), Path::new(root).join(VIDEOS_NAME));
        let chosen = Path::new(root).join("Meus vídeos");
        assert_eq!(inside(&chosen.to_string_lossy(), VIDEOS_NAME, false).unwrap(), chosen);
        assert_eq!(inside(&chosen.to_string_lossy(), WORK_NAME, true).unwrap(), chosen.join(WORK_NAME));
        assert_eq!(inside(&chosen.join(WORK_NAME).to_string_lossy(), WORK_NAME, true).unwrap(), chosen.join(WORK_NAME));
        assert!(inside("vídeos", VIDEOS_NAME, false).is_err());
        assert_eq!(program_target(root).unwrap(), Path::new(root).join("Edit Master"));
        assert!(program_target(&chosen.join("a\"b").to_string_lossy()).is_err());
        assert!(!ours(Path::new(root)) && !ours(&chosen) && ours(&chosen.join("modelos")));
    }

    #[test]
    fn every_file_is_copied_whole_and_a_cancelled_copy_says_so() {
        let folder = std::env::temp_dir().join(format!("edit-master-lugares-{}", uuid::Uuid::new_v4()));
        let (from, to) = (folder.join("José's antigo"), folder.join("novo"));
        fs::create_dir_all(from.join("ffmpeg")).unwrap();
        fs::write(from.join("um.mp4"), vec![7; 2_500_000]).unwrap(); fs::write(from.join("ffmpeg/dois.txt"), "oi").unwrap();
        let pairs = [(from.clone(), to.clone())]; let lists = [files(&from)]; let total = size_of(&from);
        assert_eq!(total, 2_500_002);
        let mut made = Vec::new();
        copy_all(&pairs, &lists, total, None, &mut made).unwrap();
        assert_eq!(made.len(), 2);
        assert_eq!(fs::read(to.join("um.mp4")).unwrap(), fs::read(from.join("um.mp4")).unwrap());
        assert_eq!(fs::read_to_string(to.join("ffmpeg/dois.txt")).unwrap(), "oi");
        let _ = crate::engine::call("job_cancel", json!({ "job": "lugares" }), &[]);
        assert_eq!(copy_all(&pairs, &lists, total, Some("lugares"), &mut Vec::new()).unwrap_err(), "CANCELADO");
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn the_space_of_a_folder_that_does_not_exist_yet_is_known() {
        let (free, total) = space(&std::env::temp_dir().join("não existe").join("nem esta")).unwrap();
        assert!(free <= total && total > 0);
        assert!(!drives().is_empty());
    }
}
