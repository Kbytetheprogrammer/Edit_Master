mod assistants;
pub mod claude;
mod claude_code;
pub mod components;
pub mod developer;
pub mod engine;
pub mod graphics;
mod hotkeys;
mod online;
pub mod places;
pub mod recorder;
mod system;
mod updates;

use std::fs::{self, File};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::Instant;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use std::process::Command;

use reqwest::blocking::{multipart, Client};
use reqwest::redirect::Policy;
use base64::Engine;
use url::Url;
use uuid::Uuid;
use serde_json::{json, Value};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::Manager;

use system::{quiet_command, real_path};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct MediaDescriptor {
    path: String,
    name: String,
    media_type: String,
    size_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CopiedMediaDescriptor {
    source_path: String,
    path: String,
    name: String,
    media_type: String,
    size_bytes: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectMediaInput {
    id: String,
    name: String,
    #[serde(rename = "type")]
    media_type: String,
    size: u64,
    #[serde(default)]
    duration: f64,
    source_path: String,
    #[serde(default)] source_provider: Option<String>,
    #[serde(default)] source_page_url: Option<String>,
    #[serde(default)] source_author: Option<String>,
    #[serde(default)] source_license: Option<String>,
    #[serde(default)] source_license_url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectSaveInput {
    name: String,
    media: Vec<ProjectMediaInput>,
    /// Montage in the format of the interface: tracks, clips, texts, markers…
    #[serde(default)]
    timeline: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedMediaLocation {
    id: String,
    path: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedProjectMedia {
    id: String,
    name: String,
    #[serde(rename = "type")]
    media_type: String,
    size: u64,
    duration: f64,
    relative_path: String,
    #[serde(default)] source_provider: Option<String>,
    #[serde(default)] source_page_url: Option<String>,
    #[serde(default)] source_author: Option<String>,
    #[serde(default)] source_license: Option<String>,
    #[serde(default)] source_license_url: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedProject {
    app: String,
    version: String,
    name: String,
    media: Vec<SavedProjectMedia>,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    timeline: Value,
    // Only in projects saved before 0.9.7. The interface converts them.
    #[serde(default, skip_serializing_if = "Value::is_null")]
    clips: Value,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    subtitles: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadedProjectMedia {
    id: String,
    name: String,
    #[serde(rename = "type")]
    media_type: String,
    size: u64,
    duration: f64,
    missing: bool,
    source_path: String,
    #[serde(default)] source_provider: Option<String>,
    #[serde(default)] source_page_url: Option<String>,
    #[serde(default)] source_author: Option<String>,
    #[serde(default)] source_license: Option<String>,
    #[serde(default)] source_license_url: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadedProject {
    name: String,
    media: Vec<LoadedProjectMedia>,
    timeline: Value,
    clips: Value,
    subtitles: Value,
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path)
        .map_err(|error| format!("Não foi possível abrir o arquivo: {error}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0_u8; 64 * 1024];

    loop {
        let bytes_read = file
            .read(&mut buffer)
            .map_err(|error| format!("Falha ao ler o instalador: {error}"))?;
        if bytes_read == 0 {
            break;
        }
        hasher.update(&buffer[..bytes_read]);
    }

    let digest = hasher.finalize();
    Ok(digest.iter().map(|byte| format!("{byte:02x}")).collect())
}

fn is_valid_sha256(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn is_supported_video(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            matches!(
                extension.to_ascii_lowercase().as_str(),
                "mp4" | "m4v" | "mkv" | "mov" | "avi" | "webm" | "wmv"
                    | "mpeg" | "mpg" | "3gp" | "flv" | "ts" | "mts" | "m2ts"
            )
        })
        .unwrap_or(false)
}

fn supported_media_type(path: &Path) -> Option<&'static str> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();
    if is_supported_video(path) {
        return Some("video");
    }
    if matches!(extension.as_str(), "mp3" | "wav" | "ogg" | "opus" | "m4a" | "aac" | "flac" | "wma" | "aiff" | "aif") {
        return Some("audio");
    }
    if matches!(extension.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "tif" | "tiff") {
        return Some("image");
    }
    None
}

#[tauri::command(async)]
fn register_media_paths(
    app: tauri::AppHandle,
    paths: Vec<String>,
) -> Result<Vec<MediaDescriptor>, String> {
    let scope = app.asset_protocol_scope();
    let mut media = Vec::new();
    for raw_path in paths {
        let path = real_path(raw_path)
            .map_err(|error| format!("Não foi possível acessar um dos arquivos selecionados: {error}"))?;
        if !path.is_file() {
            continue;
        }
        let Some(media_type) = supported_media_type(&path) else {
            continue;
        };
        scope.allow_file(&path)
            .map_err(|error| format!("Não foi possível liberar a prévia deste arquivo: {error}"))?;
        let metadata = fs::metadata(&path)
            .map_err(|error| format!("Não foi possível ler os detalhes de um arquivo: {error}"))?;
        let name = path.file_name().and_then(|value| value.to_str()).unwrap_or("Mídia sem nome").to_string();
        media.push(MediaDescriptor {
            path: path.to_string_lossy().into_owned(),
            name,
            media_type: media_type.to_string(),
            size_bytes: metadata.len(),
        });
    }
    Ok(media)
}

fn unique_media_destination(folder: &Path, file_name: &str) -> PathBuf {
    let original = Path::new(file_name);
    let stem = original.file_stem().and_then(|value| value.to_str()).unwrap_or("media");
    let extension = original.extension().and_then(|value| value.to_str());
    let first = folder.join(file_name);
    if !first.exists() {
        return first;
    }
    for index in 2..=10_000 {
        let candidate_name = match extension {
            Some(extension) => format!("{stem} ({index}).{extension}"),
            None => format!("{stem} ({index})"),
        };
        let candidate = folder.join(candidate_name);
        if !candidate.exists() {
            return candidate;
        }
    }
    folder.join(format!("{}_{}.{}", stem, Uuid::new_v4(), extension.unwrap_or("bin")))
}

#[tauri::command(async)]
fn copy_media_to_folder(
    app: tauri::AppHandle,
    paths: Vec<String>,
    folder_path: String,
) -> Result<Vec<CopiedMediaDescriptor>, String> {
    let requested_folder = PathBuf::from(folder_path);
    fs::create_dir_all(&requested_folder)
        .map_err(|error| format!("Não foi possível criar a pasta de mídia escolhida: {error}"))?;
    let folder = real_path(&requested_folder)
        .map_err(|error| format!("Não foi possível acessar a pasta de mídia escolhida: {error}"))?;
    if !folder.is_dir() {
        return Err("Escolha uma pasta válida para armazenar as mídias.".into());
    }

    let scope = app.asset_protocol_scope();
    let mut copied = Vec::new();
    for raw_path in paths {
        let source = real_path(&raw_path)
            .map_err(|error| format!("Não foi possível acessar um dos arquivos selecionados: {error}"))?;
        if !source.is_file() {
            continue;
        }
        let Some(media_type) = supported_media_type(&source) else {
            continue;
        };
        let file_name = source.file_name().and_then(|value| value.to_str())
            .ok_or("Não foi possível identificar o nome de um arquivo de mídia.")?;
        let destination = if source.parent() == Some(folder.as_path()) {
            source.clone()
        } else {
            let target = unique_media_destination(&folder, file_name);
            fs::copy(&source, &target)
                .map_err(|error| format!("Não foi possível copiar '{}': {error}", file_name))?;
            target
        };
        scope.allow_file(&destination)
            .map_err(|error| format!("Não foi possível liberar a prévia de '{}': {error}", file_name))?;
        let metadata = fs::metadata(&destination)
            .map_err(|error| format!("Não foi possível ler os detalhes de '{}': {error}", file_name))?;
        let name = destination.file_name().and_then(|value| value.to_str())
            .unwrap_or(file_name).to_string();
        copied.push(CopiedMediaDescriptor {
            // Returned exactly as received: the interface matches it with its own list.
            source_path: raw_path,
            path: destination.to_string_lossy().into_owned(),
            name,
            media_type: media_type.to_string(),
            size_bytes: metadata.len(),
        });
    }
    Ok(copied)
}

fn safe_asset_folder_name(stem: &str) -> String {
    let cleaned = stem.chars()
        .map(|character| if character.is_ascii_alphanumeric() || character == '-' || character == '_' { character } else { '_' })
        .collect::<String>();
    format!("{}_assets", if cleaned.is_empty() { "projeto" } else { &cleaned })
}

/// Write next to the destination and swap, so a crash or a full disk never leaves
/// a truncated file where a good one used to be.
fn write_atomically(destination: &Path, contents: &[u8]) -> std::io::Result<()> {
    let folder = destination.parent().unwrap_or(Path::new("."));
    let partial = folder.join(format!(".edit-master-{}.tmp", Uuid::new_v4()));
    let result = fs::write(&partial, contents).and_then(|()| fs::rename(&partial, destination));
    if result.is_err() { let _ = fs::remove_file(&partial); }
    result
}

/// Copy the media beside the project and write the `.emproj`. Returns the final paths.
fn save_project_files(destination: &Path, project: ProjectSaveInput) -> Result<Vec<SavedMediaLocation>, String> {
    let parent = destination.parent().filter(|path| !path.as_os_str().is_empty())
        .ok_or("Escolha uma pasta válida para salvar o projeto.")?;
    fs::create_dir_all(parent).map_err(|error| format!("Não foi possível criar a pasta do projeto: {error}"))?;
    let parent = real_path(parent).map_err(|error| format!("Não foi possível acessar a pasta do projeto: {error}"))?;
    let destination = parent.join(destination.file_name().ok_or("Escolha um nome para o projeto.")?);
    let stem = destination.file_stem().and_then(|value| value.to_str()).unwrap_or("projeto");
    let assets_name = safe_asset_folder_name(stem);
    let assets_dir = parent.join(&assets_name);
    fs::create_dir_all(&assets_dir).map_err(|error| format!("Não foi possível criar a pasta de mídia do projeto: {error}"))?;

    let mut saved_media = Vec::with_capacity(project.media.len());
    let mut locations = Vec::with_capacity(project.media.len());
    for media in &project.media {
        let source = real_path(&media.source_path)
            .map_err(|error| format!("A mídia '{}' não está mais acessível: {error}", media.name))?;
        if !source.is_file() {
            return Err(format!("A mídia '{}' não é um arquivo válido.", media.name));
        }
        if supported_media_type(&source).is_none() {
            return Err(format!("O formato da mídia '{}' não é compatível.", media.name));
        }
        // A file that already belongs to this project stays where it is. Copying it
        // again under another number duplicated gigabytes on every save.
        let asset_path = if source.parent() == Some(assets_dir.as_path()) {
            source
        } else {
            let extension = source.extension().and_then(|value| value.to_str()).unwrap_or("bin");
            let safe_id = media.id.chars().map(|character| if character.is_ascii_alphanumeric() || character == '-' { character } else { '_' }).collect::<String>();
            let target = assets_dir.join(format!("media_{safe_id}.{extension}"));
            let partial = assets_dir.join(format!(".media_{safe_id}.partial"));
            fs::copy(&source, &partial)
                .and_then(|_| fs::rename(&partial, &target))
                .map_err(|error| {
                    let _ = fs::remove_file(&partial);
                    format!("Não foi possível copiar '{}': {error}", media.name)
                })?;
            target
        };
        let asset_name = asset_path.file_name().unwrap_or_default().to_string_lossy();
        saved_media.push(SavedProjectMedia {
            id: media.id.clone(),
            name: media.name.clone(),
            media_type: media.media_type.clone(),
            size: media.size,
            duration: media.duration,
            relative_path: format!("{assets_name}/{asset_name}"),
            source_provider: media.source_provider.clone(),
            source_page_url: media.source_page_url.clone(),
            source_author: media.source_author.clone(),
            source_license: media.source_license.clone(),
            source_license_url: media.source_license_url.clone(),
        });
        locations.push(SavedMediaLocation { id: media.id.clone(), path: asset_path.to_string_lossy().into_owned() });
    }

    let saved = SavedProject {
        app: "Edit Master".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        name: project.name,
        media: saved_media,
        timeline: project.timeline,
        clips: Value::Null,
        subtitles: Value::Null,
    };
    let json = serde_json::to_vec_pretty(&saved)
        .map_err(|error| format!("Não foi possível montar o arquivo do projeto: {error}"))?;
    write_atomically(&destination, &json)
        .map_err(|error| format!("Não foi possível gravar o arquivo .emproj: {error}"))?;
    Ok(locations)
}

#[tauri::command(async)]
fn save_project_bundle(app: tauri::AppHandle, file_path: String, project: ProjectSaveInput) -> Result<serde_json::Value, String> {
    let destination = PathBuf::from(&file_path);
    let locations = save_project_files(&destination, project)?;
    // The interface switches to the copied files, so the preview must be allowed to read them.
    let scope = app.asset_protocol_scope();
    for location in &locations {
        scope.allow_file(&location.path)
            .map_err(|error| format!("O projeto foi salvo, mas a prévia não pôde ser atualizada: {error}"))?;
    }
    Ok(serde_json::json!({
        "mediaCount": locations.len(),
        "projectPath": destination.to_string_lossy(),
        "mediaPaths": locations,
    }))
}

fn load_project_files(file_path: &Path) -> Result<LoadedProject, String> {
    let project_file = real_path(file_path)
        .map_err(|error| format!("Não foi possível abrir o arquivo do projeto: {error}"))?;
    if !project_file.extension().is_some_and(|value| value.eq_ignore_ascii_case("emproj")) {
        return Err("Selecione um arquivo .emproj do Edit Master.".into());
    }
    let parent = project_file.parent().ok_or("Não foi possível localizar a pasta do projeto.")?.to_path_buf();
    let bytes = fs::read(&project_file).map_err(|error| format!("Não foi possível ler o projeto: {error}"))?;
    let saved: SavedProject = serde_json::from_slice(&bytes)
        .map_err(|error| format!("O arquivo do projeto está inválido: {error}"))?;
    if !saved.app.eq_ignore_ascii_case("Edit Master") {
        return Err("Este arquivo não foi criado pelo Edit Master.".into());
    }

    let mut loaded_media = Vec::with_capacity(saved.media.len());
    for media in saved.media {
        let relative = PathBuf::from(&media.relative_path);
        if relative.components().any(|component| !matches!(component, std::path::Component::Normal(_) | std::path::Component::CurDir)) {
            return Err(format!("O caminho salvo para '{}' não é seguro.", media.name));
        }
        let expected = parent.join(relative);
        // One lost file must not lock the user out of the whole project: it opens
        // marked as missing and can be located from the library.
        let found = real_path(&expected).ok().filter(|path| path.is_file());
        if found.as_ref().is_some_and(|path| !path.starts_with(&parent)) {
            return Err(format!("A mídia '{}' aponta para um local inválido.", media.name));
        }
        loaded_media.push(LoadedProjectMedia {
            id: media.id,
            name: media.name,
            media_type: media.media_type,
            size: media.size,
            duration: media.duration,
            missing: found.is_none(),
            source_path: found.unwrap_or(expected).to_string_lossy().into_owned(),
            source_provider: media.source_provider,
            source_page_url: media.source_page_url,
            source_author: media.source_author,
            source_license: media.source_license,
            source_license_url: media.source_license_url,
        });
    }
    Ok(LoadedProject { name: saved.name, media: loaded_media, timeline: saved.timeline, clips: saved.clips, subtitles: saved.subtitles })
}

#[tauri::command(async)]
fn load_project_bundle(app: tauri::AppHandle, file_path: String) -> Result<LoadedProject, String> {
    let project = load_project_files(Path::new(&file_path))?;
    let scope = app.asset_protocol_scope();
    for media in project.media.iter().filter(|media| !media.missing) {
        scope.allow_file(&media.source_path)
            .map_err(|error| format!("Não foi possível preparar a prévia de '{}': {error}", media.name))?;
    }
    Ok(project)
}

/// Subtitles made on Windows are often saved as ANSI (Windows-1252) or UTF-16.
fn decode_subtitle_text(bytes: &[u8]) -> String {
    let utf16 = |bytes: &[u8], read: fn([u8; 2]) -> u16| {
        let units = bytes.chunks_exact(2).map(|pair| read([pair[0], pair[1]])).collect::<Vec<_>>();
        String::from_utf16_lossy(&units)
    };
    match bytes {
        [0xFF, 0xFE, rest @ ..] => return utf16(rest, u16::from_le_bytes),
        [0xFE, 0xFF, rest @ ..] => return utf16(rest, u16::from_be_bytes),
        _ => {}
    }
    if let Ok(text) = std::str::from_utf8(bytes) { return text.to_string(); }
    const HIGH: [char; 32] = [
        '€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8d}', 'Ž', '\u{8f}',
        '\u{90}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9d}', 'ž', 'Ÿ',
    ];
    bytes.iter().map(|&byte| match byte { 0x80..=0x9F => HIGH[usize::from(byte - 0x80)], _ => char::from(byte) }).collect()
}

#[tauri::command(async)]
fn read_srt_file(file_path: String) -> Result<String, String> {
    let path = PathBuf::from(file_path).canonicalize()
        .map_err(|error| format!("Não foi possível acessar o arquivo de legendas: {error}"))?;
    if path.extension().and_then(|value| value.to_str()).map(|value| !value.eq_ignore_ascii_case("srt")).unwrap_or(true) {
        return Err("Selecione um arquivo de legendas .srt.".into());
    }
    let metadata = fs::metadata(&path).map_err(|error| format!("Não foi possível ler os detalhes do SRT: {error}"))?;
    if !metadata.is_file() || metadata.len() > 8 * 1024 * 1024 {
        return Err("O arquivo SRT precisa ser um arquivo de até 8 MB.".into());
    }
    let bytes = fs::read(&path).map_err(|error| format!("Não foi possível ler o SRT: {error}"))?;
    Ok(decode_subtitle_text(&bytes))
}

#[tauri::command(async)]
fn launch_uninstaller(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let current_exe = std::env::current_exe()
            .map_err(|error| format!("Não foi possível localizar o Edit Master: {error}"))?;
        let folder = current_exe.parent().ok_or("Não foi possível localizar a pasta do aplicativo.")?;
        // The branded assistant comes first; the NSIS engine is the fallback for older setups.
        let uninstaller = ["EditMasterUninstaller.exe", "uninstall.exe"].iter()
            .map(|name| folder.join(name))
            .find(|path| path.is_file())
            .ok_or("O desinstalador não foi encontrado na pasta do aplicativo. Rode o setup novamente para restaurá-lo.")?;
        system::shell_execute(&uninstaller, "")?;
        close_shortly(app);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("A desinstalação pelo aplicativo está disponível apenas no Windows.".into())
    }
}

/// The assistant of the uninstaller also takes the program to another drive: it runs elevated,
/// from a copy, so the program has to be closed.
#[tauri::command(async)]
fn launch_move(app: tauri::AppHandle, folder: String) -> Result<(), String> {
    let target = places::program_target(&folder)?;
    #[cfg(target_os = "windows")]
    {
        let assistant = places::program().ok_or("O programa que faz a mudança não está na pasta do aplicativo. Rode o setup novamente para restaurá-lo.")?.join(places::ASSISTANT);
        system::shell_execute(&assistant, &format!("\"/MOVER={}\"", target.display()))?;
        close_shortly(app);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    { let _ = (app, target); Err("Só muda de disco no Windows.".into()) }
}

/// Pages that the interface may open in the browser of the person.
#[tauri::command(async)]
fn open_page(address: String) -> Result<(), String> {
    const ALLOWED: [&str; 3] = ["https://github.com/Kbytetheprogrammer/Edit_Master/", "https://www.google.com/search?", "https://duckduckgo.com/?"];
    let url = reqwest::Url::parse(&address).map_err(|_| "Endereço inválido.".to_string())?;
    if !ALLOWED.iter().any(|start| url.as_str().starts_with(start)) { return Err("O programa não abre este endereço.".into()); }
    #[cfg(target_os = "windows")]
    { system::shell_open(url.as_str()) }
    #[cfg(not(target_os = "windows"))]
    { Err("Só abre páginas no Windows.".into()) }
}

/// A lesson in the video player of Windows, for when the one inside the program refuses it.
#[tauri::command(async)]
fn open_lesson(name: String) -> Result<(), String> {
    let path = components::lesson_file(&name).ok_or("Esta aula não está neste computador.")?;
    #[cfg(target_os = "windows")]
    { system::shell_open(&path.to_string_lossy()) }
    #[cfg(not(target_os = "windows"))]
    { Err(format!("Abra {} no seu reprodutor.", path.display())) }
}

/// Leave time for the reply to reach the interface before the window closes.
#[cfg(target_os = "windows")]
fn close_shortly(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(700));
        app.exit(0);
    });
}

#[tauri::command(async)]
fn launch_local_update(
    app: tauri::AppHandle,
    installer_path: String,
    expected_sha256: Option<String>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let selected_path = PathBuf::from(installer_path);
        if selected_path.extension().and_then(|ext| ext.to_str()).map(|ext| !ext.eq_ignore_ascii_case("exe")).unwrap_or(true) {
            return Err("Selecione um instalador do Windows com extensão .exe.".into());
        }
        if !selected_path.is_file() {
            return Err("O arquivo selecionado não existe ou não pode ser acessado.".into());
        }
        let installer = selected_path.canonicalize().map_err(|e| format!("Não foi possível acessar o instalador: {e}"))?;
        let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
        if let (Ok(current), Ok(selected)) = (current_exe.canonicalize(), installer.canonicalize()) {
            if current == selected {
                return Err("O arquivo selecionado é o próprio aplicativo, não um instalador.".into());
            }
        }
        if let Some(expected_hash) = expected_sha256 {
            if !is_valid_sha256(&expected_hash) {
                return Err("O hash de verificação informado é inválido.".into());
            }
            let actual_hash = sha256_file(&installer)?;
            if !actual_hash.eq_ignore_ascii_case(&expected_hash) {
                return Err("O instalador mudou desde a verificação. Faça uma nova busca na pasta de atualizações.".into());
            }
        }
        system::shell_execute(&installer, "")?;
        close_shortly(app);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, installer_path, expected_sha256);
        Err("A instalação de atualizações locais está disponível apenas no Windows nesta versão.".into())
    }
}


