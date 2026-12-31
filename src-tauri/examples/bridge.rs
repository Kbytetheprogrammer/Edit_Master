//! Serves the media engine over HTTP so that the interface can be tested in an ordinary
//! browser, without the desktop window. Development only: `cargo run --example bridge -- <port> <folder>`.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;

use edit_master_lib::components::set_program;
use edit_master_lib::engine::{call, configure, set_library, Reply};

fn answer(stream: &mut TcpStream, status: &str, kind: &str, extra: &str, body: &[u8]) {
    let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\n{extra}Connection: close\r\n\r\n", body.len());
    let _ = stream.write_all(body);
}

fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let (mut output, mut index) = (Vec::new(), 0);
    while index < bytes.len() {
        if bytes[index] == b'%' {
            output.push(u8::from_str_radix(&text[index + 1..index + 3], 16).unwrap_or(b'?'));
            index += 3;
        } else { output.push(bytes[index]); index += 1; }
    }
    String::from_utf8_lossy(&output).into_owned()
}

fn serve(mut stream: TcpStream) {
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let mut first = String::new();
    if reader.read_line(&mut first).unwrap_or(0) == 0 { return; }
    let (mut length, mut range, mut input) = (0_usize, None, String::from("null"));
    loop {
        let mut line = String::new();
        reader.read_line(&mut line).unwrap_or(0);
        let line = line.trim();
        if line.is_empty() { break; }
        let (name, value) = line.split_once(':').unwrap_or((line, ""));
        match name.to_ascii_lowercase().as_str() {
            "content-length" => length = value.trim().parse().unwrap_or(0),
            "x-input" => input = decode(value.trim()),
            "range" => range = value.trim().strip_prefix("bytes=").and_then(|text| text.split_once('-')).map(|(a, b)| (a.parse::<usize>().unwrap_or(0), b.parse::<usize>().ok())),
            _ => {}
        }
    }
    let mut body = vec![0; length];
    let _ = reader.read_exact(&mut body);
    let path = first.split_whitespace().nth(1).unwrap_or("/").to_string();
    if first.starts_with("OPTIONS") { return answer(&mut stream, "204 No Content", "text/plain", "", b""); }
    if let Some(operation) = path.strip_prefix("/engine/") {
        return match call(operation, serde_json::from_str(&input).unwrap_or_default(), &body) {
            Ok(Reply::Json(value)) => answer(&mut stream, "200 OK", "application/json", "", value.to_string().as_bytes()),
            Ok(Reply::Bytes(bytes)) => answer(&mut stream, "200 OK", "application/octet-stream", "", &bytes),
            Err(error) => answer(&mut stream, "500 Error", "text/plain; charset=utf-8", "", error.as_bytes()),
        };
    }
    if let Some(file) = path.strip_prefix("/file/") {
        let Ok(bytes) = std::fs::read(decode(file)) else { return answer(&mut stream, "404 Not Found", "text/plain", "", b"") };
        let kind = match file.rsplit('.').next().unwrap_or("") { "mp4" => "video/mp4", "wav" => "audio/wav", "ogg" => "audio/ogg", "webm" => "video/webm", "png" => "image/png", "gif" => "image/gif", _ => "application/octet-stream" };
        if let Some((from, to)) = range {
            let to = to.unwrap_or(bytes.len() - 1).min(bytes.len() - 1);
            let extra = format!("Accept-Ranges: bytes\r\nContent-Range: bytes {from}-{to}/{}\r\n", bytes.len());
            return answer(&mut stream, "206 Partial Content", kind, &extra, &bytes[from..=to]);
        }
        return answer(&mut stream, "200 OK", kind, "Accept-Ranges: bytes\r\n", &bytes);
    }
    answer(&mut stream, "404 Not Found", "text/plain", "", b"");
}

fn main() {
    if std::env::args().nth(1).as_deref() == Some("--claude") { return edit_master_lib::claude::serve(&PathBuf::from(std::env::args().nth(2).unwrap_or_default()).join("dados")); }
    let port = std::env::args().nth(1).unwrap_or("1430".into());
    let folder = PathBuf::from(std::env::args().nth(2).unwrap_or("/tmp/edit-master-ponte".into()));
    configure(None, folder.join("processados"), folder.join("dados"));
    edit_master_lib::claude::set_folder(folder.join("dados"));
    edit_master_lib::developer::set_folders(folder.join("dados"), folder.join("Imagens"));
    set_library(PathBuf::from(env!("CARGO_MANIFEST_DIR")));
    set_program(PathBuf::from(env!("CARGO_MANIFEST_DIR")));
    edit_master_lib::places::start(folder.join("dados"), folder.join("videos"));
    let listener = TcpListener::bind(format!("127.0.0.1:{port}")).expect("porta ocupada");
    println!("Ponte em http://127.0.0.1:{port}");
    for stream in listener.incoming().flatten() { std::thread::spawn(move || serve(stream)); }
}
