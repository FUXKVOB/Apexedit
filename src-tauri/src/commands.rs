use std::fs;
use base64::Engine;
use tauri::State;

use crate::audio::AudioEngine;
use crate::export;
use crate::media;
use crate::models::*;
use crate::render;
use crate::store::EditorStore;

// ── Media extraction ──────────────────────────────────────────────────────

#[tauri::command]
pub async fn extract_thumbnails(
    path: String,
    count: Option<u32>,
) -> Result<ThumbnailResult, String> {
    let count = count.unwrap_or(5);
    let data = media::extract_thumbnails(&path, count)?;
    let engine = base64::engine::general_purpose::STANDARD;
    let thumbnails: Vec<String> = data
        .iter()
        .map(|bytes| format!("data:image/jpeg;base64,{}", engine.encode(bytes)))
        .collect();
    Ok(ThumbnailResult { thumbnails })
}

#[tauri::command]
pub async fn extract_waveform(path: String, samples: Option<u32>) -> Result<WaveformResult, String> {
    let samples = samples.unwrap_or(300);
    let waveform = media::extract_waveform(&path, samples)?;
    Ok(WaveformResult { samples: waveform })
}

#[tauri::command]
pub async fn extract_frame(
    path: String,
    time_secs: f64,
    width: u32,
    height: u32,
) -> Result<FrameExtractResult, String> {
    let rgba = media::extract_frame(&path, time_secs, width, height)?;
    Ok(FrameExtractResult { rgba, width, height })
}

#[tauri::command]
pub async fn import_media(path: String, thumb_count: Option<u32>) -> Result<media::MediaProbeResult, String> {
    let res = media::probe_media(&path, thumb_count.unwrap_or(5))?;
    
    // Map to MediaItem to ensure consistency (though probe_media now returns a compatible struct)
    Ok(res)
}

// ── Export ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn export_video(request: ExportRequest) -> Result<String, String> {
    export::encode_video(
        &request.format, &request.output_path,
        request.width, request.height, request.bitrate, request.fps,
        request.frame_data,
        |_, _| {},
    )
}

#[tauri::command]
pub async fn get_ffmpeg_info() -> Result<FfmpegInfo, String> {
    Ok(export::check_ffmpeg())
}

#[tauri::command]
pub async fn read_file_as_url(path: String) -> Result<String, String> {
    let data = fs::read(&path).map_err(|e| format!("read: {}", e))?;
    let ext = path.rsplit('.').next().unwrap_or("bin").to_lowercase();
    let mime = match ext.as_str() {
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "avi" => "video/x-msvideo",
        "mkv" => "video/x-matroska",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "flac" => "audio/flac",
        "aac" => "audio/aac",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        _ => "application/octet-stream",
    };
    let engine = base64::engine::general_purpose::STANDARD;
    Ok(format!("data:{};base64,{}", mime, engine.encode(&data)))
}

// ── Audio playback ────────────────────────────────────────────────────────

#[tauri::command]
pub async fn audio_play(clips: Vec<AudioPlayRequest>, start_time: f64, engine: State<'_, AudioEngine>) -> Result<(), String> {
    engine.send(AudioCommand::Play { clips, start_time })
}

#[tauri::command]
pub async fn audio_stop(engine: State<'_, AudioEngine>) -> Result<(), String> {
    engine.send(AudioCommand::Stop)
}

#[tauri::command]
pub async fn audio_pause(engine: State<'_, AudioEngine>) -> Result<(), String> {
    engine.send(AudioCommand::Pause)
}

#[tauri::command]
pub async fn audio_seek(time: f64, engine: State<'_, AudioEngine>) -> Result<(), String> {
    engine.send(AudioCommand::Seek { time })
}

#[tauri::command]
pub async fn audio_set_volume(clip_id: String, volume: f32, engine: State<'_, AudioEngine>) -> Result<(), String> {
    engine.send(AudioCommand::SetVolume { clip_id, volume })
}

#[tauri::command]
pub async fn audio_get_state(engine: State<'_, AudioEngine>) -> Result<AudioState, String> {
    let st = engine.state.lock().map_err(|e| e.to_string())?;
    Ok(st.clone())
}

// ── Editor store ──────────────────────────────────────────────────────────

#[tauri::command]
pub fn editor_get_state(store: State<'_, EditorStore>) -> Result<TimelineState, String> {
    Ok(store.get_state())
}

#[tauri::command]
pub fn editor_add_media(item: MediaItem, store: State<'_, EditorStore>) -> Result<(), String> {
    store.add_media(item);
    Ok(())
}

