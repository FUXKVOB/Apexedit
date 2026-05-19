use crate::models::*;
use crate::uid;
use std::sync::RwLock;
use tauri::{AppHandle, Emitter, Manager};

const MAX_HISTORY: usize = 50;

const TRACK_COLORS: &[&str] = &[
    "#3b82f6", "#6366f1", "#8b5cf6", "#ec4899",
    "#10b981", "#14b8a6", "#22d3ee", "#84cc16",
];

fn fresh_id() -> String {
    format!("clip-{}", crate::uid())
}

fn default_filters() -> ClipFilters {
    ClipFilters { brightness: 100.0, contrast: 100.0, saturation: 100.0, blur: 0.0 }
}

fn default_crop() -> CropRect {
    CropRect { x: 0.0, y: 0.0, width: 1.0, height: 1.0 }
}

fn default_transition() -> Transition {
    Transition { type_: "none".into(), duration: 0.5 }
}

fn default_tracks() -> Vec<Track> {
    vec![
        Track {
            id: format!("track-{}", uid()),
            type_: "video".into(),
            name: "Video 1".into(),
            clips: vec![],
            muted: false,
            volume: 1.0,
        },
        Track {
            id: format!("track-{}", uid()),
            type_: "audio".into(),
            name: "Audio 1".into(),
            clips: vec![],
            muted: false,
            volume: 1.0,
        },
    ]
}

fn initial_state() -> TimelineState {
    TimelineState {
        tracks: default_tracks(),
        media_library: vec![],
        playhead: 0.0,
        duration: 60.0,
        is_playing: false,
        zoom: 80.0,
        selected_clip_id: None,
        selected_clip_ids: vec![],
        selected_track_id: None,
        snap_to_grid: true,
        grid_size: 1.0,
        in_point: None,
        out_point: None,
        preview_zoom: 1.0,
        can_undo: false,
        can_redo: false,
    }
}

fn snapshot(state: &TimelineState) -> TimelineState {
    state.clone()
}

// ── EditorStore ───────────────────────────────────────────────────────────

pub struct EditorStore {
    inner: RwLock<StoreInner>,
}

struct StoreInner {
    state: TimelineState,
    history: Vec<TimelineState>,
    future: Vec<TimelineState>,
    app_handle: Option<AppHandle>,
}

impl EditorStore {
    pub fn new() -> Self {
        Self {
            inner: RwLock::new(StoreInner {
                state: initial_state(),
                history: vec![],
                future: vec![],
                app_handle: None,
            }),
        }
    }

    pub fn set_app_handle(&self, handle: AppHandle) {
        let mut inner = self.inner.write().unwrap();
        inner.app_handle = Some(handle);
    }

    pub fn load(&self) -> Result<(), String> {
        let handle = {
            let inner = self.inner.read().unwrap();
            inner.app_handle.clone()
        };

        if let Some(handle) = handle {
            use tauri::path::BaseDirectory;
            let path = handle.path().resolve("autosave.json", BaseDirectory::AppData)
                .map_err(|e| e.to_string())?;
            
            if !path.exists() {
                return Ok(());
            }

            let data = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
            let state: TimelineState = serde_json::from_str(&data).map_err(|e| e.to_string())?;
            
            let mut inner = self.inner.write().unwrap();
            inner.state = state;
        }
        Ok(())
    }