/// Run the setup that was downloaded and checked. It waits for this program to close, updates
/// without asking anything and opens the program again.
#[tauri::command(async)]
fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    let (setup, _held) = updates::ready()?;
    #[cfg(target_os = "windows")]
    { system::shell_execute(&setup, "/ATUALIZAR")?; close_shortly(app); Ok(()) }
    #[cfg(not(target_os = "windows"))]
    { let _ = (app, setup); Err("O programa só se atualiza sozinho no Windows.".into()) }
}

fn validate_ai_provider(provider: &str) -> Result<(), String> {
    match provider {
        "gpt" | "gemini" | "claude" => Ok(()),
        _ => Err("Provedor de IA desconhecido.".into()),
    }
}

#[tauri::command]
fn save_ai_provider_key(provider: String, api_key: String) -> Result<(), String> {
    validate_ai_provider(&provider)?;
    let key = api_key.trim();
    if key.len() < 12 || key.len() > 16_384 {
        return Err("A chave informada parece vazia ou tem um tamanho inválido.".into());
    }
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new("EditMaster.AI", &provider)
            .map_err(|error| format!("Não foi possível abrir o Cofre de Credenciais do Windows: {error}"))?;
        entry.set_password(key)
            .map_err(|error| format!("Não foi possível salvar a chave no Cofre de Credenciais do Windows: {error}"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = key;
        Err("O armazenamento seguro de chaves está configurado para o Windows nesta versão.".into())
    }
}

#[tauri::command]
fn ai_provider_key_status(provider: String) -> Result<bool, String> {
    validate_ai_provider(&provider)?;
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new("EditMaster.AI", &provider)
            .map_err(|error| format!("Não foi possível consultar o Cofre de Credenciais do Windows: {error}"))?;
        match entry.get_password() {
            Ok(value) => Ok(!value.is_empty()),
            Err(keyring::Error::NoEntry) => Ok(false),
            Err(error) => Err(format!("Não foi possível consultar a chave salva: {error}")),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("O armazenamento seguro de chaves está configurado para o Windows nesta versão.".into())
    }
}

#[tauri::command]
fn remove_ai_provider_key(provider: String) -> Result<(), String> {
    validate_ai_provider(&provider)?;
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new("EditMaster.AI", &provider)
            .map_err(|error| format!("Não foi possível abrir o Cofre de Credenciais do Windows: {error}"))?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(format!("Não foi possível remover a chave salva: {error}")),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("O armazenamento seguro de chaves está configurado para o Windows nesta versão.".into())
    }
}

