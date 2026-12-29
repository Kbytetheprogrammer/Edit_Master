//! Which graphics card draws the monitor. On a laptop with two cards the browser inside the
//! program is usually given only the integrated one, so the list comes from Windows itself.
//!
//! The browser can only be told which card to use before the window opens. With the automatic
//! choice the first start measures the usual card, the next one measures the strongest and
//! from then on the fastest stays. If the interface does not show signs of life with the
//! strongest card, the program goes back to the usual one by itself.

use std::fs;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::engine::lock;

type Outcome<T> = Result<T, String>;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Card { pub name: String, pub vendor: u32, /// Memory of its own, in MB.
    pub memory: u64, pub dedicated: bool }

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Choice {
    /// `auto`, `dedicated` or `integrated`.
    choice: String,
    /// Milliseconds of the test drawing with the usual card and with the strongest one.
    usual: Option<f64>,
    strong: Option<f64>,
    /// Starts with the strongest card in which the interface has not shown signs of life.
    silent: u32,
    /// Why the strongest card is not used: `silent` or `ignored`.
    refused: String,
    /// Cards of the last measurement. Other cards ask for new measurements.
    cards: Vec<String>,
}

#[derive(Default)]
struct Now { file: PathBuf, choice: Choice, cards: Vec<Card>, forced: bool }
static NOW: LazyLock<Mutex<Now>> = LazyLock::new(Default::default);

/// Cards that share the memory of the computer and live inside the processor.
fn dedicated(name: &str, vendor: u32, memory: u64) -> bool {
    let name = name.to_ascii_lowercase();
    match vendor {
        0x10de => true,
        0x1002 | 0x1022 => memory >= 900 && !name.contains("vega") && !name.trim_end().ends_with("graphics") && !name.contains("(tm) graphics"),
        0x8086 => name.contains("arc") && memory >= 2_000,
        _ => false,
    }
}

#[cfg(target_os = "windows")]
fn list() -> Vec<Card> {
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE};
    let mut cards: Vec<Card> = Vec::new();
    // SAFETY: plain COM calls; every object is released when it goes out of scope.
    unsafe {
        let Ok(factory) = CreateDXGIFactory1::<IDXGIFactory1>() else { return cards };
        for index in 0..16 {
            let Ok(adapter) = factory.EnumAdapters1(index) else { break };
            let Ok(about) = adapter.GetDesc1() else { continue };
            if about.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 || about.VendorId == 0x1414 { continue; }
            let end = about.Description.iter().position(|letter| *letter == 0).unwrap_or(about.Description.len());
            let name = String::from_utf16_lossy(&about.Description[..end]).replace("(R)", "").replace("(TM)", "").split_whitespace().collect::<Vec<_>>().join(" ");
            let memory = (about.DedicatedVideoMemory / 1_048_576) as u64;
            // The same card appears once for each way of driving a screen.
            if cards.iter().any(|card| card.name == name) { continue; }
            cards.push(Card { dedicated: dedicated(&String::from_utf16_lossy(&about.Description[..end]), about.VendorId, memory), name, vendor: about.VendorId, memory });
        }
    }
    cards
}
#[cfg(not(target_os = "windows"))]
fn list() -> Vec<Card> { Vec::new() }

/// Whether this start asks for the strongest card.
fn wants_strong(choice: &Choice, cards: &[Card]) -> bool {
    if cards.len() < 2 || !cards.iter().any(|card| card.dedicated) || !choice.refused.is_empty() { return false; }
    match choice.choice.as_str() {
        "integrated" => false,
        "dedicated" => true,
        _ => match (choice.usual, choice.strong) { (None, _) => false, (Some(_), None) => true, (Some(usual), Some(strong)) => strong < usual * 0.9 },
    }
}

fn save(now: &Now) { let _ = fs::write(&now.file, serde_json::to_vec_pretty(&now.choice).unwrap_or_default()); }

/// Decide before the window opens. Returns the options to add to the browser of the program.
pub fn prepare(file: PathBuf) -> &'static str {
    let mut choice: Choice = fs::read(&file).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
    let cards = list();
    let names = cards.iter().map(|card| card.name.clone()).collect::<Vec<_>>();
    if choice.cards != names { choice = Choice { choice: choice.choice, cards: names, ..Choice::default() }; }
    if choice.silent >= 2 { choice.refused = "silent".into(); choice.silent = 0; }
    let forced = wants_strong(&choice, &cards);
    if forced { choice.silent += 1; }
    let mut now = lock(&NOW);
    *now = Now { file, choice, cards, forced };
    if let Some(folder) = now.file.parent() { let _ = fs::create_dir_all(folder); }
    if now.cards.len() > 1 { save(&now); }
    // The first name is the one of WebView2 145 and later; the second, of Chromium. Unknown ones are ignored.
    if forced { "--force-high-performance-gpu --force_high_performance_gpu" } else { "" }
}