    pub fn save(&self) -> Result<(), String> {
        let state = self.get_state();
        let json = serde_json::to_string_pretty(&state).map_err(|e| e.to_string())?;
        
        let handle = {
            let inner = self.inner.read().unwrap();
            inner.app_handle.clone()
        };

        if let Some(handle) = handle {
            use tauri::path::BaseDirectory;
            let path = handle.path().resolve("autosave.json", BaseDirectory::AppData)
                .map_err(|e| e.to_string())?;
            
            // Ensure directory exists
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }

            std::fs::write(path, json).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn get_state(&self) -> TimelineState {
        self.inner.read().unwrap().state.clone()
    }

    fn emit(&self, event: EditorEvent) {
        let inner = self.inner.read().unwrap();
        if let Some(ref handle) = inner.app_handle {
            let _ = handle.emit("editor-event", event);
        }
    }

    fn push_history(&self) {
        let mut inner = self.inner.write().unwrap();
        let snap = snapshot(&inner.state);
        inner.history.push(snap);
        if inner.history.len() > MAX_HISTORY {
            inner.history.remove(0);
        }
        inner.future.clear();
        inner.state.can_undo = true;
        inner.state.can_redo = false;
        
        let undo = inner.state.can_undo;
        let redo = inner.state.can_redo;
        drop(inner);
        self.emit(EditorEvent::UndoRedoAvailable { can_undo: undo, can_redo: redo });
    }

    // ── Media ────────────────────────────────────────────────────────────

    pub fn add_media(&self, item: MediaItem) {
        {
            let mut inner = self.inner.write().unwrap();
            inner.state.media_library.push(item.clone());
        }
        self.emit(EditorEvent::MediaAdded(item));
    }

    pub fn remove_media(&self, id: &str) {
        {
            let mut inner = self.inner.write().unwrap();
            inner.state.media_library.retain(|m| m.id != id);
        }
        self.emit(EditorEvent::MediaRemoved(id.into()));
    }

    // ── Tracks ───────────────────────────────────────────────────────────

    pub fn add_track(&self, type_: &str) {
        self.push_history();
        let track = {
            let mut inner = self.inner.write().unwrap();
            let count = inner.state.tracks.iter().filter(|t| t.type_ == type_).count() + 1;
            let label = if type_ == "video" { "Video" } else { "Audio" };
            let track = Track {
                id: format!("track-{}", uid()),
                type_: type_.into(),
                name: format!("{} {}", label, count),
                clips: vec![],
                muted: false,
                volume: 1.0,
            };
            inner.state.tracks.push(track.clone());
            track
        };
        self.emit(EditorEvent::TrackAdded(track));
    }

    pub fn remove_track(&self, id: &str) {
        self.push_history();
        {
            let mut inner = self.inner.write().unwrap();
            inner.state.tracks.retain(|t| t.id != id);
            if inner.state.selected_track_id.as_deref() == Some(id) {
                inner.state.selected_track_id = None;
            }
        }
        self.emit(EditorEvent::TrackRemoved(id.into()));
    }

    // ── Clips ────────────────────────────────────────────────────────────

    pub fn add_clip(&self, clip: Clip) {
        self.push_history();
        {
            let mut inner = self.inner.write().unwrap();
            if let Some(track) = inner.state.tracks.iter_mut().find(|t| t.id == clip.track_id) {
                track.clips.push(clip.clone());
                let end = clip.start_time + clip.duration;
                if end > inner.state.duration {
                    inner.state.duration = end + 5.0;
                }
            }
        }
        self.emit(EditorEvent::ClipAdded(clip));
    }

    pub fn remove_clip(&self, clip_id: &str) {
        self.push_history();
        {
            let mut inner = self.inner.write().unwrap();
            for track in &mut inner.state.tracks {
                track.clips.retain(|c| c.id != clip_id);
            }
            if inner.state.selected_clip_id.as_deref() == Some(clip_id) {
                inner.state.selected_clip_id = None;
            }
            inner.state.selected_clip_ids.retain(|id| id != clip_id);
        }
        self.emit(EditorEvent::ClipRemoved(clip_id.into()));
    }

    pub fn update_clip(&self, clip_id: &str, updates: ClipUpdate) {
        {
            let mut inner = self.inner.write().unwrap();
            for track in &mut inner.state.tracks {
                if let Some(clip) = track.clips.iter_mut().find(|c| c.id == clip_id) {
                    if let Some(v) = updates.volume { clip.volume = v; }
                    if let Some(v) = updates.muted { clip.muted = v; }
                    if let Some(v) = updates.opacity { clip.opacity = v; }
                    if let Some(v) = updates.speed { clip.speed = v; }
                    if let Some(v) = updates.start_time { clip.start_time = v; }
                    if let Some(v) = updates.duration { clip.duration = v; }
                    if let Some(v) = updates.trim_start { clip.trim_start = v; }
                    if let Some(v) = updates.trim_end { clip.trim_end = v; }
                    if let Some(v) = updates.scale_x { clip.scale_x = v; }
                    if let Some(v) = updates.scale_y { clip.scale_y = v; }
                    if let Some(v) = updates.pos_x { clip.pos_x = v; }
                    if let Some(v) = updates.pos_y { clip.pos_y = v; }
                    if let Some(v) = updates.fade_in { clip.fade_in = v; }
                    if let Some(v) = updates.fade_out { clip.fade_out = v; }
                    if let Some(ref v) = updates.crop { clip.crop = v.clone(); }
                    if let Some(ref v) = updates.transition { clip.transition = v.clone(); }
                    if let Some(ref v) = updates.filters { clip.filters = v.clone(); }
                    if let Some(ref v) = updates.color { clip.color = v.clone(); }
                    if let Some(ref v) = updates.linked_clip_id { clip.linked_clip_id = v.clone(); }
                    if let Some(ref v) = updates.keyframes { clip.keyframes = v.clone(); }
                    if let Some(ref v) = updates.overlays { clip.overlays = v.clone(); }
                }
            }
        }
        self.emit(EditorEvent::ClipUpdated(updates));
    }

    fn check_overlap(&self, track_id: &str, clip_id: &str, start: f64, duration: f64) -> bool {
        let inner = self.inner.read().unwrap();
        if let Some(track) = inner.state.tracks.iter().find(|t| t.id == track_id) {
            let end = start + duration;
            for clip in &track.clips {
                if clip.id == clip_id { continue; }
                let c_start = clip.start_time;
                let c_end = clip.start_time + clip.duration;
                // Standard overlap check
                if start < c_end && end > c_start {
                    return true;
                }
            }
        }
        false
    }

    pub fn move_clip(&self, clip_id: &str, new_start_time: f64, new_track_id: &str) {
        let start = new_start_time.max(0.0);
        
        self.push_history();
        {
            let mut inner = self.inner.write().unwrap();
            
            // 1. Extract the clip being moved
            let mut moved_clip: Option<Clip> = None;
            for track in &mut inner.state.tracks {
                let idx = track.clips.iter().position(|c| c.id == clip_id);
                if let Some(i) = idx {
                    moved_clip = Some(track.clips.remove(i));
                    break;
                }
            }

            if let Some(mut c) = moved_clip {
                c.start_time = start;
                c.track_id = new_track_id.into();
                
                // 2. Add to target track
                if let Some(track) = inner.state.tracks.iter_mut().find(|t| t.id == new_track_id) {
                    track.clips.push(c);
                    
                    // 3. Ripple Effect: Resolve overlaps by pushing subsequent clips
                    track.clips.sort_by(|a, b| a.start_time.partial_cmp(&b.start_time).unwrap());
                    
                    for i in 0..track.clips.len() {
                        let current_start = track.clips[i].start_time;
                        let _current_end = current_start + track.clips[i].duration;
                        
                        if i > 0 {
                            let prev_end = track.clips[i-1].start_time + track.clips[i-1].duration;
                            if current_start < prev_end {
                                let shift = prev_end - current_start;
                                track.clips[i].start_time += shift;
                            }
                        }
                    }
                    
                    // Update total duration if necessary
                    let last_clip = track.clips.last().unwrap();
                    let end = last_clip.start_time + last_clip.duration;
                    if end > inner.state.duration {
                        inner.state.duration = end + 5.0;
                    }
                }
            }
        }
        self.emit(EditorEvent::ClipMoved { clip_id: clip_id.into(), start_time: start, track_id: new_track_id.into() });
    }

    pub fn split_clip(&self, clip_id: &str, at_time: f64) {
        self.push_history();
        let mut inner = self.inner.write().unwrap();
        for track in &mut inner.state.tracks {
            let idx = track.clips.iter().position(|c| c.id == clip_id);
            if let Some(i) = idx {
                let clip = &track.clips[i];
                let split_point = at_time - clip.start_time;
                if split_point <= 0.0 || split_point >= clip.duration { return; }

                let mut left = clip.clone();
                left.duration = split_point;

                let mut right = clip.clone();
                right.id = fresh_id();
                right.start_time = clip.start_time + split_point;
                right.duration = clip.duration - split_point;
                right.trim_start = clip.trim_start + split_point;

                track.clips.splice(i..=i, vec![left, right]);
                drop(inner);
                self.emit(EditorEvent::FullState(self.get_state()));
                return;
            }
        }
    }

    pub fn trim_clip(&self, clip_id: &str, trim_start: f64, trim_end: f64) {
        {
            let mut inner = self.inner.write().unwrap();
            for track in &mut inner.state.tracks {
                if let Some(clip) = track.clips.iter_mut().find(|c| c.id == clip_id) {
                    clip.trim_start = trim_start;
                    clip.trim_end = trim_end;
                }
            }
        }
        // Emit update event
        self.emit(EditorEvent::ClipUpdated(ClipUpdate {
            clip_id: clip_id.into(),
            trim_start: Some(trim_start),
            trim_end: Some(trim_end),
            ..Default::default()
        }));
    }

    pub fn add_media_to_timeline(&self, media_id: &str) {
        let (media, tracks) = {
            let inner = self.inner.read().unwrap();
            let media = inner.state.media_library.iter().find(|m| m.id == media_id).cloned();
            let tracks = inner.state.tracks.clone();
            (media, tracks)
        };

        let media = match media {
            Some(m) => m,
            None => return,
        };

        let target_track = tracks.iter().find(|t| t.type_ == media.type_);
        let track_id = match target_track {
            Some(t) => t.id.clone(),
            None => return,
        };

        let used_ends: Vec<f64> = target_track
            .map(|t| t.clips.iter().map(|c| c.start_time + c.duration).collect())
            .unwrap_or_default();
        let start_time = used_ends.into_iter().fold(0.0, f64::max);

        let color_idx = fastrand::usize(0..TRACK_COLORS.len());
        let color = TRACK_COLORS[color_idx].to_string();

        let clip = Clip {
            id: fresh_id(),
            track_id,
            media_id: media.id,
            name: media.name,
            start_time,
            duration: media.duration,
            trim_start: 0.0,
            trim_end: 0.0,
            volume: 1.0,
            muted: false,
            opacity: 1.0,
            speed: 1.0,
            crop: default_crop(),
            scale_x: 1.0,
            scale_y: 1.0,
            pos_x: 0.0,
            pos_y: 0.0,
            fade_in: 0.0,
            fade_out: 0.0,
            transition: default_transition(),
            keyframes: KeyframeMap {
                volume: None,
                opacity: None,
                pos_x: None,
                pos_y: None,
            },
            linked_clip_id: None,
            filters: default_filters(),
            overlays: vec![],
            color,
        };

        self.add_clip(clip);
    }

    // ── Playback ─────────────────────────────────────────────────────────

    pub fn set_playhead(&self, time: f64) {
        let time = {
            let mut inner = self.inner.write().unwrap();
            inner.state.playhead = time.max(0.0).min(inner.state.duration);
            inner.state.playhead
        };
        self.emit(EditorEvent::PlayheadMoved(time));
    }

    pub fn set_playing(&self, playing: bool) {
        {
            let mut inner = self.inner.write().unwrap();
            inner.state.is_playing = playing;
        }
        self.emit(EditorEvent::PlayingChanged(playing));
    }

    pub fn set_zoom(&self, zoom: f64) {
        let mut inner = self.inner.write().unwrap();
        inner.state.zoom = zoom.max(20.0).min(300.0);
        // Not strictly an editor event for state sync, but could be.
    }

    pub fn set_preview_zoom(&self, zoom: f64) {
        let mut inner = self.inner.write().unwrap();
        inner.state.preview_zoom = zoom.max(0.25).min(4.0);
    }

    // ── Selection ────────────────────────────────────────────────────────

    pub fn select_clip(&self, clip_id: Option<String>) {
        let mut inner = self.inner.write().unwrap();
        let ids = clip_id.clone().map(|id| vec![id]).unwrap_or_default();
        inner.state.selected_clip_id = clip_id;
        inner.state.selected_clip_ids = ids;
    }

    pub fn select_clips(&self, clip_ids: Vec<String>) {
        let mut inner = self.inner.write().unwrap();
        let last = clip_ids.last().cloned();
        inner.state.selected_clip_ids = clip_ids;
        inner.state.selected_clip_id = last;
    }

    pub fn select_track(&self, track_id: Option<String>) {
        let mut inner = self.inner.write().unwrap();
        inner.state.selected_track_id = track_id;
    }

    // ── Markers ──────────────────────────────────────────────────────────

    pub fn set_in_point(&self, time: Option<f64>) {
        let mut inner = self.inner.write().unwrap();
        inner.state.in_point = time;
    }

    pub fn set_out_point(&self, time: Option<f64>) {
        let mut inner = self.inner.write().unwrap();
        inner.state.out_point = time;
    }

    // ── Undo / Redo ──────────────────────────────────────────────────────

    pub fn undo(&self) {
        let mut inner = self.inner.write().unwrap();
        if inner.history.is_empty() { return; }
        let prev = inner.history.pop().unwrap();
        let current = snapshot(&inner.state);
        inner.future.push(current);
        inner.state = prev;
        inner.state.can_undo = !inner.history.is_empty();
        inner.state.can_redo = true;
        drop(inner);
        self.emit(EditorEvent::FullState(self.get_state()));
    }

    pub fn redo(&self) {
        let mut inner = self.inner.write().unwrap();
        if inner.future.is_empty() { return; }
        let next = inner.future.remove(0);
        let current = snapshot(&inner.state);
        inner.history.push(current);
        inner.state = next;
        inner.state.can_undo = true;
        inner.state.can_redo = !inner.future.is_empty();
        drop(inner);
        self.emit(EditorEvent::FullState(self.get_state()));
    }
}
