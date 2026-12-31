// While the complete diagnostic uses the interface by itself, nothing may leave the program:
// no file windows, no changes to saved work, no installer. Everything goes through this switch.
import { open, save } from '@tauri-apps/plugin-dialog';

/** `allowed`: what the pictures of the developer mode still need while everything else is held. */
export const lab = { on: false, blocked: [], allowed: new Set() };

const HARMLESS = new Set(['get_app_version', 'register_media_paths', 'write_runtime_diagnostic', 'finish_self_test', 'dev_request', 'dev_stage', 'dev_shot', 'dev_finish']);
const PROTECTED = new Set(['dev_make_key', 'derived', 'place_videos', 'place_work', 'place_open', 'place_show', 'sounds_add', 'own_font_add', 'sounds_remove', 'store_write', 'store_delete', 'write_text', 'save_still', 'save_recording', 'words', 'speak', 'bake', 'sound_piece', 'sound_done', 'pictures_add', 'pictures_save', 'pictures_remove', 'save_picture', 'brand_keep', 'proxy', 'free_search', 'free_download', 'model_fetch', 'model_remove', 'component_install', 'component_remove', 'recorder_start', 'recorder_keys', 'recorder_stop', 'recorder_piece', 'recorder_close', 'recorder_shot', 'chatgpt_connect', 'code_connect', 'assistants_repair', 'claude_start', 'claude_stop', 'claude_wait', 'claude_answer', 'claude_extension', 'claude_place', 'graphics_choose', 'graphics_measured', 'update_check', 'update_download']);

const note = name => { lab.blocked.push(name); return true; };
/** Should this call stay inside the diagnostic? */
export const heldCommand = name => lab.on && !HARMLESS.has(name) && note(name);
export const heldOperation = name => lab.on && PROTECTED.has(name) && !lab.allowed.has(name) && note(name);

export const openDialog = async options => (lab.on && note('janela de abrir') ? null : open(options));
export const saveDialog = async options => (lab.on && note('janela de salvar') ? null : save(options));