#[cfg(target_os = "windows")]
fn read_ai_provider_key(provider: &str) -> Result<String, String> {
    validate_ai_provider(provider)?;
    let entry = keyring::Entry::new("EditMaster.AI", provider)
        .map_err(|error| format!("Não foi possível abrir o Cofre de Credenciais do Windows: {error}"))?;
    entry.get_password().map_err(|error| match error {
        keyring::Error::NoEntry => format!("A chave do provedor {} ainda não foi configurada no AI Hub.", provider),
        other => format!("Não foi possível ler a chave salva: {other}"),
    })
}

fn mime_type_for_audio(path: &Path) -> &'static str {
    match path.extension().and_then(|ext| ext.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "mp3" | "mpga" | "mpeg" => "audio/mpeg",
        "m4a" | "mp4" => "audio/mp4",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "flac" => "audio/flac",
        "webm" => "audio/webm",
        "aac" => "audio/aac",
        _ => "application/octet-stream",
    }
}

fn is_whisper_native_audio(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|ext| ext.to_str()).unwrap_or("").to_ascii_lowercase().as_str(),
        "wav" | "mp3" | "ogg" | "flac"
    )
}

fn ffmpeg_extract_wav(input_path: &Path, ffmpeg_path: Option<&str>) -> Result<PathBuf, String> {
    if !input_path.is_file() {
        return Err("O arquivo de mídia não existe ou não está acessível.".into());
    }
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let wav_path = std::env::temp_dir().join(format!("edit-master-audio-{}-{stamp}.wav", std::process::id()));
    let executable = ffmpeg_path.filter(|value| !value.trim().is_empty()).unwrap_or("ffmpeg");
    let output = quiet_command(executable)
        .args(["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i"])
        .arg(input_path)
        .args(["-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le"])
        .arg(&wav_path)
        .output()
        .map_err(|error| format!("Não foi possível executar o FFmpeg. Selecione ffmpeg.exe no AI Hub ou adicione-o ao PATH do Windows: {error}"))?;
    if !output.status.success() {
        let _ = fs::remove_file(&wav_path);
        let details = String::from_utf8_lossy(&output.stderr);
        return Err(format!("O FFmpeg não conseguiu extrair o áudio: {}", details.trim()));
    }
    Ok(wav_path)
}

fn srt_timestamp(seconds: f64) -> String {
    let total_ms = (seconds.max(0.0) * 1000.0).round() as u64;
    let hours = total_ms / 3_600_000;
    let minutes = (total_ms / 60_000) % 60;
    let secs = (total_ms / 1_000) % 60;
    let millis = total_ms % 1_000;
    format!("{hours:02}:{minutes:02}:{secs:02},{millis:03}")
}

fn approximate_srt_from_text(text: &str, duration: f64) -> String {
    let cleaned = text.replace("```srt", "").replace("```", "").trim().to_string();
    if cleaned.contains("-->") {
        return cleaned;
    }
    let mut chunks: Vec<String> = Vec::new();
    for sentence in cleaned.split(|character| matches!(character, '.' | '?' | '!' | '\n')) {
        let sentence = sentence.split_whitespace().collect::<Vec<_>>();
        if sentence.is_empty() { continue; }
        for part in sentence.chunks(8) {
            chunks.push(part.join(" "));
        }
    }
    if chunks.is_empty() { return String::new(); }
    let total_words: usize = chunks.iter().map(|chunk| chunk.split_whitespace().count()).sum();
    let total_duration = if duration.is_finite() && duration > 0.2 { duration } else { (chunks.len() as f64 * 1.8).max(2.0) };
    let mut cursor = 0.0_f64;
    let mut output = String::new();
    for (index, chunk) in chunks.iter().enumerate() {
        let words = chunk.split_whitespace().count().max(1);
        let mut span = total_duration * words as f64 / total_words.max(1) as f64;
        span = span.max(0.65);
        let start = cursor.min(total_duration);
        let end = if index + 1 == chunks.len() { total_duration.max(start + 0.35) } else { (start + span).min(total_duration) };
        output.push_str(&format!("{}\n{} --> {}\n{}\n\n", index + 1, srt_timestamp(start), srt_timestamp(end), chunk));
        cursor = end;
    }
    output.trim().to_string()
}

fn value_number(value: &Value) -> Option<f64> {
    value.as_f64().or_else(|| value.as_str().and_then(|raw| raw.parse::<f64>().ok()))
}

fn srt_from_segment_json(value: &Value) -> Option<String> {
    let segments = value.get("segments").and_then(Value::as_array).or_else(|| value.as_array())?;
    let mut output = String::new();
    let mut index = 0_usize;
    for segment in segments {
        let start = segment.get("start").or_else(|| segment.get("start_time")).and_then(value_number)?;
        let end = segment.get("end").or_else(|| segment.get("end_time")).and_then(value_number)?;
        let text = segment.get("text").and_then(Value::as_str)?.trim();
        if end <= start || text.is_empty() { continue; }
        index += 1;
        output.push_str(&format!("{index}\n{} --> {}\n{text}\n\n", srt_timestamp(start), srt_timestamp(end)));
    }
    if index == 0 { None } else { Some(output.trim().to_string()) }
}

fn extract_gemini_text(value: &Value) -> Option<String> {
    if let Some(text) = value.get("output_text").and_then(Value::as_str) {
        return Some(text.to_string());
    }
    value.get("output")?.as_array()?.iter().find_map(|item| {
        item.get("text").and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| item.get("content").and_then(Value::as_array).and_then(|content| {
                content.iter().find_map(|part| part.get("text").and_then(Value::as_str).map(str::to_string))
            }))
    })
}

fn checked_response(response: reqwest::blocking::Response, provider: &str) -> Result<Value, String> {
    let status = response.status();
    let body = response.text().map_err(|error| format!("Não foi possível ler a resposta de {provider}: {error}"))?;
    if !status.is_success() {
        let details = serde_json::from_str::<Value>(&body).ok()
            .and_then(|value| value.pointer("/error/message").and_then(Value::as_str).map(str::to_string))
            .unwrap_or_else(|| body.chars().take(700).collect());
        return Err(format!("{provider} respondeu HTTP {}: {}", status.as_u16(), details));
    }
    serde_json::from_str(&body).map_err(|error| format!("Resposta inválida de {provider}: {error}"))
}

fn prepare_provider_audio(
    media_path: &Path,
    media_type: &str,
    provider: &str,
    ffmpeg_path: Option<&str>,
) -> Result<(PathBuf, bool), String> {
    if !media_path.is_file() {
        return Err("O arquivo de mídia não foi encontrado. Reimporte o vídeo/áudio pelo seletor do Edit Master.".into());
    }
    let ext = media_path.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
    let supported_gpt = matches!(ext.as_str(), "mp3" | "mp4" | "mpeg" | "mpga" | "m4a" | "wav" | "webm" | "ogg" | "flac");
    let supported_audio = matches!(ext.as_str(), "mp3" | "wav" | "ogg" | "flac" | "m4a" | "aac" | "webm");
    let needs_extract = if provider == "local" { media_type == "video" || !is_whisper_native_audio(media_path) }
        else if provider == "gemini" { media_type == "video" || !supported_audio }
        else { media_type == "video" && !supported_gpt || !supported_gpt };
    if needs_extract {
        let wav = ffmpeg_extract_wav(media_path, ffmpeg_path)?;
        Ok((wav, true))
    } else {
        Ok((media_path.to_path_buf(), false))
    }
}

#[tauri::command]
async fn transcribe_media_with_ai(
    provider: String,
    media_path: String,
    media_type: String,
    duration: f64,
    language: String,
    ffmpeg_path: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        transcribe_media_with_ai_blocking(provider, media_path, media_type, duration, language, ffmpeg_path)
    })
    .await
    .map_err(|error| format!("A tarefa de transcrição foi interrompida: {error}"))?
}

fn transcribe_media_with_ai_blocking(
    provider: String,
    media_path: String,
    media_type: String,
    duration: f64,
    language: String,
    ffmpeg_path: Option<String>,
) -> Result<String, String> {
    if !matches!(provider.as_str(), "gpt" | "gemini") {
        return Err("Escolha GPT ou Gemini para gerar uma transcrição em nuvem. Claude revisa textos existentes e Whisper funciona localmente.".into());
    }
    #[cfg(target_os = "windows")]
    let api_key = read_ai_provider_key(&provider)?;
    #[cfg(not(target_os = "windows"))]
    return Err("As integrações protegidas do AI Hub estão disponíveis no instalador Windows nesta versão.".into());

    #[cfg(target_os = "windows")]
    {
        let source = PathBuf::from(&media_path);
        let (audio_path, temporary) = prepare_provider_audio(&source, &media_type, &provider, ffmpeg_path.as_deref())?;
        let result = (|| {
            let metadata = fs::metadata(&audio_path).map_err(|error| format!("Não foi possível ler o arquivo de áudio: {error}"))?;
            let limit = if provider == "gpt" { 25 * 1024 * 1024 } else { 100 * 1024 * 1024 };
            if metadata.len() > limit {
                return Err(format!("O arquivo preparado excede o limite desta integração ({} MB). Use um arquivo menor ou reduza o áudio.", limit / 1024 / 1024));
            }
            let bytes = fs::read(&audio_path).map_err(|error| format!("Não foi possível abrir o áudio: {error}"))?;
            let client = Client::builder().timeout(std::time::Duration::from_secs(240)).build()
                .map_err(|error| format!("Não foi possível iniciar o cliente de rede: {error}"))?;
            if provider == "gpt" {
                let file_name = audio_path.file_name().and_then(|value| value.to_str()).unwrap_or("audio.wav").to_string();
                let mime = mime_type_for_audio(&audio_path);
                let part = multipart::Part::bytes(bytes).file_name(file_name).mime_str(mime)
                    .map_err(|error| format!("Tipo de áudio inválido: {error}"))?;
                let mut form = multipart::Form::new().text("model", "gpt-transcribe").text("response_format", "json").part("file", part);
                let language_code = language.split('-').next().unwrap_or("pt").trim();
                if !language_code.is_empty() && !language_code.eq_ignore_ascii_case("auto") {
                    form = form.text("languages[]", language_code.to_string());
                }
                let response = client.post("https://api.openai.com/v1/audio/transcriptions")
                    .bearer_auth(&api_key).multipart(form).send()
                    .map_err(|error| format!("Falha ao conectar à OpenAI: {error}"))?;
                let value = checked_response(response, "OpenAI")?;
                let transcript = value.get("text").and_then(Value::as_str).unwrap_or("");
                if transcript.trim().is_empty() { return Err("A OpenAI não retornou texto de transcrição.".into()); }
                Ok(approximate_srt_from_text(transcript, duration))
            } else {
                // The Gemini Interactions API expects an uploaded File URI for recorded audio.
                // Use the resumable Files API flow rather than embedding base64 in the interaction.
                let file_name = audio_path.file_name().and_then(|value| value.to_str()).unwrap_or("edit-master-audio.wav").to_string();
                let mime = mime_type_for_audio(&audio_path);
                let upload_start = client.post("https://generativelanguage.googleapis.com/upload/v1beta/files")
                    .header("x-goog-api-key", &api_key)
                    .header("X-Goog-Upload-Protocol", "resumable")
                    .header("X-Goog-Upload-Command", "start")
                    .header("X-Goog-Upload-Header-Content-Length", bytes.len().to_string())
                    .header("X-Goog-Upload-Header-Content-Type", mime)
                    .header("Content-Type", "application/json")
                    .body(json!({"file":{"display_name":file_name}}).to_string())
                    .send()
                    .map_err(|error| format!("Falha ao iniciar o envio de áudio ao Gemini: {error}"))?;
                let upload_url = upload_start.headers().get("x-goog-upload-url")
                    .and_then(|header| header.to_str().ok()).map(str::to_string)
                    .ok_or_else(|| "O Gemini não retornou o endereço da sessão de envio de áudio.".to_string())?;
                if !upload_start.status().is_success() {
                    let _ = checked_response(upload_start, "Gemini Files API")?;
                    return Err("O Gemini recusou iniciar o envio do arquivo.".into());
                }
                let upload_response = client.post(upload_url)
                    .header("X-Goog-Upload-Offset", "0")
                    .header("X-Goog-Upload-Command", "upload, finalize")
                    .header("Content-Type", mime)
                    .body(bytes)
                    .send()
                    .map_err(|error| format!("Falha ao enviar o áudio ao Gemini: {error}"))?;
                let uploaded = checked_response(upload_response, "Gemini Files API")?;
                let file_uri = uploaded.pointer("/file/uri").or_else(|| uploaded.get("uri"))
                    .and_then(Value::as_str).ok_or_else(|| "O Gemini não retornou um URI de arquivo válido.".to_string())?.to_string();
                let file_resource = uploaded.pointer("/file/name").or_else(|| uploaded.get("name"))
                    .and_then(Value::as_str).map(str::to_string);
                let prompt = format!("Transcreva o áudio fielmente no idioma {}. Retorne apenas JSON válido no formato {{\"segments\":[{{\"start\":0.0,\"end\":1.2,\"text\":\"fala\"}}]}}. Os tempos devem ser segundos desde o início. Não invente falas nem palavras.", language);
                let payload = json!({
                    "model": "gemini-3.5-transcribe",
                    "input": [
                        { "type": "text", "text": prompt },
                        { "type": "audio", "uri": file_uri, "mime_type": mime }
                    ],
                    "generation_config": {
                        "transcription_config": {
                            "mode": { "type": "verbatim", "timestamp_granularities": ["word"] }
                        }
                    }
                });
                let interaction_response = client.post("https://generativelanguage.googleapis.com/v1beta/interactions")
                    .header("x-goog-api-key", &api_key).json(&payload).send()
                    .map_err(|error| format!("Falha ao conectar ao Gemini: {error}"));
                // Delete the temporary cloud file after the interaction attempt to minimize retention.
                if let Some(resource_name) = file_resource {
                    let delete_url = format!("https://generativelanguage.googleapis.com/v1beta/{resource_name}");
                    let _ = client.delete(delete_url).header("x-goog-api-key", &api_key).send();
                }
                let interaction_response = interaction_response?;
                let value = checked_response(interaction_response, "Gemini")?;
                let text = extract_gemini_text(&value).unwrap_or_default();
                if let Ok(parsed) = serde_json::from_str::<Value>(&text) {
                    if let Some(srt) = srt_from_segment_json(&parsed) { return Ok(srt); }
                }
                Ok(approximate_srt_from_text(&text, duration))
            }
        })();
        if temporary { let _ = fs::remove_file(&audio_path); }
        result
    }
}

