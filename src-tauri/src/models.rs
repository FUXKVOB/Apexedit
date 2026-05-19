use serde::{Deserialize, Serialize};

// ── Core editor types ─────────────────────────────────────────────────────

pub type TrackType = String; // "video" | "audio"
pub type TransitionType = String; // "none" | "fade" | "dissolve" | "wipe-left" | "wipe-right"

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Transition {
    #[serde(rename = "type")]
    pub type_: TransitionType,
    pub duration: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Keyframe {
    pub time: f64,
    pub value: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CropRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextOverlay {
    pub id: String,
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub font_size: f64,
    pub font_family: String,
    pub color: String,
    pub opacity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClipFilters {
    pub brightness: f64,
    pub contrast: f64,
    pub saturation: f64,
    pub blur: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeyframeMap {
    pub volume: Option<Vec<Keyframe>>,
    pub opacity: Option<Vec<Keyframe>>,
    pub pos_x: Option<Vec<Keyframe>>,
    pub pos_y: Option<Vec<Keyframe>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Clip {
    pub id: String,
    pub track_id: String,
    pub media_id: String,
    pub name: String,
    pub start_time: f64,
    pub duration: f64,
    pub trim_start: f64,
    pub trim_end: f64,
    pub volume: f64,
    pub muted: bool,
    pub opacity: f64,
    pub speed: f64,
    pub crop: CropRect,
    pub scale_x: f64,
    pub scale_y: f64,
    pub pos_x: f64,
    pub pos_y: f64,
    pub fade_in: f64,
    pub fade_out: f64,
    pub transition: Transition,
    pub keyframes: KeyframeMap,
    pub linked_clip_id: Option<String>,
    pub filters: ClipFilters,
    pub overlays: Vec<TextOverlay>,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    #[serde(rename = "type")]
    pub type_: TrackType,
    pub name: String,
    pub clips: Vec<Clip>,
    pub muted: bool,
    pub volume: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaItem {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub type_: String,
    pub url: String,
    pub duration: f64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub thumbnails: Vec<String>,
    pub waveform: Option<Vec<f64>>,
    pub proxy_path: Option<String>,
}

// ── Timeline state ────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimelineState {
    pub tracks: Vec<Track>,
    pub media_library: Vec<MediaItem>,
    pub playhead: f64,
    pub duration: f64,
    pub is_playing: bool,
    pub zoom: f64,
    pub selected_clip_id: Option<String>,
    pub selected_clip_ids: Vec<String>,
    pub selected_track_id: Option<String>,
    pub snap_to_grid: bool,
    pub grid_size: f64,
    pub in_point: Option<f64>,
    pub out_point: Option<f64>,
    pub preview_zoom: f64,
    pub can_undo: bool,
    pub can_redo: bool,
}

// ── IPC types ─────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ThumbnailResult {
    pub thumbnails: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WaveformResult {
    pub samples: Vec<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportRequest {
    pub width: u32,
    pub height: u32,
    pub bitrate: u32,
    pub format: String,
    pub fps: u32,
    pub output_path: String,
    pub frame_data: Vec<FrameData>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FrameData {
    pub rgba: Vec<u8>,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FfmpegInfo {
    pub available: bool,
    pub version: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FrameExtractResult {
    pub rgba: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioPlayRequest {
    pub clip_id: String,
    pub file_path: String,
    pub trim_start: f64,
    pub clip_start: f64,
    pub clip_duration: f64,
    pub speed: f64,
    pub volume: f32,
    pub muted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioState {
    pub is_playing: bool,
    pub current_time: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum AudioCommand {
    Play { clips: Vec<AudioPlayRequest>, start_time: f64 },
    Stop,
    Pause,
    SetVolume { clip_id: String, volume: f32 },
    Seek { time: f64 },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompositeFrameResult {
    pub rgba: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ClipUpdate {
    pub clip_id: String,
    pub volume: Option<f64>,
    pub muted: Option<bool>,
    pub opacity: Option<f64>,
    pub speed: Option<f64>,
    pub start_time: Option<f64>,
    pub duration: Option<f64>,
    pub trim_start: Option<f64>,
    pub trim_end: Option<f64>,
    pub scale_x: Option<f64>,
    pub scale_y: Option<f64>,
    pub pos_x: Option<f64>,
    pub pos_y: Option<f64>,
    pub fade_in: Option<f64>,
    pub fade_out: Option<f64>,
    pub crop: Option<CropRect>,
    pub transition: Option<Transition>,
    pub filters: Option<ClipFilters>,
    pub color: Option<String>,
    pub linked_clip_id: Option<Option<String>>,
    pub keyframes: Option<KeyframeMap>,
    pub overlays: Option<Vec<TextOverlay>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", content = "payload")]
pub enum EditorEvent {
    FullState(TimelineState),
    PlayheadMoved(f64),
    PlayingChanged(bool),
    ClipMoved { clip_id: String, start_time: f64, track_id: String },
    ClipUpdated(ClipUpdate),
    ClipAdded(Clip),
    ClipRemoved(String),
    TrackAdded(Track),
    TrackRemoved(String),
    MediaAdded(MediaItem),
    MediaRemoved(String),
    UndoRedoAvailable { can_undo: bool, can_redo: bool },
}
