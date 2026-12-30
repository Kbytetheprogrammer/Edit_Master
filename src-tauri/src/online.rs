//! What the program brings from the internet without asking anyone for a key: free pictures,
//! videos and sounds, and the models that caption and translate on this computer.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use reqwest::blocking::{Client, Response};
use reqwest::redirect::Policy;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::engine::{data_folder, lock, report};

type Outcome<T> = Result<T, String>;

const AGENT: &str = concat!("video-editor/", env!("CARGO_PKG_VERSION"), " (desktop application) reqwest/0.12");
const LARGEST_MEDIA: u64 = 1024 * 1024 * 1024;

/// Only public https addresses. A catalogue must not lead the program into the local network.
fn public(url: &Url) -> bool {
    url.scheme() == "https" && url.port().is_none_or(|port| port == 443)
        && url.domain().is_some_and(|host| host.contains('.') && !host.ends_with(".local") && !host.ends_with(".internal"))
}

pub(crate) fn client(limit: Duration) -> Outcome<Client> {
    Client::builder().user_agent(AGENT).connect_timeout(Duration::from_secs(15)).timeout(limit)
        .redirect(Policy::custom(|attempt| if attempt.previous().len() < 6 && public(attempt.url()) { attempt.follow() } else { attempt.stop() }))
        .build().map_err(|error| format!("Não foi possível iniciar a conexão: {error}"))
}

fn send(client: &Client, url: Url) -> Outcome<Response> {
    if !public(&url) { return Err("O endereço não é um site público seguro.".into()); }
    let response = client.get(url).send().map_err(|error| if error.is_timeout() { "O site demorou demais para responder.".to_string() } else { "Não foi possível conectar. Confira a internet.".to_string() })?;
    match response.status().as_u16() {
        200..=299 => Ok(response),
        429 => Err("O limite de buscas grátis por agora acabou. Tente de novo em alguns minutos.".into()),
        code => Err(format!("O site respondeu com o erro {code}.")),
    }
}

fn read_json(client: &Client, address: &str, query: &[(&str, &str)]) -> Outcome<Value> {
    let url = Url::parse_with_params(address, query).map_err(|error| error.to_string())?;
    serde_json::from_str(&send(client, url)?.text().map_err(|error| error.to_string())?).map_err(|_| "O site respondeu de um jeito inesperado.".into())
}

/// One answer of a site, for the other files.
pub(crate) fn ask_json(address: &str, limit: Duration) -> Outcome<Value> { read_json(&client(limit)?, address, &[]) }

// ---------------------------------------------------------------------------
// Free media
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Found {
    id: String,
    source: String,
    kind: String,
    name: String,
    author: String,
    license: String,
    license_url: String,
    page_url: String,
    preview_url: String,
    width: u64,
    height: u64,
    seconds: f64,
    /// Where the file is. The interface only knows the `id`, so it cannot ask for any other address.
    #[serde(skip)]
    file: String,
}

static FOUND: LazyLock<Mutex<HashMap<String, Found>>> = LazyLock::new(Default::default);

fn text(value: &Value, pointer: &str) -> String { value.pointer(pointer).and_then(Value::as_str).unwrap_or_default().trim().to_string() }
fn list<'a>(value: &'a Value, pointer: &str) -> &'a [Value] { value.pointer(pointer).and_then(Value::as_array).map_or(&[], Vec::as_slice) }

/// Names and authors sometimes come as HTML.
fn plain(html: &str) -> String {
    let (mut output, mut inside) = (String::new(), false);
    for letter in html.chars() {
        match letter { '<' => inside = true, '>' if inside => inside = false, _ if !inside => output.push(letter), _ => {} }
    }
    for (code, letter) in [("&nbsp;", " "), ("&quot;", "\""), ("&#39;", "'"), ("&#039;", "'"), ("&lt;", "<"), ("&gt;", ">"), ("&amp;", "&")] { output = output.replace(code, letter); }
    output.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(140).collect()
}

fn extension(address: &str) -> String {
    Url::parse(address).ok().and_then(|url| Path::new(url.path()).extension().map(|value| value.to_string_lossy().to_ascii_lowercase())).unwrap_or_default()
}

/// Formats that open in the editor.
fn opens(kind: &str, extension: &str) -> bool {
    match kind {
        "image" => ["jpg", "jpeg", "png", "webp", "gif", "bmp"].contains(&extension),
        "video" => ["mp4", "webm", "mov", "ogv", "m4v", "mkv"].contains(&extension),
        _ => ["mp3", "ogg", "oga", "opus", "wav", "flac", "m4a"].contains(&extension),
    }
}

/// The Commons tells the frames of each GIF: the still ones and the huge ones stay out. The light ones move in the list too.
fn only_moving(answer: &mut Value) {
    let Some(pages) = answer.pointer_mut("/query/pages").and_then(Value::as_object_mut) else { return };
    pages.retain(|_, page| {
        let Some(info) = page.pointer("/imageinfo/0") else { return true };
        let frames = list(info, "/metadata").iter().find(|item| item["name"] == "frameCount").and_then(|item| item["value"].as_u64()).unwrap_or(0);
        frames > 1 && info["size"].as_u64().unwrap_or(0) <= 15_000_000
    });
    for page in pages.values_mut() {
        if let Some(info) = page.pointer_mut("/imageinfo/0") { if info["size"].as_u64().unwrap_or(u64::MAX) <= 1_500_000 { info["thumburl"] = info["url"].clone(); } }
    }
}