#[tauri::command]
async fn refine_subtitles_with_claude(srt_text: String, operation: String, target_language: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        refine_subtitles_with_claude_blocking(srt_text, operation, target_language)
    })
    .await
    .map_err(|error| format!("A tarefa de revisão foi interrompida: {error}"))?
}

fn refine_subtitles_with_claude_blocking(srt_text: String, operation: String, target_language: String) -> Result<String, String> {
    if srt_text.trim().is_empty() || srt_text.len() > 120_000 {
        return Err("O arquivo de legendas está vazio ou excede 120 KB de texto.".into());
    }
    if !matches!(operation.as_str(), "correct" | "translate") {
        return Err("Operação de revisão inválida.".into());
    }
    #[cfg(target_os = "windows")]
    let api_key = read_ai_provider_key("claude")?;
    #[cfg(not(target_os = "windows"))]
    return Err("A integração do Claude está disponível no instalador Windows nesta versão.".into());

    #[cfg(target_os = "windows")]
    {
        let instruction = if operation == "translate" {
            format!("Traduza somente o texto das legendas para {}.", target_language)
        } else {
            "Revise ortografia, pontuação e segmentação das falas sem mudar o significado.".to_string()
        };
        let system = format!("Você é um revisor de legendas SRT. {instruction} Preserve exatamente os números, as linhas de timestamp e a ordem dos blocos. Retorne somente o SRT completo, sem Markdown, sem explicações e sem alterar tempos.");
        // Room for a complete 120 KB file; thinking would only spend that room here.
        let body = json!({
            "model": "claude-sonnet-5",
            "max_tokens": 64_000,
            "thinking": { "type": "disabled" },
            "system": system,
            "messages": [{ "role": "user", "content": srt_text }]
        });
        let client = Client::builder().timeout(std::time::Duration::from_secs(15 * 60)).build()
            .map_err(|error| format!("Não foi possível iniciar a conexão com Claude: {error}"))?;
        let response = client.post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", &api_key)
            .header("anthropic-version", "2023-06-01")
            .json(&body).send()
            .map_err(|error| format!("Falha ao conectar à Anthropic: {error}"))?;
        let value = checked_response(response, "Claude")?;
        reviewed_subtitles(&srt_text, &value)
    }
}

/// Accept a revised SRT only when it is complete: a cut answer would silently drop captions.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn reviewed_subtitles(original: &str, response: &Value) -> Result<String, String> {
    match response.get("stop_reason").and_then(Value::as_str) {
        Some("max_tokens") => return Err("As legendas são longas demais para uma única revisão. As originais foram mantidas; divida o SRT e tente de novo.".into()),
        Some("refusal") => return Err("Claude não pôde revisar este texto. As legendas originais foram mantidas.".into()),
        _ => {}
    }
    let text = response.get("content").and_then(Value::as_array)
        .map(|items| items.iter().filter_map(|item| item.get("text").and_then(Value::as_str)).collect::<String>())
        .unwrap_or_default();
    let text = text.trim().trim_start_matches("```srt").trim_matches('`').trim();
    let cues = |srt: &str| srt.matches("-->").count();
    if cues(text) == 0 || cues(text) != cues(original) {
        return Err("Claude não devolveu todas as legendas. As originais foram mantidas.".into());
    }
    Ok(text.to_string())
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct StockMediaItem {
    id: String,
    provider: String,
    media_type: String,
    name: String,
    author: String,
    page_url: String,
    preview_url: String,
    download_url: String,
    license: String,
    license_url: String,
    width: Option<u64>,
    height: Option<u64>,
    duration: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadedStockMedia {
    path: String,
    name: String,
    media_type: String,
    size_bytes: u64,
    provider: String,
    page_url: String,
    author: String,
    license: String,
    license_url: String,
}

fn validate_stock_provider(provider: &str) -> Result<(), String> {
    match provider {
        "pexels" | "pixabay" | "freesound" => Ok(()),
        _ => Err("Provedor de mídia stock desconhecido.".into()),
    }
}

#[cfg(target_os = "windows")]
fn read_stock_provider_key(provider: &str) -> Result<String, String> {
    validate_stock_provider(provider)?;
    let entry = keyring::Entry::new("EditMaster.Stock", provider)
        .map_err(|error| format!("Não foi possível acessar o Cofre de Credenciais: {error}"))?;
    entry.get_password().map_err(|error| match error {
        keyring::Error::NoEntry => format!("Configure a chave de API de {provider} no Media Hub."),
        other => format!("Não foi possível ler a credencial de {provider}: {other}"),
    })
}

#[tauri::command]
fn save_stock_provider_key(provider: String, api_key: String) -> Result<(), String> {
    validate_stock_provider(&provider)?;
    let value = api_key.trim();
    if value.len() < 8 || value.len() > 16_384 {
        return Err("A chave de API está vazia ou tem tamanho inválido.".into());
    }
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new("EditMaster.Stock", &provider)
            .map_err(|error| format!("Não foi possível acessar o Cofre de Credenciais: {error}"))?;
        entry.set_password(value).map_err(|error| format!("Não foi possível salvar a chave: {error}"))
    }
    #[cfg(not(target_os = "windows"))]
    { let _ = value; Err("O armazenamento seguro das chaves do Media Hub está disponível no Windows.".into()) }
}

#[tauri::command]
fn stock_provider_key_status(provider: String) -> Result<bool, String> {
    validate_stock_provider(&provider)?;
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new("EditMaster.Stock", &provider)
            .map_err(|error| format!("Não foi possível acessar o Cofre de Credenciais: {error}"))?;
        match entry.get_password() {
            Ok(value) => Ok(!value.is_empty()),
            Err(keyring::Error::NoEntry) => Ok(false),
            Err(error) => Err(format!("Não foi possível consultar a credencial: {error}")),
        }
    }
    #[cfg(not(target_os = "windows"))]
    { Err("O armazenamento seguro das chaves do Media Hub está disponível no Windows.".into()) }
}

#[tauri::command]
fn remove_stock_provider_key(provider: String) -> Result<(), String> {
    validate_stock_provider(&provider)?;
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new("EditMaster.Stock", &provider)
            .map_err(|error| format!("Não foi possível acessar o Cofre de Credenciais: {error}"))?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(format!("Não foi possível remover a credencial: {error}")),
        }
    }
    #[cfg(not(target_os = "windows"))]
    { Err("O armazenamento seguro das chaves do Media Hub está disponível no Windows.".into()) }
}

fn stock_item_string(value: &Value, keys: &[&str]) -> String {
    for key in keys {
        if let Some(text) = value.pointer(key).and_then(Value::as_str) {
            if !text.trim().is_empty() { return text.to_string(); }
        }
    }
    String::new()
}

fn stock_item_number(value: &Value, key: &str) -> Option<u64> {
    value.get(key).and_then(Value::as_u64)
}

