//! Small helpers around Windows processes and paths, shared by the commands.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Start a command line tool without flashing a console window on Windows.
pub fn quiet_command(program: impl AsRef<OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// Drop the `\\?\` prefix that `canonicalize` adds on Windows. FFmpeg, the shell
/// and the interface all expect ordinary paths such as `C:\Videos\clip.mp4`.
pub fn plain_path(path: PathBuf) -> PathBuf {
    let Some(text) = path.to_str() else { return path };
    if let Some(share) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{share}"));
    }
    match text.strip_prefix(r"\\?\") {
        Some(rest) if rest.len() < 250 && rest.as_bytes().get(1) == Some(&b':') => PathBuf::from(rest),
        _ => path,
    }
}

/// `canonicalize` followed by [`plain_path`].
pub fn real_path(path: impl AsRef<Path>) -> std::io::Result<PathBuf> {
    path.as_ref().canonicalize().map(plain_path)
}

/// Read the folder recorded by the setup when the media tools live on another drive.
fn media_root_from_ini(contents: &str) -> Option<PathBuf> {
    contents
        .trim_start_matches('\u{feff}')
        .lines()
        .find_map(|line| line.trim().strip_prefix("Path="))
        .map(|value| PathBuf::from(value.trim().trim_matches('"')))
}

/// Folders that may hold `ffmpeg/` and `whisper/`, in order of preference.
pub fn media_tool_roots(resource_dir: Option<PathBuf>) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let install_dir = std::env::current_exe().ok().and_then(|exe| exe.parent().map(Path::to_path_buf));
    let mut settings = Vec::new();
    if let Some(folder) = &install_dir {
        settings.push(folder.join("media-tools.ini"));
    }
    // Written by the first beta setups.
    if let Some(program_data) = std::env::var_os("ProgramData") {
        settings.push(PathBuf::from(program_data).join("Edit Master").join("MediaTools.ini"));
    }
    for file in settings {
        if let Some(root) = std::fs::read(&file).ok().and_then(|bytes| media_root_from_ini(&String::from_utf8_lossy(&bytes))) {
            roots.push(root);
        }
    }
    roots.extend(install_dir.map(|folder| folder.join("resources")));
    roots.extend(resource_dir.map(|folder| folder.join("resources")));
    if cfg!(debug_assertions) {
        roots.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources"));
    }
    roots
}

/// First existing file among the media tool folders.
pub fn find_media_tool(roots: &[PathBuf], relative: &str) -> Option<PathBuf> {
    roots.iter().map(|root| root.join(relative)).find(|path| path.is_file()).map(plain_path)
}

/// Open a program through the Windows shell. The setup and the uninstaller ask for
/// administrator rights, which `CreateProcess` (`Command::spawn`) refuses to do.
#[cfg(target_os = "windows")]
pub fn shell_execute(program: &Path, options: &str) -> Result<(), String> {
    let program = plain_path(program.to_path_buf());
    shell_run(program.as_os_str(), program.parent().unwrap_or(Path::new("")).as_os_str(), options)
}

/// Open an address in the browser of the person, or a file in the program they use for it.
#[cfg(target_os = "windows")]
pub fn shell_open(target: &str) -> Result<(), String> { shell_run(OsStr::new(target), OsStr::new(""), "") }

/// Open the folder of a file in the Explorer, with the file selected. A path of Windows never has quotes.
#[cfg(target_os = "windows")]
pub fn show_file(path: &Path) -> Result<(), String> { shell_run(OsStr::new("explorer.exe"), OsStr::new(""), &format!("/select,\"{}\"", plain_path(path.to_path_buf()).display())) }

#[cfg(target_os = "windows")]
fn shell_run(target: &OsStr, folder: &OsStr, options: &str) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            window: *mut core::ffi::c_void,
            operation: *const u16,
            file: *const u16,
            parameters: *const u16,
            directory: *const u16,
            show: i32,
        ) -> isize;
    }

    let wide = |value: &OsStr| value.encode_wide().chain(Some(0)).collect::<Vec<u16>>();
    let file = wide(target);
    let folder = wide(folder);
    let options = (!options.is_empty()).then(|| wide(OsStr::new(options)));
    let operation = wide(OsStr::new("open"));
    const SW_SHOWNORMAL: i32 = 1;
    // SAFETY: every pointer refers to a NUL-terminated buffer that outlives the call.
    let code = unsafe {
        ShellExecuteW(std::ptr::null_mut(), operation.as_ptr(), file.as_ptr(), options.as_ref().map_or(std::ptr::null(), |text| text.as_ptr()), folder.as_ptr(), SW_SHOWNORMAL)
    };
    match code {
        code if code > 32 => Ok(()),
        5 => Err("A permissão de administrador foi recusada.".into()),
        code => Err(format!("O Windows não conseguiu abrir {} (código {code}).", target.to_string_lossy())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_the_verbatim_prefix_from_windows_paths() {
        assert_eq!(plain_path(PathBuf::from(r"\\?\C:\Vídeos\clip.mp4")), PathBuf::from(r"C:\Vídeos\clip.mp4"));
        assert_eq!(plain_path(PathBuf::from(r"\\?\UNC\nas\videos\a.mp4")), PathBuf::from(r"\\nas\videos\a.mp4"));
        assert_eq!(plain_path(PathBuf::from("/tmp/a.mp4")), PathBuf::from("/tmp/a.mp4"));
    }

    #[test]
    fn reads_the_media_folder_written_by_the_setup() {
        let ini = "\u{feff}[MediaTools]\r\nPath=D:\\Edit Master\\MediaTools\r\n";
        assert_eq!(media_root_from_ini(ini), Some(PathBuf::from(r"D:\Edit Master\MediaTools")));
        assert_eq!(media_root_from_ini("[MediaTools]\r\n"), None);
    }
}

/// Give the title bar and the taskbar the drawing made for their size. The program carries one
/// drawing per size, and shrinking a big one leaves the letter blurred.
#[cfg(target_os = "windows")]
pub fn set_window_icons(window: isize) -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn GetDpiForWindow(window: isize) -> u32;
        fn GetSystemMetricsForDpi(index: i32, dpi: u32) -> i32;
        fn LoadImageW(module: isize, name: *const u16, kind: u32, width: i32, height: i32, flags: u32) -> isize;
        fn SendMessageW(window: isize, message: u32, kind: usize, value: isize) -> isize;
    }
    #[link(name = "kernel32")]
    extern "system" { fn GetModuleHandleW(name: *const u16) -> isize; }

    /// Number under which the build stores the icon of the program.
    const PROGRAM_ICON: *const u16 = 32512 as *const u16;
    const IMAGE_ICON: u32 = 1;
    const WM_SETICON: u32 = 0x0080;
    const SM_CXICON: i32 = 11;
    const SM_CXSMICON: i32 = 49;
    let mut complete = true;
    for (kind, metric) in [(0, SM_CXSMICON), (1, SM_CXICON)] {
        // SAFETY: the handle belongs to the main window, and the icons live as long as the program.
        unsafe {
            let size = GetSystemMetricsForDpi(metric, GetDpiForWindow(window));
            let icon = LoadImageW(GetModuleHandleW(std::ptr::null()), PROGRAM_ICON, IMAGE_ICON, size, size, 0);
            if icon == 0 { complete = false; } else { SendMessageW(window, WM_SETICON, kind, icon); }
        }
    }
    complete
}
