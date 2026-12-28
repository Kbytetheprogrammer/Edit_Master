//! Renders the timeline to MP4 with FFmpeg, matching the preview of the editor.

use std::collections::HashMap;
use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::system::{quiet_command, real_path};
use crate::{ffprobe_has_audio, ffprobe_media_duration, ProjectKeyframe, ProjectSubtitle};

/// Above this size the filter graph goes to a file: Windows limits a command line to 32 KB.
const MAX_INLINE_GRAPH: usize = 6_000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportMediaInput {
    id: String,
    source_path: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportClipInput {
    media_id: String,
    #[serde(rename = "type")]
    media_type: String,
    duration: f64,
    start: f64,
    end: f64,
    #[serde(default)] audio_gain: Option<f64>,
    #[serde(default)] audio_fade_in: Option<f64>,
    #[serde(default)] audio_fade_out: Option<f64>,
    #[serde(default)] audio_muted: Option<bool>,
    #[serde(default)] playback_speed: Option<f64>,
    #[serde(default)] color_brightness: Option<f64>,
    #[serde(default)] color_contrast: Option<f64>,
    #[serde(default)] color_saturation: Option<f64>,
    #[serde(default)] color_warmth: Option<f64>,
    #[serde(default)] overlay_x: Option<f64>,
    #[serde(default)] overlay_y: Option<f64>,
    #[serde(default)] overlay_scale: Option<f64>,
    #[serde(default)] overlay_opacity: Option<f64>,
    #[serde(default)] overlay_rotation: Option<f64>,
    #[serde(default)] keyframes: Vec<ProjectKeyframe>,
}

impl ExportClipInput {
    fn is_visual(&self) -> bool { matches!(self.media_type.as_str(), "video" | "image") }

    fn source_start(&self) -> f64 { self.start.max(0.0) }

    /// Seconds read from the original file. `start` and `end` are positions in that file.
    fn source_duration(&self) -> f64 { (self.end - self.source_start()).max(0.0) }

    fn speed(&self) -> f64 {
        if self.media_type == "image" { 1.0 } else { self.playback_speed.unwrap_or(1.0).clamp(0.25, 2.0) }
    }

    /// Seconds the segment takes in the MP4.
    fn rendered_duration(&self) -> f64 { self.source_duration() / self.speed() }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportTimelineRequest {
    ffmpeg_path: String,
    output_path: String,
    media: Vec<ExportMediaInput>,
    clips: Vec<ExportClipInput>,
    #[serde(default = "default_width")] width: u32,
    #[serde(default = "default_height")] height: u32,
    #[serde(default = "default_fps")] fps: u32,
    #[serde(default = "default_crf")] crf: u32,
    #[serde(default)] subtitles: Vec<ProjectSubtitle>,
}

fn default_width() -> u32 { 1920 }
fn default_height() -> u32 { 1080 }
fn default_fps() -> u32 { 60 }
fn default_crf() -> u32 { 20 }

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    output_path: String,
    duration_seconds: f64,
    video_segments: usize,
    audio_segments: usize,
}

/// Files that exist only while FFmpeg runs. They are removed on every exit path.
struct TemporaryFiles(Vec<PathBuf>);

impl TemporaryFiles {
    fn write(&mut self, extension: &str, contents: &str) -> Result<String, String> {
        let name = format!("edit-master-{}.{extension}", Uuid::new_v4());
        let path = std::env::temp_dir().join(&name);
        self.0.push(path.clone());
        fs::write(&path, contents)
            .map_err(|error| format!("Não foi possível preparar os arquivos temporários da exportação: {error}"))?;
        Ok(name)
    }
}

impl Drop for TemporaryFiles {
    fn drop(&mut self) {
        for path in &self.0 { let _ = fs::remove_file(path); }
    }
}

type Matrix = [[f64; 3]; 3];

fn multiply(left: Matrix, right: Matrix) -> Matrix {
    let mut result = [[0.0; 3]; 3];
    for (row, line) in result.iter_mut().enumerate() {
        for (column, cell) in line.iter_mut().enumerate() {
            *cell = (0..3).map(|index| left[row][index] * right[index][column]).sum();
        }
    }
    result
}

/// Same matrix as the CSS `saturate()` filter used by the preview.
fn saturation_matrix(percent: f64) -> Matrix {
    let s = percent.clamp(0.0, 200.0) / 100.0;
    let (r, g, b) = (0.213, 0.715, 0.072);
    [
        [r + (1.0 - r) * s, g - g * s, b - b * s],
        [r - r * s, g + (1.0 - g) * s, b - b * s],
        [r - r * s, g - g * s, b + (1.0 - b) * s],
    ]
}

/// Same matrix as the CSS `sepia()` filter. The preview applies 45% of the slider.
fn warmth_matrix(value: f64) -> Matrix {
    let w = value.clamp(0.0, 100.0) / 100.0 * 0.45;
    let sepia = [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]];
    let mut matrix = [[0.0; 3]; 3];
    for row in 0..3 {
        for column in 0..3 {
            let identity = if row == column { 1.0 } else { 0.0 };
            matrix[row][column] = identity * (1.0 - w) + sepia[row][column] * w;
        }
    }
    matrix
}