fn search_stock_media_blocking(provider: String, query: String, media_type: String) -> Result<Vec<StockMediaItem>, String> {
    validate_stock_provider(&provider)?;
    let query = query.trim();
    if query.is_empty() || query.len() > 100 { return Err("Digite uma busca entre 1 e 100 caracteres.".into()); }
    match (provider.as_str(), media_type.as_str()) {
        ("pexels", "image" | "video") | ("pixabay", "image" | "video") | ("freesound", "audio") => {},
        ("freesound", _) => return Err("Freesound oferece áudio nesta integração. Escolha Áudio.".into()),
        ("pexels" | "pixabay", "audio") => return Err("Escolha Pexels ou Pixabay para imagens e vídeos; Freesound para áudio.".into()),
        _ => return Err("Tipo de mídia não suportado por este provedor.".into()),
    }
    #[cfg(not(target_os = "windows"))]
    { return Err("O Media Hub com credenciais protegidas está habilitado para Windows nesta versão.".into()); }
    #[cfg(target_os = "windows")]
    {
        let key = read_stock_provider_key(&provider)?;
        let client = Client::builder().timeout(std::time::Duration::from_secs(45)).build()
            .map_err(|error| format!("Não foi possível iniciar a conexão do Media Hub: {error}"))?;
        let value = match (provider.as_str(), media_type.as_str()) {
            ("pexels", "image") => {
                let response = client.get("https://api.pexels.com/v1/search")
                    .header("Authorization", &key).query(&[("query", query), ("per_page", "24")]).send()
                    .map_err(|error| format!("Falha ao buscar imagens no Pexels: {error}"))?;
                checked_response(response, "Pexels")?
            }
            ("pexels", "video") => {
                let response = client.get("https://api.pexels.com/v1/videos/search")
                    .header("Authorization", &key).query(&[("query", query), ("per_page", "18")]).send()
                    .map_err(|error| format!("Falha ao buscar vídeos no Pexels: {error}"))?;
                checked_response(response, "Pexels")?
            }
            ("pixabay", "image") => {
                let response = client.get("https://pixabay.com/api/")
                    .query(&[("key", key.as_str()), ("q", query), ("image_type", "photo"), ("per_page", "24"), ("safesearch", "true")]).send()
                    .map_err(|error| format!("Falha ao buscar imagens no Pixabay: {error}"))?;
                checked_response(response, "Pixabay")?
            }
            ("pixabay", "video") => {
                let response = client.get("https://pixabay.com/api/videos/")
                    .query(&[("key", key.as_str()), ("q", query), ("per_page", "18"), ("safesearch", "true")]).send()
                    .map_err(|error| format!("Falha ao buscar vídeos no Pixabay: {error}"))?;
                checked_response(response, "Pixabay")?
            }
            ("freesound", "audio") => {
                let response = client.get("https://freesound.org/apiv2/search/text/")
                    .query(&[("query", query), ("fields", "id,name,description,previews,username,license,url,duration"), ("page_size", "24"), ("token", key.as_str())]).send()
                    .map_err(|error| format!("Falha ao buscar áudios no Freesound: {error}"))?;
                checked_response(response, "Freesound")?
            }
            _ => return Err("Combinação de provedor e mídia inválida.".into()),
        };
        let mut output = Vec::new();
        match (provider.as_str(), media_type.as_str()) {
            ("pexels", "image") => if let Some(items) = value.get("photos").and_then(Value::as_array) {
                for item in items {
                    let src = item.get("src").cloned().unwrap_or(Value::Null);
                    let page = item.get("url").and_then(Value::as_str).unwrap_or("").to_string();
                    let preview = src.get("medium").and_then(Value::as_str).or_else(|| src.get("large").and_then(Value::as_str)).unwrap_or("").to_string();
                    let download = src.get("large2x").and_then(Value::as_str).or_else(|| src.get("original").and_then(Value::as_str)).or_else(|| src.get("large").and_then(Value::as_str)).unwrap_or("").to_string();
                    if download.is_empty() { continue; }
                    output.push(StockMediaItem { id: item.get("id").map(|v| v.to_string()).unwrap_or_default(), provider: provider.clone(), media_type: media_type.clone(), name: format!("Foto {}", item.get("id").map(|v| v.to_string()).unwrap_or_default()), author: item.get("photographer").and_then(Value::as_str).unwrap_or("Fotógrafo Pexels").to_string(), page_url: page, preview_url: preview, download_url: download, license: "Licença Pexels".into(), license_url: "https://www.pexels.com/license/".into(), width: stock_item_number(item, "width"), height: stock_item_number(item, "height"), duration: None });
                }
            },
            ("pexels", "video") => if let Some(items) = value.get("videos").and_then(Value::as_array) {
                for item in items {
                    let files = item.get("video_files").and_then(Value::as_array);
                    let best = files.and_then(|list| list.iter().filter(|f| f.get("file_type").and_then(Value::as_str).map(|s| s.contains("mp4")).unwrap_or(false)).max_by_key(|f| f.get("width").and_then(Value::as_u64).unwrap_or(0)));
                    let Some(file) = best else { continue; };
                    let download = file.get("link").and_then(Value::as_str).unwrap_or("").to_string();
                    if download.is_empty() { continue; }
                    let user = item.get("user").cloned().unwrap_or(Value::Null);
                    output.push(StockMediaItem { id: item.get("id").map(|v| v.to_string()).unwrap_or_default(), provider: provider.clone(), media_type: media_type.clone(), name: format!("Vídeo {}", item.get("id").map(|v| v.to_string()).unwrap_or_default()), author: user.get("name").and_then(Value::as_str).unwrap_or("Criador Pexels").to_string(), page_url: item.get("url").and_then(Value::as_str).unwrap_or("").to_string(), preview_url: item.get("image").and_then(Value::as_str).unwrap_or("").to_string(), download_url: download, license: "Licença Pexels".into(), license_url: "https://www.pexels.com/license/".into(), width: file.get("width").and_then(Value::as_u64), height: file.get("height").and_then(Value::as_u64), duration: item.get("duration").and_then(Value::as_f64) });
                }
            },
            ("pixabay", "image") => if let Some(items) = value.get("hits").and_then(Value::as_array) {
                for item in items {
                    let download = stock_item_string(item, &["/largeImageURL", "/webformatURL"]);
                    if download.is_empty() { continue; }
                    output.push(StockMediaItem { id: item.get("id").map(|v| v.to_string()).unwrap_or_default(), provider: provider.clone(), media_type: media_type.clone(), name: format!("Imagem Pixabay {}", item.get("id").map(|v| v.to_string()).unwrap_or_default()), author: item.get("user").and_then(Value::as_str).unwrap_or("Criador Pixabay").to_string(), page_url: item.get("pageURL").and_then(Value::as_str).unwrap_or("").to_string(), preview_url: stock_item_string(item, &["/previewURL", "/webformatURL"]), download_url: download, license: "Pixabay Content License".into(), license_url: "https://pixabay.com/service/license-summary/".into(), width: stock_item_number(item, "imageWidth"), height: stock_item_number(item, "imageHeight"), duration: None });
                }
            },
            ("pixabay", "video") => if let Some(items) = value.get("hits").and_then(Value::as_array) {
                for item in items {
                    let videos = item.get("videos").cloned().unwrap_or(Value::Null);
                    let download = stock_item_string(&videos, &["/large/url", "/medium/url", "/small/url"]);
                    if download.is_empty() { continue; }
                    output.push(StockMediaItem { id: item.get("id").map(|v| v.to_string()).unwrap_or_default(), provider: provider.clone(), media_type: media_type.clone(), name: format!("Vídeo Pixabay {}", item.get("id").map(|v| v.to_string()).unwrap_or_default()), author: item.get("user").and_then(Value::as_str).unwrap_or("Criador Pixabay").to_string(), page_url: item.get("pageURL").and_then(Value::as_str).unwrap_or("").to_string(), preview_url: stock_item_string(&videos, &["/tiny/url", "/small/url"]), download_url: download, license: "Pixabay Content License".into(), license_url: "https://pixabay.com/service/license-summary/".into(), width: stock_item_number(item, "imageWidth"), height: stock_item_number(item, "imageHeight"), duration: item.get("duration").and_then(Value::as_f64) });
                }
            },
            ("freesound", "audio") => if let Some(items) = value.get("results").and_then(Value::as_array) {
                for item in items {
                    let previews = item.get("previews").cloned().unwrap_or(Value::Null);
                    let download = stock_item_string(&previews, &["/preview-hq-mp3", "/preview-lq-mp3"]);
                    if download.is_empty() { continue; }
                    let id = item.get("id").map(|v| v.to_string()).unwrap_or_default();
                    output.push(StockMediaItem { id: id.clone(), provider: provider.clone(), media_type: media_type.clone(), name: item.get("name").and_then(Value::as_str).unwrap_or("Áudio Freesound").to_string(), author: item.get("username").and_then(Value::as_str).unwrap_or("Criador Freesound").to_string(), page_url: item.get("url").and_then(Value::as_str).unwrap_or("").to_string(), preview_url: download.clone(), download_url: download, license: item.get("license").and_then(Value::as_str).unwrap_or("Ver licença na página original").to_string(), license_url: item.get("license").and_then(Value::as_str).unwrap_or("").to_string(), width: None, height: None, duration: item.get("duration").and_then(Value::as_f64) });
                }
            },
            _ => {}
        }
        Ok(output)
    }
}

#[tauri::command]
async fn search_stock_media(provider: String, query: String, media_type: String) -> Result<Vec<StockMediaItem>, String> {
    tauri::async_runtime::spawn_blocking(move || search_stock_media_blocking(provider, query, media_type))
        .await.map_err(|error| format!("A busca de mídia foi interrompida: {error}"))?
}

fn stock_download_host_allowed(provider: &str, host: &str) -> bool {
    let host = host.to_ascii_lowercase();
    match provider {
        "pexels" => host == "images.pexels.com" || host == "videos.pexels.com",
        "pixabay" => host == "cdn.pixabay.com" || host.ends_with(".pixabay.com") || host == "pixabay.com",
        "freesound" => host == "cdn.freesound.org" || host.ends_with(".freesound.org") || host == "freesound.org",
        _ => false,
    }
}

fn safe_stock_filename(name: &str, media_type: &str, download_url: &str) -> String {
    let last = Url::parse(download_url).ok().and_then(|url| url.path_segments().and_then(|mut parts| parts.next_back().map(|part| part.to_string())))
        .unwrap_or_default();
    let suggested = if name.trim().is_empty() { last } else { name.to_string() };
    let mut cleaned = suggested.chars().map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ' | '(' | ')') { c } else { '_' }).collect::<String>();
    cleaned = cleaned.trim().trim_matches('.').to_string();
    if cleaned.is_empty() { cleaned = "stock-media".into(); }
    let has_ext = Path::new(&cleaned).extension().and_then(|e| e.to_str()).map(|e| !e.is_empty()).unwrap_or(false);
    if !has_ext {
        let ext = Url::parse(download_url).ok().and_then(|url| Path::new(url.path()).extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()))
            .filter(|e| e.len() <= 6 && e.chars().all(|c| c.is_ascii_alphanumeric()))
            .unwrap_or_else(|| match media_type { "image" => "jpg".into(), "video" => "mp4".into(), _ => "mp3".into() });
        cleaned.push('.'); cleaned.push_str(&ext);
    }
    if cleaned.len() > 150 { cleaned.truncate(150); }
    cleaned
}