fn status() -> Value {
    let now = lock(&NOW);
    let choice = if now.choice.choice.is_empty() { "auto" } else { &now.choice.choice };
    json!({ "cards": now.cards, "choice": choice, "forced": now.forced, "usual": now.choice.usual, "strong": now.choice.strong, "refused": now.choice.refused })
}

fn choose(choice: &str) -> Outcome<Value> {
    if !["auto", "dedicated", "integrated"].contains(&choice) { return Err("Escolha de placa desconhecida.".into()); }
    {
        let mut now = lock(&NOW);
        // Asking again is a new chance.
        now.choice = Choice { choice: choice.into(), cards: now.choice.cards.clone(), usual: now.choice.usual, ..Choice::default() };
        save(&now);
    }
    Ok(status())
}

/// The interface is alive (`ms` missing) or has measured the card that is drawing.
fn measured(name: &str, ms: Option<f64>) -> Value {
    {
        let mut now = lock(&NOW);
        now.choice.silent = 0;
        if let Some(ms) = ms.filter(|ms| ms.is_finite() && *ms > 0.0) {
            let strong = now.cards.iter().any(|card| card.dedicated && name.to_ascii_lowercase().contains(&card.name.to_ascii_lowercase()));
            if strong { now.choice.strong = Some(ms); } else { now.choice.usual = Some(ms); }
            // Windows may already give the strongest card to the program. Nothing else to try then.
            if strong && !now.forced { now.choice.usual = Some(ms); }
            if now.forced && !strong { now.choice.refused = "ignored".into(); }
        }
        if now.cards.len() > 1 { save(&now); }
    }
    status()
}

/// Operations of this file. `None` when the operation belongs to someone else.
pub fn call(operation: &str, input: &Value) -> Option<Outcome<Value>> {
    let field = |name: &str| input[name].as_str().unwrap_or_default();
    Some(match operation {
        "graphics" => Ok(status()),
        "graphics_choose" => choose(field("choice")),
        "graphics_measured" => Ok(measured(field("name"), input["ms"].as_f64())),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(name: &str, vendor: u32, memory: u64) -> Card { Card { name: name.into(), vendor, memory, dedicated: dedicated(name, vendor, memory) } }

    #[test]
    fn tells_dedicated_cards_from_integrated_ones() {
        for (name, vendor, memory, expected) in [("NVIDIA GeForce 940MX", 0x10de, 2010, true), ("Intel(R) HD Graphics 620", 0x8086, 128, false), ("AMD Radeon(TM) Graphics", 0x1002, 2048, false),
            ("AMD Radeon(TM) Vega 8 Graphics", 0x1002, 2048, false), ("AMD Radeon RX 6600", 0x1002, 8176, true), ("Intel(R) Arc(TM) A750 Graphics", 0x8086, 8000, true)] {
            assert_eq!(dedicated(name, vendor, memory), expected, "{name}");
        }
    }

    #[test]
    fn measures_both_and_keeps_the_fastest() {
        let cards = [card("Intel HD Graphics 620", 0x8086, 128), card("NVIDIA GeForce 940MX", 0x10de, 2010)];
        let choice = |usual, strong| Choice { usual, strong, ..Choice::default() };
        assert!(!wants_strong(&choice(None, None), &cards), "first the usual one");
        assert!(wants_strong(&choice(Some(20.0), None), &cards), "then the strongest");
        assert!(wants_strong(&choice(Some(20.0), Some(9.0)), &cards));
        assert!(!wants_strong(&choice(Some(20.0), Some(19.0)), &cards), "not worth the battery");
        assert!(!wants_strong(&choice(Some(20.0), None), &cards[1..]), "one card needs no choice");
        assert!(!wants_strong(&Choice { refused: "silent".into(), choice: "dedicated".into(), ..Choice::default() }, &cards));
        assert!(!wants_strong(&Choice { choice: "integrated".into(), usual: Some(20.0), strong: Some(5.0), ..Choice::default() }, &cards));
    }
}