/// Colour filters in the order of the preview: brightness, contrast, saturation, warmth.
fn color_filters(clip: &ExportClipInput) -> String {
    let brightness = clip.color_brightness.unwrap_or(100.0).clamp(0.0, 200.0) / 100.0;
    let contrast = clip.color_contrast.unwrap_or(100.0).clamp(0.0, 200.0) / 100.0;
    let saturation = clip.color_saturation.unwrap_or(100.0);
    let warmth = clip.color_warmth.unwrap_or(0.0);
    let mut filters = String::new();
    if brightness != 1.0 || contrast != 1.0 {
        let curve = format!("(clip(val*{brightness:.4},0,255)-127.5)*{contrast:.4}+127.5");
        let _ = write!(filters, ",lutrgb=r='{curve}':g='{curve}':b='{curve}'");
    }
    if saturation != 100.0 || warmth > 0.0 {
        let m = multiply(warmth_matrix(warmth), saturation_matrix(saturation));
        let _ = write!(
            filters,
            ",colorchannelmixer=rr={:.5}:rg={:.5}:rb={:.5}:gr={:.5}:gg={:.5}:gb={:.5}:br={:.5}:bg={:.5}:bb={:.5}",
            m[0][0], m[0][1], m[0][2], m[1][0], m[1][1], m[1][2], m[2][0], m[2][1], m[2][2]
        );
    }
    filters
}

/// A transform value over the output time of one segment.
#[derive(Debug, Clone, PartialEq)]
enum Track {
    Fixed(f64),
    /// (seconds from the start of the segment in the MP4, value), sorted by time.
    Animated(Vec<(f64, f64)>),
}

impl Track {
    fn new(clip: &ExportClipInput, base: Option<f64>, default: f64, range: (f64, f64), pick: fn(&ProjectKeyframe) -> Option<f64>) -> Self {
        let limit = |value: f64| value.clamp(range.0, range.1);
        let mut points = clip.keyframes.iter()
            .filter_map(|frame| pick(frame).map(|value| (frame.time, value)))
            .filter(|(time, value)| time.is_finite() && value.is_finite())
            .map(|(time, value)| ((time.max(0.0) - clip.source_start()) / clip.speed(), limit(value)))
            .collect::<Vec<_>>();
        points.sort_by(|left, right| left.0.total_cmp(&right.0));
        points.dedup_by(|next, previous| (next.0 - previous.0).abs() < 1e-4);
        match points.as_slice() {
            [] => Track::Fixed(limit(base.filter(|value| value.is_finite()).unwrap_or(default))),
            [(_, value)] => Track::Fixed(*value),
            _ if points.iter().all(|point| point.1 == points[0].1) => Track::Fixed(points[0].1),
            _ => Track::Animated(points),
        }
    }

    fn at(&self, time: f64) -> f64 {
        match self {
            Track::Fixed(value) => *value,
            Track::Animated(points) => points.windows(2).fold(points[0].1, |value, pair| {
                let ratio = ((time - pair[0].0) / (pair[1].0 - pair[0].0)).clamp(0.0, 1.0);
                value + (pair[1].1 - pair[0].1) * ratio
            }),
        }
    }

    /// FFmpeg expression of `t`. A flat sum, because nested `if`s hit the parser depth limit.
    fn expression(&self) -> String {
        match self {
            Track::Fixed(value) => format!("{value:.5}"),
            Track::Animated(points) => {
                let mut text = format!("({:.5}", points[0].1);
                for pair in points.windows(2) {
                    let _ = write!(text, "+({:.5})*clip((t-({:.5}))/{:.5},0,1)", pair[1].1 - pair[0].1, pair[0].0, pair[1].0 - pair[0].0);
                }
                text.push(')');
                text
            }
        }
    }

    fn is_fixed_at(&self, expected: f64) -> bool { *self == Track::Fixed(expected) }
}