#[tauri::command]
async fn download_stock_media(
    provider: String, media_type: String, download_url: String, filename: String, target_folder: String,
    source_page_url: String, author: String, license: String, license_url: String,
) -> Result<DownloadedStockMedia, String> {
    tauri::async_runtime::spawn_blocking(move || {
        validate_stock_provider(&provider)?;
        if !matches!((provider.as_str(), media_type.as_str()),
            ("pexels", "image" | "video") | ("pixabay", "image" | "video") | ("freesound", "audio")) {
            return Err("O tipo de mídia não corresponde ao provedor selecionado.".into());
        }
        let parsed = Url::parse(&download_url).map_err(|error| format!("URL de download inválida: {error}"))?;
        if parsed.scheme() != "https" || !stock_download_host_allowed(&provider, parsed.host_str().unwrap_or("")) {
            return Err("O endereço de download não pertence ao provedor selecionado.".into());
        }
        let folder = PathBuf::from(&target_folder);
        fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta de mídia: {error}"))?;
        let folder = folder.canonicalize().map_err(|error| format!("Não foi possível acessar a pasta de mídia: {error}"))?;
        let redirect_provider = provider.clone();
        let client = Client::builder()
            .timeout(std::time::Duration::from_secs(180))
            .redirect(Policy::custom(move |attempt| {
                if attempt.previous().len() >= 5 { return attempt.stop(); }
                if stock_download_host_allowed(&redirect_provider, attempt.url().host_str().unwrap_or("")) {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))
            .build().map_err(|error| error.to_string())?;
        let mut response = client.get(parsed).send().map_err(|error| format!("Falha ao baixar mídia stock: {error}"))?;
        if !response.status().is_success() { return Err(format!("O provedor retornou HTTP {} ao baixar a mídia.", response.status().as_u16())); }
        let final_host = response.url().host_str().unwrap_or("");
        if !stock_download_host_allowed(&provider, final_host) { return Err("O provedor redirecionou para um domínio não autorizado.".into()); }
        const MAX_STOCK_DOWNLOAD: u64 = 1024 * 1024 * 1024;
        if response.content_length().map(|length| length > MAX_STOCK_DOWNLOAD).unwrap_or(false) {
            return Err("O arquivo excede o limite de 1 GB desta versão.".into());
        }
        let safe_name = safe_stock_filename(&filename, &media_type, &download_url);
        let mut destination = folder.join(&safe_name);
        if destination.exists() {
            let stem = Path::new(&safe_name).file_stem().and_then(|v| v.to_str()).unwrap_or("stock-media");
            let ext = Path::new(&safe_name).extension().and_then(|v| v.to_str()).unwrap_or("bin");
            let mut index = 1_u32;
            loop { let candidate = folder.join(format!("{stem} ({index}).{ext}")); if !candidate.exists() { destination = candidate; break; } index += 1; if index > 9999 { return Err("Não foi possível escolher um nome de arquivo livre.".into()); } }
        }
        // Stream the download to disk instead of buffering a potentially large video in RAM.
        let temporary = folder.join(format!(".editmaster-download-{}.part", Uuid::new_v4()));
        let mut output_file = File::create(&temporary).map_err(|error| format!("Não foi possível criar arquivo temporário: {error}"))?;
        let mut buffer = [0_u8; 64 * 1024];
        let mut size = 0_u64;
        loop {
            let count = match response.read(&mut buffer) {
                Ok(count) => count,
                Err(error) => {
                    drop(output_file);
                    let _ = fs::remove_file(&temporary);
                    return Err(format!("Falha ao receber a mídia: {error}"));
                }
            };
            if count == 0 { break; }
            size = size.saturating_add(count as u64);
            if size > MAX_STOCK_DOWNLOAD {
                drop(output_file);
                let _ = fs::remove_file(&temporary);
                return Err("O arquivo excede o limite de 1 GB desta versão.".into());
            }
            if let Err(error) = output_file.write_all(&buffer[..count]) {
                drop(output_file);
                let _ = fs::remove_file(&temporary);
                return Err(format!("Falha ao gravar a mídia: {error}"));
            }
        }
        if size == 0 {
            drop(output_file);
            let _ = fs::remove_file(&temporary);
            return Err("O provedor retornou um arquivo vazio.".into());
        }
        if let Err(error) = output_file.sync_all() {
            drop(output_file);
            let _ = fs::remove_file(&temporary);
            return Err(format!("Não foi possível concluir a gravação: {error}"));
        }
        drop(output_file);
        fs::rename(&temporary, &destination).map_err(|error| {
            let _ = fs::remove_file(&temporary);
            format!("Não foi possível concluir o download: {error}")
        })?;
        let actual_name = destination.file_name().and_then(|v| v.to_str()).unwrap_or(&safe_name).to_string();
        let provenance = json!({"provider":provider,"sourcePageUrl":source_page_url,"author":author,"license":license,"licenseUrl":license_url,"downloadedAt":SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()});
        let sidecar = destination.with_file_name(format!("{actual_name}.editmaster-source.json"));
        if let Err(error) = fs::write(&sidecar, serde_json::to_vec_pretty(&provenance).unwrap_or_default()) {
            let _ = fs::remove_file(&destination);
            return Err(format!("A mídia foi baixada, mas não foi possível salvar os dados de origem/licença: {error}"));
        }
        Ok(DownloadedStockMedia { path: destination.to_string_lossy().into_owned(), name: actual_name, media_type, size_bytes: size, provider, page_url: source_page_url, author, license, license_url })
    }).await.map_err(|error| format!("O download de mídia foi interrompido: {error}"))?
}

#[cfg(target_os = "windows")]
fn youtube_secret_entry(key: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new("EditMaster.YouTube", key).map_err(|error| format!("Não foi possível acessar o Cofre de Credenciais do Windows: {error}"))
}

#[cfg(target_os = "windows")]
fn save_youtube_secret(key: &str, value: &str) -> Result<(), String> {
    youtube_secret_entry(key)?.set_password(value).map_err(|error| format!("Não foi possível salvar a credencial do YouTube: {error}"))
}

#[cfg(target_os = "windows")]
fn read_youtube_secret(key: &str) -> Result<String, String> {
    youtube_secret_entry(key)?.get_password().map_err(|error| match error {
        keyring::Error::NoEntry => "Configure as credenciais do Google e conecte uma conta do YouTube.".into(),
        other => format!("Não foi possível ler a credencial do YouTube: {other}"),
    })
}

#[cfg(target_os = "windows")]
fn delete_youtube_secret(key: &str) -> Result<(), String> {
    match youtube_secret_entry(key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("Não foi possível remover a credencial: {error}")),
    }
}

#[tauri::command]
fn youtube_connection_status() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    { return Ok(read_youtube_secret("refresh_token").map(|v| !v.is_empty()).unwrap_or(false)); }
    #[cfg(not(target_os = "windows"))]
    { Err("A conexão com o YouTube está habilitada no Windows nesta versão.".into()) }
}

#[tauri::command]
fn youtube_disconnect() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    { delete_youtube_secret("refresh_token")?; Ok(()) }
    #[cfg(not(target_os = "windows"))]
    { Err("A conexão com o YouTube está habilitada no Windows nesta versão.".into()) }
}

#[tauri::command]
async fn youtube_connect(client_id: String, client_secret: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || youtube_connect_blocking(client_id, client_secret))
        .await.map_err(|error| format!("A conexão do YouTube foi interrompida: {error}"))?
}

#[cfg(target_os = "windows")]
fn youtube_connect_blocking(client_id: String, client_secret: String) -> Result<String, String> {
    let client_id = client_id.trim().to_string();
    let client_secret = client_secret.trim().to_string();
    if client_id.is_empty() || client_secret.is_empty() { return Err("Informe o Client ID e o Client Secret do aplicativo OAuth do Google.".into()); }
    save_youtube_secret("client_id", &client_id)?;
    save_youtube_secret("client_secret", &client_secret)?;
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|error| format!("Não foi possível abrir o retorno OAuth local: {error}"))?;
    listener.set_nonblocking(true).map_err(|error| error.to_string())?;
    let port = listener.local_addr().map_err(|error| error.to_string())?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}/oauth2callback");
    let state = Uuid::new_v4().to_string();
    let verifier = format!("{}{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let digest = Sha256::digest(verifier.as_bytes());
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(digest);
    let mut auth_url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth").map_err(|error| error.to_string())?;
    auth_url.query_pairs_mut()
        .append_pair("client_id", &client_id)
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", "https://www.googleapis.com/auth/youtube.upload")
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent")
        .append_pair("state", &state)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256");
    // Avoid passing the OAuth URL through cmd.exe, where ampersands in query parameters
    // could be interpreted as shell operators.
    Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler", auth_url.as_str()]).spawn()
        .map_err(|error| format!("Não foi possível abrir o navegador para autorizar o YouTube: {error}"))?;

    let deadline = Instant::now() + std::time::Duration::from_secs(180);
    let mut authorization_code = None;
    while Instant::now() < deadline {
        match listener.accept() {
            Ok((mut stream, _)) => {
                let mut buffer = [0_u8; 8192];
                let count = stream.read(&mut buffer).map_err(|error| format!("Falha ao ler retorno OAuth: {error}"))?;
                let request = String::from_utf8_lossy(&buffer[..count]);
                let request_path = request.lines().next().and_then(|line| line.split_whitespace().nth(1)).unwrap_or("/");
                let callback = Url::parse(&format!("http://127.0.0.1:{port}{request_path}")).map_err(|error| error.to_string())?;
                let received_state = callback.query_pairs().find(|(key, _)| key == "state").map(|(_, value)| value.to_string()).unwrap_or_default();
                let error = callback.query_pairs().find(|(key, _)| key == "error").map(|(_, value)| value.to_string());
                let code = callback.query_pairs().find(|(key, _)| key == "code").map(|(_, value)| value.to_string());
                let (status, body) = if received_state != state { ("400 Bad Request", "Estado OAuth inválido. Você pode fechar esta janela.") }
                    else if let Some(reason) = error.as_deref() { ("400 Bad Request", if reason == "access_denied" { "Autorização cancelada. Você pode fechar esta janela." } else { "O Google não concluiu a autorização. Você pode fechar esta janela." }) }
                    else if code.is_some() { ("200 OK", "Conta conectada ao Edit Master. Você pode fechar esta janela e retornar ao aplicativo.") }
                    else { ("400 Bad Request", "Retorno OAuth inválido. Você pode fechar esta janela.") };
                let response = format!("HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                let _ = stream.write_all(response.as_bytes());
                if received_state != state { return Err("O estado recebido pelo OAuth não corresponde ao pedido iniciado pelo Edit Master.".into()); }
                if let Some(reason) = error.as_deref() { return Err(format!("O Google recusou ou cancelou a autorização: {reason}")); }
                authorization_code = code;
                break;
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(std::time::Duration::from_millis(200)),
            Err(error) => return Err(format!("Falha ao aguardar autorização do Google: {error}")),
        }
    }
    let code = authorization_code.ok_or("A autorização não foi concluída em 3 minutos. Tente novamente.")?;
    let client = Client::builder().timeout(std::time::Duration::from_secs(45)).build().map_err(|error| error.to_string())?;
    let response = client.post("https://oauth2.googleapis.com/token").form(&[
        ("code", code.as_str()), ("client_id", client_id.as_str()), ("client_secret", client_secret.as_str()),
        ("redirect_uri", redirect_uri.as_str()), ("grant_type", "authorization_code"), ("code_verifier", verifier.as_str()),
    ]).send().map_err(|error| format!("Falha ao trocar o código OAuth por token: {error}"))?;
    let token = checked_response(response, "Google OAuth")?;
    let refresh = token.get("refresh_token").and_then(Value::as_str).filter(|v| !v.is_empty()).ok_or("O Google não retornou refresh_token. Revogue a autorização anterior na conta Google e tente novamente com consentimento.")?;
    save_youtube_secret("refresh_token", refresh)?;
    Ok("Conta Google conectada. O Edit Master poderá enviar vídeos após sua confirmação.".into())
}

#[cfg(not(target_os = "windows"))]
fn youtube_connect_blocking(_client_id: String, _client_secret: String) -> Result<String, String> {
    Err("A conexão com o YouTube está habilitada no Windows nesta versão.".into())
}

#[tauri::command]
async fn upload_video_to_youtube(file_path: String, title: String, description: String, tags: Vec<String>, privacy_status: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || upload_video_to_youtube_blocking(file_path, title, description, tags, privacy_status))
        .await.map_err(|error| format!("O envio para o YouTube foi interrompido: {error}"))?
}

#[cfg(target_os = "windows")]
fn upload_video_to_youtube_blocking(file_path: String, title: String, description: String, tags: Vec<String>, privacy_status: String) -> Result<Value, String> {
    let title = title.trim();
    if title.is_empty() || title.chars().count() > 100 { return Err("O título precisa ter entre 1 e 100 caracteres.".into()); }
    if description.chars().count() > 5000 { return Err("A descrição deve ter no máximo 5.000 caracteres.".into()); }
    if !matches!(privacy_status.as_str(), "private" | "unlisted" | "public") { return Err("Escolha uma privacidade válida para o vídeo.".into()); }
    let path = PathBuf::from(file_path).canonicalize().map_err(|error| format!("Vídeo não encontrado: {error}"))?;
    if !path.is_file() || path.extension().and_then(|v| v.to_str()).map(|v| !v.eq_ignore_ascii_case("mp4")).unwrap_or(true) { return Err("Selecione um arquivo MP4 exportado.".into()); }
    let total = fs::metadata(&path).map_err(|error| error.to_string())?.len();
    if total == 0 { return Err("O vídeo está vazio.".into()); }
    let client_id = read_youtube_secret("client_id")?;
    let client_secret = read_youtube_secret("client_secret")?;
    let refresh_token = read_youtube_secret("refresh_token")?;
    let client = Client::builder().timeout(std::time::Duration::from_secs(900)).redirect(Policy::none()).build()
        .map_err(|error| format!("Não foi possível criar o cliente de upload: {error}"))?;
    let token_response = client.post("https://oauth2.googleapis.com/token").form(&[
        ("client_id", client_id.as_str()), ("client_secret", client_secret.as_str()),
        ("refresh_token", refresh_token.as_str()), ("grant_type", "refresh_token"),
    ]).send().map_err(|error| format!("Falha ao renovar a autorização Google: {error}"))?;
    let token = checked_response(token_response, "Google OAuth")?;
    let access_token = token.get("access_token").and_then(Value::as_str).ok_or("O Google não retornou access_token.")?;
    let clean_tags = tags.into_iter().map(|tag| tag.trim().to_string()).filter(|tag| !tag.is_empty()).take(500).collect::<Vec<_>>();
    let metadata = json!({"snippet":{"title":title,"description":description,"tags":clean_tags,"categoryId":"22"},"status":{"privacyStatus":privacy_status,"selfDeclaredMadeForKids":false}});
    let init = client.post("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status")
        .bearer_auth(access_token)
        .header("X-Upload-Content-Type", "video/mp4")
        .header("X-Upload-Content-Length", total.to_string())
        .json(&metadata).send().map_err(|error| format!("Não foi possível iniciar a sessão de upload: {error}"))?;
    if !init.status().is_success() {
        let status = init.status(); let body = init.text().unwrap_or_default();
        return Err(format!("O YouTube recusou o início do envio (HTTP {}): {}", status.as_u16(), body.chars().take(600).collect::<String>()));
    }
    let upload_url = init.headers().get(reqwest::header::LOCATION).and_then(|value| value.to_str().ok()).ok_or("O YouTube não retornou o endereço da sessão de upload.")?.to_string();
    let mut file = File::open(&path).map_err(|error| format!("Não foi possível abrir o MP4: {error}"))?;
    let chunk_size = 8 * 1024 * 1024;
    let mut buffer = vec![0_u8; chunk_size];
    let mut offset = 0_u64;
    loop {
        let count = file.read(&mut buffer).map_err(|error| format!("Falha ao ler o MP4 durante o upload: {error}"))?;
        if count == 0 { break; }
        let start = offset;
        let end = offset + count as u64 - 1;
        let response = client.put(&upload_url)
            .header("Content-Type", "video/mp4")
            .header("Content-Length", count.to_string())
            .header("Content-Range", format!("bytes {start}-{end}/{total}"))
            .body(buffer[..count].to_vec()).send()
            .map_err(|error| format!("Falha durante o envio do bloco iniciado em {start}. A sessão pode ser reiniciada pelo YouTube: {error}"))?;
        let status = response.status();
        offset += count as u64;
        if status.as_u16() == 308 { continue; }
        if status.is_success() {
            let value: Value = response.json().map_err(|error| format!("O YouTube concluiu o envio, mas a resposta não pôde ser interpretada: {error}"))?;
            let id = value.get("id").and_then(Value::as_str).ok_or("O YouTube não retornou o ID do vídeo enviado.")?;
            return Ok(json!({"videoId":id,"videoUrl":format!("https://www.youtube.com/watch?v={id}"),"privacyStatus":privacy_status,"bytesSent":offset}));
        }
        let body = response.text().unwrap_or_default();
        return Err(format!("O YouTube interrompeu o envio (HTTP {}): {}", status.as_u16(), body.chars().take(700).collect::<String>()));
    }
    Err("O upload terminou sem uma confirmação de vídeo do YouTube.".into())
}

#[cfg(not(target_os = "windows"))]
fn upload_video_to_youtube_blocking(_file_path: String, _title: String, _description: String, _tags: Vec<String>, _privacy_status: String) -> Result<Value, String> {
    Err("O envio para o YouTube está habilitado no Windows nesta versão.".into())
}

/// Every media operation, in JSON or bytes. See `engine.rs`.
#[tauri::command]
async fn engine_call(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    use tauri::ipc::{InvokeBody, Response};
    // A picture travels as the raw body, with the rest of the request in the headers.
    let header = |name: &str| request.headers().get(name).and_then(|value| value.to_str().ok()).unwrap_or_default();
    let (operation, input, body) = match request.body() {
        InvokeBody::Json(value) => (value["operation"].as_str().unwrap_or_default().to_string(), value["input"].clone(), Vec::new()),
        InvokeBody::Raw(bytes) => {
            let input = percent_decode(header("x-input"));
            (header("x-operation").to_string(), serde_json::from_str(&input).unwrap_or_default(), bytes.clone())
        }
    };
    tauri::async_runtime::spawn_blocking(move || engine::call(&operation, input, &body))
        .await
        .map_err(|error| format!("O motor de vídeo foi interrompido: {error}"))?
        .map(|reply| match reply {
            engine::Reply::Json(value) => Response::new(value.to_string()),
            engine::Reply::Bytes(bytes) => Response::new(bytes),
        })
}

fn percent_decode(text: &str) -> String {
    url::form_urlencoded::parse(format!("v={text}").as_bytes()).next().map(|(_, value)| value.into_owned()).unwrap_or_default()
}

/// Let the interface load a font file chosen by the person.
#[tauri::command(async)]
fn allow_font(app: tauri::AppHandle, path: String) -> Result<String, String> {
    let file = real_path(&path).map_err(|_| "A fonte escolhida não foi encontrada.".to_string())?;
    let extension = file.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
    if !["ttf", "otf", "woff", "woff2"].contains(&extension.as_str()) { return Err("Escolha uma fonte TTF, OTF ou WOFF.".into()); }
    app.asset_protocol_scope().allow_file(&file).map_err(|error| format!("Não foi possível carregar a fonte: {error}"))?;
    Ok(file.to_string_lossy().into_owned())
}

fn diagnostic_log_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let root = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| app.path().app_data_dir().ok())
        .unwrap_or_else(std::env::temp_dir);
    let log_dir = root.join("Edit Master").join("Logs");
    fs::create_dir_all(&log_dir)
        .map_err(|error| format!("Não foi possível criar a pasta de logs: {error}"))?;
    Ok(log_dir.join("edit-master.log"))
}

