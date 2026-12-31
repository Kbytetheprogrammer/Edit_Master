//! Media engine: everything FFmpeg does for the editor.
//!
//! The picture itself is composed by the interface (WebGL), for the monitor and for the
//! export alike, so both show exactly the same thing. This module decodes source frames,
//! encodes the finished ones, mixes the audio and prepares processed copies of a clip.
//!
//! Every operation goes through [`call`], with plain JSON or bytes in and out.

use std::collections::HashMap;
use std::fmt::Write as _;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use std::thread::JoinHandle;

use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::system::{quiet_command, real_path};

pub enum Reply {
    Json(Value),
    Bytes(Vec<u8>),
}

type Outcome<T> = Result<T, String>;

#[derive(Default, Clone)]
struct Paths {
    ffmpeg: PathBuf,
    /// Processed copies, proxies and voices. The interface may read this folder.
    derived: PathBuf,
    /// Recovery files, previous versions, templates and themes.
    data: PathBuf,
}

/// A long FFmpeg run that the interface can follow and cancel.
#[derive(Default, Clone)]
struct Job {
    progress: f64,
    cancelled: bool,
}

static PATHS: LazyLock<Mutex<Paths>> = LazyLock::new(Default::default);
static JOBS: LazyLock<Mutex<HashMap<String, Job>>> = LazyLock::new(Default::default);
static DECODERS: LazyLock<Mutex<HashMap<u32, Arc<Mutex<Decoder>>>>> = LazyLock::new(Default::default);
static ENCODERS: LazyLock<Mutex<HashMap<u32, Arc<Mutex<Option<Encoder>>>>>> = LazyLock::new(Default::default);
static LIBRARY: LazyLock<Mutex<PathBuf>> = LazyLock::new(Default::default);
static NEXT_ID: AtomicU32 = AtomicU32::new(1);

/// A panic in one operation must not make every later one fail.
pub(crate) fn lock<T: ?Sized>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn configure(ffmpeg: Option<PathBuf>, derived: PathBuf, data: PathBuf) {
    let _ = fs::create_dir_all(&derived);
    let _ = fs::create_dir_all(&data);
    for folder in ["meus-sons", "fontes"] { let _ = fs::create_dir_all(data.join(folder)); }
    let ffmpeg = ffmpeg.unwrap_or_default();
    *lock(&PATHS) = Paths { ffmpeg, derived, data };
}

/// FFmpeg may arrive, or leave, while the program is open.
pub fn set_ffmpeg(program: Option<PathBuf>) { lock(&PATHS).ffmpeg = program.unwrap_or_default(); }

/// The person may keep the processed copies on another drive.
pub(crate) fn set_derived(folder: PathBuf) { lock(&PATHS).derived = folder; }
pub(crate) fn derived_folder() -> PathBuf { paths().derived }

fn paths() -> Paths { lock(&PATHS).clone() }

/// Where the music, the sounds and the lessons that come with the program are.
pub fn set_library(folder: PathBuf) { *lock(&LIBRARY) = folder; }
pub fn fonts_folder() -> PathBuf { paths().data.join("fontes") }
/// Sounds the person keeps for every project.
pub fn own_sounds() -> PathBuf { paths().data.join("meus-sons") }

pub(crate) fn data_folder() -> PathBuf { paths().data }

/// Tell how far a long job is. Fails when the person cancelled it.
pub(crate) fn report(job: Option<&str>, progress: f64) -> Outcome<()> {
    let Some(job) = job else { return Ok(()) };
    let mut jobs = lock(&JOBS);
    let state = jobs.entry(job.into()).or_default();
    if state.cancelled { return Err("CANCELADO".into()); }
    state.progress = progress.clamp(0.0, 1.0);
    Ok(())
}

pub(crate) fn ffmpeg() -> Outcome<PathBuf> {
    let path = paths().ffmpeg;
    if path.is_file() { return Ok(path); }
    if cfg!(not(target_os = "windows")) { return Ok("ffmpeg".into()); }
    Err("O FFmpeg não está instalado. Instale em Configurações, Componentes.".into())
}

fn ffprobe() -> Outcome<PathBuf> {
    let program = ffmpeg()?;
    if program == Path::new("ffmpeg") { return Ok("ffprobe".into()); }
    let probe = program.with_file_name(if cfg!(windows) { "ffprobe.exe" } else { "ffprobe" });
    if probe.is_file() { Ok(probe) } else { Err("O ffprobe.exe não foi encontrado ao lado do ffmpeg.exe.".into()) }
}

fn tail(text: &str, limit: usize) -> String {
    let text = text.trim();
    let skipped = text.chars().count().saturating_sub(limit);
    text.chars().skip(skipped).collect()
}

fn args<T: DeserializeOwned>(value: Value) -> Outcome<T> {
    serde_json::from_value(value).map_err(|error| format!("Pedido inválido ao motor de vídeo: {error}"))
}

fn source_file(path: &str) -> Outcome<PathBuf> {
    real_path(path).ok().filter(|path| path.is_file())
        .ok_or_else(|| format!("O arquivo “{path}” não foi encontrado."))
}

/// Files that exist only while an operation runs. They are removed on every exit path.
struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Outcome<Self> {
        let folder = std::env::temp_dir().join(format!("edit-master-{}", Uuid::new_v4()));
        fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta temporária: {error}"))?;
        Ok(Self(folder))
    }
}

impl Drop for Scratch {
    fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
}

// ---------------------------------------------------------------------------
// Running FFmpeg
// ---------------------------------------------------------------------------

fn collect_errors(child: &mut Child) -> Option<JoinHandle<String>> {
    child.stderr.take().map(|mut stderr| std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = stderr.read_to_end(&mut bytes);
        String::from_utf8_lossy(&bytes).into_owned()
    }))
}

/// Run FFmpeg to the end, reporting progress to `job` between `from` and `to`.
fn run(command: &mut Command, job: Option<&str>, seconds: f64, from: f64, to: f64) -> Outcome<()> {
    command.args(["-progress", "pipe:1", "-nostats"]);
    let mut child = command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()
        .map_err(|error| format!("Não foi possível iniciar o FFmpeg: {error}"))?;
    let errors = collect_errors(&mut child);
    let mut cancelled = false;
    if let Some(stdout) = child.stdout.take() {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let Some(job) = job else { continue };
            let mut jobs = lock(&JOBS);
            let state = jobs.entry(job.into()).or_default();
            if state.cancelled { cancelled = true; break; }
            if let Some(time) = line.strip_prefix("out_time_us=").and_then(|value| value.parse::<f64>().ok()) {
                state.progress = from + (to - from) * (time / 1e6 / seconds.max(0.01)).clamp(0.0, 1.0);
            }
        }
    }
    if cancelled { let _ = child.kill(); }
    let status = child.wait().map_err(|error| format!("O FFmpeg foi interrompido: {error}"))?;
    let details = errors.and_then(|thread| thread.join().ok()).unwrap_or_default();
    if cancelled { return Err("CANCELADO".into()); }
    if status.success() { Ok(()) } else { Err(format!("O FFmpeg não conseguiu processar o arquivo: {}", tail(&details, 900))) }
}

fn base_command(folder: Option<&Path>) -> Outcome<Command> {
    let mut command = quiet_command(ffmpeg()?);
    // Temporary files are named in ASCII and referenced from their folder, so accents and
    // apostrophes in the user's paths never reach a filter graph.
    if let Some(folder) = folder { command.current_dir(folder); }
    command.args(["-y", "-nostdin", "-hide_banner", "-loglevel", "error"]);
    Ok(command)
}

// ---------------------------------------------------------------------------
// Probing and analysis
// ---------------------------------------------------------------------------

fn fraction(text: &str) -> f64 {
    let mut parts = text.split('/').map(|part| part.parse::<f64>().unwrap_or(0.0));
    let (top, bottom) = (parts.next().unwrap_or(0.0), parts.next().unwrap_or(1.0));
    if bottom > 0.0 { top / bottom } else { 0.0 }
}

pub(crate) fn probe(path: &str) -> Outcome<Value> {
    let path = source_file(path)?;
    let output = quiet_command(ffprobe()?)
        .args(["-v", "error", "-show_format", "-show_streams", "-of", "json"]).arg(&path).output()
        .map_err(|error| format!("Não foi possível iniciar o FFprobe: {error}"))?;
    let info: Value = serde_json::from_slice(&output.stdout).unwrap_or_default();
    let empty = Vec::new();
    let streams = info["streams"].as_array().unwrap_or(&empty);
    let cover = |stream: &&Value| stream["disposition"]["attached_pic"].as_i64() == Some(1);
    let video = streams.iter().filter(|stream| !cover(stream)).find(|stream| stream["codec_type"] == "video");
    let audio = streams.iter().find(|stream| stream["codec_type"] == "audio");
    if video.is_none() && audio.is_none() {
        return Err(format!("O arquivo não pôde ser lido: {}", tail(&String::from_utf8_lossy(&output.stderr), 400)));
    }
    let seconds = |value: &Value| value["duration"].as_str().and_then(|text| text.parse::<f64>().ok()).unwrap_or(0.0);
    let duration = [seconds(&info["format"]), video.map_or(0.0, seconds), audio.map_or(0.0, seconds)]
        .into_iter().find(|value| *value > 0.0).unwrap_or(0.0);
    let size = |key: &str| video.and_then(|stream| stream[key].as_u64()).unwrap_or(0);
    let (mut width, mut height) = (size("width"), size("height"));
    // Phones record sideways and add a rotation note; the decoder already applies it.
    let rotation = video.and_then(|stream| stream["side_data_list"].as_array())
        .and_then(|list| list.iter().find_map(|item| item["rotation"].as_f64())).unwrap_or(0.0);
    if (rotation.abs() % 180.0 - 90.0).abs() < 1.0 { std::mem::swap(&mut width, &mut height); }
    let format = video.and_then(|stream| stream["pix_fmt"].as_str()).unwrap_or("");
    let codec = video.and_then(|stream| stream["codec_name"].as_str()).unwrap_or("");
    let tagged_alpha = video.is_some_and(|stream| stream["tags"]["alpha_mode"] == "1");
    Ok(json!({
        "duration": duration, "width": width, "height": height,
        "fps": video.map_or(0.0, |stream| fraction(stream["avg_frame_rate"].as_str().unwrap_or("0/1"))),
        "hasVideo": video.is_some(), "hasAudio": audio.is_some(), "codec": codec,
        "alpha": tagged_alpha || ["rgba", "bgra", "argb", "abgr", "yuva", "gbrap", "ya8", "pal8"].iter().any(|name| format.starts_with(name)),
    }))
}

/// Loudness of an audio track, 50 readings per second. Each reading has two bytes: the
/// peak (linear) and the average level (0 = -60 dB or less, 255 = 0 dB).
const PEAKS_PER_SECOND: usize = 50;

fn peaks(path: &str) -> Outcome<Vec<u8>> {
    const RATE: usize = 8_000;
    let mut child = base_command(None)?.arg("-i").arg(source_file(path)?)
        .args(["-vn", "-ac", "1", "-ar", &RATE.to_string(), "-f", "s16le", "-"])
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()
        .map_err(|error| format!("Não foi possível iniciar o FFmpeg: {error}"))?;
    let mut reader = BufReader::with_capacity(1 << 16, child.stdout.take().ok_or("Sem saída do FFmpeg.")?);
    let mut window = vec![0_u8; RATE / PEAKS_PER_SECOND * 2];
    let mut levels = Vec::new();
    while reader.read_exact(&mut window).is_ok() {
        let samples = window.chunks_exact(2).map(|pair| f64::from(i16::from_le_bytes([pair[0], pair[1]])) / 32_768.0);
        let (peak, energy) = samples.fold((0.0_f64, 0.0), |(peak, energy), sample| (peak.max(sample.abs()), energy + sample * sample));
        let decibels = 10.0 * (energy / (window.len() / 2) as f64).max(1e-9).log10();
        levels.push((peak * 255.0).round() as u8);
        levels.push(((decibels + 60.0) / 60.0 * 255.0).clamp(0.0, 255.0) as u8);
    }
    let _ = child.wait();
    Ok(levels)
}