fn from_openverse(answer: &Value, kind: &str) -> Vec<Found> {
    list(answer, "/results").iter().map(|item| {
        let license = text(item, "/license");
        let license = match license.as_str() {
            "cc0" => "CC0".to_string(),
            "pdm" => "Domínio público".to_string(),
            code => format!("CC {} {}", code.to_uppercase(), text(item, "/license_version")).trim().to_string(),
        };
        let file = text(item, "/url").replacen("http://", "https://", 1);
        Found {
            id: format!("openverse-{}", text(item, "/id")), source: "Openverse".into(), kind: kind.into(), name: plain(&text(item, "/title")), author: plain(&text(item, "/creator")),
            license, license_url: text(item, "/license_url"), page_url: text(item, "/foreign_landing_url"),
            preview_url: if kind == "image" { text(item, "/thumbnail") } else { file.clone() },
            width: item["width"].as_u64().unwrap_or(0), height: item["height"].as_u64().unwrap_or(0), seconds: item["duration"].as_f64().unwrap_or(0.0) / 1000.0, file,
        }
    }).filter(|item| opens(kind, &extension(&item.file)) || (kind == "audio" && extension(&item.file).is_empty())).collect()
}

fn from_commons(answer: &Value, kind: &str) -> Vec<Found> {
    let mut pages: Vec<&Value> = answer.pointer("/query/pages").and_then(Value::as_object).map(|pages| pages.values().collect()).unwrap_or_default();
    pages.sort_by_key(|page| page["index"].as_i64().unwrap_or(0));
    pages.into_iter().filter_map(|page| {
        let info = page.pointer("/imageinfo/0").or_else(|| page.pointer("/videoinfo/0"))?;
        let original = text(info, "/url");
        // The original may be a huge 4K file; the site keeps lighter copies of videos.
        let lighter = list(info, "/derivatives").iter().filter(|copy| (1..=1080).contains(&copy["height"].as_u64().unwrap_or(0)) && opens(kind, &extension(&text(copy, "/src"))))
            .max_by_key(|copy| (copy["height"].as_u64(), text(copy, "/type").contains("vp9")));
        let too_big = info["height"].as_u64().unwrap_or(0) > 1080;
        let chosen = lighter.filter(|_| kind == "video" && (too_big || !opens(kind, &extension(&original)))).unwrap_or(info);
        let file = if text(chosen, "/src").is_empty() { original.clone() } else { text(chosen, "/src") };
        let title = text(page, "/title");
        let name = title.trim_start_matches("File:");
        Some(Found {
            id: format!("commons-{}", page["pageid"]), source: "Wikimedia Commons".into(), kind: kind.into(),
            name: name.rsplit_once('.').map_or(name, |(stem, _)| stem).into(), author: plain(&text(info, "/extmetadata/Artist/value")),
            license: plain(&text(info, "/extmetadata/LicenseShortName/value")), license_url: text(info, "/extmetadata/LicenseUrl/value"), page_url: text(info, "/descriptionurl"),
            preview_url: if kind == "audio" { file.clone() } else { text(info, "/thumburl") },
            width: chosen["width"].as_u64().unwrap_or(0), height: chosen["height"].as_u64().unwrap_or(0), seconds: info["duration"].as_f64().unwrap_or(0.0), file,
        })
    }).filter(|item| opens(kind, &extension(&item.file)) && !item.license.is_empty()).collect()
}

fn from_nasa(answer: &Value, kind: &str) -> Vec<Found> {
    list(answer, "/collection/items").iter().filter_map(|item| {
        let id = text(item, "/data/0/nasa_id");
        let author = [text(item, "/data/0/photographer"), format!("NASA/{}", text(item, "/data/0/center"))].into_iter().find(|name| !name.is_empty())?;
        let preview = list(item, "/links").iter().find(|link| text(link, "/rel") == "preview").map(|link| text(link, "/href")).unwrap_or_default();
        Some(Found {
            source: "NASA".into(), kind: kind.into(), name: plain(&text(item, "/data/0/title")), author: author.trim_end_matches('/').into(),
            license: "Uso livre com crédito à NASA".into(), license_url: "https://www.nasa.gov/nasa-brand-center/images-and-media/".into(),
            page_url: format!("https://images.nasa.gov/details/{id}"), preview_url: preview.replacen("http://", "https://", 1),
            file: text(item, "/href").replacen("http://", "https://", 1), id: format!("nasa-{id}"), ..Found::default()
        })
    }).filter(|item| item.file.ends_with("collection.json")).collect()
}

/// The names that the Commons gives to the files of an answer of Openverse.
fn titles_of(answer: &Value) -> Vec<String> {
    list(answer, "/results").iter().filter_map(|item| {
        let file = Url::parse(&text(item, "/url")).ok().filter(|url| url.domain() == Some("upload.wikimedia.org"))?;
        // Only the `%` marks have to be read: a `+` in the name is a plus.
        let name = file.path_segments()?.next_back()?.replace('+', "%2B");
        url::form_urlencoded::parse(name.as_bytes()).next().map(|(name, _)| format!("File:{name}"))
    }).filter(|name| !name.contains('|')).collect()
}