fn diagnostic_message_excerpt(message: &str) -> String {
    message.chars().take(20_000).collect()
}

fn append_diagnostic_log(app: &tauri::AppHandle, message: &str) -> Result<PathBuf, String> {
    let path = diagnostic_log_path(app)?;
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|error| format!("Não foi possível abrir o log de diagnóstico: {error}"))?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let excerpt = diagnostic_message_excerpt(message);
    writeln!(file, "[{timestamp}] {excerpt}")
        .map_err(|error| format!("Não foi possível gravar no log de diagnóstico: {error}"))?;
    file.flush()
        .map_err(|error| format!("Não foi possível finalizar a gravação do log: {error}"))?;
    Ok(path)
}

#[tauri::command]
fn write_runtime_diagnostic(app: tauri::AppHandle, message: String) -> Result<String, String> {
    let path = append_diagnostic_log(&app, &message)?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn get_app_version(app: tauri::AppHandle) -> String { app.package_info().version.to_string() }

/// `edit-master.exe --autoteste C:\\relatorio.txt` runs the complete diagnostic alone, writes the report and closes.
fn self_test_target() -> Option<PathBuf> {
    let mut arguments = std::env::args_os().skip(1);
    arguments.find(|argument| argument == "--autoteste")?;
    arguments.next().map(PathBuf::from).filter(|path| path.is_absolute() && path.extension().is_some_and(|extension| extension == "txt"))
}

#[tauri::command]
fn self_test() -> bool { self_test_target().is_some() }

#[tauri::command]
fn finish_self_test(app: tauri::AppHandle, report: String, failures: u32) -> Result<(), String> {
    let path = self_test_target().ok_or("O teste automático não foi pedido.")?;
    fs::write(&path, report).map_err(|error| format!("Não foi possível gravar o relatório: {error}"))?;
    app.exit(if failures == 0 { 0 } else { 3 });
    Ok(())
}

/// How the program sits on the screen, kept in a small file so that it already opens that way.
fn window_mode_file(app: &tauri::AppHandle) -> Option<PathBuf> { app.path().app_local_data_dir().ok().map(|folder| folder.join("janela.txt")) }

fn apply_window_mode(window: &tauri::WebviewWindow, mode: &str) -> tauri::Result<()> {
    let full = mode == "full";
    if window.is_fullscreen()? != full { window.set_fullscreen(full)?; }
    if full { return Ok(()); }
    let framed = mode != "borderless";
    if window.is_decorated()? != framed {
        window.set_decorations(framed)?;
        if !framed { window.maximize()?; }
    }
    Ok(())
}

/// `full` (default), `window` or `borderless`.
#[tauri::command]
fn set_window_mode(window: tauri::WebviewWindow, mode: String) -> Result<(), String> {
    let mode = if ["window", "borderless"].contains(&mode.as_str()) { mode } else { "full".into() };
    if let Some(file) = window_mode_file(window.app_handle()) {
        let _ = file.parent().map(fs::create_dir_all);
        let _ = fs::write(file, &mode);
    }
    apply_window_mode(&window, &mode).map_err(|error| format!("Não foi possível mudar o modo de exibição: {error}"))
}

/// While the screen is recorded the program becomes a small bar in front of everything, which does
/// not appear in the recording. Closing it brings the window back to the mode in use.
#[tauri::command]
fn recorder_window(window: tauri::WebviewWindow, small: bool, width: f64, height: f64, top: bool, mode: String) -> Result<(), String> {
    use tauri::{LogicalSize, PhysicalPosition};
    let change = || -> tauri::Result<()> {
        window.set_content_protected(small)?;
        window.set_always_on_top(small)?;
        if !small {
            window.set_min_size(Some(LogicalSize::new(1000.0, 700.0)))?;
            window.set_decorations(mode != "borderless")?;
            window.set_size(LogicalSize::new(1440.0, 900.0))?;
            window.center()?;
            if mode == "borderless" { window.maximize()?; }
            return apply_window_mode(&window, &mode);
        }
        // Asked with the keyboard, the program may be minimized behind the one that will be recorded.
        if window.is_minimized()? { window.unminimize()?; }
        if window.is_fullscreen()? { window.set_fullscreen(false)?; }
        if window.is_maximized()? { window.unmaximize()?; }
        window.set_decorations(false)?;
        window.set_min_size(None::<LogicalSize<f64>>)?;
        window.set_size(LogicalSize::new(width.clamp(200.0, 1200.0), height.clamp(48.0, 900.0)))?;
        if let Some(screen) = window.current_monitor()? {
            let (size, place, own) = (screen.size(), screen.position(), window.outer_size()?);
            let x = place.x + (size.width as i32 - own.width as i32) / 2;
            let y = if top { place.y + 12 } else { place.y + size.height as i32 - own.height as i32 - 60 };
            window.set_position(PhysicalPosition::new(x, y))?;
        }
        Ok(())
    };
    change().map_err(|error| format!("Não foi possível mexer na janela: {error}"))
}

/// The buttons of the title bar, for the modes that have none.
#[tauri::command]
fn window_action(window: tauri::WebviewWindow, action: String) -> Result<(), String> {
    match action.as_str() {
        "minimize" => window.minimize(),
        "maximize" => window.is_maximized().and_then(|yes| if yes { window.unmaximize() } else { window.maximize() }),
        "drag" => window.start_dragging(),
        "close" => window.close(),
        _ => Ok(()),
    }.map_err(|error| format!("Não foi possível mexer na janela: {error}"))
}

// ---------------------------------------------------------------------------
// Waiting in the background
// ---------------------------------------------------------------------------

const TRAY: &str = "segundo-plano";

/// Hidden, the browser of the program stops and gives memory back; shown, it goes on from where it was.
#[cfg(target_os = "windows")]
fn rest(window: &tauri::WebviewWindow, resting: bool) {
    let _ = window.with_webview(move |webview| {
        use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_19, ICoreWebView2_3, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL};
        use windows::core::Interface;
        // SAFETY: runs on the thread of the window, with the controller that Tauri keeps alive.
        unsafe {
            let controller = webview.controller();
            let _ = controller.SetIsVisible(!resting);
            let Ok(view) = controller.CoreWebView2() else { return };
            if let Ok(view) = view.cast::<ICoreWebView2_19>() {
                let _ = view.SetMemoryUsageTargetLevel(if resting { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL });
            }
            let Ok(view) = view.cast::<ICoreWebView2_3>() else { return };
            if resting { let _ = view.TrySuspend(&webview2_com::TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(())))); } else { let _ = view.Resume(); }
        }
    });
}
#[cfg(not(target_os = "windows"))]
fn rest(_window: &tauri::WebviewWindow, _resting: bool) {}