#[derive(Deserialize)]
struct RangeRequest { path: String, start: f64, duration: f64, #[serde(default)] job: Option<String> }

/// Seconds, inside the requested range, where the picture changes to another scene.
fn scenes(request: RangeRequest) -> Outcome<Value> {
    let scratch = Scratch::new()?;
    let mut command = base_command(Some(&scratch.0))?;
    command.args(["-ss", &request.start.to_string(), "-t", &request.duration.to_string(), "-i"]).arg(source_file(&request.path)?)
        .args(["-an", "-vf", "scale=320:-2,select='gt(scene,0.3)',metadata=print:file=cenas.txt", "-f", "null", "-"]);
    run(&mut command, request.job.as_deref(), request.duration, 0.0, 1.0)?;
    let report = fs::read_to_string(scratch.0.join("cenas.txt")).unwrap_or_default();
    let times = report.lines()
        .filter_map(|line| line.split("pts_time:").nth(1)?.split_whitespace().next()?.parse::<f64>().ok())
        .collect::<Vec<_>>();
    Ok(json!(times))
}

// ---------------------------------------------------------------------------
// Frames in
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct DecoderRequest { path: String, width: usize, height: usize, start: f64, fps: f64, #[serde(default)] alpha: bool }

/// One source being read frame by frame, always forward.
struct Decoder { child: Child, stdout: BufReader<ChildStdout>, frame: Vec<u8>, spare: Vec<u8>, next: u64, ended: bool }

impl Decoder {
    fn open(request: &DecoderRequest) -> Outcome<Self> {
        let (width, height) = (request.width / 2 * 2, request.height / 2 * 2);
        if width < 2 || height < 2 || width > 8192 || height > 8192 { return Err("Tamanho de quadro inválido.".into()); }
        let (size, format) = if request.alpha { (width * height * 4, "rgba") } else { (width * height * 3 / 2, "yuv420p") };
        let filter = format!(
            "fps={}:start_time=0,scale={width}:{height}:flags=bicubic:out_color_matrix=bt709:out_range=tv,format={format}",
            request.fps.clamp(1.0, 240.0)
        );
        let mut command = base_command(None)?;
        // FFmpeg's own VP9 decoder ignores transparency; libvpx keeps it.
        if request.alpha && request.path.to_lowercase().ends_with(".webm") { command.args(["-c:v", "libvpx-vp9"]); }
        let mut child = command.args(["-ss", &format!("{:.6}", request.start.max(0.0)), "-i"]).arg(source_file(&request.path)?)
            .args(["-an", "-sn", "-vf", &filter, "-f", "rawvideo", "-"])
            .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()
            .map_err(|error| format!("Não foi possível iniciar o FFmpeg: {error}"))?;
        let stdout = BufReader::with_capacity(1 << 20, child.stdout.take().ok_or("Sem saída do FFmpeg.")?);
        Ok(Self { child, stdout, frame: Vec::new(), spare: vec![0; size], next: 0, ended: false })
    }

    /// Frame number `index`; past the end, the last one that exists.
    fn frame(&mut self, index: u64) -> &[u8] {
        while !self.ended && self.next <= index {
            if self.stdout.read_exact(&mut self.spare).is_err() { self.ended = true; break; }
            if self.frame.len() != self.spare.len() { self.frame = vec![0; self.spare.len()]; }
            std::mem::swap(&mut self.frame, &mut self.spare);
            self.next += 1;
        }
        &self.frame
    }
}

impl Drop for Decoder {
    fn drop(&mut self) { let _ = self.child.kill(); let _ = self.child.wait(); }
}

// ---------------------------------------------------------------------------
// Frames out
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct EncoderRequest {
    path: String,
    width: u32,
    height: u32,
    fps: f64,
    /// `mp4`, `mov` or `gif`.
    format: String,
    /// `h264`, `h265` or `prores` (only in `mov`).
    #[serde(default)] codec: String,
    /// `cpu`, `nvenc`, `qsv` or `amf`.
    #[serde(default)] device: String,
    /// 16 (best) to 34 (smallest).
    #[serde(default)] quality: u32,
    /// Megabits per second; 0 lets the quality decide.
    #[serde(default)] rate: u32,
    #[serde(default)] audio: Option<String>,
    /// Source files of the project: the export never writes over one of them.
    #[serde(default)] sources: Vec<String>,
}

struct Encoder { child: Child, stdin: Option<ChildStdin>, errors: Option<JoinHandle<String>>, partial: PathBuf, output: PathBuf, size: usize, frames: u64, fps: f64 }

/// `rate`: megabits per second, or 0 to let the quality decide the size.
fn video_codec_args(codec: &str, device: &str, quality: u32, rate: u32) -> Vec<String> {
    if codec == "prores" { return ["-c:v", "prores_ks", "-profile:v", "3", "-vendor", "apl0", "-pix_fmt", "yuv422p10le"].map(String::from).to_vec(); }
    let quality = quality.clamp(14, 36).to_string();
    let hevc = codec == "h265";
    let (name, options): (&str, Vec<&str>) = match (device, hevc) {
        ("nvenc", false) => ("h264_nvenc", vec!["-preset", "p5", "-rc", "vbr", "-cq", &quality, "-b:v", "0"]),
        ("nvenc", true) => ("hevc_nvenc", vec!["-preset", "p5", "-rc", "vbr", "-cq", &quality, "-b:v", "0"]),
        ("qsv", false) => ("h264_qsv", vec!["-preset", "medium", "-global_quality", &quality]),
        ("qsv", true) => ("hevc_qsv", vec!["-preset", "medium", "-global_quality", &quality]),
        ("amf", false) => ("h264_amf", vec!["-quality", "quality", "-rc", "cqp", "-qp_i", &quality, "-qp_p", &quality]),
        ("amf", true) => ("hevc_amf", vec!["-quality", "quality", "-rc", "cqp", "-qp_i", &quality, "-qp_p", &quality]),
        (_, true) => ("libx265", vec!["-preset", "fast", "-crf", &quality, "-x265-params", "log-level=error"]),
        _ => ("libx264", vec!["-preset", "veryfast", "-crf", &quality]),
    };
    let mut result = vec!["-c:v".to_string(), name.into()];
    if rate == 0 { result.extend(options.into_iter().map(String::from)); } else {
        let rate = rate.clamp(1, 200);
        let mode: &[&str] = match device { "nvenc" => &["-preset", "p5", "-rc", "vbr"], "qsv" => &["-preset", "medium"], "amf" => &["-quality", "quality", "-rc", "vbr_peak"], _ if hevc => &["-preset", "fast", "-x265-params", "log-level=error"], _ => &["-preset", "veryfast"] };
        result.extend(mode.iter().map(ToString::to_string));
        result.extend(["-b:v".into(), format!("{rate}M"), "-maxrate".into(), format!("{}M", rate + rate.div_ceil(2)), "-bufsize".into(), format!("{}M", rate * 2)]);
    }
    result.extend(["-pix_fmt", "yuv420p"].map(String::from));
    if hevc { result.extend(["-tag:v", "hvc1"].map(String::from)); }
    result
}

/// A destination that cannot destroy a source, written beside its final name and swapped at the end.
fn destination(path: &str, sources: &[String]) -> Outcome<(PathBuf, PathBuf)> {
    let requested = PathBuf::from(path);
    let name = requested.file_name().ok_or("Escolha um nome para o arquivo de saída.")?;
    let folder = requested.parent().filter(|path| !path.as_os_str().is_empty()).unwrap_or(Path::new("."));
    fs::create_dir_all(folder).map_err(|error| format!("Não foi possível criar a pasta de destino: {error}"))?;
    let folder = real_path(folder).map_err(|error| format!("Não foi possível acessar a pasta de destino: {error}"))?;
    let output = folder.join(name);
    if let Ok(existing) = real_path(&output) {
        if sources.iter().any(|source| real_path(source).is_ok_and(|source| source == existing)) {
            return Err("O destino escolhido é um dos arquivos originais do projeto. Escolha outro nome para não perder o original.".into());
        }
    }
    let extension = output.extension().and_then(|value| value.to_str()).unwrap_or("mp4");
    let partial = folder.join(format!(".edit-master-{}.{extension}", Uuid::new_v4()));
    Ok((partial, output))
}

fn swap_into_place(partial: &Path, output: &Path) -> Outcome<()> {
    fs::rename(partial, output).map_err(|error| format!(
        "Não foi possível salvar em {}. Se o arquivo estiver aberto em outro programa, feche e tente de novo: {error}", output.display()
    ))
}

impl Encoder {
    fn open(request: &EncoderRequest) -> Outcome<Self> {
        let (width, height) = (request.width / 2 * 2, request.height / 2 * 2);
        let (partial, output) = destination(&request.path, &request.sources)?;
        let mut command = base_command(None)?;
        command.args(["-f", "rawvideo", "-pix_fmt", "yuv420p", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
            "-s", &format!("{width}x{height}"), "-r", &request.fps.to_string(), "-i", "-"]);
        if request.format == "gif" {
            command.args(["-filter_complex", "[0:v]split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4", "-loop", "0"]);
        } else {
            if let Some(audio) = &request.audio {
                command.arg("-i").arg(source_file(audio)?).args(["-map", "0:v", "-map", "1:a"]).args(if request.codec == "prores" { ["-c:a", "pcm_s16le", "-ar", "48000"] } else { ["-c:a", "aac", "-b:a", "256k"] });
            }
            command.args(video_codec_args(&request.codec, &request.device, request.quality, request.rate));
            command.args(["-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart"]);
        }
        let mut child = command.arg(&partial).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn()
            .map_err(|error| format!("Não foi possível iniciar o FFmpeg: {error}"))?;
        let errors = collect_errors(&mut child);
        let stdin = child.stdin.take();
        Ok(Self { child, stdin, errors, partial, output, size: (width * height * 3 / 2) as usize, frames: 0, fps: request.fps })
    }

    fn write(&mut self, frame: &[u8]) -> Outcome<()> {
        if frame.len() != self.size { return Err(format!("Quadro com {} bytes; o esperado era {}.", frame.len(), self.size)); }
        let sent = self.stdin.as_mut().is_some_and(|stdin| stdin.write_all(frame).is_ok());
        if !sent { return Err(self.failure()); }
        self.frames += 1;
        Ok(())
    }

    fn failure(&mut self) -> String {
        self.stdin = None;
        let _ = self.child.wait();
        let details = self.errors.take().and_then(|thread| thread.join().ok()).unwrap_or_default();
        format!("A exportação falhou: {}", tail(&details, 1_200))
    }

    fn finish(mut self) -> Outcome<Value> {
        self.stdin = None;
        let status = self.child.wait().map_err(|error| format!("O FFmpeg foi interrompido: {error}"))?;
        if !status.success() { return Err(self.failure()); }
        let expected = self.frames as f64 / self.fps;
        let info = probe(&self.partial.to_string_lossy())?;
        let duration = info["duration"].as_f64().unwrap_or(0.0);
        if (duration - expected).abs() > (expected * 0.02).max(0.5) {
            return Err(format!("O arquivo saiu com {duration:.2}s, mas a montagem tem {expected:.2}s. Nada foi salvo."));
        }
        swap_into_place(&self.partial, &self.output)?;
        let bytes = fs::metadata(&self.output).map_or(0, |data| data.len());
        Ok(json!({ "path": self.output.to_string_lossy(), "duration": duration, "bytes": bytes, "hasAudio": info["hasAudio"] }))
    }
}

impl Drop for Encoder {
    fn drop(&mut self) {
        self.stdin = None;
        if self.child.try_wait().ok().flatten().is_none() { let _ = self.child.kill(); }
        let _ = self.child.wait();
        let _ = fs::remove_file(&self.partial);
    }
}

/// Graphics card encoders that really work on this computer.
fn encoders() -> Outcome<Value> {
    let program = ffmpeg()?;
    let mut found = Vec::new();
    for device in ["nvenc", "qsv", "amf"] {
        for codec in ["h264", "h265"] {
            let output = quiet_command(&program).args(["-hide_banner", "-v", "error", "-f", "lavfi", "-i", "color=black:s=640x360:r=30:d=0.2"])
                .args(video_codec_args(codec, device, 24, 0)).args(["-f", "null", "-"]).stdin(Stdio::null()).output();
            let (problem, detail) = match &output {
                Ok(output) if output.status.success() => Default::default(),
                Ok(output) => why_not(&String::from_utf8_lossy(&output.stderr)),
                Err(error) => ("O FFmpeg não abriu.".into(), error.to_string()),
            };
            found.push(json!({ "device": device, "codec": codec, "works": problem.is_empty(), "problem": problem, "detail": detail }));
        }
    }
    Ok(json!(found))
}

/// Why the card refused, in plain words, and the line of FFmpeg that says so.
fn why_not(errors: &str) -> (String, String) {
    let lines: Vec<&str> = errors.lines().map(|line| line.rsplit_once("] ").map_or(line, |(_, text)| text).trim()).filter(|line| !line.is_empty()).collect();
    let telling = ["Cannot load", "driver", "Driver", "No capable", "No NVENC", "not supported", "unsupported", "DLL", "Failed to", "Error creating", "failed"];
    let line: String = telling.iter().find_map(|word| lines.iter().find(|line| line.contains(word))).or_else(|| lines.first()).copied().unwrap_or("sem resposta").chars().take(200).collect();
    let small = line.to_lowercase();
    let plain = if ["cannot load", "dll", "mfx session", "failed to open"].iter().any(|word| small.contains(word)) { "Este computador não tem esta placa, ou o driver dela não está instalado." }
        else if small.contains("driver") { "O driver desta placa é antigo para converter vídeo. Atualize o driver e tente de novo." }
        else if ["capable", "not supported", "unsupported", "no nvenc"].iter().any(|word| small.contains(word)) { "Esta placa não tem conversor para este formato." }
        else { "A placa respondeu com um erro." };
    (plain.into(), line)
}

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------

#[derive(Deserialize, Clone)]
struct AudioSegment {
    path: String,
    /// Position in the source and seconds read from it.
    start: f64,
    duration: f64,
    speed: f64,
    /// Position in the montage.
    at: f64,
    /// Volume over the segment: (seconds in the montage from its start, gain).
    volume: Vec<(f64, f64)>,
    #[serde(default)] low: f64,
    #[serde(default)] mid: f64,
    #[serde(default)] high: f64,
}

#[derive(Deserialize)]
struct MixRequest {
    segments: Vec<AudioSegment>,
    duration: f64,
    /// Empty: a temporary WAV used by the video encoder.
    #[serde(default)] path: String,
    #[serde(default)] sources: Vec<String>,
    #[serde(default)] job: Option<String>,
}

fn atempo_chain(speed: f64) -> String {
    let mut remaining = speed.clamp(0.05, 100.0);
    let mut filters = Vec::new();
    while remaining < 0.5 - f64::EPSILON { filters.push("atempo=0.5".to_string()); remaining /= 0.5; }
    filters.push(format!("atempo={remaining:.6}"));
    filters.join(",")
}

/// FFmpeg expression of a piecewise line, as a balanced tree of choices. FFmpeg refuses both a flat sum
/// of more than 96 parts and `if`s nested one inside the other; the tree of one hour is 17 levels deep.
fn envelope(points: &[(f64, f64)]) -> String {
    fn tree(points: &[(f64, f64)], text: &mut String) {
        match points {
            [] => text.push('1'),
            [only] => { let _ = write!(text, "{:.4}", only.1); }
            [from, to] => {
                let _ = write!(text, "{:.4}", from.1);
                let change = to.1 - from.1;
                if change.abs() >= 5e-5 { let _ = write!(text, "+({change:.4})*clip((t-({:.4}))/{:.4},0,1)", from.0, (to.0 - from.0).max(0.0001)); }
            }
            _ => {
                let middle = points.len() / 2;
                let _ = write!(text, "if(lt(t,{:.4}),", points[middle].0);
                tree(&points[..=middle], text);
                text.push(',');
                tree(&points[middle..], text);
                text.push(')');
            }
        }
    }
    // The points in the middle of a straight stretch say nothing.
    let mut kept: Vec<(f64, f64)> = Vec::with_capacity(points.len());
    for (index, point) in points.iter().enumerate() {
        if let (Some(last), Some(next)) = (kept.last(), points.get(index + 1)) {
            let share = (point.0 - last.0) / (next.0 - last.0).max(1e-9);
            if (last.1 + (next.1 - last.1) * share - point.1).abs() < 1e-7 { continue; }
        }
        kept.push(*point);
    }
    let mut text = String::new();
    tree(&kept, &mut text);
    text
}

fn segment_filter(segment: &AudioSegment) -> String {
    let mut chain = format!(
        "atrim=duration={:.6},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo",
        segment.duration
    );
    if (segment.speed - 1.0).abs() > 1e-4 { let _ = write!(chain, ",{}", atempo_chain(segment.speed)); }
    // Same centres and slopes as the monitor (see EQ_BANDS in the interface).
    for (gain, filter) in [(segment.low, "bass=f=200:t=s:w=1"), (segment.mid, "equalizer=f=1000:t=q:w=0.9"), (segment.high, "treble=f=4000:t=s:w=1")] {
        if gain.abs() > 0.05 { let _ = write!(chain, ",{filter}:g={gain:.2}"); }
    }
    let _ = write!(chain, ",asetnsamples=n=480:p=0,volume='{}':eval=frame", envelope(&segment.volume));
    let _ = write!(chain, ",adelay=delays={}S:all=1", (segment.at.max(0.0) * 48_000.0).round() as u64);
    chain
}

/// Mix the audio of the montage. Windows limits a command line to 32 KB, so long
/// montages are mixed in groups.
fn mix(request: MixRequest) -> Outcome<Value> {
    const GROUP: usize = 24;
    let duration = request.duration.max(0.05);
    let scratch = Scratch::new()?;
    let job = request.job.as_deref();
    let groups = request.segments.chunks(GROUP).collect::<Vec<_>>();
    let mut parts = Vec::new();
    for (number, group) in groups.iter().enumerate() {
        let mut command = base_command(Some(&scratch.0))?;
        // Silence of the exact length underneath. `apad` would do, but in FFmpeg 8.1 it sometimes adds nothing.
        let mut graph = format!("anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration={duration:.6}[quiet];");
        let mut labels = String::from("[quiet]");
        for (index, segment) in group.iter().enumerate() {
            command.args(["-ss", &format!("{:.6}", segment.start.max(0.0)), "-t", &format!("{:.6}", segment.duration + 0.05), "-vn", "-i"]).arg(source_file(&segment.path)?);
            let _ = write!(graph, "[{index}:a:0]{}[s{index}];", segment_filter(segment));
            let _ = write!(labels, "[s{index}]");
        }
        let _ = write!(graph, "{labels}amix=inputs={}:duration=first:dropout_transition=0:normalize=0,atrim=duration={duration:.6}[out]", group.len() + 1);
        fs::write(scratch.0.join("mistura.txt"), graph).map_err(|error| format!("Não foi possível preparar a mixagem: {error}"))?;
        let name = format!("parte-{number}.wav");
        command.args([graph_file_option()?, "mistura.txt", "-map", "[out]", "-t", &format!("{duration:.6}"), "-c:a", "pcm_f32le", "-rf64", "auto", &name]);
        run(&mut command, job, duration, number as f64 / groups.len() as f64 * 0.9, (number + 1) as f64 / groups.len() as f64 * 0.9)?;
        parts.push(name);
    }
    let mut command = base_command(Some(&scratch.0))?;
    if parts.is_empty() {
        command.args(["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"]);
    }
    for part in &parts { command.args(["-i", part]); }
    let count = parts.len().max(1);
    let labels = (0..count).map(|index| format!("[{index}:a]")).collect::<String>();
    // The limiter only acts on peaks, so the chosen volumes are kept.
    let graph = format!("{labels}amix=inputs={count}:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.97:level=0,atrim=duration={duration:.6}[out]");
    command.args(["-filter_complex", &graph, "-map", "[out]", "-t", &format!("{duration:.6}")]);
    if request.path.is_empty() {
        let output = std::env::temp_dir().join(format!("edit-master-audio-{}.wav", Uuid::new_v4()));
        run(command.args(["-c:a", "pcm_s16le", "-rf64", "auto"]).arg(&output), job, duration, 0.9, 1.0)?;
        return Ok(json!({ "path": output.to_string_lossy() }));
    }
    let (partial, output) = destination(&request.path, &request.sources)?;
    let codec: &[&str] = match output.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "mp3" => &["-c:a", "libmp3lame", "-b:a", "320k"],
        "wav" => &["-c:a", "pcm_s16le"],
        "flac" => &["-c:a", "flac"],
        "m4a" | "aac" => &["-c:a", "aac", "-b:a", "256k"],
        "ogg" => &["-c:a", "libvorbis", "-q:a", "7"],
        _ => return Err("Escolha MP3, WAV, FLAC, M4A ou OGG para o áudio.".into()),
    };
    let result = run(command.args(codec).arg(&partial), job, duration, 0.9, 1.0).and_then(|()| swap_into_place(&partial, &output));
    let _ = fs::remove_file(&partial);
    result.map(|()| json!({ "path": output.to_string_lossy() }))
}

/// `-filter_complex_script` became `-/filter_complex` in FFmpeg 7.
fn graph_file_option() -> Outcome<&'static str> {
    static OPTION: Mutex<Option<(PathBuf, &'static str)>> = Mutex::new(None);
    let program = ffmpeg()?;
    let mut known = lock(&OPTION);
    if let Some((_, option)) = known.as_ref().filter(|(path, _)| *path == program) { return Ok(option); }
    let version = quiet_command(&program).arg("-version").output().ok()
        .map(|output| String::from_utf8_lossy(&output.stdout).into_owned()).unwrap_or_default();
    let major = version.split_whitespace().nth(2)
        .and_then(|value| value.trim_start_matches('n').split(['.', '-']).next())
        .and_then(|value| value.parse::<u32>().ok());
    let option = if matches!(major, Some(major) if major < 7) { "-filter_complex_script" } else { "-/filter_complex" };
    *known = Some((program, option));
    Ok(option)
}

// ---------------------------------------------------------------------------
// Processed copies
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
#[serde(default)]
struct Processing { reverse: bool, stabilize: f64, smooth: f64, clean: f64, denoise: bool, normalize: bool, voice: String }

impl Default for Processing {
    fn default() -> Self { Self { reverse: false, stabilize: 0.0, smooth: 0.0, clean: 0.0, denoise: false, normalize: false, voice: String::new() } }
}

#[derive(Deserialize)]
struct BakeRequest { path: String, start: f64, duration: f64, video: bool, audio: bool, steps: Processing, #[serde(default)] job: Option<String> }

fn voice_filter(name: &str) -> Outcome<&'static str> {
    Ok(match name {
        "" => "",
        "grave" => "aresample=48000,asetrate=48000*0.8,aresample=48000,atempo=1.25",
        "aguda" => "aresample=48000,asetrate=48000*1.35,aresample=48000,atempo=0.740741",
        "monstro" => "aresample=48000,asetrate=48000*0.62,aresample=48000,atempo=1.612903,aecho=0.8:0.7:40:0.3",
        "robo" => "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75",
        "telefone" => "highpass=f=400,lowpass=f=3200,acompressor=threshold=0.1:ratio=6,volume=1.6",
        "eco" => "aecho=0.8:0.75:260|520:0.4|0.2",
        "caverna" => "aecho=0.8:0.85:60|110|190|280:0.5|0.4|0.3|0.2",
        _ => return Err("Efeito de voz desconhecido.".into()),
    })
}

/// Short distance between keyframes, so that the monitor can jump anywhere quickly.
const EDITING_CODEC: [&str; 12] = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-g", "12", "-pix_fmt", "yuv420p", "-video_track_timescale", "90000"];

/// Copy the used part of a clip with reverse, stabilisation, slow motion and audio treatments applied.
fn bake(request: BakeRequest) -> Outcome<Value> {
    let source = source_file(&request.path)?;
    let steps = &request.steps;
    let scratch = Scratch::new()?;
    let job = request.job.as_deref();
    let range = ["-ss".to_string(), format!("{:.6}", request.start.max(0.0)), "-t".into(), format!("{:.6}", request.duration), "-i".into()];
    let mut stage = 0.0;
    let stages = 1.0 + if steps.stabilize > 0.0 { 1.0 } else { 0.0 } + if steps.reverse && request.video { 1.0 } else { 0.0 };

    let mut picture = Vec::new();
    // Grain confuses the other two treatments, so it goes first. Fast enough for a weak computer.
    if request.video && steps.clean > 0.0 {
        let force = steps.clean.clamp(1.0, 100.0) / 25.0;
        picture.push(format!("hqdn3d={:.2}:{:.2}:{:.2}:{:.2}", 1.5 * force, 1.2 * force, 2.5 * force, 2.2 * force));
    }
    if request.video && steps.stabilize > 0.0 {
        let mut command = base_command(Some(&scratch.0))?;
        command.args(&range).arg(&source).args(["-an", "-vf", "vidstabdetect=shakiness=8:accuracy=12:result=tremor.trf", "-f", "null", "-"]);
        run(&mut command, job, request.duration, 0.0, 1.0 / stages)?;
        stage += 1.0;
        picture.push(format!("vidstabtransform=input=tremor.trf:smoothing={}:zoomspeed=0.1:optzoom=2,unsharp=5:5:0.5:3:3:0.3", (steps.stabilize.clamp(1.0, 100.0) * 0.6).round().max(5.0)));
    }
    if request.video && steps.smooth > 0.0 {
        // Invents the frames that a slow clip needs to look fluid.
        picture.push(format!("minterpolate=fps={}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1", steps.smooth.clamp(48.0, 240.0).round()));
    }
    let mut sound = Vec::new();
    if steps.denoise { sound.push("highpass=f=70,afftdn=nr=20:nf=-40:tn=1".to_string()); }
    let voice = voice_filter(&steps.voice)?;
    // An echo goes on after the end; the copy must keep the length of the clip.
    if !voice.is_empty() { sound.push(voice.into()); sound.push(format!("atrim=duration={:.6}", request.duration)); }
    if steps.normalize { sound.push("loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000".into()); }
    if steps.reverse { sound.push("areverse".into()); }

    let extension = if request.video { "mp4" } else { "wav" };
    let straight = scratch.0.join(format!("direto.{extension}"));
    let mut command = base_command(Some(&scratch.0))?;
    command.args(&range).arg(&source);
    if request.video {
        if !picture.is_empty() { command.args(["-vf", &picture.join(",")]); }
        command.args(["-map", "0:v:0"]).args(EDITING_CODEC);
    } else { command.arg("-vn"); }
    if request.audio {
        command.args(["-map", "0:a:0"]);
        if !sound.is_empty() { command.args(["-af", &sound.join(",")]); }
        command.args(if request.video { ["-c:a", "aac", "-b:a", "256k"] } else { ["-c:a", "pcm_s16le", "-ar", "48000"] });
    }
    run(command.arg(&straight), job, request.duration, stage / stages, (stage + 1.0) / stages)?;
    stage += 1.0;

    let mut result = straight.clone();
    if request.video && steps.reverse {
        result = scratch.0.join("reverso.mp4");
        reverse_picture(&scratch.0, &straight, &result, request.audio, request.duration, |share| {
            let Some(job) = job else { return Ok(()) };
            let mut jobs = lock(&JOBS);
            let state = jobs.entry(job.into()).or_default();
            state.progress = (stage + share) / stages;
            if state.cancelled { Err("CANCELADO".into()) } else { Ok(()) }
        })?;
    }
    keep_derived(&result, extension)
}

/// The `reverse` filter keeps every frame in memory, so the picture is reversed in short
/// pieces that are joined from the last to the first.
fn reverse_picture(folder: &Path, input: &Path, output: &Path, audio: bool, duration: f64, mut advance: impl FnMut(f64) -> Outcome<()>) -> Outcome<()> {
    const PIECE: f64 = 1.5;
    let count = (duration / PIECE).ceil().max(1.0) as usize;
    let mut list = String::new();
    for (done, index) in (0..count).rev().enumerate() {
        advance(done as f64 / count as f64)?;
        let name = format!("peca-{index}.mp4");
        let mut command = base_command(Some(folder))?;
        command.args(["-ss", &format!("{:.6}", index as f64 * PIECE), "-t", &format!("{PIECE:.6}"), "-i"]).arg(input)
            .args(["-an", "-vf", "reverse,setpts=PTS-STARTPTS"]).args(EDITING_CODEC).arg(&name);
        run(&mut command, None, PIECE, 0.0, 1.0)?;
        // The last piece may be shorter than one frame and come out empty.
        if fs::metadata(folder.join(&name)).is_ok_and(|data| data.len() > 1_000) { let _ = writeln!(list, "file '{name}'"); }
    }
    fs::write(folder.join("pecas.txt"), list).map_err(|error| format!("Não foi possível montar o vídeo reverso: {error}"))?;
    let mut command = base_command(Some(folder))?;
    command.args(["-f", "concat", "-safe", "0", "-i", "pecas.txt"]);
    if audio { command.arg("-i").arg(input).args(["-map", "0:v", "-map", "1:a"]); }
    run(command.args(["-c", "copy"]).arg(output), None, duration, 0.0, 1.0)
}

fn keep_derived(file: &Path, extension: &str) -> Outcome<Value> {
    let target = paths().derived.join(format!("{}.{extension}", Uuid::new_v4()));
    fs::rename(file, &target).or_else(|_| fs::copy(file, &target).map(|_| ()))
        .map_err(|error| format!("Não foi possível guardar o arquivo processado: {error}"))?;
    let bytes = fs::metadata(&target).map_or(0, |data| data.len());
    let mut info = probe(&target.to_string_lossy())?;
    info["path"] = json!(target.to_string_lossy());
    info["bytes"] = json!(bytes);
    Ok(info)
}

/// Proxy, a small copy for the monitor: big videos and formats that the WebView cannot play.
fn proxy(request: RangeRequest) -> Outcome<Value> {
    let scratch = Scratch::new()?;
    let output = scratch.0.join("leve.mp4");
    let mut command = base_command(Some(&scratch.0))?;
    command.arg("-i").arg(source_file(&request.path)?)
        .args(["-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale='if(gt(iw,ih),-2,min(iw,540))':'if(gt(iw,ih),min(ih,540),-2)',format=yuv420p",
            "-c:v", "libx264", "-preset", "ultrafast", "-crf", "24", "-g", "15", "-c:a", "aac", "-b:a", "160k"]).arg(&output);
    run(&mut command, request.job.as_deref(), request.duration, 0.0, 1.0)?;
    keep_derived(&output, "mp4")
}

// ---------------------------------------------------------------------------
// Voices, fonts and transcription
// ---------------------------------------------------------------------------

#[cfg(target_os = "windows")]
fn powershell(script: &str, folder: &Path) -> Outcome<String> {
    let file = folder.join("comando.ps1");
    // With the byte order mark, Windows PowerShell reads the accents correctly.
    fs::write(&file, format!("\u{feff}[Console]::OutputEncoding=[Text.Encoding]::UTF8\n$ErrorActionPreference='Stop'\n{script}"))
        .map_err(|error| format!("Não foi possível preparar o comando do Windows: {error}"))?;
    let output = quiet_command("powershell.exe").args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"]).arg(&file)
        .current_dir(folder).output().map_err(|error| format!("Não foi possível falar com o Windows: {error}"))?;
    if !output.status.success() { return Err(format!("O Windows recusou o comando: {}", tail(&String::from_utf8_lossy(&output.stderr), 400))); }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

/// Font families installed on this computer.
fn fonts() -> Outcome<Value> {
    #[cfg(target_os = "windows")]
    let list = {
        let scratch = Scratch::new()?;
        powershell("Add-Type -AssemblyName System.Drawing\n(New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }", &scratch.0)?
    };
    #[cfg(not(target_os = "windows"))]
    let list = quiet_command("fc-list").args([":", "family"]).output()
        .map(|output| String::from_utf8_lossy(&output.stdout).replace(',', "\n")).unwrap_or_default();
    let mut names = list.lines().map(|name| name.trim().replace('\\', "")).filter(|name| !name.is_empty()).collect::<Vec<_>>();
    names.sort_by_key(|name| name.to_lowercase());
    names.dedup();
    Ok(json!(names))
}

/// Voices that Windows already has. Everything runs on this computer.
fn voices() -> Outcome<Value> {
    #[cfg(target_os = "windows")]
    {
        let scratch = Scratch::new()?;
        let list = powershell("Add-Type -AssemblyName System.Speech\n(New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Name + '|' + $_.VoiceInfo.Culture.Name }", &scratch.0)?;
        let voices = list.lines().filter_map(|line| line.trim().split_once('|'))
            .map(|(name, language)| json!({ "name": name, "language": language })).collect::<Vec<_>>();
        Ok(json!(voices))
    }
    #[cfg(not(target_os = "windows"))]
    Ok(json!([]))
}

#[derive(Deserialize)]
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
struct SpeakRequest { text: String, voice: String, rate: i32 }

fn speak(request: SpeakRequest) -> Outcome<Value> {
    if request.text.trim().is_empty() { return Err("Escreva o texto que será falado.".into()); }
    #[cfg(target_os = "windows")]
    {
        let scratch = Scratch::new()?;
        // The text and the voice travel in files, never inside the script.
        for (name, content) in [("texto.txt", &request.text), ("voz.txt", &request.voice)] {
            fs::write(scratch.0.join(name), content).map_err(|error| format!("Não foi possível preparar o texto: {error}"))?;
        }
        powershell(&format!(
            "Add-Type -AssemblyName System.Speech\n$fala = New-Object System.Speech.Synthesis.SpeechSynthesizer\n\
             $pasta = $PSScriptRoot\n$voz = [IO.File]::ReadAllText((Join-Path $pasta 'voz.txt'))\nif ($voz) {{ $fala.SelectVoice($voz) }}\n$fala.Rate = {}\n\
             $formato = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(44100, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)\n\
             $fala.SetOutputToWaveFile((Join-Path $pasta 'fala.wav'), $formato)\n$fala.Speak([IO.File]::ReadAllText((Join-Path $pasta 'texto.txt')))\n$fala.Dispose()",
            request.rate.clamp(-10, 10)
        ), &scratch.0)?;
        keep_derived(&scratch.0.join("fala.wav"), "wav")
    }
    #[cfg(not(target_os = "windows"))]
    Err("A leitura de texto usa as vozes do Windows.".into())
}

#[derive(Deserialize)]
struct WordsRequest { path: String, start: f64, duration: f64, whisper: String, model: String, language: String, #[serde(default)] prompt: String, #[serde(default)] job: Option<String> }

/// Transcription with the time of every word, as SRT with one word per cue.
/// On Windows, whisper.cpp cannot open a model in a folder with accents, such as `C:\\Users\\João`.
/// The model gets a plain name beside the sound: a link when both are on the same disk, else a copy.
fn plain_model(model: PathBuf, folder: &Path) -> Outcome<PathBuf> {
    if model.to_str().is_some_and(str::is_ascii) { return Ok(model); }
    let plain = folder.join("modelo.bin");
    if fs::hard_link(&model, &plain).is_err() { fs::copy(&model, &plain).map_err(|error| format!("Não foi possível preparar o modelo do Whisper: {error}"))?; }
    Ok(PathBuf::from("modelo.bin"))
}

fn words(request: WordsRequest) -> Outcome<Value> {
    let (whisper, model) = (PathBuf::from(&request.whisper), PathBuf::from(&request.model));
    if !whisper.is_file() || !model.is_file() {
        return Err("O Whisper não está instalado. Instale em Configurações, Componentes.".into());
    }
    let scratch = Scratch::new()?;
    let mut command = base_command(Some(&scratch.0))?;
    command.args(["-ss", &request.start.to_string(), "-t", &request.duration.to_string(), "-i"]).arg(source_file(&request.path)?)
        .args(["-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "fala.wav"]);
    run(&mut command, request.job.as_deref(), request.duration, 0.0, 0.1)?;
    let model = plain_model(model, &scratch.0)?;
    let threads = std::thread::available_parallelism().map_or(4, |count| count.get().clamp(1, 8)).to_string();
    let mut child = quiet_command(&whisper).arg("-m").arg(&model)
        .args(["-f", "fala.wav", "-osrt", "-of", "palavras", "-ml", "1", "-sow", "-pp", "-t", &threads, "-l", if request.language.is_empty() { "auto" } else { &request.language }])
        // Whisper leaves hesitations out unless an example shows that they matter.
        .args(if request.prompt.is_empty() { vec![] } else { vec!["--prompt", &request.prompt] })
        .current_dir(&scratch.0).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|error| format!("Não foi possível iniciar o Whisper: {error}"))?;
    let share = Arc::new(AtomicU32::new(0));
    let notes = child.stderr.take().map(|stderr| { let share = share.clone(); std::thread::spawn(move || {
        let (mut reader, mut line, mut all) = (std::io::BufReader::new(stderr), Vec::new(), String::new());
        while std::io::BufRead::read_until(&mut reader, b'\n', &mut line).unwrap_or(0) > 0 {
            let text = String::from_utf8_lossy(&line).into_owned();
            if let Some(value) = text.split("progress =").nth(1).and_then(|rest| rest.trim().trim_end_matches('%').trim().parse().ok()) { share.store(value, Ordering::Relaxed); } else { all.push_str(&text); }
            line.clear();
        }
        all
    }) });
    let status = loop {
        if let Err(error) = report(request.job.as_deref(), 0.1 + 0.9 * f64::from(share.load(Ordering::Relaxed).min(100)) / 100.0) { let _ = child.kill(); let _ = child.wait(); return Err(error); }
        if let Some(status) = child.try_wait().map_err(|error| error.to_string())? { break status; }
        std::thread::sleep(std::time::Duration::from_millis(120));
    };
    let notes = notes.and_then(|notes| notes.join().ok()).unwrap_or_default();
    if !status.success() { return Err(format!("O Whisper não conseguiu transcrever: {}", tail(&notes, 500))); }
    let text = fs::read(scratch.0.join("palavras.srt")).map_err(|error| format!("O Whisper terminou sem gerar a transcrição: {error}"))?;
    Ok(json!(String::from_utf8_lossy(&text)))
}

// ---------------------------------------------------------------------------
// Small files
// ---------------------------------------------------------------------------

/// Text files the interface may read or write where the person chose.
fn text_file(path: &str, reading: bool) -> Outcome<PathBuf> {
    let path = PathBuf::from(path);
    let allowed: &[&str] = if reading { &["cube", "srt", "txt", "emtema", "emestilo", "glsl", "frag", "js"] } else { &["cube", "srt", "txt", "emtema", "emestilo", "glsl", "frag"] };
    let extension = path.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
    if allowed.contains(&extension.as_str()) { Ok(path) } else { Err("Tipo de arquivo não permitido.".into()) }
}

fn clean_name(name: &str) -> Outcome<String> {
    let name = name.chars().filter(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | ' ')).take(80).collect::<String>();
    let name = name.trim().to_string();
    if name.is_empty() { Err("Nome inválido.".into()) } else { Ok(name) }
}

fn drawer(bucket: &str) -> Outcome<PathBuf> { Ok(paths().data.join(clean_name(bucket)?)) }

fn store_write(bucket: &str, name: &str, text: &str, keep: usize) -> Outcome<Value> {
    let folder = drawer(bucket)?;
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta de dados: {error}"))?;
    let partial = folder.join(format!("{}.tmp", Uuid::new_v4()));
    let target = folder.join(format!("{}.json", clean_name(name)?));
    fs::write(&partial, text).and_then(|()| fs::rename(&partial, target))
        .map_err(|error| { let _ = fs::remove_file(&partial); format!("Não foi possível guardar os dados: {error}") })?;
    if keep > 0 {
        for old in store_list(bucket)?.as_array().into_iter().flatten().skip(keep) {
            let _ = fs::remove_file(folder.join(format!("{}.json", old["name"].as_str().unwrap_or_default())));
        }
    }
    Ok(Value::Null)
}

/// Newest first.
fn store_list(bucket: &str) -> Outcome<Value> {
    let mut items = fs::read_dir(drawer(bucket)?).into_iter().flatten().flatten()
        .filter(|entry| entry.path().extension().is_some_and(|value| value == "json"))
        .map(|entry| {
            let modified = entry.metadata().and_then(|data| data.modified()).ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |time| time.as_millis() as u64);
            (modified, entry.path().file_stem().unwrap_or_default().to_string_lossy().into_owned())
        }).collect::<Vec<_>>();
    items.sort_by(|left, right| right.cmp(left));
    Ok(json!(items.into_iter().map(|(modified, name)| json!({ "name": name, "modified": modified })).collect::<Vec<_>>()))
}

/// The library that came with the program and the sounds the person keeps, newest first.
fn sounds() -> Outcome<Value> {
    let mut own = fs::read_dir(own_sounds()).into_iter().flatten().flatten()
        .filter(|entry| entry.path().is_file())
        .map(|entry| (entry.metadata().and_then(|data| data.created().or_else(|_| data.modified())).ok(), entry.path())).collect::<Vec<_>>();
    own.sort_by(|left, right| right.cmp(left));
    Ok(json!({
        "folder": lock(&LIBRARY).to_string_lossy(),
        "own": own.into_iter().map(|(_, path)| json!({ "name": path.file_stem().unwrap_or_default().to_string_lossy(), "path": path.to_string_lossy() })).collect::<Vec<_>>(),
    }))
}

/// What this computer has, to recommend a performance profile. Nothing leaves the program.
fn machine() -> Value {
    #[cfg(target_os = "windows")]
    let bytes = {
        #[repr(C)]
        struct MemoryStatus { length: u32, load: u32, total: u64, rest: [u64; 6] }
        #[link(name = "kernel32")]
        extern "system" { fn GlobalMemoryStatusEx(status: *mut MemoryStatus) -> i32; }
        let mut status = MemoryStatus { length: std::mem::size_of::<MemoryStatus>() as u32, load: 0, total: 0, rest: [0; 6] };
        if unsafe { GlobalMemoryStatusEx(&mut status) } != 0 { status.total } else { 0 }
    };
    #[cfg(not(target_os = "windows"))]
    let bytes = fs::read_to_string("/proc/meminfo").ok()
        .and_then(|text| text.lines().next().and_then(|line| line.split_whitespace().nth(1)).and_then(|value| value.parse::<u64>().ok())).unwrap_or(0) * 1024;
    json!({ "threads": std::thread::available_parallelism().map_or(0, |count| count.get()), "memory": (bytes as f64 / 1_073_741_824.0 * 10.0).round() / 10.0 })
}

/// Fonts the person brought for the texts.
fn own_fonts() -> Outcome<Value> {
    let mut files = fs::read_dir(fonts_folder()).into_iter().flatten().flatten().map(|entry| entry.path()).filter(|path| path.is_file()).collect::<Vec<_>>();
    files.sort();
    Ok(json!(files.iter().map(|path| json!({ "name": path.file_stem().unwrap_or_default().to_string_lossy(), "path": path.to_string_lossy() })).collect::<Vec<_>>()))
}

fn own_font_add(file: &str) -> Outcome<Value> {
    let source = PathBuf::from(file);
    let extension = source.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
    if !["ttf", "otf", "woff", "woff2"].contains(&extension.as_str()) { return Err("Escolha uma fonte TTF, OTF ou WOFF.".into()); }
    let name = clean_name(&source.file_stem().unwrap_or_default().to_string_lossy())?;
    let target = fonts_folder().join(format!("{name}.{extension}"));
    if source != target { fs::copy(&source, &target).map_err(|error| format!("Não foi possível guardar a fonte: {error}"))?; }
    Ok(json!({ "name": name, "path": target.to_string_lossy() }))
}

/// Copy sounds into the personal library, so that they stay even if the original goes away.
fn sounds_add(files: &[String]) -> Outcome<Value> {
    let folder = own_sounds();
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta de dados: {error}"))?;
    for file in files {
        let source = PathBuf::from(file);
        let extension = source.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
        if !["mp3", "wav", "ogg", "opus", "m4a", "aac", "flac", "wma", "aiff", "aif"].contains(&extension.as_str()) { return Err("Escolha arquivos de som, como MP3, WAV ou M4A.".into()); }
        let name = clean_name(&source.file_stem().unwrap_or_default().to_string_lossy()).unwrap_or_else(|_| "Som".into());
        let target = (1..1000).map(|number| folder.join(if number == 1 { format!("{name}.{extension}") } else { format!("{name} {number}.{extension}") }))
            .find(|path| !path.exists()).ok_or("Já existem muitos sons com este nome.")?;
        fs::copy(&source, target).map_err(|error| format!("Não foi possível guardar o som: {error}"))?;
    }
    sounds()
}

fn sounds_remove(path: &str) -> Outcome<Value> {
    let path = PathBuf::from(path);
    if path.parent() != Some(own_sounds().as_path()) { return Err("Este som não está em Meus sons.".into()); }
    fs::remove_file(&path).map_err(|error| format!("Não foi possível remover o som: {error}"))?;
    sounds()
}

/// Look for lost files by name inside a folder.
fn find_files(folder: &str, names: &[String]) -> Outcome<Value> {
    let mut found = serde_json::Map::new();
    let mut pending = vec![(real_path(folder).map_err(|error| format!("Não foi possível abrir a pasta: {error}"))?, 0)];
    let mut visited = 0;
    while let Some((folder, depth)) = pending.pop() {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            visited += 1;
            if visited > 200_000 || found.len() == names.len() { return Ok(Value::Object(found)); }
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() && depth < 8 { pending.push((entry.path(), depth + 1)); }
            if !kind.is_file() { continue; }
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if let Some(wanted) = names.iter().find(|wanted| wanted.to_lowercase() == name) {
                found.entry(wanted.clone()).or_insert_with(|| json!(entry.path().to_string_lossy()));
            }
        }
    }
    Ok(Value::Object(found))
}

fn save_still(path: &str, width: u32, height: u32, pixels: &[u8]) -> Outcome<Value> {
    if pixels.len() != (width * height * 4) as usize { return Err("Imagem incompleta.".into()); }
    let (partial, output) = destination(path, &[])?;
    image::save_buffer_with_format(&partial, pixels, width, height, image::ColorType::Rgba8, image::ImageFormat::Png)
        .map_err(|error| format!("Não foi possível salvar a imagem: {error}"))
        .and_then(|()| swap_into_place(&partial, &output))
        .inspect_err(|_| { let _ = fs::remove_file(&partial); })?;
    Ok(json!({ "path": output.to_string_lossy() }))
}

/// Narration recorded by the interface: 16-bit mono samples, stored as WAV.
/// Stereo sound of a stretch of a file, as pairs of 16-bit samples.
fn sound_read(path: &str, start: f64, duration: f64, rate: u32) -> Outcome<Vec<u8>> {
    if !(duration > 0.0 && duration <= 120.0) { return Err("Trecho de som inválido.".into()); }
    let output = quiet_command(&ffmpeg()?).args(["-v", "error", "-ss", &format!("{:.6}", start.max(0.0)), "-t", &format!("{duration:.6}"), "-i"]).arg(source_file(path)?)
        .args(["-vn", "-map", "0:a:0", "-ac", "2", "-ar", &rate.clamp(8_000, 96_000).to_string(), "-f", "s16le", "-"]).stdin(Stdio::null()).output()
        .map_err(|error| format!("Não foi possível iniciar o FFmpeg: {error}"))?;
    if !output.status.success() { return Err(format!("Não foi possível ler o som: {}", tail(&String::from_utf8_lossy(&output.stderr), 400))); }
    Ok(output.stdout)
}
/// Sound made by the interface arrives in pieces and becomes one file at the end.
fn sound_piece(id: &str, body: &[u8]) -> Outcome<Value> {
    use std::io::Write as _;
    let mut file = fs::OpenOptions::new().create(true).append(true).open(sound_draft(id)?).map_err(|error| format!("Não foi possível gravar o som: {error}"))?;
    file.write_all(body).map_err(|error| format!("Não foi possível gravar o som: {error}"))?;
    Ok(Value::Null)
}
fn sound_draft(id: &str) -> Outcome<PathBuf> {
    let id = Uuid::parse_str(id).map_err(|_| "Pedido inválido.")?;
    Ok(paths().derived.join(format!("rascunho-{id}.pcm")))
}
fn sound_done(id: &str, rate: u32, keep: bool) -> Outcome<Value> {
    let draft = sound_draft(id)?;
    let result = if keep {
        let scratch = Scratch::new()?;
        let output = scratch.0.join("som.wav");
        let mut command = base_command(Some(&scratch.0))?;
        command.args(["-f", "s16le", "-ar", &rate.to_string(), "-ac", "2", "-i"]).arg(&draft).args(["-c:a", "pcm_s16le"]);
        run(command.arg(&output), None, 1.0, 0.0, 1.0).and_then(|()| keep_derived(&output, "wav"))
    } else { Ok(Value::Null) };
    let _ = fs::remove_file(&draft);
    result
}

/// Pictures that the person keeps for every project.
pub fn own_pictures() -> PathBuf { paths().data.join("meus-memes") }
const PICTURES: [&str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "bmp"];
fn pictures() -> Outcome<Value> {
    let mut list: Vec<(std::time::SystemTime, Value)> = fs::read_dir(own_pictures()).into_iter().flatten().flatten().filter_map(|entry| {
        let path = entry.path();
        let kind = path.extension()?.to_string_lossy().to_ascii_lowercase();
        if !PICTURES.contains(&kind.as_str()) { return None; }
        Some((entry.metadata().and_then(|data| data.modified()).unwrap_or(std::time::UNIX_EPOCH), json!({ "path": path.to_string_lossy(), "name": path.file_stem()?.to_string_lossy() })))
    }).collect();
    list.sort_by_key(|item| std::cmp::Reverse(item.0));
    Ok(json!(list.into_iter().map(|item| item.1).collect::<Vec<_>>()))
}
fn pictures_add(files: &[String]) -> Outcome<Value> {
    let folder = own_pictures();
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta: {error}"))?;
    for file in files {
        let source = source_file(file)?;
        let kind = source.extension().map(|value| value.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
        if !PICTURES.contains(&kind.as_str()) { return Err("Este arquivo não é uma imagem aceita.".into()); }
        let stem = source.file_stem().map(|value| value.to_string_lossy().into_owned()).unwrap_or_default();
        let bytes = fs::read(&source).map_err(|error| format!("Não foi possível guardar o arquivo: {error}"))?;
        // The same picture is kept once; another one with the same name gets a number.
        let mut place = folder.join(format!("{stem}.{kind}")); let mut number = 2;
        while place.exists() && fs::read(&place).ok().as_deref() != Some(&bytes) { place = folder.join(format!("{stem} {number}.{kind}")); number += 1; }
        fs::write(&place, bytes).map_err(|error| format!("Não foi possível guardar o arquivo: {error}"))?;
    }
    pictures()
}
/// A picture made in the program, drawn or written over another one.
fn pictures_save(name: &str, width: u32, height: u32, pixels: &[u8]) -> Outcome<Value> {
    if width == 0 || height == 0 || width > 4096 || height > 4096 { return Err("Imagem de tamanho inválido.".into()); }
    let folder = own_pictures();
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta: {error}"))?;
    let clean: String = name.chars().map(|letter| if letter.is_alphanumeric() || " -_()".contains(letter) { letter } else { ' ' }).take(60).collect();
    let stem = if clean.trim().is_empty() { "meme" } else { clean.trim() };
    let mut place = folder.join(format!("{stem}.png")); let mut number = 2;
    while place.exists() { place = folder.join(format!("{stem} {number}.png")); number += 1; }
    save_still(&place.to_string_lossy(), width, height, pixels)
}
/// Logo, opening and ending of the person's brand: copied, so that they stay if the original goes away.
pub fn own_brand() -> PathBuf { paths().data.join("marca") }
fn brand_keep(part: &str, file: &str) -> Outcome<Value> {
    let folder = own_brand();
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta: {error}"))?;
    if !["logo", "abertura", "encerramento"].contains(&part) { return Err("Parte da marca desconhecida.".into()); }
    let old: Vec<PathBuf> = fs::read_dir(&folder).into_iter().flatten().flatten().map(|entry| entry.path()).filter(|path| path.file_name().is_some_and(|name| name.to_string_lossy().starts_with(&format!("{part}-")))).collect();
    let mut kept = Value::Null;
    if !file.is_empty() {
        let source = source_file(file)?;
        let kind = source.extension().map(|value| value.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
        let video = ["mp4", "m4v", "mov", "mkv", "webm", "avi", "wmv"].contains(&kind.as_str());
        if !PICTURES.contains(&kind.as_str()) && !(video && part != "logo") { return Err("Este tipo de arquivo não serve aqui.".into()); }
        // The number changes with the file, so nobody keeps showing the old one.
        let target = folder.join(format!("{part}-{}.{kind}", Uuid::new_v4().simple()));
        fs::copy(&source, &target).map_err(|error| format!("Não foi possível guardar o arquivo: {error}"))?;
        kept = json!(target.to_string_lossy());
    }
    // Projects that use the old file keep it by its path; only what is not in use may be erased by the person.
    if kept.is_null() { for path in old { let _ = fs::remove_file(path); } }
    Ok(kept)
}
/// A picture already compressed by the interface, as JPG or PNG.
fn save_picture(path: &str, bytes: &[u8]) -> Outcome<Value> {
    let right = match Path::new(path).extension().map(|value| value.to_string_lossy().to_ascii_lowercase()).as_deref() { Some("jpg" | "jpeg") => bytes.starts_with(&[0xff, 0xd8, 0xff]), Some("png") => bytes.starts_with(b"\x89PNG"), _ => false };
    if !right { return Err("Imagem incompleta.".into()); }
    let (partial, output) = destination(path, &[])?;
    fs::write(&partial, bytes).map_err(|error| format!("Não foi possível salvar a imagem: {error}")).and_then(|()| swap_into_place(&partial, &output)).inspect_err(|_| { let _ = fs::remove_file(&partial); })?;
    Ok(json!({ "path": output.to_string_lossy(), "bytes": bytes.len() }))
}

fn pictures_remove(path: &str) -> Outcome<Value> {
    let target = real_path(Path::new(path)).map_err(|_| "Arquivo não encontrado.")?;
    if real_path(&own_pictures()).ok().as_deref() != target.parent() { return Err("Este arquivo não é de Meus memes.".into()); }
    fs::remove_file(target).map_err(|error| format!("Não foi possível remover: {error}"))?;
    pictures()
}

fn save_recording(rate: u32, samples: &[u8]) -> Outcome<Value> {
    if samples.len() < 2 || !(8_000..=192_000).contains(&rate) { return Err("A gravação chegou vazia.".into()); }
    let size = samples.len() as u32;
    let mut wav = Vec::with_capacity(samples.len() + 44);
    wav.extend(b"RIFF"); wav.extend((36 + size).to_le_bytes()); wav.extend(b"WAVEfmt ");
    wav.extend(16_u32.to_le_bytes()); wav.extend(1_u16.to_le_bytes()); wav.extend(1_u16.to_le_bytes());
    wav.extend(rate.to_le_bytes()); wav.extend((rate * 2).to_le_bytes()); wav.extend(2_u16.to_le_bytes()); wav.extend(16_u16.to_le_bytes());
    wav.extend(b"data"); wav.extend(size.to_le_bytes()); wav.extend(samples);
    let scratch = Scratch::new()?;
    let file = scratch.0.join("narracao.wav");
    fs::write(&file, wav).map_err(|error| format!("Não foi possível guardar a gravação: {error}"))?;
    keep_derived(&file, "wav")
}

/// Space taken by processed copies, and removal of the ones no open project uses.
fn derived_files(keep: Option<Vec<String>>) -> Outcome<Value> {
    let keep_list = keep.as_ref().map(|list| list.iter().filter_map(|path| real_path(path).ok()).collect::<Vec<_>>());
    let (mut bytes, mut count) = (0, 0);
    for entry in fs::read_dir(paths().derived).into_iter().flatten().flatten() {
        let removable = keep_list.as_ref().is_some_and(|list| real_path(entry.path()).is_ok_and(|path| !list.contains(&path)));
        if removable && fs::remove_file(entry.path()).is_ok() { continue; }
        bytes += entry.metadata().map_or(0, |data| data.len());
        count += 1;
    }
    Ok(json!({ "bytes": bytes, "count": count }))
}

/// Small files made by FFmpeg itself for the complete diagnostic. Nothing of the user is read.
fn samples(clear: bool) -> Outcome<Value> {
    let folder = paths().derived.join("diagnostico");
    if clear { let _ = fs::remove_dir_all(&folder); return Ok(Value::Null); }
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta do diagnóstico: {error}"))?;
    let voice = "aevalsrc='if(between(t,1.1,2),0,0.4*sin(2*PI*330*t)*(0.6+0.4*sin(2*PI*5*t)))':d=3:s=48000";
    let beats = "aevalsrc='0.8*sin(2*PI*90*t)*exp(-18*mod(t,0.5))':d=6:s=44100";
    let h264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", "15"];
    let recipes: [(&str, Vec<&str>); 6] = [
        ("video.mp4", [&["-f", "lavfi", "-i", "testsrc2=640x360:r=30:d=3", "-f", "lavfi", "-i", voice, "-c:a", "aac", "-shortest"], &h264[..]].concat()),
        ("vertical.mp4", [&["-f", "lavfi", "-i", "testsrc=270x480:r=25:d=2"], &h264[..]].concat()),
        ("cenas.mp4", [&["-f", "lavfi", "-i", "color=red:320x180:r=30:d=1", "-f", "lavfi", "-i", "testsrc=320x180:r=30:d=1", "-filter_complex", "[0][1]concat=n=2:v=1:a=0"], &h264[..]].concat()),
        ("som.wav", vec!["-f", "lavfi", "-i", beats]),
        ("foto.png", vec!["-f", "lavfi", "-i", "testsrc2=480x320", "-frames:v", "1"]),
        ("vidro.png", vec!["-f", "lavfi", "-i", "color=orange:200x200", "-vf", "format=rgba,colorchannelmixer=aa=0.5", "-frames:v", "1"]),
    ];
    let mut made = serde_json::Map::new();
    for (name, arguments) in recipes {
        let target = folder.join(name);
        let output = base_command(None)?.args(arguments).arg(&target).stdin(Stdio::null()).output()
            .map_err(|error| format!("Não foi possível iniciar o FFmpeg: {error}"))?;
        if !output.status.success() { return Err(format!("O FFmpeg não criou {name}: {}", String::from_utf8_lossy(&output.stderr).trim())); }
        made.insert(name.split('.').next().unwrap_or(name).into(), json!(target.to_string_lossy()));
    }
    made.insert("folder".into(), json!(folder.to_string_lossy()));
    Ok(Value::Object(made))
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/// Run one operation. `body` carries a picture for the operations that receive one.
pub fn call(operation: &str, input: Value, body: &[u8]) -> Outcome<Reply> {
    let text = |key: &str| input[key].as_str().unwrap_or_default().to_string();
    let id = input["id"].as_u64().unwrap_or(0) as u32;
    if let Some(answer) = crate::online::call(operation, &input).or_else(|| crate::components::call(operation, &input)).or_else(|| crate::updates::call(operation, &input)) { return answer; }
    if let Some(answer) = crate::recorder::call(operation, &input, body) { return answer; }
    if let Some(answer) = crate::hotkeys::call(operation, &input) { return answer.map(Reply::Json); }
    if let Some(answer) = crate::assistants::call(operation, &input) { return answer.map(Reply::Json); }
    if let Some(answer) = crate::claude::call(operation, &input) { return answer.map(Reply::Json); }
    if let Some(answer) = crate::developer::call(operation, &input) { return answer.map(Reply::Json); }
    if let Some(answer) = crate::places::call(operation, &input) { return answer.map(Reply::Json); }
    if let Some(answer) = crate::graphics::call(operation, &input) { return answer.map(Reply::Json); }
    let job = input["job"].as_str().map(String::from);
    let result = match operation {
        "probe" => probe(&text("path"))?,
        "peaks" => return peaks(&text("path")).map(Reply::Bytes),
        "scenes" => scenes(args(input)?)?,
        "decoder_open" => {
            let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
            let decoder = Decoder::open(&args(input)?)?;
            lock(&DECODERS).insert(id, Arc::new(Mutex::new(decoder)));
            json!(id)
        }
        "decoder_frame" => {
            let decoder = lock(&DECODERS).get(&id).cloned().ok_or("O vídeo de origem já foi fechado.")?;
            let frame = lock(&decoder).frame(input["index"].as_u64().unwrap_or(0)).to_vec();
            return Ok(Reply::Bytes(frame));
        }
        "decoder_close" => { let decoder = lock(&DECODERS).remove(&id); drop(decoder); Value::Null }
        "encoder_open" => {
            let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
            let encoder = Encoder::open(&args(input)?)?;
            lock(&ENCODERS).insert(id, Arc::new(Mutex::new(Some(encoder))));
            json!(id)
        }
        "encoder_write" => {
            let encoder = lock(&ENCODERS).get(&id).cloned().ok_or("A exportação foi encerrada.")?;
            lock(&encoder).as_mut().ok_or("A exportação foi encerrada.")?.write(body)?;
            Value::Null
        }
        "encoder_finish" => {
            let encoder = lock(&ENCODERS).remove(&id).ok_or("A exportação foi encerrada.")?;
            let encoder = lock(&encoder).take().ok_or("A exportação foi encerrada.")?;
            encoder.finish()?
        }
        "encoder_abort" => { let encoder = lock(&ENCODERS).remove(&id); drop(encoder); Value::Null }
        "encoders" => encoders()?,
        "mix" => mix(args(input)?)?,
        "drop_temporary" => {
            let path = PathBuf::from(text("path"));
            let ours = path.parent() == Some(std::env::temp_dir().as_path())
                && path.file_name().is_some_and(|name| name.to_string_lossy().starts_with("edit-master-audio-"));
            if ours { let _ = fs::remove_file(path); }
            Value::Null
        }
        "bake" => bake(args(input)?)?,
        "proxy" => proxy(args(input)?)?,
        "words" => words(args(input)?)?,
        "fonts" => fonts()?,
        "voices" => voices()?,
        "speak" => speak(args(input)?)?,
        "job" => json!(lock(&JOBS).get(&job.clone().unwrap_or_default()).map_or(0.0, |job| job.progress)),
        "job_cancel" => { lock(&JOBS).entry(job.clone().unwrap_or_default()).or_default().cancelled = true; Value::Null }
        "job_forget" => { lock(&JOBS).remove(&job.clone().unwrap_or_default()); Value::Null }
        "read_text" => json!(fs::read_to_string(text_file(&text("path"), true)?).map_err(|error| format!("Não foi possível ler o arquivo: {error}"))?),
        "write_text" => { fs::write(text_file(&text("path"), false)?, text("text")).map_err(|error| format!("Não foi possível salvar o arquivo: {error}"))?; Value::Null }
        "store_write" => store_write(&text("bucket"), &text("name"), &text("text"), input["keep"].as_u64().unwrap_or(0) as usize)?,
        "store_read" => json!(fs::read_to_string(drawer(&text("bucket"))?.join(format!("{}.json", clean_name(&text("name"))?))).ok()),
        "store_list" => store_list(&text("bucket"))?,
        "store_delete" => { let _ = fs::remove_file(drawer(&text("bucket"))?.join(format!("{}.json", clean_name(&text("name"))?))); Value::Null }
        "find_files" => find_files(&text("folder"), &args::<Vec<String>>(input["names"].clone())?)?,
        "save_still" => save_still(&text("path"), input["width"].as_u64().unwrap_or(0) as u32, input["height"].as_u64().unwrap_or(0) as u32, body)?,
        "save_recording" => save_recording(input["rate"].as_u64().unwrap_or(48_000) as u32, body)?,
        "sound_read" => return sound_read(&text("path"), input["start"].as_f64().unwrap_or(0.0), input["duration"].as_f64().unwrap_or(0.0), input["rate"].as_u64().unwrap_or(44_100) as u32).map(Reply::Bytes),
        "sound_piece" => sound_piece(&text("name"), body)?,
        "sound_done" => sound_done(&text("name"), input["rate"].as_u64().unwrap_or(44_100) as u32, input["keep"].as_bool().unwrap_or(true))?,
        "save_picture" => save_picture(&text("path"), body)?,
        "brand_keep" => brand_keep(&text("part"), &text("path"))?,
        "pictures" => pictures()?,
        "pictures_add" => pictures_add(&args::<Vec<String>>(input["paths"].clone())?)?,
        "pictures_save" => pictures_save(&text("name"), input["width"].as_u64().unwrap_or(0) as u32, input["height"].as_u64().unwrap_or(0) as u32, body)?,
        "pictures_remove" => pictures_remove(&text("path"))?,
        "samples" => samples(input["clear"].as_bool().unwrap_or(false))?,
        "derived" => derived_files(args(input["keep"].clone())?)?,
        "machine" => machine(),
        "own_fonts" => own_fonts()?,
        "own_font_add" => own_font_add(&text("path"))?,
        "sounds" => sounds()?,
        "sounds_add" => sounds_add(&args::<Vec<String>>(input["paths"].clone())?)?,
        "sounds_remove" => sounds_remove(&text("path"))?,
        _ => return Err(format!("Operação desconhecida: {operation}")),
    };
    Ok(Reply::Json(result))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One folder with everything the tests need. The paths have the accents and the
    /// apostrophe that are common in Windows user folders.
    struct Bench(PathBuf);

    impl Bench {
        fn new() -> Option<Self> {
            let name = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
            let bundled = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("ffmpeg").join(name);
            let program = std::iter::once(bundled)
                .chain(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()).map(|folder| folder.join(name)))
                .find(|path| path.is_file());
            let Some(program) = program else { eprintln!("FFmpeg não encontrado; teste ignorado."); return None };
            let folder = real_path(std::env::temp_dir()).unwrap().join("Edição d'água");
            configure(Some(program), folder.join("derivados"), folder.join("dados"));
            let own = folder.join(Uuid::new_v4().to_string());
            fs::create_dir_all(&own).unwrap();
            Some(Self(own))
        }

        fn path(&self, name: &str) -> String { self.0.join(name).to_string_lossy().into_owned() }

        fn make(&self, name: &str, options: &[&str]) -> String {
            let path = self.path(name);
            let output = base_command(None).unwrap().args(options).arg(&path).output().unwrap();
            assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
            path
        }

        /// Two seconds: first red, then blue, with a tone.
        fn two_colours(&self) -> String {
            self.make("vídeo 1.mp4", &["-f", "lavfi", "-i", "color=red:s=320x180:r=30:d=1", "-f", "lavfi", "-i", "color=blue:s=320x180:r=30:d=1",
                "-f", "lavfi", "-i", "sine=440:d=2", "-filter_complex", "[0][1]concat=n=2[v]", "-map", "[v]", "-map", "2:a", "-pix_fmt", "yuv420p"])
        }
    }

    impl Drop for Bench { fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); } }

    fn ask(operation: &str, input: Value) -> Outcome<Value> {
        match call(operation, input, &[])? { Reply::Json(value) => Ok(value), Reply::Bytes(_) => panic!("esperava JSON") }
    }

    fn bytes(operation: &str, input: Value) -> Vec<u8> {
        match call(operation, input, &[]).unwrap() { Reply::Bytes(bytes) => bytes, Reply::Json(_) => panic!("esperava bytes") }
    }

    /// Cr (redness) at the centre of frame `index`.
    fn redness(id: &Value, index: u64) -> u8 {
        let frame = bytes("decoder_frame", json!({ "id": id, "index": index }));
        assert_eq!(frame.len(), 320 * 180 * 3 / 2);
        frame[320 * 180 + 160 * 90 + 160 * 45 / 2 + 80 - 160 * 45 + 160 * 22]
    }

    #[test]
    fn decodes_forward_and_holds_the_last_frame() {
        let Some(bench) = Bench::new() else { return };
        let path = bench.two_colours();
        let info = ask("probe", json!({ "path": path })).unwrap();
        assert_eq!((info["width"].as_u64(), info["hasAudio"].as_bool()), (Some(320), Some(true)));
        let id = ask("decoder_open", json!({ "path": path, "width": 320, "height": 180, "start": 0.5, "fps": 30 })).unwrap();
        assert!(redness(&id, 0) > 200, "começa no vermelho");
        assert!(redness(&id, 20) < 140, "meio segundo depois já é azul");
        assert!(redness(&id, 5_000) < 140, "depois do fim, repete o último quadro");
        ask("decoder_close", json!({ "id": id })).unwrap();
        assert!(call("decoder_frame", json!({ "id": id, "index": 0 }), &[]).is_err());
    }

    /// The last sound ends before the montage: the rest has to be silence, always.
    #[test]
    fn fills_the_end_of_the_sound_with_silence() {
        let Some(bench) = Bench::new() else { return };
        let tone = bench.make("tom.m4a", &["-f", "lavfi", "-i", "sine=duration=6:sample_rate=48000", "-c:a", "aac"]);
        let segments = json!([{ "path": tone, "start": 0, "duration": 1.2, "at": 0, "speed": 1, "volume": [] }, { "path": tone, "start": 0.5, "duration": 1.0, "at": 0.8, "speed": 1, "volume": [] }]);
        for _ in 0..20 {
            let sound = ask("mix", json!({ "segments": segments, "duration": 2.0 })).unwrap()["path"].as_str().unwrap().to_string();
            let length = ask("probe", json!({ "path": sound })).unwrap()["duration"].as_f64().unwrap();
            let _ = fs::remove_file(&sound);
            assert!((length - 2.0).abs() < 0.01, "veio {length} s");
        }
    }

    #[test]
    fn exports_frames_with_a_mixed_soundtrack() {
        let Some(bench) = Bench::new() else { return };
        let path = bench.two_colours();
        // 30 segments cross the size of one group.
        let segments = (0..30).map(|index| json!({ "path": path, "start": 0.0, "duration": 0.1, "speed": 2.0, "at": f64::from(index) * 0.05, "volume": [[0.0, 0.5], [0.05, 0.4]], "low": 3.0 })).collect::<Vec<_>>();
        let sound = ask("mix", json!({ "segments": segments, "duration": 2.0 })).unwrap()["path"].as_str().unwrap().to_string();
        let output = bench.path("saída.mp4");
        let open = |path: &str| ask("encoder_open", json!({ "path": path, "width": 320, "height": 180, "fps": 30, "format": "mp4", "codec": "h264", "device": "cpu", "quality": 20, "audio": sound, "sources": [bench.path("vídeo 1.mp4")] }));
        assert!(open(&path).unwrap_err().contains("originais"));
        let id = open(&output).unwrap();
        let frame = vec![120_u8; 320 * 180 * 3 / 2];
        for _ in 0..60 { call("encoder_write", json!({ "id": id }), &frame).unwrap(); }
        let result = ask("encoder_finish", json!({ "id": id })).unwrap();
        assert!((result["duration"].as_f64().unwrap() - 2.0).abs() < 0.1);
        assert_eq!(result["hasAudio"], true);
        let levels = bytes("peaks", json!({ "path": output }));
        assert!(levels[21] > 60, "o som saiu no arquivo: {:?}", &levels[..40]);
        assert!(levels[180] < 10, "depois da última fatia fica em silêncio");
        // An abandoned export leaves nothing behind.
        let id = open(&bench.path("outra.mp4")).unwrap();
        ask("encoder_abort", json!({ "id": id })).unwrap();
        assert!(fs::read_dir(&bench.0).unwrap().flatten().all(|entry| !entry.file_name().to_string_lossy().starts_with(".edit-master")));
        ask("drop_temporary", json!({ "path": sound })).unwrap();
        assert!(!Path::new(&sound).exists());
    }

    #[test]
    fn mixes_a_volume_that_changes_all_the_time() {
        let Some(bench) = Bench::new() else { return };
        let path = bench.make("música.wav", &["-f", "lavfi", "-i", "sine=440:d=60"]);
        // Up and down every four seconds, one point each 0.05 s, as the interface sends it.
        let gain = |at: f64| 0.5 - 0.5 * (at * std::f64::consts::TAU / 4.0).cos();
        let volume = (0..=1200).map(|index| f64::from(index) * 0.05).map(|at| json!([at, gain(at)])).collect::<Vec<_>>();
        let sound = ask("mix", json!({ "segments": [{ "path": path, "start": 0.0, "duration": 60.0, "speed": 1.0, "at": 0.0, "volume": volume }], "duration": 60.0 })).unwrap()["path"].as_str().unwrap().to_string();
        let levels = bytes("peaks", json!({ "path": sound }));
        let peak = |at: f64| levels[(at / 60.0 * (levels.len() / 2) as f64) as usize * 2];
        for cycle in [0.0, 28.0, 52.0] {
            assert!(peak(cycle + 2.0) > peak(cycle + 0.05).saturating_mul(3), "o volume não sobe em {cycle}: {} e {}", peak(cycle + 2.0), peak(cycle + 0.05));
        }
        ask("drop_temporary", json!({ "path": sound })).unwrap();
    }

    #[test]
    fn exports_h265_and_gif() {
        let Some(bench) = Bench::new() else { return };
        for (name, format, codec) in [("a.mp4", "mp4", "h265"), ("b.gif", "gif", "")] {
            let id = ask("encoder_open", json!({ "path": bench.path(name), "width": 160, "height": 90, "fps": 15, "format": format, "codec": codec, "quality": 26 })).unwrap();
            for index in 0..15_u8 { call("encoder_write", json!({ "id": id }), &vec![index * 10; 160 * 90 * 3 / 2]).unwrap(); }
            assert!(ask("encoder_finish", json!({ "id": id })).unwrap()["bytes"].as_u64().unwrap() > 100);
        }
    }

    #[test]
    fn reverses_and_treats_a_clip() {
        let Some(bench) = Bench::new() else { return };
        let path = bench.two_colours();
        let steps = json!({ "reverse": true, "stabilize": 20, "denoise": true, "normalize": true, "voice": "grave" });
        let baked = ask("bake", json!({ "path": path, "start": 0.0, "duration": 2.0, "video": true, "audio": true, "steps": steps, "job": "teste" })).unwrap();
        assert!((baked["duration"].as_f64().unwrap() - 2.0).abs() < 0.15, "{baked}");
        assert_eq!(baked["hasAudio"], true);
        let id = ask("decoder_open", json!({ "path": baked["path"], "width": 320, "height": 180, "start": 0, "fps": 30 })).unwrap();
        assert!(redness(&id, 5) < 140 && redness(&id, 50) > 200, "o azul agora vem primeiro");
        ask("decoder_close", json!({ "id": id })).unwrap();
        assert!(ask("job", json!({ "job": "teste" })).unwrap().as_f64().unwrap() > 0.0);
        for voice in ["aguda", "monstro", "robo", "telefone", "eco", "caverna"] {
            ask("bake", json!({ "path": path, "start": 0.2, "duration": 0.5, "video": false, "audio": true, "steps": { "voice": voice } })).unwrap();
        }
        let slow = ask("bake", json!({ "path": path, "start": 0.7, "duration": 0.4, "video": true, "audio": false, "steps": { "smooth": 90 } })).unwrap();
        assert!(slow["fps"].as_f64().unwrap() > 80.0);
        ask("job_cancel", json!({ "job": "cancelado" })).unwrap();
        let cancelled = ask("proxy", json!({ "path": path, "start": 0, "duration": 2, "job": "cancelado" }));
        assert_eq!(cancelled.unwrap_err(), "CANCELADO");
    }

    #[test]
    fn finds_scene_changes_and_makes_a_light_copy() {
        let Some(bench) = Bench::new() else { return };
        let path = bench.two_colours();
        let cuts = ask("scenes", json!({ "path": path, "start": 0.0, "duration": 2.0 })).unwrap();
        assert!((cuts[0].as_f64().unwrap() - 1.0).abs() < 0.05, "{cuts}");
        let light = ask("proxy", json!({ "path": path, "start": 0.0, "duration": 2.0 })).unwrap();
        assert_eq!(light["height"], 180, "o proxy nunca aumenta o vídeo");
    }

    #[test]
    fn keeps_the_sounds_of_the_person() {
        let Some(bench) = Bench::new() else { return };
        let original = bench.0.join("Risada d'água.wav");
        fs::write(&original, b"som").unwrap();
        for _ in 0..2 { ask("sounds_add", json!({ "paths": [original] })).unwrap(); }
        fs::remove_file(&original).unwrap();
        let list = ask("sounds", json!({})).unwrap();
        let own = list["own"].as_array().unwrap();
        assert_eq!(own.len(), 2, "{list}");
        assert!(own.iter().all(|item| Path::new(item["path"].as_str().unwrap()).is_file()), "{list}");
        assert!(ask("sounds_add", json!({ "paths": ["/x/programa.exe"] })).is_err());
        assert!(ask("sounds_remove", json!({ "path": "/x/outro.wav" })).is_err(), "só apaga o que está em Meus sons");
        for item in own { ask("sounds_remove", json!({ "path": item["path"] })).unwrap(); }
        assert!(ask("sounds", json!({})).unwrap()["own"].as_array().unwrap().is_empty());
    }

    #[test]
    fn keeps_the_brand_and_saves_a_thumbnail() {
        let Some(_bench) = Bench::new() else { return };
        let folder = std::env::temp_dir().join(format!("marca-{}", Uuid::new_v4())); fs::create_dir_all(&folder).unwrap();
        let logo = folder.join("minha logo.png"); save_still(&logo.to_string_lossy(), 2, 2, &[255; 16]).unwrap();
        let kept = brand_keep("logo", &logo.to_string_lossy()).unwrap(); let kept = PathBuf::from(kept.as_str().unwrap());
        fs::remove_file(&logo).unwrap(); assert!(kept.is_file());
        assert!(brand_keep("../fora", "").is_err());
        assert!(brand_keep("logo", "").unwrap().is_null()); assert!(!kept.exists());
        let target = folder.join("capa.jpg").to_string_lossy().into_owned();
        assert!(save_picture(&target, b"texto").is_err()); assert!(save_picture(&target, &[0xff, 0xd8, 0xff, 0]).is_ok());
        assert!(save_picture(&folder.join("capa.exe").to_string_lossy(), &[0xff, 0xd8, 0xff, 0]).is_err());
        fs::remove_dir_all(folder).unwrap();
    }
    #[test]
    fn stores_a_narration() {
        let Some(_bench) = Bench::new() else { return };
        let Reply::Json(info) = call("save_recording", json!({ "rate": 48_000 }), &vec![0; 96_000]).unwrap() else { panic!("esperava JSON") };
        assert!((info["duration"].as_f64().unwrap() - 1.0).abs() < 0.01, "{info}");
    }

    #[test]
    fn keeps_named_texts_and_forgets_the_oldest() {
        let folder = std::env::temp_dir().join(format!("edit-master-gaveta-{}", Uuid::new_v4()));
        let bucket = Uuid::new_v4().to_string();
        if paths().data.as_os_str().is_empty() { configure(None, folder.join("a"), folder.join("b")); }
        for name in ["um", "dois", "três"] {
            ask("store_write", json!({ "bucket": bucket, "name": name, "text": name, "keep": 2 })).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
        let names = ask("store_list", json!({ "bucket": bucket })).unwrap();
        assert_eq!(names.as_array().unwrap().len(), 2);
        assert_eq!(ask("store_read", json!({ "bucket": bucket, "name": "três" })).unwrap(), "três");
        assert!(ask("store_read", json!({ "bucket": bucket, "name": "um" })).unwrap().is_null());
        assert!(ask("read_text", json!({ "path": "/etc/passwd" })).is_err());
        assert!(ask("store_write", json!({ "bucket": "../..", "name": "x", "text": "" })).is_err());
    }

    #[test]
    fn gives_whisper_a_model_without_accents() {
        let folder = std::env::temp_dir().join(format!("modelo-{}", std::process::id())); let accent = folder.join("João");
        fs::create_dir_all(&accent).unwrap(); fs::write(accent.join("tiny.bin"), "modelo").unwrap();
        assert_eq!(plain_model(accent.join("tiny.bin"), &folder).unwrap(), PathBuf::from("modelo.bin"));
        assert_eq!(fs::read_to_string(folder.join("modelo.bin")).unwrap(), "modelo");
        assert_eq!(plain_model(PathBuf::from("/a/b.bin"), &folder).unwrap(), PathBuf::from("/a/b.bin"));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn writes_the_volume_curve_as_a_balanced_tree() {
        assert_eq!(envelope(&[]), "1");
        assert_eq!(envelope(&[(0.0, 0.5), (1.0, 0.5), (2.0, 0.5)]), "0.5000");
        assert_eq!(envelope(&[(0.0, 0.0), (1.0, 1.0), (2.0, 0.0)]), "if(lt(t,1.0000),0.0000+(1.0000)*clip((t-(0.0000))/1.0000,0,1),1.0000+(-1.0000)*clip((t-(1.0000))/1.0000,0,1))");
        assert_eq!(envelope(&[(0.0, 1.0), (2.0, 0.0)]), "1.0000+(-1.0000)*clip((t-(0.0000))/2.0000,0,1)");
        assert_eq!(atempo_chain(0.25), "atempo=0.5,atempo=0.500000");
    }

    /// A voice of Windows speaks and Whisper has to write it down, with the model of the setup and with a
    /// better one downloaded by the program. Run with `cargo test -- --ignored whisper`.
    #[test]
    #[ignore = "usa a internet e as vozes do Windows"]
    fn whisper_writes_what_was_said() {
        let Some(_bench) = Bench::new() else { return };
        let tools = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("whisper");
        let said = ask("speak", json!({ "text": "Welcome to the video editor. Today we cut the first clip and add music.", "voice": "", "rate": 0 })).unwrap();
        let path = said["path"].as_str().unwrap().to_string();
        let better = ask("model_fetch", json!({ "kind": "whisper", "name": "base", "job": "baixar" })).unwrap();
        // The model of the setup in the folder of somebody with an accent in their name.
        let accent = std::env::temp_dir().join("João"); fs::create_dir_all(&accent).unwrap();
        let small = accent.join("ggml-tiny.bin"); fs::copy(tools.join("ggml-tiny.bin"), &small).unwrap();
        for model in [small.to_string_lossy().into_owned(), better.as_str().unwrap().to_string()] {
            let start = std::time::Instant::now();
            let srt = ask("words", json!({ "path": path, "start": 0, "duration": 8, "whisper": tools.join("whisper-cli.exe"), "model": model, "language": "en", "job": "fala" })).unwrap();
            let text = srt.as_str().unwrap().lines().filter(|line| !line.contains("-->") && line.trim().parse::<u32>().is_err()).map(str::trim).collect::<Vec<_>>().join(" ").to_lowercase();
            eprintln!("{model}: {:?}: {text}", start.elapsed());
            for word in ["welcome", "video", "editor", "first", "clip", "music"] { assert!(text.contains(word), "faltou “{word}” em: {text}"); }
            assert!(srt.as_str().unwrap().matches("-->").count() >= 10, "cada palavra precisa do próprio tempo");
        }
    }
}
