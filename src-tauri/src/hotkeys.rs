//! The keys of the recorder, chosen by the person, which work with any program in front.
//!
//! Windows delivers only these combinations to us; no other key is looked at. While the recorder is
//! not allowed to start from anywhere, nothing is registered outside a recording.

use std::sync::{Mutex, OnceLock};

use serde_json::{json, Value};

type Outcome<T> = Result<T, String>;

/// Ctrl, Alt and Shift as Windows counts them (`MOD_*`), and the key (`VK_*`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Keys { pub modifiers: u32, pub key: u16 }

/// The keys that stop and pause, for the thread that follows a recording.
static CHOSEN: Mutex<[Option<Keys>; 2]> = Mutex::new([None, None]);
static TOLD: OnceLock<Box<dyn Fn(&'static str) + Send + Sync>> = OnceLock::new();

/// What to do when one of the keys is pressed: receives `toggle` or `pause`.
pub fn set_listener(listener: Box<dyn Fn(&'static str) + Send + Sync>) { let _ = TOLD.set(listener); }
pub fn chosen() -> [Option<Keys>; 2] { *CHOSEN.lock().unwrap_or_else(|broken| broken.into_inner()) }

/// Read "Ctrl+Shift+F9", the way the interface writes a shortcut. A letter or a digit alone would
/// stop working in every other program, so it needs Ctrl or Alt.
pub fn read(text: &str) -> Option<Keys> {
    let mut parts: Vec<&str> = text.split('+').map(str::trim).collect();
    let name = parts.pop()?;
    let mut modifiers = 0;
    for part in parts { modifiers |= match part { "Alt" => 1, "Ctrl" => 2, "Shift" => 4, _ => return None }; }
    let letter = |text: &str| Some(text.as_bytes()).filter(|bytes| bytes.len() == 1 && (bytes[0].is_ascii_uppercase() || bytes[0].is_ascii_digit())).map(|bytes| u16::from(bytes[0]));
    let function = name.strip_prefix('F').and_then(|number| number.parse::<u16>().ok()).filter(|number| (1..=24).contains(number)).map(|number| 0x6F + number);
    let own = match name { "Pause" => Some(0x13), "ScrollLock" => Some(0x91), "Insert" => Some(0x2D), "Home" => Some(0x24), "End" => Some(0x23), "PageUp" => Some(0x21), "PageDown" => Some(0x22), _ => None };
    if let Some(key) = function.or(if matches!(name, "Pause" | "ScrollLock") { own } else { None }) { return Some(Keys { modifiers, key }); }
    let key = letter(name).or(own)?;
    (modifiers & 3 != 0).then_some(Keys { modifiers, key })
}

/// `keys`: what to follow in a recording. `anywhere`: also ask Windows for them now.
/// Answers, for each one, `on`, `taken` (another program has it), `off` or `invalid`.
fn set(input: &Value) -> Outcome<Value> {
    let ask = |name: &str| input[name].as_str().unwrap_or_default().to_string();
    let wanted = [ask("toggle"), ask("pause")];
    let mut found = [read(&wanted[0]), read(&wanted[1])];
    let same = found[0].is_some() && found[0] == found[1];
    if same { found[1] = None; }
    *CHOSEN.lock().unwrap_or_else(|broken| broken.into_inner()) = found;
    let anywhere = [input["anywhere"] == true, input["anywherePause"] == true];
    let asked = [found[0].filter(|_| anywhere[0]), found[1].filter(|_| anywhere[1])];
    let given = register(asked)?;
    let state = |index: usize| if same && index == 1 { "same" } else if found[index].is_none() { if wanted[index].is_empty() { "off" } else { "invalid" } } else if asked[index].is_none() { "off" } else if given[index] { "on" } else { "taken" };
    Ok(json!({ "toggle": state(0), "pause": state(1) }))
}

#[cfg(target_os = "windows")]
fn register(keys: [Option<Keys>; 2]) -> Outcome<[bool; 2]> {
    use std::sync::mpsc::{channel, Sender};
    use std::time::Duration;
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_NOREPEAT};
    use windows::Win32::UI::WindowsAndMessaging::{GetMessageW, PeekMessageW, PostThreadMessageW, MSG, PM_NOREMOVE, WM_APP, WM_HOTKEY};

    type Order = ([Option<Keys>; 2], Sender<[bool; 2]>);
    /// The thread that owns the keys: Windows ties them to the thread that asked. It lives while the program does.
    static OWNER: Mutex<Option<(u32, Sender<Order>)>> = Mutex::new(None);
    let mut owner = OWNER.lock().unwrap_or_else(|broken| broken.into_inner());
    if owner.is_none() {
        let (send, orders) = channel::<Order>();
        let (told, thread) = channel::<u32>();
        std::thread::spawn(move || {
            let mut message = MSG::default();
            // SAFETY: a plain message loop of this thread; every pointer outlives its call.
            unsafe {
                // The queue must exist before anyone posts to it.
                let _ = PeekMessageW(&mut message, None, 0, 0, PM_NOREMOVE);
                let _ = told.send(GetCurrentThreadId());
                let mut held = [false; 2];
                while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                    if message.message == WM_HOTKEY {
                        if let Some(tell) = TOLD.get() { tell(if message.wParam.0 == 1 { "toggle" } else { "pause" }); }
                    } else if message.message == WM_APP {
                        while let Ok((keys, answer)) = orders.try_recv() {
                            for index in 0..2 {
                                let id = index as i32 + 1;
                                if held[index] { let _ = UnregisterHotKey(None, id); }
                                held[index] = keys[index].is_some_and(|keys| RegisterHotKey(None, id, HOT_KEY_MODIFIERS(keys.modifiers) | MOD_NOREPEAT, u32::from(keys.key)).is_ok());
                            }
                            let _ = answer.send(held);
                        }
                    }
                }
            }
        });
        let id = thread.recv_timeout(Duration::from_secs(5)).map_err(|_| "O Windows não aceitou os atalhos do gravador.")?;
        *owner = Some((id, send));
    }
    let (id, send) = owner.as_ref().ok_or("O Windows não aceitou os atalhos do gravador.")?;
    let (answer, given) = channel();
    send.send((keys, answer)).map_err(|_| "O Windows não aceitou os atalhos do gravador.")?;
    // SAFETY: only posts a number to our own thread.
    unsafe { PostThreadMessageW(*id, WM_APP, WPARAM(0), LPARAM(0)) }.map_err(|_| "O Windows não aceitou os atalhos do gravador.")?;
    given.recv_timeout(Duration::from_secs(5)).map_err(|_| "O Windows não aceitou os atalhos do gravador.".into())
}
#[cfg(not(target_os = "windows"))]
fn register(keys: [Option<Keys>; 2]) -> Outcome<[bool; 2]> { Ok(keys.map(|keys| keys.is_some())) }

/// Operations of this file. `None` when the operation belongs to someone else.
pub fn call(operation: &str, input: &Value) -> Option<Outcome<Value>> { (operation == "recorder_keys").then(|| set(input)) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_shortcuts_of_the_interface() {
        assert_eq!(read("Ctrl+F9"), Some(Keys { modifiers: 2, key: 0x78 }));
        assert_eq!(read("Ctrl+Alt+Shift+R"), Some(Keys { modifiers: 7, key: 0x52 }));
        assert_eq!(read("F10"), Some(Keys { modifiers: 0, key: 0x79 }));
        assert_eq!(read("Pause"), Some(Keys { modifiers: 0, key: 0x13 }));
        for refused in ["", "R", "Shift+R", "Ctrl+", "Ctrl+;", "F25", "Win+R", "Ctrl+Space", "Home"] { assert_eq!(read(refused), None, "{refused}"); }
    }

    #[test]
    fn says_what_happened_to_each_key() {
        let told = |toggle: &str, pause: &str, anywhere: bool| set(&json!({ "toggle": toggle, "pause": pause, "anywhere": anywhere, "anywherePause": false })).unwrap();
        assert_eq!(told("Ctrl+F9", "Ctrl+F10", true), json!({ "toggle": "on", "pause": "off" }));
        assert_eq!(chosen()[1], read("Ctrl+F10"));
        assert_eq!(told("R", "Ctrl+F9", true)["toggle"], "invalid");
        assert_eq!(told("Ctrl+F9", "Ctrl+F9", true)["pause"], "same");
    }

    /// On Windows itself: a combination held by someone else is told, not hidden.
    #[cfg(target_os = "windows")]
    #[test]
    fn a_taken_combination_is_told() {
        use windows::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, MOD_CONTROL, MOD_SHIFT};
        let keys = read("Ctrl+Shift+F23");
        unsafe { RegisterHotKey(None, 77, MOD_CONTROL | MOD_SHIFT, 0x86).unwrap(); }
        assert_eq!(register([keys, None]).unwrap(), [false, false]);
        unsafe { UnregisterHotKey(None, 77).unwrap(); }
        assert_eq!(register([keys, None]).unwrap(), [true, false]);
        register([None, None]).unwrap();
    }
}
