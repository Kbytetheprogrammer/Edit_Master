//! Screen recorder. FFmpeg takes the picture of the screen, of a window or of an area; the sound of
//! the computer comes from Windows in a file of its own; and the pointer is written down apart, so
//! the editor can zoom in on the clicks. The webcam and the microphone are recorded by the
//! interface. Everything carries the moment in which it began, to be lined up in the timeline.

use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use serde_json::{json, Value};

use crate::engine::{ffmpeg, lock, Reply};
use crate::system::quiet_command;

type Outcome<T> = Result<T, String>;

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
struct Area { x: i32, y: i32, w: i32, h: i32 }

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Request {
    /// `screen`, `window` or `area`.
    kind: String,
    /// Number of the screen, or the handle of the window.
    id: i64,
    /// Where it is in the desktop, in pixels.
    place: Area,
    /// Position inside its screen, for `screen` and `area`.
    inside: Area,
    fps: u32,
    /// Shorter side of the file. Zero keeps the size of the screen.
    height: u32,
    cursor: bool,
    sound: bool,
    /// `cpu`, `nvenc`, `qsv` or `amf`.
    device: String,
}

/// Where the recordings are kept: they are originals, not something the editor can make again.
static FOLDER: LazyLock<Mutex<PathBuf>> = LazyLock::new(|| Mutex::new(std::env::temp_dir().join("Edit Master")));
pub fn set_folder(folder: PathBuf) { *lock(&FOLDER) = folder; }
pub(crate) fn folder() -> Outcome<PathBuf> {
    let folder = lock(&FOLDER).clone();
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta das gravações: {error}"))?;
    Ok(folder)
}

/// Milliseconds since 1970, the same clock as `Date.now()` in the interface.
fn clock() -> f64 { SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs_f64() * 1000.0 }

struct Session {
    request: Request,
    child: Child,
    /// Raw file, in a container that survives a power cut.
    raw: PathBuf,
    /// When the first picture was taken.
    began: Arc<Mutex<Option<f64>>>,
    errors: Arc<Mutex<String>>,
    stop: Arc<AtomicBool>,
    sound: Option<JoinHandle<Option<(PathBuf, f64)>>>,
    pointer: Option<JoinHandle<Pointer>>,
}
static NOW: LazyLock<Mutex<Option<Session>>> = LazyLock::new(Default::default);
/// What the person asked with the keyboard while another program was in front: 1 stop, 2 pause.
static ASKED: AtomicU8 = AtomicU8::new(0);

// ---------------------------------------------------------------------------
// The picture
// ---------------------------------------------------------------------------

/// Ways of taking the picture, the lightest first. The next one is used when Windows refuses one.
fn sources(request: &Request) -> Vec<Vec<String>> {
    let Request { kind, id, place, inside, fps, cursor, .. } = request;
    let mouse = u8::from(*cursor);
    let graph = |source: String| vec!["-filter_complex".into(), source];
    if cfg!(not(windows)) {
        let display = std::env::var("DISPLAY").unwrap_or(":0".into());
        return vec![["-f", "x11grab", "-framerate", &fps.to_string(), "-draw_mouse", &mouse.to_string(), "-video_size", &format!("{}x{}", place.w, place.h), "-i", &format!("{display}+{},{}", place.x, place.y)].map(String::from).to_vec()];
    }
    let desktop = ["-f", "gdigrab", "-framerate", &fps.to_string(), "-draw_mouse", &mouse.to_string(), "-offset_x", &place.x.to_string(), "-offset_y", &place.y.to_string(), "-video_size", &format!("{}x{}", place.w, place.h), "-i", "desktop"].map(String::from).to_vec();
    if kind == "window" {
        return vec![graph(format!("gfxcapture=hwnd={id}:max_framerate={fps}:capture_cursor={mouse}:width=-2:height=-2:resize_mode=scale_aspect,hwdownload,format=bgra,fps={fps}")), desktop];
    }
    let part = if kind == "area" { format!(":video_size={}x{}:offset_x={}:offset_y={}", inside.w, inside.h, inside.x, inside.y) } else { String::new() };
    vec![graph(format!("ddagrab=output_idx={id}:framerate={fps}:draw_mouse={mouse}{part},hwdownload,format=bgra")), desktop]
}