struct Transform { x: Track, y: Track, scale: Track, rotation: Track, opacity: Track }

impl Transform {
    fn of(clip: &ExportClipInput) -> Self {
        Self {
            x: Track::new(clip, clip.overlay_x, 50.0, (0.0, 100.0), |frame| frame.x),
            y: Track::new(clip, clip.overlay_y, 50.0, (0.0, 100.0), |frame| frame.y),
            scale: Track::new(clip, clip.overlay_scale, 100.0, (1.0, 300.0), |frame| frame.scale),
            rotation: Track::new(clip, clip.overlay_rotation, 0.0, (-3600.0, 3600.0), |frame| frame.rotation),
            opacity: Track::new(clip, clip.overlay_opacity, 100.0, (0.0, 100.0), |frame| frame.opacity),
        }
    }

    fn is_neutral(&self) -> bool {
        self.x.is_fixed_at(50.0) && self.y.is_fixed_at(50.0) && self.scale.is_fixed_at(100.0)
            && self.rotation.is_fixed_at(0.0) && self.opacity.is_fixed_at(100.0)
    }
}

/// `sendcmd` script that changes the opacity of one filter frame by frame.
fn opacity_commands(track: &Track, target: &str, duration: f64, fps: u32) -> String {
    let mut script = String::new();
    let mut previous = String::new();
    for frame in 0..=(duration * f64::from(fps)).ceil() as u64 {
        let time = frame as f64 / f64::from(fps);
        let value = format!("{:.4}", track.at(time) / 100.0);
        if value != previous {
            let _ = writeln!(script, "{time:.5} {target} aa {value};");
            previous = value;
        }
    }
    script
}

/// Filters that turn input `index` into the `[v{index}]` segment.
fn video_filters(clip: &ExportClipInput, index: usize, size: (u32, u32), fps: u32, temporary: &mut TemporaryFiles) -> Result<Vec<String>, String> {
    let (width, height) = size;
    let duration = clip.rendered_duration();
    let transform = Transform::of(clip);
    // Transparent padding and alpha are kept until the overlay on black, so a PNG
    // with transparency looks like the preview.
    let mut chain = format!(
        "[{index}:v:0]setpts=(PTS-STARTPTS)/{:.4},fps={fps},scale={width}:{height}:force_original_aspect_ratio=decrease,setsar=1,format=gbrap{},pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black@0",
        clip.speed(),
        color_filters(clip)
    );
    let mut position = "x=0:y=0".to_string();
    if !transform.is_neutral() {
        match &transform.opacity {
            Track::Fixed(value) if *value == 100.0 => {}
            Track::Fixed(value) => { let _ = write!(chain, ",colorchannelmixer=aa={:.4}", value / 100.0); }
            track => {
                let target = format!("colorchannelmixer@opacity{index}");
                let script = temporary.write("cmd", &opacity_commands(track, &target, duration, fps))?;
                let _ = write!(chain, ",sendcmd=f={script},{target}=aa={:.4}", track.at(0.0) / 100.0);
            }
        }
        // Rotation comes before scale: only `scale` and `overlay` accept frames that change size.
        if !transform.rotation.is_fixed_at(0.0) {
            let _ = write!(chain, ",rotate=a='{}*PI/180':ow='hypot(iw,ih)':oh=ow:c=black@0", transform.rotation.expression());
        }
        if !transform.scale.is_fixed_at(100.0) {
            let scale = transform.scale.expression();
            let _ = write!(chain, ",scale=w='max(2,iw*{scale}/100)':h='max(2,ih*{scale}/100)':eval=frame");
        }
        // The preview moves the picture 1.2% of the frame for each point of the slider.
        position = format!(
            "x='(W-w)/2+W*({}-50)*0.012':y='(H-h)/2+H*({}-50)*0.012'",
            transform.x.expression(), transform.y.expression()
        );
    }
    let _ = write!(chain, "[fg{index}]");
    Ok(vec![
        chain,
        format!("color=c=black:s={width}x{height}:r={fps}:d={duration:.4},format=gbrp[bg{index}]"),
        // The black background sets the exact length of the segment.
        format!("[bg{index}][fg{index}]overlay={position}:eof_action=repeat:format=gbrp,format=yuv420p,setsar=1[v{index}]"),
    ])
}

fn atempo_chain(speed: f64) -> String {
    let mut remaining = speed.clamp(0.25, 2.0);
    let mut filters = Vec::new();
    while remaining < 0.5 - f64::EPSILON {
        filters.push("atempo=0.5".to_string());
        remaining /= 0.5;
    }
    filters.push(format!("atempo={remaining:.4}"));
    filters.join(",")
}