#[tauri::command]
pub fn editor_remove_media(id: String, store: State<'_, EditorStore>) -> Result<(), String> {
    store.remove_media(&id);
    Ok(())
}

#[tauri::command]
pub fn editor_add_track(type_: String, store: State<'_, EditorStore>) -> Result<(), String> {
    store.add_track(&type_);
    Ok(())
}

#[tauri::command]
pub fn editor_remove_track(id: String, store: State<'_, EditorStore>) -> Result<(), String> {
    store.remove_track(&id);
    Ok(())
}

#[tauri::command]
pub fn editor_add_clip(clip: Clip, store: State<'_, EditorStore>) -> Result<(), String> {
    store.add_clip(clip);
    Ok(())
}

#[tauri::command]
pub fn editor_remove_clip(clip_id: String, store: State<'_, EditorStore>) -> Result<(), String> {
    store.remove_clip(&clip_id);
    Ok(())
}

#[tauri::command]
pub fn editor_update_clip(clip_id: String, updates: ClipUpdate, store: State<'_, EditorStore>) -> Result<(), String> {
    store.update_clip(&clip_id, updates);
    Ok(())
}

#[tauri::command]
pub fn editor_move_clip(clip_id: String, new_start_time: f64, new_track_id: String, store: State<'_, EditorStore>) -> Result<(), String> {
    store.move_clip(&clip_id, new_start_time, &new_track_id);
    Ok(())
}

#[tauri::command]
pub fn editor_split_clip(clip_id: String, at_time: f64, store: State<'_, EditorStore>) -> Result<(), String> {
    store.split_clip(&clip_id, at_time);
    Ok(())
}

#[tauri::command]
pub fn editor_trim_clip(clip_id: String, trim_start: f64, trim_end: f64, store: State<'_, EditorStore>) -> Result<(), String> {
    store.trim_clip(&clip_id, trim_start, trim_end);
    Ok(())
}

#[tauri::command]
pub fn editor_set_playhead(time: f64, store: State<'_, EditorStore>) -> Result<(), String> {
    store.set_playhead(time);
    Ok(())
}

#[tauri::command]
pub fn editor_set_playing(playing: bool, store: State<'_, EditorStore>) -> Result<(), String> {
    store.set_playing(playing);
    Ok(())
}

#[tauri::command]
pub fn editor_set_zoom(zoom: f64, store: State<'_, EditorStore>) -> Result<(), String> {
    store.set_zoom(zoom);
    Ok(())
}

#[tauri::command]
pub fn editor_set_preview_zoom(zoom: f64, store: State<'_, EditorStore>) -> Result<(), String> {
    store.set_preview_zoom(zoom);
    Ok(())
}

#[tauri::command]
pub fn editor_select_clip(clip_id: Option<String>, store: State<'_, EditorStore>) -> Result<(), String> {
    store.select_clip(clip_id);
    Ok(())
}

#[tauri::command]
pub fn editor_select_clips(clip_ids: Vec<String>, store: State<'_, EditorStore>) -> Result<(), String> {
    store.select_clips(clip_ids);
    Ok(())
}

#[tauri::command]
pub fn editor_select_track(track_id: Option<String>, store: State<'_, EditorStore>) -> Result<(), String> {
    store.select_track(track_id);
    Ok(())
}

#[tauri::command]
pub fn editor_set_in_point(time: Option<f64>, store: State<'_, EditorStore>) -> Result<(), String> {
    store.set_in_point(time);
    Ok(())
}

#[tauri::command]
pub fn editor_set_out_point(time: Option<f64>, store: State<'_, EditorStore>) -> Result<(), String> {
    store.set_out_point(time);
    Ok(())
}

#[tauri::command]
pub fn editor_undo(store: State<'_, EditorStore>) -> Result<(), String> {
    store.undo();
    Ok(())
}

#[tauri::command]
pub fn editor_redo(store: State<'_, EditorStore>) -> Result<(), String> {
    store.redo();
    Ok(())
}

#[tauri::command]
pub fn editor_add_media_to_timeline(media_id: String, store: State<'_, EditorStore>) -> Result<(), String> {
    store.add_media_to_timeline(&media_id);
    Ok(())
}

// ── Render ────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn render_composite_frame(
    time: f64,
    width: u32,
    height: u32,
    store: State<'_, EditorStore>,
) -> Result<CompositeFrameResult, String> {
    let state = store.get_state();
    render::composite_frame(&state, time, width, height)
}