fn command(request: &Request, source: &[String], raw: &Path) -> Outcome<Command> {
    let size = if request.height == 0 { "scale=trunc(iw/2)*2:trunc(ih/2)*2".to_string() } else {
        let h = request.height;
        format!("scale='if(gt(iw,ih),-2,trunc(min({h},iw)/2)*2)':'if(gt(iw,ih),trunc(min({h},ih)/2)*2,-2)'")
    };
    let finish = format!("{size}:flags=bilinear:out_color_matrix=bt709:out_range=tv,format={}", if request.device == "qsv" { "nv12" } else { "yuv420p" });
    let mut order = quiet_command(ffmpeg()?);
    order.args(["-hide_banner", "-loglevel", "error", "-y", "-thread_queue_size", "64"]);
    if source[0] == "-filter_complex" { order.args(["-filter_complex", &format!("{},{finish}", source[1])]); } else { order.args(source).args(["-vf", &finish]); }
    // Light to make: the weak computer is also running what is being recorded.
    match request.device.as_str() {
        "nvenc" => order.args(["-c:v", "h264_nvenc", "-preset", "p3", "-rc", "vbr", "-cq", "22", "-b:v", "0"]),
        "qsv" => order.args(["-c:v", "h264_qsv", "-preset", "veryfast", "-global_quality", "22"]),
        "amf" => order.args(["-c:v", "h264_amf", "-quality", "speed", "-rc", "cqp", "-qp_i", "21", "-qp_p", "23"]),
        _ => order.args(["-c:v", "libx264", "-preset", "ultrafast", "-crf", "19"]),
    };
    order.args(["-g", &(request.fps * 2).to_string(), "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-progress", "pipe:1", "-stats_period", "0.1", "-f", "matroska"]).arg(raw);
    order.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    Ok(order)
}