/// Openverse finds the GIFs and the Commons, where they are kept, tells in one answer which ones move.
/// Opening them one by one makes the Wikimedia refuse everything for a while.
fn gifs_of_openverse(client: &Client, address: &str, words: &str, page: u64, open_use: bool) -> Outcome<Vec<Found>> {
    // About half of them are still drawings, so each page of ours takes two of theirs.
    let mut titles: Vec<String> = Vec::new();
    for number in [page * 2 - 1, page * 2] {
        let number = number.to_string();
        let mut query = vec![("q", words), ("page_size", "20"), ("page", &number), ("extension", "gif")];
        if open_use { query.push(("license_type", "commercial,modification")); }
        match read_json(client, address, &query) {
            Ok(answer) => titles.extend(titles_of(&answer)),
            // After the last page the site answers with an error.
            Err(error) => if titles.is_empty() && page == 1 { return Err(error) } else { break },
        }
    }
    titles.dedup();
    if titles.is_empty() { return Ok(Vec::new()); }
    let names = titles.join("|");
    let mut answer = read_json(client, "https://commons.wikimedia.org/w/api.php", &[("action", "query"), ("format", "json"), ("titles", &names),
        ("prop", "imageinfo"), ("iiprop", "url|size|mime|extmetadata|metadata"), ("iiurlwidth", "320")])?;
    only_moving(&mut answer);
    Ok(from_commons(&answer, "image"))
}