/// Speed, volume and fades of one audio source, without labels.
fn audio_filters(clip: &ExportClipInput) -> String {
    let duration = clip.rendered_duration();
    let mut chain = format!(
        "atrim=duration={:.4},asetpts=PTS-STARTPTS,{},aresample=48000,aformat=channel_layouts=stereo,volume={:.4}",
        clip.source_duration(), atempo_chain(clip.speed()), clip.audio_gain.unwrap_or(1.0).clamp(0.0, 2.0)
    );
    let fade_in = clip.audio_fade_in.unwrap_or(0.0).clamp(0.0, duration);
    let fade_out = clip.audio_fade_out.unwrap_or(0.0).clamp(0.0, duration);
    if fade_in > 0.0 { let _ = write!(chain, ",afade=t=in:st=0:d={fade_in:.4}"); }
    if fade_out > 0.0 { let _ = write!(chain, ",afade=t=out:st={:.4}:d={fade_out:.4}", duration - fade_out); }
    chain
}

fn ass_timestamp(seconds: f64) -> String {
    let total = (seconds.max(0.0) * 100.0).round() as u64;
    format!("{}:{:02}:{:02}.{:02}", total / 360_000, total / 6_000 % 60, total / 100 % 60, total % 100)
}

fn ass_text(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\r', "\n").replace('\0', "").trim()
        // A zero-width joiner stops libass from reading `\N`, `\h` or `{…}` typed by the user.
        .replace('\\', "\\\u{2060}").replace('{', "\\{").replace('}', "\\}")
        .replace('\n', "\\N")
}

/// Captions and titles in the time of the MP4, styled like the preview.
/// Returns `None` when no cue is visible in the exported segments.
fn build_subtitle_script(subtitles: &[ProjectSubtitle], clips: &[&ExportClipInput]) -> Option<String> {
    let mut events = String::new();
    let mut cursor = 0.0_f64;
    for clip in clips {
        let (start, end) = (clip.source_start(), clip.source_start() + clip.source_duration());
        for cue in subtitles.iter().filter(|cue| cue.media_id == clip.media_id) {
            if !cue.start.is_finite() || !cue.end.is_finite() || cue.text.trim().is_empty() { continue; }
            let (from, to) = (cue.start.max(start), cue.end.min(end));
            if to <= from { continue; }
            let style = if cue.kind == "title" { "Title" } else { "Caption" };
            let _ = writeln!(
                events, "Dialogue: 0,{},{},{style},,0,0,0,,{}",
                ass_timestamp(cursor + (from - start) / clip.speed()),
                ass_timestamp(cursor + (to - start) / clip.speed()),
                ass_text(&cue.text)
            );
        }
        cursor += clip.rendered_duration();
    }
    if events.is_empty() { return None; }
    Some(format!(
        "[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n\
         [V4+ Styles]\n\
         Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n\
         Style: Caption,Segoe UI,62,&H00FFFFFF,&H00FFFFFF,&H66000000,&H66000000,-1,0,0,0,100,100,0,0,3,14,0,2,154,154,90,1\n\
         Style: Title,Segoe UI,94,&H00FFFFFF,&H00FFFFFF,&HAA000000,&HAA000000,-1,0,0,0,100,100,0,0,3,16,0,8,192,192,130,1\n\n\
         [Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n{events}"
    ))
}

/// `-filter_complex_script` became `-/filter_complex` in FFmpeg 7.
fn graph_file_option(ffmpeg: &Path) -> &'static str {
    let version = quiet_command(ffmpeg).arg("-version").output().ok()
        .map(|output| String::from_utf8_lossy(&output.stdout).into_owned())
        .unwrap_or_default();
    let major = version.split_whitespace().nth(2)
        .and_then(|value| value.trim_start_matches('n').split(['.', '-']).next())
        .and_then(|value| value.parse::<u32>().ok());
    if matches!(major, Some(major) if major < 7) { "-filter_complex_script" } else { "-/filter_complex" }
}

fn tail(text: &str, limit: usize) -> String {
    let text = text.trim();
    let skipped = text.chars().count().saturating_sub(limit);
    text.chars().skip(skipped).collect()
}