/// Bring the window back from the background, or to the front.
fn come_back(app: &tauri::AppHandle) {
    let _ = app.remove_tray_by_id(TRAY);
    let Some(window) = app.get_webview_window("main") else { return };
    rest(&window, false);
    // Something outside may have hidden it, and the window library would think there is nothing to do.
    if !window.is_visible().unwrap_or(true) { let _ = window.hide(); }
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
    // For the program, this is an opening like any other: it looks for a new version again.
    let _ = tauri::Emitter::emit(app, "janela-de-volta", ());
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CloseRequest { background: bool, open: String, quit: String }

/// Close the program or, when the person wants it, leave it ready beside the clock.
/// The interface only calls this after the project was saved or let go.
#[tauri::command]
fn close_program(app: tauri::AppHandle, window: tauri::WebviewWindow, request: CloseRequest) -> Result<(), String> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
    recorder::give_up();
    if !request.background { app.exit(0); return Ok(()); }
    let ready = (|| -> tauri::Result<()> {
        let open = MenuItem::with_id(&app, "abrir", &request.open, true, None::<&str>)?;
        let quit = MenuItem::with_id(&app, "sair", &request.quit, true, None::<&str>)?;
        let _ = app.remove_tray_by_id(TRAY);
        let mut tray = TrayIconBuilder::with_id(TRAY).tooltip("Edit Master").menu(&Menu::with_items(&app, &[&open, &quit])?).show_menu_on_left_click(false)
            .on_menu_event(|app, event| if event.id() == "sair" { app.exit(0); } else { come_back(app); })
            .on_tray_icon_event(|tray, event| if let TrayIconEvent::Click { button: MouseButton::Left, .. } = event { come_back(tray.app_handle()); });
        if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
        tray.build(&app)?;
        window.hide()
    })();
    // Without the icon there would be no way out: close for good.
    if ready.is_err() { app.exit(0); return Ok(()); }
    rest(&window, true);
    Ok(())
}

/// The folder with the music, the sounds and the lessons of the setup.
fn library_folder(app: &tauri::AppHandle) -> PathBuf {
    let installed = app.path().resource_dir().map(system::plain_path).unwrap_or_default();
    if cfg!(debug_assertions) && !installed.join("sons").is_dir() { PathBuf::from(env!("CARGO_MANIFEST_DIR")) } else { installed }
}

/// The window is described in `tauri.conf.json` and opened here, because only now is it known
/// which graphics card its browser should ask for.
fn open_window(app: &tauri::App, options: &str) -> tauri::Result<()> {
    let about = app.config().app.windows.first().cloned().unwrap_or_default();
    #[allow(unused_mut)]
    let mut window = tauri::WebviewWindowBuilder::from_config(app.handle(), &about)?;
    #[cfg(target_os = "windows")]
    // Giving any option replaces the usual ones of Tauri, so they are repeated here.
    if !options.is_empty() { window = window.additional_browser_args(&format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required {options}")); }
    #[cfg(not(target_os = "windows"))]
    let _ = options;
    window.build().map(|_| ())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // A second start brings the first one back, also from the background.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| come_back(app)))
        .setup(|app| {
            let app_handle = app.handle();
            let version = app.package_info().version.to_string();
            let os = format!("{} {}", std::env::consts::OS, std::env::consts::ARCH);
            let executable = std::env::current_exe()
                .ok()
                .and_then(|path| path.file_name().map(|name| name.to_string_lossy().into_owned()))
                .unwrap_or_else(|| "desconhecido".to_string());

            if let Err(error) = append_diagnostic_log(
                app_handle,
                &format!("\n=== INICIALIZAÇÃO DO EDIT MASTER ===\nVersão: {version}\nSistema: {os}\nExecutável: {executable}\nEtapa: processo Rust iniciado; preparando janela e recursos.")
            ) {
                eprintln!("[Edit Master] Não foi possível iniciar o arquivo de diagnóstico: {error}");
            }

            let data = app.path().app_local_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("Edit Master"));
            engine::configure(None, data.join("processados"), data.join("dados"));
            let library = library_folder(app_handle);
            claude::set_folder(data.join("dados"));
            let handle = app_handle.clone();
            claude::set_wake(Box::new(move || {
                // Resting beside the clock the interface does not run; the person should see the edit anyway.
                if handle.tray_by_id(TRAY).is_some() { let app = handle.clone(); let _ = handle.run_on_main_thread(move || come_back(&app)); }
            }));
            let handle = app_handle.clone();
            hotkeys::set_listener(Box::new(move |which| {
                // Beside the clock the interface is stopped and could not answer.
                if handle.tray_by_id(TRAY).is_some() { let app = handle.clone(); let _ = handle.run_on_main_thread(move || come_back(&app)); }
                let _ = tauri::Emitter::emit(&handle, "atalho-do-gravador", which);
            }));
            components::set_program(library.clone());
            let handle = app_handle.clone();
            places::set_allow(Box::new(move |folder| { let _ = handle.asset_protocol_scope().allow_directory(folder, true); }));
            developer::set_folders(data.join("dados"), app.path().picture_dir().unwrap_or_else(|_| data.clone()));
            places::start(data.join("dados"), app.path().video_dir().unwrap_or_else(|_| data.clone()).join("Edit Master"));
            for folder in [&library.join("sons"), &library.join("modelos"), &library.join("figurinhas"), &library.join("aulas"), &engine::own_sounds(), &engine::own_pictures(), &engine::own_brand(), &engine::fonts_folder()] { app.asset_protocol_scope().allow_directory(folder, true)?; }
            engine::set_library(library);
            let _ = append_diagnostic_log(app_handle, &format!("Recursos: {}", components::tools()));
            let options = graphics::prepare(data.join("placa.json"));
            let _ = append_diagnostic_log(app_handle, &format!("Placas de vídeo: {}; opção do navegador: {}", graphics::call("graphics", &Value::Null).and_then(Result::ok).unwrap_or_default(), if options.is_empty() { "nenhuma" } else { options }));
            open_window(app, options)?;

            if let Some(window) = app.get_webview_window("main") {
                let _ = append_diagnostic_log(app_handle, "Etapa: janela principal encontrada; carregando ícone.");
                let decoded_icon = match image::load_from_memory(include_bytes!("../icons/icon-m-128.png")) {
                    Ok(icon) => icon,
                    Err(error) => {
                        let message = format!("Falha ao carregar o ícone do Edit Master: {error}");
                        let _ = append_diagnostic_log(app_handle, &message);
                        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, message).into());
                    }
                };
                let rgba = decoded_icon.to_rgba8();
                let (width, height) = rgba.dimensions();
                let icon = tauri::image::Image::new_owned(rgba.into_raw(), width, height);
                if let Err(error) = window.set_icon(icon) {
                    let _ = append_diagnostic_log(app_handle, &format!("Falha ao definir o ícone da janela: {error}"));
                    return Err(error.into());
                }
                #[cfg(target_os = "windows")]
                if let Ok(handle) = window.hwnd() {
                    if !system::set_window_icons(handle.0 as isize) { let _ = append_diagnostic_log(app_handle, "Aviso: ícones por tamanho indisponíveis; usando o ícone único."); }
                }
                let mode = window_mode_file(app_handle).and_then(|file| fs::read_to_string(file).ok()).unwrap_or_else(|| "full".into());
                if let Err(error) = apply_window_mode(&window, mode.trim()) { let _ = append_diagnostic_log(app_handle, &format!("Aviso: modo de exibição {mode}: {error}")); }
                let _ = append_diagnostic_log(app_handle, "Etapa: janela e ícone inicializados; aguardando a interface WebView.");
            } else {
                let _ = append_diagnostic_log(app_handle, "ERRO: janela principal 'main' não foi encontrada.");
            }
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            launch_uninstaller,
            launch_move,
            launch_local_update,
            install_update,
            engine_call,
            allow_font,
            set_window_mode,
            window_action,
            recorder_window,
            close_program,
            open_page,
            open_lesson,
            register_media_paths,
            copy_media_to_folder,
            save_project_bundle,
            load_project_bundle,
            read_srt_file,
            save_ai_provider_key,
            ai_provider_key_status,
            remove_ai_provider_key,
            transcribe_media_with_ai,
            refine_subtitles_with_claude,
            save_stock_provider_key,
            stock_provider_key_status,
            remove_stock_provider_key,
            search_stock_media,
            download_stock_media,
            youtube_connection_status,
            youtube_disconnect,
            youtube_connect,
            upload_video_to_youtube,
            get_app_version,
            self_test,
            finish_self_test,
            developer::dev_stage,
            developer::dev_shot,
            developer::dev_request,
            developer::dev_finish,
            write_runtime_diagnostic,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Edit Master");
}


#[cfg(test)]
mod media_storage_tests {
    use super::unique_media_destination;
    use std::fs;

    #[test]
    fn duplicate_names_get_a_suffix_instead_of_overwriting() {
        let folder = std::env::temp_dir().join(format!("edit-master-media-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&folder).expect("test folder should be created");
        fs::write(folder.join("clip.mp4"), b"original").expect("original file should be created");

        let destination = unique_media_destination(&folder, "clip.mp4");
        assert_eq!(
            destination.file_name().and_then(|name| name.to_str()),
            Some("clip (2).mp4")
        );

        fs::remove_dir_all(folder).expect("test folder should be removed");
    }

    #[test]
    fn unique_names_keep_the_original_extension() {
        let folder = std::env::temp_dir().join(format!("edit-master-media-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&folder).expect("test folder should be created");

        let destination = unique_media_destination(&folder, "footage.final.mov");
        assert_eq!(
            destination.file_name().and_then(|name| name.to_str()),
            Some("footage.final.mov")
        );

        fs::remove_dir_all(folder).expect("test folder should be removed");
    }
}


#[cfg(test)]
mod project_file_tests {
    use super::*;

    fn media(id: &str, path: &Path) -> ProjectMediaInput {
        ProjectMediaInput {
            id: id.into(), name: path.file_name().unwrap().to_string_lossy().into_owned(), media_type: "video".into(), size: 3, duration: 1.0,
            source_path: path.to_string_lossy().into_owned(), source_provider: None, source_page_url: None, source_author: None, source_license: None, source_license_url: None,
        }
    }

    fn project(media: Vec<ProjectMediaInput>) -> ProjectSaveInput {
        ProjectSaveInput { name: "Viagem".into(), media, timeline: json!({ "clips": [{ "id": "c1" }] }) }
    }

    #[test]
    fn saving_again_keeps_files_in_place_and_a_missing_file_does_not_block_opening() {
        let folder = real_path(std::env::temp_dir()).unwrap().join(format!("edit-master-projeto-{}", Uuid::new_v4()));
        fs::create_dir_all(&folder).unwrap();
        let (first, second) = (folder.join("um.mp4"), folder.join("dois.mp4"));
        fs::write(&first, b"um!").unwrap();
        fs::write(&second, b"dois").unwrap();
        let file = folder.join("Férias.emproj");
        let saved = save_project_files(&file, project(vec![media("a", &first), media("b", &second)])).unwrap();
        // The first item is removed from the library and the project is saved again.
        let kept = PathBuf::from(&saved[1].path);
        let again = save_project_files(&file, project(vec![media("b", &kept)])).unwrap();
        assert_eq!(again[0].path, saved[1].path);
        assert_eq!(fs::read(&kept).unwrap(), b"dois");
        assert!(first.is_file() && second.is_file(), "os originais nunca são movidos");

        assert!(!load_project_files(&file).unwrap().media[0].missing);
        fs::remove_file(&kept).unwrap();
        let loaded = load_project_files(&file).unwrap();
        assert!(loaded.media[0].missing);
        assert_eq!(loaded.name, "Viagem");
        assert_eq!(loaded.timeline["clips"][0]["id"], "c1");
        fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn reads_subtitles_saved_in_common_windows_encodings() {
        assert_eq!(decode_subtitle_text("Ação — ok".as_bytes()), "Ação — ok");
        assert_eq!(decode_subtitle_text(b"A\xe7\xe3o \x97 ok"), "Ação — ok");
        let utf16 = [0xFF, 0xFE].into_iter().chain("Ação".encode_utf16().flat_map(u16::to_le_bytes)).collect::<Vec<_>>();
        assert_eq!(decode_subtitle_text(&utf16), "Ação");
    }

    #[test]
    fn a_cut_review_never_replaces_the_captions() {
        let original = "1\n00:00:00,000 --> 00:00:01,000\num\n\n2\n00:00:01,000 --> 00:00:02,000\ndois\n";
        let answer = |text: &str, reason: &str| json!({ "stop_reason": reason, "content": [{ "type": "text", "text": text }] });
        assert!(reviewed_subtitles(original, &answer(original, "max_tokens")).is_err());
        assert!(reviewed_subtitles(original, &answer(&original[..34], "end_turn")).is_err());
        assert_eq!(reviewed_subtitles(original, &answer(&format!("```srt\n{original}```"), "end_turn")).unwrap(), original.trim());
    }
}