type Started = (Child, Arc<Mutex<Option<f64>>>, Arc<Mutex<String>>);
/// Start one way of recording and wait for its first picture.
fn begin(mut order: Command) -> Outcome<Started> {
    let mut child = order.spawn().map_err(|error| format!("Não foi possível iniciar o FFmpeg: {error}"))?;
    let (began, errors) = (Arc::new(Mutex::new(None)), Arc::new(Mutex::new(String::new())));
    if let Some(output) = child.stdout.take() {
        let began = began.clone();
        std::thread::spawn(move || for line in BufReader::new(output).lines().map_while(Result::ok) {
            // The delay of the first notices is discounted by keeping the earliest beginning.
            let Some(done) = line.strip_prefix("out_time_us=").and_then(|text| text.parse::<f64>().ok()).filter(|time| *time > 0.0) else { continue };
            let start = clock() - done / 1000.0;
            let mut known = lock(&began);
            *known = Some(known.map_or(start, |old: f64| old.min(start)));
        });
    }
    if let Some(output) = child.stderr.take() {
        let errors = errors.clone();
        std::thread::spawn(move || for line in BufReader::new(output).lines().map_while(Result::ok) { let mut text = lock(&errors); if text.len() < 4000 { text.push_str(&line); text.push('\n'); } });
    }
    let limit = Instant::now() + Duration::from_secs(8);
    loop {
        if lock(&began).is_some() { return Ok((child, began, errors)); }
        let ended = child.try_wait().ok().flatten().is_some();
        if ended || Instant::now() > limit {
            let _ = child.kill(); let _ = child.wait();
            std::thread::sleep(Duration::from_millis(60));
            let text = lock(&errors).trim().to_string();
            return Err(if text.is_empty() { "nenhuma imagem chegou".into() } else { text.lines().last().unwrap_or_default().chars().take(300).collect() });
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn start(mut request: Request) -> Outcome<Value> {
    let mut now = lock(&NOW);
    if now.is_some() { return Err("Já existe uma gravação em andamento.".into()); }
    request.fps = request.fps.clamp(5, 120);
    if request.place.w < 32 || request.place.h < 32 { return Err("A área escolhida é pequena demais.".into()); }
    let raw = folder()?.join(format!("gravando-{}.mkv", uuid::Uuid::new_v4()));
    let mut problems = Vec::new();
    for device in if request.device == "cpu" || request.device.is_empty() { vec!["cpu".to_string()] } else { vec![request.device.clone(), "cpu".into()] } {
        request.device = device;
        for source in sources(&request) {
            match begin(command(&request, &source, &raw)?) {
                Ok((child, began, errors)) => {
                    ASKED.store(0, Ordering::Relaxed);
                    let stop = Arc::new(AtomicBool::new(false));
                    let sound = request.sound.then(|| { let (stop, target) = (stop.clone(), raw.with_extension("wav")); std::thread::spawn(move || computer_sound(&target, &stop)) });
                    let pointer = { let (stop, request) = (stop.clone(), request.clone()); Some(std::thread::spawn(move || watch_pointer(&request, &stop))) };
                    let way = if source[0] == "-filter_complex" { source[1].split('=').next().unwrap_or_default().to_string() } else { source[1].clone() };
                    let answer = json!({ "began": *lock(&began), "way": way, "device": request.device });
                    *now = Some(Session { request, child, raw, began, errors, stop, sound, pointer });
                    return Ok(answer);
                }
                Err(problem) => problems.push(problem),
            }
        }
    }
    let _ = fs::remove_file(raw);
    Err(format!("Não foi possível gravar a tela: {}", problems.last().cloned().unwrap_or_default()))
}

fn state() -> Value {
    let mut now = lock(&NOW);
    let asked = match ASKED.swap(0, Ordering::Relaxed) { 1 => "stop", 2 => "pause", _ => "" };
    let Some(session) = now.as_mut() else { return json!({ "recording": false, "asked": asked }) };
    // The window that was being recorded may have been closed.
    let ended = session.child.try_wait().ok().flatten().is_some();
    json!({ "recording": !ended, "asked": if ended { "stop" } else { asked }, "bytes": fs::metadata(&session.raw).map_or(0, |data| data.len()) })
}

/// Close the files and say where they are. `name`: how the person will see them in the folder.
fn stop(name: &str, keep: bool) -> Outcome<Value> {
    let Some(mut session) = lock(&NOW).take() else { return Err("Nenhuma gravação está em andamento.".into()) };
    session.stop.store(true, Ordering::Relaxed);
    if let Some(mut input) = session.child.stdin.take() { let _ = input.write_all(b"q"); }
    let limit = Instant::now() + Duration::from_secs(12);
    while session.child.try_wait().ok().flatten().is_none() {
        if Instant::now() > limit { let _ = session.child.kill(); let _ = session.child.wait(); break; }
        std::thread::sleep(Duration::from_millis(30));
    }
    let sound = session.sound.and_then(|thread| thread.join().ok()).flatten();
    let pointer = session.pointer.and_then(|thread| thread.join().ok());
    if !keep { let _ = fs::remove_file(&session.raw); if let Some((file, _)) = sound { let _ = fs::remove_file(file); } return Ok(Value::Null); }
    let began = lock(&session.began).unwrap_or_else(clock);
    let base = free_name(&folder()?, name);
    let video = ending(&base, "mp4");
    let done = quiet_command(ffmpeg()?).args(["-hide_banner", "-loglevel", "error", "-y", "-i"]).arg(&session.raw).args(["-c", "copy", "-movflags", "+faststart"]).arg(&video).output().map_err(|error| error.to_string())?;
    if !done.status.success() {
        let reason = lock(&session.errors).trim().to_string();
        return Err(format!("A gravação não pôde ser fechada: {}", if reason.is_empty() { String::from_utf8_lossy(&done.stderr).trim().to_string() } else { reason }));
    }
    let _ = fs::remove_file(&session.raw);
    let sound = sound.and_then(|(file, at)| { let target = base.with_file_name(format!("{} (som do computador).wav", base.file_name()?.to_string_lossy())); fs::rename(file, &target).ok().map(|()| json!({ "path": target, "began": at })) });
    let pointer = pointer.map(|pointer| pointer.told(began));
    if let Some(pointer) = pointer.as_ref().filter(|pointer| pointer["points"].as_array().is_some_and(|list| !list.is_empty())) { let _ = fs::write(ending(&base, "cliques.json"), pointer.to_string()); }
    Ok(json!({ "path": video, "began": began, "sound": sound, "pointer": pointer, "size": [session.request.place.w, session.request.place.h] }))
}

/// Unlike `with_extension`, keeps a name that has dots in it.
fn ending(base: &Path, extension: &str) -> PathBuf { let mut name = base.as_os_str().to_os_string(); name.push("."); name.push(extension); name.into() }
fn free_name(folder: &Path, name: &str) -> PathBuf {
    let clean = name.chars().map(|letter| if letter.is_control() || "\\/:*?\"<>|".contains(letter) { '-' } else { letter }).take(100).collect::<String>();
    let clean = clean.trim().trim_matches('.');
    let clean = if clean.is_empty() { "Gravação" } else { clean };
    (1..).map(|number| folder.join(if number == 1 { clean.to_string() } else { format!("{clean} ({number})") })).find(|path| ["mp4", "webm", "ogg"].iter().all(|kind| !ending(path, kind).exists())).unwrap_or_else(|| folder.join(clean))
}

/// One picture of the screen, to choose the area on it.
fn shot(request: &Request) -> Outcome<Vec<u8>> {
    let mut problem = String::new();
    for source in sources(&Request { fps: 5, cursor: false, ..request.clone() }) {
        let mut order = quiet_command(ffmpeg()?);
        order.args(["-hide_banner", "-loglevel", "error"]);
        let small = "scale=w=1280:h=800:force_original_aspect_ratio=decrease";
        if source[0] == "-filter_complex" { order.args(["-filter_complex", &format!("{},{small}", source[1])]); } else { order.args(&source).args(["-vf", small]); }
        let done = order.args(["-frames:v", "1", "-q:v", "4", "-f", "mjpeg", "pipe:1"]).stdin(Stdio::null()).output().map_err(|error| error.to_string())?;
        if done.status.success() && done.stdout.len() > 100 { return Ok(done.stdout); }
        problem = String::from_utf8_lossy(&done.stderr).trim().chars().take(300).collect();
    }
    Err(format!("Não foi possível ver a tela: {problem}"))
}

// ---------------------------------------------------------------------------
// What the interface records: webcam and microphone
// ---------------------------------------------------------------------------

fn piece(name: &str, body: &[u8]) -> Outcome<Value> {
    if name.is_empty() || name.len() > 60 || !name.chars().all(|letter| letter.is_ascii_alphanumeric() || letter == '-') { return Err("Nome inválido.".into()); }
    let path = folder()?.join(format!("gravando-{name}.parte"));
    fs::OpenOptions::new().create(true).append(true).open(path).and_then(|mut file| file.write_all(body)).map_err(|error| format!("Não foi possível guardar a gravação: {error}"))?;
    Ok(Value::Null)
}
/// The browser writes a file without its length and without an index: FFmpeg writes them again.
fn close_piece(name: &str, title: &str, extension: &str, keep: bool) -> Outcome<Value> {
    let raw = folder()?.join(format!("gravando-{name}.parte"));
    if !raw.is_file() || !["mp4", "webm", "ogg"].contains(&extension) { return Err("A gravação chegou vazia.".into()); }
    if !keep { let _ = fs::remove_file(raw); return Ok(Value::Null); }
    let base = free_name(&folder()?, title);
    let target = ending(&base, extension);
    let done = quiet_command(ffmpeg()?).args(["-hide_banner", "-loglevel", "error", "-y", "-fflags", "+genpts", "-i"]).arg(&raw).args(["-c", "copy"]).arg(&target).output().map_err(|error| error.to_string())?;
    if done.status.success() { let _ = fs::remove_file(raw); return Ok(json!({ "path": target })); }
    // What was said is never thrown away: the file of the browser is kept as it came.
    let _ = fs::remove_file(target);
    let whole = ending(&base, "mkv");
    fs::rename(&raw, &whole).map_err(|_| format!("A gravação não pôde ser fechada: {}", String::from_utf8_lossy(&done.stderr).trim()))?;
    Ok(json!({ "path": whole }))
}

// ---------------------------------------------------------------------------
// Sound of the computer
// ---------------------------------------------------------------------------

/// A WAV that is written while it grows. The sizes of the header are filled in at the end.
#[cfg_attr(not(windows), allow(dead_code))]
struct Wave { file: std::io::BufWriter<fs::File>, channels: u16, rate: u32, frames: u64 }
#[cfg_attr(not(windows), allow(dead_code))]
impl Wave {
    fn new(path: &Path, channels: u16, rate: u32) -> std::io::Result<Self> {
        let mut file = std::io::BufWriter::new(fs::File::create(path)?);
        file.write_all(&[0; 44])?;
        Ok(Self { file, channels, rate, frames: 0 })
    }
    fn silence(&mut self, frames: u64) { let _ = std::io::copy(&mut std::io::Read::take(std::io::repeat(0), frames * u64::from(self.channels) * 2), &mut self.file); self.frames += frames; }
    /// Windows sends nothing while nothing plays: the hole has to be there in the file.
    fn add(&mut self, samples: &[f32], elapsed: f64) {
        let count = samples.len() as u64 / u64::from(self.channels);
        let expected = (elapsed * f64::from(self.rate)) as u64;
        if expected > self.frames + count + u64::from(self.rate) / 6 { self.silence(expected - self.frames - count); }
        for sample in samples { let _ = self.file.write_all(&((sample.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()); }
        self.frames += count;
    }
    fn close(mut self, elapsed: f64) -> std::io::Result<()> {
        use std::io::Seek;
        let expected = (elapsed * f64::from(self.rate)) as u64;
        if expected > self.frames { self.silence(expected - self.frames); }
        let (block, size) = (self.channels * 2, (self.frames * u64::from(self.channels) * 2).min(u64::from(u32::MAX - 44)) as u32);
        let mut head = Vec::with_capacity(44);
        head.extend(b"RIFF"); head.extend((36 + size).to_le_bytes()); head.extend(b"WAVEfmt "); head.extend(16_u32.to_le_bytes()); head.extend(1_u16.to_le_bytes()); head.extend(self.channels.to_le_bytes());
        head.extend(self.rate.to_le_bytes()); head.extend((self.rate * u32::from(block)).to_le_bytes()); head.extend(block.to_le_bytes()); head.extend(16_u16.to_le_bytes()); head.extend(b"data"); head.extend(size.to_le_bytes());
        self.file.seek(std::io::SeekFrom::Start(0))?;
        self.file.write_all(&head)?;
        self.file.flush()
    }
}

/// Record what comes out of the speakers until `stop`. `None`: this computer has no sound output.
#[cfg(target_os = "windows")]
fn computer_sound(target: &Path, stop: &AtomicBool) -> Option<(PathBuf, f64)> {
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    let device = cpal::default_host().default_output_device()?;
    let config = device.default_output_config().ok()?;
    let channels = config.channels();
    let rate = config.sample_rate().0;
    let wave = Arc::new(Mutex::new(Some(Wave::new(target, channels, rate).ok()?)));
    let (began, first) = (clock(), Instant::now());
    let writer = wave.clone();
    // An input stream over an output device is how WASAPI listens to what the computer plays.
    let stream = device.build_input_stream(&config.config(), move |samples: &[f32], _: &cpal::InputCallbackInfo| {
        if let Some(wave) = lock(&writer).as_mut() { wave.add(samples, first.elapsed().as_secs_f64()); }
    }, |_| {}, None).ok()?;
    stream.play().ok()?;
    while !stop.load(Ordering::Relaxed) { std::thread::sleep(Duration::from_millis(40)); }
    drop(stream);
    let wave = lock(&wave).take()?;
    wave.close(first.elapsed().as_secs_f64()).ok()?;
    Some((target.to_path_buf(), began))
}
#[cfg(not(target_os = "windows"))]
fn computer_sound(_: &Path, _: &AtomicBool) -> Option<(PathBuf, f64)> { None }

// ---------------------------------------------------------------------------
// The pointer
// ---------------------------------------------------------------------------

/// Path and clicks of the pointer, in shares of what was recorded.
#[derive(Default)]
struct Pointer { points: Vec<(f64, f32, f32)>, clicks: Vec<(f64, f32, f32)> }
impl Pointer {
    /// With the times counted from the first picture.
    fn told(&self, began: f64) -> Value {
        let list = |points: &[(f64, f32, f32)]| points.iter().map(|(at, x, y)| json!([((at - began) / 10.0).round() / 100.0, (x * 10_000.0).round() / 10_000.0, (y * 10_000.0).round() / 10_000.0])).collect::<Vec<_>>();
        json!({ "points": list(&self.points), "clicks": list(&self.clicks) })
    }
}

/// Follow the pointer, its buttons and the two shortcuts of the recorder. No other key is looked at.
#[cfg(target_os = "windows")]
fn watch_pointer(request: &Request, stop: &AtomicBool) -> Pointer {
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
    use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetWindowRect};
    // SAFETY: these calls only read the state of the pointer, of the keys and of a window.
    let held = |key: u16| unsafe { GetAsyncKeyState(i32::from(key)) } < 0;
    let down = |key: windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY| held(key.0);
    // Exactly the chosen keys: with Ctrl+F9, Ctrl+Shift+F9 is another shortcut.
    let pressed_keys = |keys: Option<crate::hotkeys::Keys>| keys.is_some_and(|keys| held(keys.key) && [(1, 0x12), (2, 0x11), (4, 0x10)].iter().all(|(bit, key)| (keys.modifiers & bit != 0) == held(*key)));
    let mut pointer = Pointer::default();
    let (mut pressed, mut keys, mut round) = (false, true, 0_u32);
    while !stop.load(Ordering::Relaxed) {
        let mut place = request.place;
        if request.kind == "window" {
            let mut rect = RECT::default();
            if unsafe { GetWindowRect(HWND(request.id as isize as *mut _), &mut rect) }.is_ok() { place = Area { x: rect.left, y: rect.top, w: rect.right - rect.left, h: rect.bottom - rect.top }; }
        }
        let mut at = POINT::default();
        if unsafe { GetCursorPos(&mut at) }.is_ok() && place.w > 0 && place.h > 0 {
            let (x, y) = ((at.x - place.x) as f32 / place.w as f32, (at.y - place.y) as f32 / place.h as f32);
            let inside = (0.0..=1.0).contains(&x) && (0.0..=1.0).contains(&y);
            let click = down(VK_LBUTTON) || down(VK_RBUTTON);
            if click && !pressed && inside { pointer.clicks.push((clock(), x, y)); }
            pressed = click;
            let still = pointer.points.last().is_some_and(|(_, a, b)| (a - x).abs() + (b - y).abs() < 0.002);
            if round % 6 == 0 && inside && !still && pointer.points.len() < 400_000 { pointer.points.push((clock(), x, y)); }
        }
        // The keys may still be down from starting the recording: `keys` begins as already seen.
        let [stops, pauses] = crate::hotkeys::chosen();
        let asked = if pressed_keys(stops) { 1 } else if pressed_keys(pauses) { 2 } else { 0 };
        if asked > 0 && !keys { ASKED.store(asked, Ordering::Relaxed); }
        keys = asked > 0;
        round = round.wrapping_add(1);
        std::thread::sleep(Duration::from_millis(12));
    }
    pointer
}
#[cfg(not(target_os = "windows"))]
fn watch_pointer(_: &Request, _: &AtomicBool) -> Pointer { Pointer::default() }

// ---------------------------------------------------------------------------
// What can be recorded
// ---------------------------------------------------------------------------

#[cfg(target_os = "windows")]
fn screens() -> Vec<Value> {
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1};
    let mut found = Vec::new();
    // The order is the one FFmpeg uses: the outputs of the first card that has any.
    // SAFETY: plain COM calls; every object is released when it goes out of scope.
    unsafe {
        let Ok(factory) = CreateDXGIFactory1::<IDXGIFactory1>() else { return found };
        for index in 0..8 {
            let Ok(adapter) = factory.EnumAdapters1(index) else { break };
            for output in 0..8 {
                let Ok(screen) = adapter.EnumOutputs(output) else { break };
                let Ok(about) = screen.GetDesc() else { continue };
                let area = about.DesktopCoordinates;
                found.push(json!({ "id": if index == 0 { i64::from(output) } else { 100 + i64::from(output) }, "x": area.left, "y": area.top, "w": area.right - area.left, "h": area.bottom - area.top, "main": area.left == 0 && area.top == 0 }));
            }
        }
    }
    found
}
#[cfg(not(target_os = "windows"))]
fn screens() -> Vec<Value> { vec![json!({ "id": 0, "x": 0, "y": 0, "w": 1280, "h": 720, "main": true })] }

#[cfg(target_os = "windows")]
fn windows_open() -> Vec<Value> {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowLongW, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE, WS_EX_TOOLWINDOW};
    unsafe extern "system" fn each(window: HWND, list: LPARAM) -> BOOL {
        // SAFETY: `list` is the vector below, alive during the whole call.
        unsafe {
            let list = &mut *(list.0 as *mut Vec<Value>);
            let (mut title, mut area, mut cloaked, mut owner) = ([0_u16; 256], RECT::default(), 0_u32, 0_u32);
            let length = GetWindowTextW(window, &mut title);
            let _ = DwmGetWindowAttribute(window, DWMWA_CLOAKED, (&raw mut cloaked).cast(), 4);
            GetWindowThreadProcessId(window, Some(&mut owner));
            let small = GetWindowRect(window, &mut area).is_err() || area.right - area.left < 120 || area.bottom - area.top < 90;
            let helper = GetWindowLongW(window, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0;
            if length > 0 && !small && !helper && cloaked == 0 && owner != std::process::id() && IsWindowVisible(window).as_bool() && !IsIconic(window).as_bool() {
                list.push(json!({ "id": window.0 as isize as i64, "title": String::from_utf16_lossy(&title[..length as usize]), "x": area.left, "y": area.top, "w": area.right - area.left, "h": area.bottom - area.top }));
            }
        }
        true.into()
    }
    let mut list: Vec<Value> = Vec::new();
    // SAFETY: the callback only runs during this call.
    unsafe { let _ = EnumWindows(Some(each), LPARAM(&raw mut list as isize)); }
    list.retain(|item| item["title"] != "Program Manager");
    list
}
#[cfg(not(target_os = "windows"))]
fn windows_open() -> Vec<Value> { Vec::new() }

/// Recordings that a power cut or a failure left behind. They open like any video.
fn left_behind() -> Vec<PathBuf> {
    if lock(&NOW).is_some() { return Vec::new(); }
    let Ok(folder) = folder() else { return Vec::new() };
    fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|kind| kind == "mkv") && path.file_name().is_some_and(|name| name.to_string_lossy().starts_with("gravando-")) && fs::metadata(path).is_ok_and(|data| data.len() > 50_000)).collect()
}

pub fn call(operation: &str, input: &Value, body: &[u8]) -> Option<Outcome<Reply>> {
    let field = |name: &str| input[name].as_str().unwrap_or_default().to_string();
    let request = || serde_json::from_value::<Request>(input.clone()).map_err(|error| format!("Pedido inválido ao gravador: {error}"));
    let keep = input["keep"].as_bool().unwrap_or(true);
    Some(match operation {
        "recorder_sources" => Ok(json!({ "screens": screens(), "windows": windows_open(), "folder": lock(&FOLDER).clone(), "left": left_behind() })),
        "recorder_shot" => return Some(request().and_then(|request| shot(&request)).map(Reply::Bytes)),
        "recorder_start" => request().and_then(start),
        "recorder_state" => Ok(state()),
        "recorder_stop" => stop(&field("name"), keep),
        // Written beside the recording. A copy of the video in another folder has none.
        "recorder_pointer" => Ok(fs::read_to_string(Path::new(&field("path")).with_extension("cliques.json")).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or(Value::Null)),
        "recorder_piece" => piece(&field("name"), body),
        "recorder_close" => close_piece(&field("name"), &field("title"), &field("extension"), keep),
        _ => return None,
    }.map(Reply::Json))
}

/// The program is closing: nothing keeps recording behind the person's back.
pub fn give_up() { if lock(&NOW).is_some() { let _ = stop("Gravação", true); } }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_silent_computer_leaves_the_hole_in_the_sound() {
        let path = std::env::temp_dir().join(format!("edit-master-som-{}.wav", uuid::Uuid::new_v4()));
        let mut wave = Wave::new(&path, 2, 1000).unwrap();
        wave.add(&[0.5; 200], 0.1); // 100 frames on time
        wave.add(&[0.5; 200], 1.1); // nothing played for one second
        wave.close(2.0).unwrap();
        let bytes = fs::read(&path).unwrap();
        let _ = fs::remove_file(path);
        assert_eq!(bytes.len(), 44 + 2000 * 4);
        let at = |frame: usize| i16::from_le_bytes([bytes[44 + frame * 4], bytes[45 + frame * 4]]);
        assert!(at(50) > 16_000 && at(500) == 0 && at(1050) > 16_000 && at(1500) == 0);
        assert_eq!(u32::from_le_bytes(bytes[40..44].try_into().unwrap()), 8000);
    }

    #[test]
    fn names_never_leave_the_folder() {
        let folder = std::env::temp_dir();
        assert_eq!(free_name(&folder, "../a:b").parent(), Some(folder.as_path()));
        assert!(piece("../x", b"1").is_err());
    }

    /// Needs a screen. The Windows machine of GitHub has one; without it, only says so.
    #[test]
    fn records_the_screen() {
        let Some(screen) = screens().into_iter().next().filter(|_| cfg!(windows) || std::env::var("DISPLAY").is_ok()) else { println!("sem tela neste computador"); return };
        let area = |x: i64| json!({ "x": x, "y": 0, "w": 640, "h": 360 });
        let request = json!({ "kind": "area", "id": screen["id"], "place": { "x": screen["x"], "y": screen["y"], "w": 640, "h": 360 }, "inside": area(0), "fps": 15, "height": 0, "cursor": true, "sound": true, "device": "cpu" });
        match call("recorder_start", &request, &[]).unwrap() {
            Ok(Reply::Json(answer)) => println!("gravando por {}", answer["way"]),
            Ok(Reply::Bytes(_)) => unreachable!(),
            Err(problem) => { println!("esta máquina não deixa gravar a tela: {problem}"); return }
        }
        std::thread::sleep(Duration::from_millis(2500));
        assert_eq!(state()["recording"], true);
        let done = stop("Teste do gravador", true).unwrap();
        let info = crate::engine::probe(done["path"].as_str().unwrap()).unwrap();
        println!("{info} som: {}", done["sound"]);
        assert!(info["duration"].as_f64().unwrap() > 1.5, "{info}");
        let _ = fs::remove_file(done["path"].as_str().unwrap());
        if let Some(sound) = done["sound"]["path"].as_str() { let _ = fs::remove_file(sound); }
    }
}
