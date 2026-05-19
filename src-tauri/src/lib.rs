mod audio;
mod commands;
mod export;
mod media;
mod models;
mod render;
mod store;

use audio::AudioEngine;
use commands::*;
use store::EditorStore;
use tauri::Manager;

/// Generate a unique ID string.
pub fn uid() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    format!("{}-{}", ms, fastrand::u64(0..1_000_000))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(AudioEngine::new())
        .manage(EditorStore::new())
        .setup(|app| {
            let handle = app.handle().clone();
            let store = app.state::<EditorStore>();
            store.set_app_handle(handle.clone());

            // Load autosaved project if exists
            if let Err(e) = store.load() {
                eprintln!("Failed to load autosave: {}", e);
            }

            // Auto-save loop (every 30 seconds)
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_secs(30));
                loop {
                    interval.tick().await;
                    let store = handle.state::<EditorStore>();
                    let _ = store.save();
                }
            });

            #[cfg(debug_assertions)]
            {
                let window = app.get_webview_window("main").unwrap();
                window.open_devtools();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // Media
            extract_thumbnails,
            extract_waveform,
            extract_frame,
            import_media,
            // Export
            export_video,
            get_ffmpeg_info,
            read_file_as_url,
            // Audio
            audio_play,
            audio_stop,
            audio_pause,
            audio_seek,
            audio_set_volume,
            audio_get_state,
            // Editor store
            editor_get_state,
            editor_add_media,
            editor_remove_media,
            editor_add_track,
            editor_remove_track,
            editor_add_clip,
            editor_remove_clip,
            editor_update_clip,
            editor_move_clip,
            editor_split_clip,
            editor_trim_clip,
            editor_set_playhead,
            editor_set_playing,
            editor_set_zoom,
            editor_set_preview_zoom,
            editor_select_clip,
            editor_select_clips,
            editor_select_track,
            editor_set_in_point,
            editor_set_out_point,
            editor_undo,
            editor_redo,
            editor_add_media_to_timeline,
            // Render
            render_composite_frame,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
