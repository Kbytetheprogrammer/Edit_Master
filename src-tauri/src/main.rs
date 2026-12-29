#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Started by Claude, to pass its requests to the open program. No window here.
    if std::env::args_os().nth(1).is_some_and(|argument| argument == "--claude") { return edit_master_lib::claude::serve(&edit_master_lib::claude::usual_folder()); }
    edit_master_lib::run();
}