fn search_one(source: &str, wanted: &str, words: &str, page: u64, open_use: bool) -> Outcome<Vec<Found>> {
    let client = client(Duration::from_secs(25))?;
    let number = page.to_string();
    // A GIF is a picture that has to move.
    let gif = wanted == "gif";
    let kind = if gif { "image" } else { wanted };
    match source {
        "openverse" => {
            let address = format!("https://api.openverse.org/v1/{}/", if kind == "image" { "images" } else { "audio" });
            if gif { return gifs_of_openverse(&client, &address, words, page, open_use); }
            let mut query = vec![("q", words), ("page_size", "20"), ("page", &number)];
            if open_use { query.push(("license_type", "commercial,modification")); }
            Ok(from_openverse(&read_json(&client, &address, &query)?, kind))
        }
        "commons" => {
            let search = if gif { format!("{words} filemime:image/gif") } else { format!("{words} filetype:{}", if kind == "image" { "bitmap" } else { kind }) };
            let skip = ((page - 1) * 20).to_string();
            let mut query = vec![("action", "query"), ("format", "json"), ("generator", "search"), ("gsrsearch", search.as_str()), ("gsrnamespace", "6"), ("gsrlimit", "20"), ("gsroffset", &skip)];
            // Photos answer to `imageinfo`; only films and sounds have `videoinfo`, with the lighter copies.
            query.extend(if kind == "image" { [("prop", "imageinfo"), ("iiprop", if gif { "url|size|mime|extmetadata|metadata" } else { "url|size|mime|extmetadata" }), ("iiurlwidth", "320")] } else { [("prop", "videoinfo"), ("viprop", "url|size|mime|extmetadata|derivatives"), ("viurlwidth", "320")] });
            let mut query: Vec<(String, String)> = query.into_iter().map(|(key, value)| (key.into(), value.into())).collect();
            let mut found = Vec::new();
            // The site may hand the details of the files over in parts, or say it is too busy (with code 200).
            for attempt in 0..4 {
                let pairs = query.iter().map(|(key, value)| (key.as_str(), value.as_str())).collect::<Vec<_>>();
                let mut answer = read_json(&client, "https://commons.wikimedia.org/w/api.php", &pairs)?;
                if cfg!(test) { eprintln!("   commons, pedido {attempt}: {}", answer.to_string().chars().take(500).collect::<String>()); }
                if let Some(code) = answer.pointer("/error/code").and_then(Value::as_str) {
                    if attempt == if gif { 1 } else { 3 } || !["busy", "limit", "lag"].iter().any(|word| code.contains(word)) { return Err("A Wikimedia Commons está ocupada agora. Tente de novo em alguns minutos.".into()); }
                    std::thread::sleep(Duration::from_millis(1500 * (attempt + 1)));
                    continue;
                }
                if gif { only_moving(&mut answer); }
                found.extend(from_commons(&answer, kind));
                // `gsroffset` is the next page of the search; the other keys are the rest of this one.
                let rest = answer["continue"].as_object().filter(|rest| !rest.contains_key("gsroffset")).cloned().unwrap_or_default();
                if rest.is_empty() { break; }
                query.retain(|(key, _)| !rest.contains_key(key));
                query.extend(rest.into_iter().map(|(key, value)| (key, value.as_str().map_or_else(|| value.to_string(), str::to_string))));
            }
            Ok(found)
        }
        // Everything comes in the first page.
        "imgflip" => if page > 1 { Ok(Vec::new()) } else { Ok(from_imgflip(&read_json(&client, "https://api.imgflip.com/get_memes", &[])?, words)) },
        _ => Ok(from_nasa(&read_json(&client, "https://images-api.nasa.gov/search", &[("q", words), ("media_type", kind), ("page_size", "20"), ("page", &number)])?, kind)),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchRequest { query: String, kind: String, #[serde(default)] page: u64, #[serde(default)] open_use: bool }

/// Ask every free source at the same time. One that fails does not hide what the others found.
fn search(request: SearchRequest) -> Outcome<Value> {
    let words = request.query.trim().to_string();
    let memes = request.kind == "meme";
    if (words.is_empty() && !memes) || words.chars().count() > 100 { return Err("Digite uma busca entre 1 e 100 letras.".into()); }
    let sources: &[&str] = match request.kind.as_str() {
        "image" => &["openverse", "commons", "nasa"],
        // Without words, what is popular now.
        "meme" => if words.is_empty() { &["imgflip"] } else { &["imgflip", "openverse", "commons"] },
        "gif" => &["commons", "openverse"],
        "video" => &["commons", "nasa"],
        "audio" => &["openverse", "commons"],
        _ => return Err("Tipo de mídia desconhecido.".into()),
    };
    let kind = if memes { "image" } else { request.kind.as_str() };
    let page = request.page.clamp(1, 12);
    let answers: Vec<Outcome<Vec<Found>>> = std::thread::scope(|scope| {
        let running: Vec<_> = sources.iter().map(|source| scope.spawn(|| search_one(source, kind, &words, page, request.open_use))).collect();
        running.into_iter().map(|run| run.join().unwrap_or_else(|_| Err("A busca foi interrompida.".into()))).collect()
    });
    let mut problems = Vec::new();
    let mut columns = Vec::new();
    for (source, answer) in sources.iter().zip(answers) {
        match answer { Ok(items) => columns.push(items.into_iter()), Err(error) => problems.push(json!({ "source": match *source { "openverse" => "Openverse", "commons" => "Wikimedia Commons", "imgflip" => "Imgflip", _ => "NASA" }, "error": error })) }
    }
    // One of each source at a time, so that no source buries the others.
    let mut items: Vec<Found> = Vec::new();
    loop {
        let mut ended = true;
        for column in &mut columns { if let Some(item) = column.next() { ended = false; if !items.iter().any(|other| other.file == item.file || other.id == item.id) { items.push(item); } } }
        if ended { break; }
    }
    let mut known = lock(&FOUND);
    if known.len() > 2_000 { known.clear(); }
    for item in &items { known.insert(item.id.clone(), item.clone()); }
    Ok(json!({ "items": items, "problems": problems }))
}

fn file_name(name: &str, extension: &str) -> String {
    let clean: String = name.chars().map(|letter| if letter.is_alphanumeric() || " -_()".contains(letter) { letter } else { ' ' }).collect();
    let clean = clean.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(70).collect::<String>();
    format!("{}.{extension}", if clean.trim().is_empty() { "arquivo" } else { clean.trim() })
}

/// The most used meme pictures of the moment. The site has no search without an account, so the words are looked for here.
fn from_imgflip(answer: &Value, words: &str) -> Vec<Found> {
    let words: Vec<String> = words.to_lowercase().split_whitespace().map(str::to_string).collect();
    list(answer, "/data/memes").iter().map(|item| {
        let file = text(item, "/url").replacen("http://", "https://", 1);
        Found {
            id: format!("imgflip-{}", text(item, "/id")), source: "Imgflip".into(), kind: "image".into(), name: plain(&text(item, "/name")), license: "Imagem de meme, pode ter dono".into(),
            page_url: format!("https://imgflip.com/memetemplate/{}", text(item, "/id")), preview_url: file.clone(), width: item["width"].as_u64().unwrap_or(0), height: item["height"].as_u64().unwrap_or(0), file, ..Found::default()
        }
    }).filter(|item| { let name = item.name.to_lowercase(); opens("image", &extension(&item.file)) && words.iter().all(|word| name.contains(word)) }).collect()
}

/// The files of one NASA item come in a list. Prefer a good size that is not a giant original.
fn nasa_file(client: &Client, list_address: &str, kind: &str) -> Outcome<String> {
    let files: Vec<String> = serde_json::from_value(read_json(client, list_address, &[])?).map_err(|_| "O site respondeu de um jeito inesperado.")?;
    let order: &[&str] = match kind { "image" => &["~large.", "~orig.", "~medium."], "video" => &["~large.", "~medium.", "~orig.", "~mobile."], _ => &["~128k.", "~orig.", "."] };
    order.iter().find_map(|mark| files.iter().find(|file| file.contains(mark) && opens(kind, &extension(file)))).map(|file| file.replacen("http://", "https://", 1))
        .ok_or_else(|| "Este item não tem um arquivo que abra no editor.".into())
}

/// Copy a download to `target` following its progress. The file appears complete or not at all.
fn receive(mut from: impl Read, target: &Path, job: Option<&str>, mut done: impl FnMut(u64) -> f64, largest: u64) -> Outcome<(u64, String)> {
    let partial = target.with_file_name(format!(".{}.part", Uuid::new_v4()));
    let result = (|| {
        let mut file = File::create(&partial).map_err(|error| format!("Não foi possível criar o arquivo: {error}"))?;
        let (mut buffer, mut size, mut sum) = (vec![0_u8; 256 * 1024], 0_u64, Sha256::new());
        loop {
            let count = from.read(&mut buffer).map_err(|_| "O download foi interrompido. Tente de novo.")?;
            if count == 0 { break; }
            size += count as u64;
            if size > largest { return Err("O arquivo é grande demais.".to_string()); }
            sum.update(&buffer[..count]);
            file.write_all(&buffer[..count]).map_err(|error| format!("Não foi possível gravar o arquivo: {error}"))?;
            report(job, done(size))?;
        }
        if size == 0 { return Err("O arquivo veio vazio.".into()); }
        file.sync_all().map_err(|error| format!("Não foi possível gravar o arquivo: {error}"))?;
        Ok((size, format!("{:x}", sum.finalize())))
    })();
    if result.is_err() { let _ = fs::remove_file(&partial); return result; }
    fs::rename(&partial, target).map_err(|error| { let _ = fs::remove_file(&partial); format!("Não foi possível guardar o arquivo: {error}") })?;
    result
}

/// Bring one file and accept it only if its SHA-256 is the expected one. `share`: start and size of this file in the progress of the job.
pub(crate) fn fetch(address: &str, target: &Path, expected: Option<&str>, job: Option<&str>, largest: u64, share: (f64, f64)) -> Outcome<()> {
    let response = send(&client(Duration::from_secs(3 * 3600))?, Url::parse(address).map_err(|error| error.to_string())?)?;
    let total = response.content_length().unwrap_or(0).max(1) as f64;
    let (_, sum) = receive(response, target, job, |size| share.0 + share.1 * (size as f64 / total).min(1.0), largest)?;
    if expected.is_some_and(|expected| !expected.eq_ignore_ascii_case(&sum)) {
        let _ = fs::remove_file(target);
        return Err("O arquivo chegou diferente do original e foi descartado. Tente de novo.".into());
    }
    Ok(())
}

pub(crate) fn sum_of(path: &Path) -> std::io::Result<String> {
    let (mut file, mut sum, mut buffer) = (File::open(path)?, Sha256::new(), vec![0_u8; 256 * 1024]);
    loop { let count = file.read(&mut buffer)?; if count == 0 { return Ok(format!("{:x}", sum.finalize())); } sum.update(&buffer[..count]); }
}

#[derive(Deserialize)]
struct DownloadRequest { id: String, folder: String, #[serde(default)] job: Option<String> }

fn download(request: DownloadRequest) -> Outcome<Value> {
    let item = lock(&FOUND).get(&request.id).cloned().ok_or("Faça a busca de novo antes de baixar.")?;
    let client = client(Duration::from_secs(3 * 3600))?;
    let address = if item.source == "NASA" { nasa_file(&client, &item.file, &item.kind)? } else { item.file.clone() };
    let folder = PathBuf::from(&request.folder);
    if !folder.is_absolute() { return Err("Escolha uma pasta para guardar os arquivos.".into()); }
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta: {error}"))?;
    let response = send(&client, Url::parse(&address).map_err(|error| error.to_string())?)?;
    let kind = response.headers().get("content-type").and_then(|value| value.to_str().ok()).unwrap_or_default().to_ascii_lowercase();
    if kind.starts_with("text/") || kind.contains("json") { return Err("O arquivo não está mais no site de origem.".into()); }
    let total = response.content_length().unwrap_or(0);
    if total > LARGEST_MEDIA { return Err("O arquivo é grande demais.".into()); }
    let ending = Some(extension(&address)).filter(|ending| opens(&item.kind, ending)).unwrap_or_else(|| match item.kind.as_str() { "image" => "jpg", "video" => "mp4", _ => "mp3" }.into());
    let name = file_name(&item.name, &ending);
    let mut target = folder.join(&name);
    for number in 2.. { if !target.exists() { break; } target = folder.join(file_name(&format!("{} {number}", item.name.chars().take(60).collect::<String>()), &ending)); }
    let (size, _) = receive(response, &target, request.job.as_deref(), |size| if total > 0 { size as f64 / total as f64 } else { 0.0 }, LARGEST_MEDIA)?;
    let name = target.file_name().unwrap_or_default().to_string_lossy().into_owned();
    // Who made it and under which licence travels beside the file.
    let origin = json!({ "provider": item.source, "sourcePageUrl": item.page_url, "author": item.author, "license": item.license, "licenseUrl": item.license_url });
    let _ = fs::write(target.with_file_name(format!("{name}.editmaster-source.json")), serde_json::to_vec_pretty(&origin).unwrap_or_default());
    Ok(json!({ "path": target.to_string_lossy(), "name": name, "mediaType": item.kind, "sizeBytes": size, "provider": item.source, "pageUrl": item.page_url,
        "author": item.author, "license": item.license, "licenseUrl": item.license_url }))
}

/// Where the free media goes when the person has not chosen a folder.
fn usual_folder() -> Outcome<Value> {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).ok_or("A pasta do usuário não foi encontrada.")?;
    let videos = ["Videos", "Vídeos"].iter().map(|name| home.join(name)).find(|path| path.is_dir()).unwrap_or(home);
    Ok(json!(videos.join("Edit Master").to_string_lossy()))
}

// ---------------------------------------------------------------------------
// Models that run on this computer
// ---------------------------------------------------------------------------

/// Name, file and download size in bytes. The smallest one comes with the setup.
const WHISPER: [(&str, &str, u64); 3] = [("base", "ggml-base-q5_1.bin", 59_707_625), ("small", "ggml-small-q5_1.bin", 190_085_487), ("medium", "ggml-medium-q5_0.bin", 539_212_467)];
const WHISPER_SITE: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";
/// The translation models of Firefox, published by Mozilla.
const TRANSLATION_LIST: &str = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json";
const TRANSLATION_PARTS: [(&str, &str); 3] = [("model", "modelo.bin"), ("lexicalShortlist", "lista.bin"), ("vocab", "vocabulario.spm")];

/// The network that tells voice from music: Spleeter, by Deezer (MIT), as published by the sherpa-onnx project.
const SEPARATION: (&str, &str, u64) = ("https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/sherpa-onnx-spleeter-2stems-fp16.tar.bz2",
    "d54561979bd2e08a51e7dbd99ac36bb47564e089eefd403636dbca93e811bba2", 35_271_738);
const SEPARATION_PARTS: [(&str, &str, &str); 2] = [("voice", "vocals.fp16.onnx", "voz.onnx"), ("music", "accompaniment.fp16.onnx", "musica.onnx")];
fn separation_folder() -> PathBuf { models().join("separacao") }

fn fetch_separation(job: Option<&str>) -> Outcome<Value> {
    let folder = separation_folder();
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta dos modelos: {error}"))?;
    let package = folder.join("pacote.tar.bz2");
    fetch(SEPARATION.0, &package, Some(SEPARATION.1), job, LARGEST_MEDIA, (0.0, 0.95))?;
    let outcome = unpack_separation(&package, &folder);
    let _ = fs::remove_file(&package);
    outcome.map(|()| Value::Null)
}
fn unpack_separation(package: &Path, folder: &Path) -> Outcome<()> {
    let broken = |error: std::io::Error| format!("Não foi possível gravar o arquivo: {error}");
    let mut archive = tar::Archive::new(bzip2::read::BzDecoder::new(File::open(package).map_err(broken)?));
    let mut found = 0;
    // Only the two known files are written, always with our own names.
    for entry in archive.entries().map_err(broken)? {
        let mut entry = entry.map_err(broken)?;
        let name = entry.path().ok().and_then(|path| path.file_name().map(|name| name.to_string_lossy().into_owned())).unwrap_or_default();
        let Some((_, _, own)) = SEPARATION_PARTS.iter().find(|part| part.1 == name) else { continue };
        let target = folder.join(own);
        receive(&mut entry, &target, None, |_| 0.0, LARGEST_MEDIA)?;
        found += 1;
    }
    if found == SEPARATION_PARTS.len() { Ok(()) } else { Err("O modelo chegou com defeito. Tente baixar de novo.".into()) }
}

fn models() -> PathBuf { data_folder().join("modelos") }

fn pair(name: &str) -> Outcome<(&str, &str)> {
    name.split_once('-').filter(|(from, to)| [from, to].iter().all(|code| (2..=8).contains(&code.len()) && code.chars().all(|c| c.is_ascii_alphanumeric()))).ok_or_else(|| "Par de idiomas inválido.".into())
}

fn whisper_model(name: &str) -> Outcome<&'static (&'static str, &'static str, u64)> { WHISPER.iter().find(|model| model.0 == name).ok_or_else(|| "Modelo desconhecido.".into()) }

/// What is on this computer and what can be downloaded.
fn installed() -> Value {
    let whisper: Vec<Value> = WHISPER.iter().map(|(id, file, size)| {
        let path = models().join(file);
        json!({ "id": id, "size": size, "path": path.is_file().then(|| path.to_string_lossy().into_owned()) })
    }).collect();
    let translation: Vec<String> = fs::read_dir(models()).into_iter().flatten().flatten().filter(|entry| TRANSLATION_PARTS.iter().all(|(_, file)| entry.path().join(file).is_file()))
        .filter_map(|entry| entry.file_name().to_string_lossy().strip_prefix("traducao-").map(str::to_string)).collect();
    let separation = json!({ "size": SEPARATION.2, "here": SEPARATION_PARTS.iter().all(|(_, _, file)| separation_folder().join(file).is_file()) });
    json!({ "whisper": whisper, "translation": translation, "separation": separation })
}

fn fetch_whisper(name: &str, job: Option<&str>) -> Outcome<Value> {
    let (_, file, _) = whisper_model(name)?;
    fs::create_dir_all(models()).map_err(|error| format!("Não foi possível criar a pasta dos modelos: {error}"))?;
    // The first answer brings the SHA-256 of the file and only then sends to where it is stored.
    let first = Client::builder().user_agent(AGENT).timeout(Duration::from_secs(30)).redirect(Policy::none()).build().map_err(|error| error.to_string())?
        .get(format!("{WHISPER_SITE}{file}")).send().map_err(|_| "Não foi possível conectar. Confira a internet.")?;
    let expected = first.headers().get("x-linked-etag").and_then(|value| value.to_str().ok()).map(|value| value.trim_matches('"').to_ascii_lowercase()).filter(|value| value.len() == 64)
        .ok_or("O site dos modelos respondeu de um jeito inesperado.")?;
    let response = send(&client(Duration::from_secs(3 * 3600))?, Url::parse(&format!("{WHISPER_SITE}{file}")).map_err(|error| error.to_string())?)?;
    let total = response.content_length().unwrap_or(0).max(1) as f64;
    let target = models().join(file);
    let (_, sum) = receive(response, &target, job, |size| size as f64 / total, 2 * LARGEST_MEDIA)?;
    if sum != expected { let _ = fs::remove_file(&target); return Err("O modelo chegou com defeito. Tente baixar de novo.".into()); }
    Ok(json!(target.to_string_lossy()))
}

fn fetch_translation(name: &str, job: Option<&str>) -> Outcome<Value> {
    pair(name)?;
    let client = client(Duration::from_secs(3600))?;
    let list_of_models = read_json(&client, TRANSLATION_LIST, &[])?;
    let released = |entry: &&Value| text(entry, "/releaseStatus").starts_with("Release") && !text(entry, "/releaseStatus").contains("Android") && !text(entry, "/files/vocab/path").is_empty();
    let entry = list(&list_of_models, &format!("/models/{name}")).iter().filter(released).min_by_key(|entry| entry.pointer("/files/model/uncompressedSize").and_then(Value::as_u64).unwrap_or(u64::MAX))
        .ok_or("Ainda não existe tradução entre esses idiomas.")?;
    let site = TRANSLATION_LIST.trim_end_matches("/db/models.json");
    let folder = models().join(format!("traducao-{name}"));
    fs::create_dir_all(&folder).map_err(|error| format!("Não foi possível criar a pasta dos modelos: {error}"))?;
    // Sizes of the three parts, unpacked, are close to 85%, 13% and 2%.
    let mut done = 0.0;
    for ((part, file), share) in TRANSLATION_PARTS.iter().zip([0.85, 0.13, 0.02]) {
        let target = folder.join(file);
        let response = send(&client, Url::parse(&format!("{site}/{}", text(entry, &format!("/files/{part}/path")))).map_err(|error| error.to_string())?)?;
        let size = entry.pointer(&format!("/files/{part}/uncompressedSize")).and_then(Value::as_f64).unwrap_or(5e6);
        let (_, sum) = receive(flate2::read::GzDecoder::new(response), &target, job, |count| done + share * (count as f64 / size).min(1.0), LARGEST_MEDIA)?;
        let expected = text(entry, &format!("/files/{part}/uncompressedHash"));
        if !expected.is_empty() && sum != expected { let _ = fs::remove_file(&target); return Err("O modelo chegou com defeito. Tente baixar de novo.".into()); }
        done += share;
    }
    Ok(Value::Null)
}

fn model_part(name: &str, part: &str) -> Outcome<Vec<u8>> {
    if name == "separacao" {
        let (_, _, file) = SEPARATION_PARTS.iter().find(|(id, ..)| *id == part).ok_or("Parte desconhecida.")?;
        return fs::read(separation_folder().join(file)).map_err(|_| "O modelo de separação não está neste computador.".into());
    }
    pair(name)?;
    let (_, file) = TRANSLATION_PARTS.iter().find(|(id, _)| *id == part).ok_or("Parte desconhecida.")?;
    fs::read(models().join(format!("traducao-{name}")).join(file)).map_err(|_| "O modelo de tradução não está neste computador.".into())
}

fn remove_model(kind: &str, name: &str) -> Outcome<Value> {
    let gone = if kind == "separation" { fs::remove_dir_all(separation_folder()) } else if kind == "whisper" { fs::remove_file(models().join(whisper_model(name)?.1)) } else { pair(name)?; fs::remove_dir_all(models().join(format!("traducao-{name}"))) };
    gone.map_err(|error| format!("Não foi possível remover o modelo: {error}"))?;
    Ok(Value::Null)
}

/// Operations of this file. `None` when the operation belongs to someone else.
pub fn call(operation: &str, input: &Value) -> Option<Outcome<crate::engine::Reply>> {
    use crate::engine::Reply;
    let field = |name: &str| input[name].as_str().unwrap_or_default().to_string();
    fn request<T: serde::de::DeserializeOwned>(input: &Value) -> Outcome<T> { serde_json::from_value(input.clone()).map_err(|error| format!("Pedido inválido: {error}")) }
    let job = input["job"].as_str();
    Some(match operation {
        "free_search" => request(input).and_then(search),
        "free_download" => request(input).and_then(download),
        "free_folder" => usual_folder(),
        "models" => Ok(installed()),
        "model_fetch" => match field("kind").as_str() { "whisper" => fetch_whisper(&field("name"), job), "separation" => fetch_separation(job), _ => fetch_translation(&field("name"), job) },
        "model_part" => return Some(model_part(&field("name"), &field("part")).map(Reply::Bytes)),
        "model_remove" => remove_model(&field("kind"), &field("name")),
        _ => return None,
    }.map(Reply::Json))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_public_addresses() {
        for (address, expected) in [("https://upload.wikimedia.org/a.webm", true), ("http://upload.wikimedia.org/a.webm", false), ("https://127.0.0.1/a", false),
            ("https://[::1]/a", false), ("https://localhost/a", false), ("https://nas.local/a", false), ("https://exemplo.org:8080/a", false)] {
            assert_eq!(public(&Url::parse(address).unwrap()), expected, "{address}");
        }
    }

    #[test]
    fn names_are_safe_for_windows() {
        assert_eq!(file_name("Praia: \"pôr do sol\" / 4K?", "jpg"), "Praia pôr do sol 4K.jpg");
        assert_eq!(file_name("../..", "mp3"), "arquivo.mp3");
        assert_eq!(plain("<a href=\"x\">Maria &amp; João</a>"), "Maria & João");
    }

    #[test]
    fn reads_the_three_catalogues() {
        let found = from_openverse(&json!({ "results": [
            { "id": "1", "title": "Praia", "creator": "Ana", "license": "by-sa", "license_version": "4.0", "url": "http://live.staticflickr.com/a.jpg", "thumbnail": "https://api.openverse.org/t", "foreign_landing_url": "https://f" },
            { "id": "2", "title": "Mapa", "license": "cc0", "url": "https://x.org/a.svg" }] }), "image");
        assert_eq!((found.len(), found[0].license.as_str(), found[0].file.as_str()), (1, "CC BY-SA 4.0", "https://live.staticflickr.com/a.jpg"));

        let commons = json!({ "query": { "pages": { "9": { "pageid": 9, "index": 1, "title": "File:Mar.webm", "videoinfo": [{ "url": "https://u.org/Mar.webm", "height": 2160, "width": 3840, "duration": 4.5,
            "thumburl": "https://u.org/t.jpg", "descriptionurl": "https://c.org/9", "extmetadata": { "Artist": { "value": "<b>Rui</b>" }, "LicenseShortName": { "value": "CC BY 3.0" } },
            "derivatives": [{ "src": "https://u.org/Mar.480p.webm", "height": 480, "width": 854, "type": "video/webm; codecs=\"vp9\"" }, { "src": "https://u.org/Mar.1080p.webm", "height": 1080, "width": 1920, "type": "video/webm" }] }] } } } });
        let found = from_commons(&commons, "video");
        assert_eq!((found[0].name.as_str(), found[0].author.as_str(), found[0].file.as_str()), ("Mar", "Rui", "https://u.org/Mar.1080p.webm"));

        let found = from_nasa(&json!({ "collection": { "items": [{ "href": "http://images-assets.nasa.gov/video/a/collection.json", "data": [{ "nasa_id": "a", "title": "Lua", "center": "JSC" }], "links": [{ "rel": "preview", "href": "http://i/t.jpg" }] }] } }), "video");
        assert_eq!((found[0].author.as_str(), found[0].preview_url.as_str()), ("NASA/JSC", "https://i/t.jpg"));
    }

    #[test]
    fn keeps_only_the_gifs_that_move() {
        let page = |id: u64, frames: u64, size: u64| json!({ "pageid": id, "index": id, "title": format!("File:G{id}.gif"), "imageinfo": [{ "url": format!("https://u.org/{id}.gif"), "thumburl": "https://u.org/t.gif", "size": size,
            "metadata": [{ "name": "looped", "value": true }, { "name": "frameCount", "value": frames }], "extmetadata": { "LicenseShortName": { "value": "CC0" } } }] });
        let mut answer = json!({ "query": { "pages": { "1": page(1, 1, 900), "2": page(2, 12, 900), "3": page(3, 90, 40_000_000), "4": page(4, 8, 5_000_000) } } });
        only_moving(&mut answer);
        let found = from_commons(&answer, "image");
        assert_eq!(found.iter().map(|item| (item.name.as_str(), item.preview_url.as_str())).collect::<Vec<_>>(), [("G2", "https://u.org/2.gif"), ("G4", "https://u.org/t.gif")]);
        let names = titles_of(&json!({ "results": [{ "url": "https://upload.wikimedia.org/wikipedia/commons/a/ab/Caf%C3%A9_%2B_1%2C2+3.gif" }, { "url": "https://outro.org/b.gif" }] }));
        assert_eq!(names, ["File:Café_+_1,2+3.gif"]);
    }

    /// Asks the real sites. Run with `cargo test -- --ignored sites`.
    #[test]
    #[ignore = "usa a internet"]
    fn sites_answer_without_a_key() {
        let folder = std::env::temp_dir().join(format!("edit-master-{}", Uuid::new_v4()));
        let mut failures = Vec::new();
        for (source, kind) in [("openverse", "image"), ("openverse", "audio"), ("commons", "image"), ("commons", "gif"), ("openverse", "gif"), ("commons", "video"), ("commons", "audio"), ("nasa", "image"), ("nasa", "video"), ("nasa", "audio")] {
            let result = search_one(source, kind, "ocean", 1, true).and_then(|items| {
                let first = items.first().cloned().ok_or("nada encontrado")?;
                eprintln!("{source} {kind}: {} itens, “{}”, {}, {}", items.len(), first.name, first.author, first.license);
                if kind != "video" || source == "commons" {
                    lock(&FOUND).insert(first.id.clone(), first.clone());
                    let saved = download(DownloadRequest { id: first.id, folder: folder.to_string_lossy().into(), job: None })?;
                    eprintln!("   baixado: {} ({} bytes)", saved["name"], saved["sizeBytes"]);
                }
                Ok(())
            });
            if let Err(error) = result { failures.push(format!("{source} {kind}: {error}")); }
        }
        // What the person sees: both sources together, with more than one word.
        for words in ["cat", "dance", "gato"] {
            match search(SearchRequest { query: words.into(), kind: "gif".into(), page: 1, open_use: false }) {
                Ok(answer) => { eprintln!("busca de GIFs “{words}”: {} itens, avisos {}", list(&answer, "/items").len(), answer["problems"]); if list(&answer, "/items").is_empty() { failures.push(format!("GIFs de {words}: nada")); } }
                Err(error) => failures.push(format!("GIFs de {words}: {error}")),
            }
            std::thread::sleep(Duration::from_secs(5));
        }
        let _ = fs::remove_dir_all(folder);
        assert!(failures.is_empty(), "{failures:#?}");
    }
}
