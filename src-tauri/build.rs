use sha2::{Digest, Sha256};
use std::fmt::Write;

/// The lessons can be downloaded again from inside the program, so it has to know them: name, SHA-256 and size.
fn lessons() {
    println!("cargo:rerun-if-changed=aulas");
    let mut files: Vec<_> = std::fs::read_dir("aulas").expect("pasta das aulas").flatten().map(|entry| entry.path()).collect();
    files.sort();
    let mut code = String::from("pub const LESSON_FILES: &[(&str, &str, u64)] = &[\n");
    for file in files {
        let bytes = std::fs::read(&file).expect("aula");
        writeln!(code, "    ({:?}, \"{:x}\", {}),", file.file_name().unwrap().to_string_lossy(), Sha256::digest(&bytes), bytes.len()).unwrap();
    }
    code.push_str("];\n");
    std::fs::write(std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("aulas.rs"), code).unwrap();
}

fn main() {
    lessons();
    // Which build this is, and the public key that signs its updates. On a developer's computer these are empty.
    for name in ["EDIT_MASTER_BUILD", "EDIT_MASTER_DATE", "EDIT_MASTER_COMMIT", "EDIT_MASTER_UPDATE_KEY"] {
        println!("cargo:rerun-if-env-changed={name}");
        println!("cargo:rustc-env={name}={}", std::env::var(name).unwrap_or_default());
    }
    tauri_build::build()
}