pub fn export_timeline(request: ExportTimelineRequest) -> Result<ExportResult, String> {
    let ffmpeg = real_path(&request.ffmpeg_path).ok().filter(|path| path.is_file())
        .ok_or("Selecione um ffmpeg.exe válido nas configurações de exportação.")?;
    let size = (request.width.clamp(640, 3840) / 2 * 2, request.height.clamp(360, 2160) / 2 * 2);
    let fps = request.fps.clamp(24, 60);
    let crf = request.crf.clamp(16, 30);

    let requested = PathBuf::from(&request.output_path);
    if !requested.extension().is_some_and(|value| value.eq_ignore_ascii_case("mp4")) {
        return Err("O arquivo de saída deve terminar em .mp4.".into());
    }
    let file_name = requested.file_name().ok_or("Escolha um nome para o arquivo de saída.")?;
    let folder = requested.parent().filter(|path| !path.as_os_str().is_empty()).unwrap_or(Path::new("."));
    fs::create_dir_all(folder).map_err(|error| format!("Não foi possível criar a pasta de destino: {error}"))?;
    let folder = real_path(folder).map_err(|error| format!("Não foi possível acessar a pasta de destino: {error}"))?;
    let output = folder.join(file_name);

    let mut sources = HashMap::new();
    for media in &request.media {
        let path = real_path(&media.source_path).ok().filter(|path| path.is_file())
            .ok_or_else(|| format!("O arquivo “{}” não foi encontrado. Use Localizar arquivo na biblioteca.", media.source_path))?;
        if real_path(&output).is_ok_and(|existing| existing == path) {
            return Err("O destino escolhido é um dos vídeos originais do projeto. Escolha outro nome para não perder o original.".into());
        }
        sources.insert(media.id.as_str(), path);
    }
    let source = |clip: &ExportClipInput| sources.get(clip.media_id.as_str())
        .ok_or_else(|| format!("A mídia '{}' não está no projeto.", clip.media_id));

    let visual = request.clips.iter().filter(|clip| clip.is_visual()).collect::<Vec<_>>();
    let soundtrack = request.clips.iter()
        .filter(|clip| clip.media_type == "audio" && !clip.audio_muted.unwrap_or(false))
        .collect::<Vec<_>>();
    if visual.is_empty() { return Err("Adicione pelo menos um vídeo ou imagem à timeline antes de exportar.".into()); }
    for clip in visual.iter().chain(&soundtrack) {
        let valid = clip.start.is_finite() && clip.end.is_finite() && clip.duration.is_finite();
        if !valid || clip.source_duration() <= 0.05 {
            return Err(format!("O segmento '{}' tem duração inválida.", source(clip)?.display()));
        }
    }

    let mut temporary = TemporaryFiles(Vec::new());
    let mut command = quiet_command(&ffmpeg);
    // Temporary files are named in ASCII and referenced from here, so apostrophes
    // and accents in the user's folders never reach the filter graph.
    command.current_dir(std::env::temp_dir());
    command.args(["-y", "-nostdin", "-hide_banner", "-loglevel", "error"]);

    let mut filters = Vec::new();
    for (index, clip) in visual.iter().enumerate() {
        let path = source(clip)?;
        if clip.media_type == "image" {
            // GIFs have their own reader, which does not know `-loop`.
            if path.extension().is_some_and(|value| value.eq_ignore_ascii_case("gif")) {
                command.args(["-stream_loop", "-1"]);
            } else {
                command.args(["-loop", "1", "-framerate", &fps.to_string()]);
            }
        } else {
            command.args(["-ss", &format!("{:.4}", clip.source_start())]);
        }
        command.args(["-t", &format!("{:.4}", clip.source_duration()), "-i"]).arg(path);
        filters.extend(video_filters(clip, index, size, fps, &mut temporary)?);
    }
    for (index, clip) in soundtrack.iter().enumerate() {
        command.args(["-ss", &format!("{:.4}", clip.source_start()), "-t", &format!("{:.4}", clip.source_duration()), "-i"]).arg(source(clip)?);
        let input = visual.len() + index;
        let delay = soundtrack[..index].iter().map(|previous| previous.rendered_duration()).sum::<f64>() * 1000.0;
        filters.push(format!("[{input}:a:0]{},adelay={delay:.0}|{delay:.0}[s{index}]", audio_filters(clip)));
    }
    let mut segments = String::new();
    for (index, clip) in visual.iter().enumerate() {
        let audible = clip.media_type == "video" && !clip.audio_muted.unwrap_or(false) && ffprobe_has_audio(&ffmpeg, source(clip)?)?;
        let duration = clip.rendered_duration();
        // apad + atrim give every segment exactly the length of its picture.
        filters.push(if audible {
            format!("[{index}:a:0]{},apad,atrim=duration={duration:.4}[a{index}]", audio_filters(clip))
        } else {
            format!("anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration={duration:.4}[a{index}]")
        });
        let _ = write!(segments, "[v{index}][a{index}]");
    }
    filters.push(format!("{segments}concat=n={}:v=1:a=1[picture][voice]", visual.len()));
    if soundtrack.is_empty() {
        filters.push("[voice]anull[aout]".into());
    } else {
        let labels = (0..soundtrack.len()).map(|index| format!("[s{index}]")).collect::<String>();
        // normalize=0 keeps the chosen volumes; the limiter only acts on peaks.
        filters.push(format!(
            "[voice]{labels}amix=inputs={}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.97:level=0[aout]",
            soundtrack.len() + 1
        ));
    }
    filters.push(match build_subtitle_script(&request.subtitles, &visual) {
        Some(script) => format!("[picture]subtitles=filename={}[vout]", temporary.write("ass", &script)?),
        None => "[picture]null[vout]".into(),
    });

    let graph = filters.join(";");
    if graph.len() > MAX_INLINE_GRAPH {
        command.args([graph_file_option(&ffmpeg), &temporary.write("txt", &graph)?]);
    } else {
        command.args(["-filter_complex", &graph]);
    }
    let total: f64 = visual.iter().map(|clip| clip.rendered_duration()).sum();
    command.args([
        "-map", "[vout]", "-map", "[aout]", "-c:v", "libx264", "-preset", "fast", "-crf", &crf.to_string(),
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", &format!("{total:.4}"),
    ]);
    // Render beside the destination and swap at the end: a failed export must not
    // destroy a video that was already there.
    let partial = folder.join(format!(".edit-master-{}.mp4", Uuid::new_v4()));
    temporary.0.push(partial.clone());
    let result = command.arg(&partial).output().map_err(|error| format!("Não foi possível iniciar o FFmpeg: {error}"))?;
    if !result.status.success() {
        return Err(format!("A exportação MP4 falhou: {}", tail(&String::from_utf8_lossy(&result.stderr), 1200)));
    }
    let duration_seconds = ffprobe_media_duration(&ffmpeg, &partial)?;
    if (duration_seconds - total).abs() > (total * 0.02).max(0.5) {
        return Err(format!("O MP4 saiu com {duration_seconds:.2}s, mas a timeline tem {total:.2}s. Nada foi salvo; verifique se os arquivos de origem estão íntegros."));
    }
    fs::rename(&partial, &output)
        .map_err(|error| format!("Não foi possível salvar o vídeo em {}. Se ele estiver aberto em outro programa, feche e tente de novo: {error}", output.display()))?;
    Ok(ExportResult {
        output_path: output.to_string_lossy().into_owned(),
        duration_seconds,
        video_segments: visual.len(),
        audio_segments: soundtrack.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn clip(media_id: &str, media_type: &str, start: f64, end: f64) -> ExportClipInput {
        ExportClipInput { media_id: media_id.into(), media_type: media_type.into(), duration: end - start, start, end, ..Default::default() }
    }

    fn cue(media_id: &str, start: f64, end: f64, text: &str, kind: &str) -> ProjectSubtitle {
        ProjectSubtitle { id: "c".into(), media_id: media_id.into(), start, end, text: text.into(), kind: kind.into() }
    }

    fn frame(time: f64, x: Option<f64>, opacity: Option<f64>) -> ProjectKeyframe {
        ProjectKeyframe { time, x, y: None, scale: None, rotation: None, opacity }
    }

    #[test]
    fn second_half_of_a_split_clip_keeps_its_length() {
        let mut half = clip("m", "video", 12.0, 20.0);
        half.playback_speed = Some(2.0);
        assert_eq!((half.source_duration(), half.rendered_duration()), (8.0, 4.0));
        let mut picture = clip("m", "image", 0.0, 4.0);
        picture.playback_speed = Some(2.0);
        assert_eq!(picture.rendered_duration(), 4.0);
    }

    #[test]
    fn atempo_covers_the_whole_speed_range() {
        assert_eq!(atempo_chain(1.0), "atempo=1.0000");
        assert_eq!(atempo_chain(0.25), "atempo=0.5,atempo=0.5000");
    }

    #[test]
    fn neutral_colours_add_no_filter_and_matrices_keep_white() {
        assert_eq!(color_filters(&clip("m", "video", 0.0, 1.0)), "");
        for row in saturation_matrix(170.0) { assert!((row.iter().sum::<f64>() - 1.0).abs() < 1e-9); }
        assert_eq!(warmth_matrix(0.0), [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]);
        assert_eq!(warmth_matrix(150.0), warmth_matrix(100.0));
    }

    #[test]
    fn keyframes_follow_the_cut_and_the_speed() {
        let mut animated = clip("m", "video", 2.0, 10.0);
        animated.playback_speed = Some(2.0);
        animated.keyframes = vec![frame(6.0, Some(90.0), None), frame(2.0, Some(10.0), None)];
        let track = Transform::of(&animated).x;
        assert_eq!(track, Track::Animated(vec![(0.0, 10.0), (2.0, 90.0)]));
        assert_eq!((track.at(-1.0), track.at(1.0), track.at(5.0)), (10.0, 50.0, 90.0));
        assert_eq!(track.expression(), "(10.00000+(80.00000)*clip((t-(0.00000))/2.00000,0,1))");
        assert!(Transform::of(&clip("m", "video", 0.0, 1.0)).is_neutral());
    }

    #[test]
    fn captions_follow_cuts_speed_and_order() {
        let mut fast = clip("m1", "video", 5.0, 15.0);
        fast.playback_speed = Some(2.0);
        let image = clip("m2", "image", 0.0, 4.0);
        let cues = [cue("m1", 3.0, 7.0, "Trecho", "subtitle"), cue("m1", 0.0, 2.0, "fora", "subtitle"), cue("m2", 1.0, 2.0, "Olá\n{x}", "title")];
        let script = build_subtitle_script(&cues, &[&fast, &image]).unwrap();
        assert!(script.contains("Dialogue: 0,0:00:00.00,0:00:01.00,Caption,,0,0,0,,Trecho"));
        assert!(script.contains("Dialogue: 0,0:00:06.00,0:00:07.00,Title,,0,0,0,,Olá\\N\\{x\\}"));
        assert!(!script.contains("fora"));
        assert_eq!(build_subtitle_script(&cues[1..2], &[&fast]), None);
    }

    fn ffmpeg() -> Option<PathBuf> {
        let name = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
        let bundled = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("ffmpeg").join(name);
        std::iter::once(bundled)
            .chain(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()).map(|folder| folder.join(name)))
            .find(|path| path.is_file())
    }

    fn run(ffmpeg: &Path, args: &[&str], output: &Path) {
        let result = Command::new(ffmpeg).args(["-y", "-v", "error"]).args(args).arg(output).output().unwrap();
        assert!(result.status.success(), "{}", String::from_utf8_lossy(&result.stderr));
    }

    /// Average RGB of a square around a point of the frame shown at `time`.
    fn color_at(ffmpeg: &Path, video: &Path, time: f64, x: u32, y: u32) -> [i32; 3] {
        let result = Command::new(ffmpeg).args(["-v", "error", "-ss", &time.to_string(), "-i"]).arg(video)
            .args(["-frames:v", "1", "-vf", &format!("crop=8:8:{x}:{y},scale=1:1:flags=area,format=rgb24"), "-f", "rawvideo", "-"])
            .output().unwrap();
        assert_eq!(result.stdout.len(), 3, "{}", String::from_utf8_lossy(&result.stderr));
        [result.stdout[0].into(), result.stdout[1].into(), result.stdout[2].into()]
    }

    fn close(actual: [i32; 3], expected: [i32; 3]) {
        assert!(actual.iter().zip(expected).all(|(a, b)| (a - b).abs() <= 14), "{actual:?} != {expected:?}");
    }

    /// Real export: cut, speed, colour, transparency, transform, keyframes, titles, soundtrack.
    #[test]
    fn exports_a_real_montage() {
        let Some(ffmpeg) = ffmpeg() else { eprintln!("FFmpeg não encontrado; teste de exportação ignorado."); return };
        // Accent and apostrophe: common in Windows user folders.
        let folder = std::env::temp_dir().join(format!("Edição d'água {}", Uuid::new_v4()));
        fs::create_dir_all(&folder).unwrap();
        let (video, silent, image, music) = (folder.join("vídeo 1.mp4"), folder.join("mudo.mp4"), folder.join("logo.png"), folder.join("música.wav"));
        run(&ffmpeg, &["-f", "lavfi", "-i", "color=red:s=320x180:r=30:d=2", "-f", "lavfi", "-i", "color=blue:s=320x180:r=30:d=2", "-f", "lavfi", "-i", "sine=440:d=4",
            "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", "-map", "2:a", "-pix_fmt", "yuv420p", "-shortest"], &video);
        run(&ffmpeg, &["-f", "lavfi", "-i", "color=0x808080:s=320x180:r=30:d=2", "-pix_fmt", "yuv420p"], &silent);
        run(&ffmpeg, &["-f", "lavfi", "-i", "color=lime@0.0:s=160x90,format=rgba,drawbox=x=0:y=0:w=80:h=90:color=lime@1:t=fill:replace=1", "-frames:v", "1"], &image);
        run(&ffmpeg, &["-f", "lavfi", "-i", "sine=220:d=3"], &music);

        let media = [("v", &video), ("s", &silent), ("i", &image), ("m", &music)].map(|(id, path)| ExportMediaInput { id: id.into(), source_path: path.to_string_lossy().into_owned() });
        let mut fast = clip("v", "video", 2.0, 4.0);
        fast.playback_speed = Some(2.0);
        let mut bright = clip("s", "video", 0.0, 1.0);
        bright.color_brightness = Some(150.0);
        let mut moving = clip("s", "video", 0.0, 2.0);
        moving.keyframes = vec![frame(0.0, Some(0.0), Some(100.0)), frame(2.0, Some(100.0), Some(0.0))];
        moving.overlay_scale = Some(50.0);
        moving.overlay_rotation = Some(90.0);
        let output = folder.join("montagem final.mp4");
        fs::write(&output, b"antigo").unwrap();
        let request = |output: &Path| ExportTimelineRequest {
            ffmpeg_path: ffmpeg.to_string_lossy().into_owned(),
            output_path: output.to_string_lossy().into_owned(),
            media: media.iter().map(|item| ExportMediaInput { id: item.id.clone(), source_path: item.source_path.clone() }).collect(),
            clips: Vec::new(), width: 640, height: 360, fps: 30, crf: 20, subtitles: Vec::new(),
        };
        let mut full = request(&output);
        full.clips = vec![clip("v", "video", 0.0, 1.5), fast, bright, clip("i", "image", 0.0, 1.0), moving, clip("m", "audio", 0.0, 3.0)];
        full.subtitles = vec![cue("i", 0.0, 1.0, "Título: 100% d'água", "title")];
        let result = export_timeline(full).unwrap();
        // 1.5 + 1 + 1 + 1 + 2
        assert!((result.duration_seconds - 6.5).abs() < 0.15, "{}", result.duration_seconds);
        assert_eq!((result.video_segments, result.audio_segments), (5, 1));
        close(color_at(&ffmpeg, &output, 0.5, 300, 170), [254, 0, 0]);
        close(color_at(&ffmpeg, &output, 2.0, 300, 170), [0, 0, 254]);
        close(color_at(&ffmpeg, &output, 3.0, 300, 170), [192, 192, 192]);
        // Opaque half is green, transparent half is black.
        close(color_at(&ffmpeg, &output, 4.0, 100, 330), [0, 255, 0]);
        close(color_at(&ffmpeg, &output, 4.0, 500, 330), [0, 0, 0]);
        // The title is white text near the top.
        let title = Command::new(&ffmpeg).args(["-v", "error", "-ss", "4", "-i"]).arg(&output)
            .args(["-frames:v", "1", "-vf", "crop=500:60:70:40,format=gray", "-f", "rawvideo", "-"]).output().unwrap().stdout;
        assert!(title.iter().filter(|value| **value > 230).count() > 200, "o título não apareceu no vídeo");
        // Rotated 90°, half size, halfway across at half opacity.
        close(color_at(&ffmpeg, &output, 5.5, 316, 176), [64, 64, 64]);
        close(color_at(&ffmpeg, &output, 5.5, 316, 30), [64, 64, 64]);
        close(color_at(&ffmpeg, &output, 5.5, 440, 176), [0, 0, 0]);

        assert!(export_timeline({ let mut r = request(&video); r.clips = vec![clip("v", "video", 0.0, 1.0)]; r }).unwrap_err().contains("originais"));
        // A montage whose graph is too long for a command line.
        let mut long = request(&folder.join("longo.mp4"));
        long.clips = (0..40).map(|index| clip("v", "video", index as f64 * 0.05, index as f64 * 0.05 + 0.2)).collect();
        assert!((export_timeline(long).unwrap().duration_seconds - 8.0).abs() < 0.2);
        assert!(fs::read_dir(&folder).unwrap().all(|entry| !entry.unwrap().file_name().to_string_lossy().starts_with(".edit-master")));
        let _ = fs::remove_dir_all(&folder);
    }
}
