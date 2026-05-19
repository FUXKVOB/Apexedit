export type TrackType = "video" | "audio"

export type TransitionType = "none" | "fade" | "dissolve" | "wipe-left" | "wipe-right"

export interface Transition {
  type: TransitionType
  duration: number  // seconds, e.g. 0.5
}

export interface Keyframe {
  time: number      // seconds relative to clip start
  value: number     // the property value at this time
}

export interface CropRect {
  x: number         // 0–1 relative to source width
  y: number         // 0–1 relative to source height
  width: number     // 0–1
  height: number    // 0–1
}

export interface TextOverlay {
  id: string
  text: string
  x: number
  y: number
  fontSize: number
  fontFamily: string
  color: string
  opacity: number
}

export interface ClipFilters {
  brightness: number   // 0–200 (100 = normal)
  contrast: number     // 0–200 (100 = normal)
  saturation: number   // 0–200 (100 = normal)
  blur: number         // 0–20
}

export interface Clip {
  id: string
  trackId: string
  mediaId: string
  name: string
  startTime: number    // seconds on timeline
  duration: number     // seconds
  trimStart: number    // seconds trimmed from media start
  trimEnd: number      // seconds trimmed from media end
  volume: number       // 0–1
  muted: boolean
  opacity: number      // 0–1
  speed: number        // 0.25–4 (1 = normal)
  // Transform
  crop: CropRect       // source crop (default: full frame)
  scaleX: number       // 0.1–3 (1 = fit canvas)
  scaleY: number
  posX: number         // pixel offset from canvas center
  posY: number
  // Fades
  fadeIn: number       // seconds
  fadeOut: number      // seconds
  // Transition from previous clip
  transition: Transition
  // Per-property keyframes
  keyframes: {
    volume?: Keyframe[]
    opacity?: Keyframe[]
    posX?: Keyframe[]
    posY?: Keyframe[]
  }
  // Link to a paired clip (audio/video link)
  linkedClipId?: string
  filters: ClipFilters
  overlays: TextOverlay[]
  color: string        // track color for UI
}

export interface Track {
  id: string
  type: TrackType
  name: string
  clips: Clip[]
  muted: boolean
  volume: number
}

export interface MediaItem {
  id: string
  name: string
  type: "video" | "audio"
  url: string          // object URL
  duration: number
  width?: number
  height?: number
  thumbnails: string[] // base64 thumbnail frames
  waveform?: number[]  // normalised amplitudes 0–1 for waveform display
  proxy_path?: string
}

export interface TimelineState {
  tracks: Track[]
  mediaLibrary: MediaItem[]
  playhead: number         // current time in seconds
  duration: number         // total timeline duration
  isPlaying: boolean
  zoom: number             // pixels per second
  selectedClipId: string | null
  selectedClipIds: string[]  // multi-select
  selectedTrackId: string | null
  snapToGrid: boolean
  gridSize: number         // seconds
  // In / Out markers for range export
  inPoint: number | null
  outPoint: number | null
  // Preview zoom
  previewZoom: number      // 0.5–2 (1 = fit)
}

export interface EditorStore extends TimelineState {
  // Media
  addMedia: (item: MediaItem) => void
  removeMedia: (id: string) => void

  // Tracks
  addTrack: (type: TrackType) => void
  removeTrack: (id: string) => void

  // Clips
  addClip: (clip: Clip) => void
  removeClip: (clipId: string) => void
  updateClip: (clipId: string, updates: Partial<Clip>) => void
  moveClip: (clipId: string, newStartTime: number, newTrackId: string) => void
  splitClip: (clipId: string, atTime: number) => void
  trimClip: (clipId: string, trimStart: number, trimEnd: number) => void

  // Playback
  setPlayhead: (time: number) => void
  setPlaying: (playing: boolean) => void
  setZoom: (zoom: number) => void
  setPreviewZoom: (zoom: number) => void

  // Selection
  selectClip: (clipId: string | null) => void
  selectClips: (clipIds: string[]) => void
  selectTrack: (trackId: string | null) => void

  // Markers
  setInPoint: (time: number | null) => void
  setOutPoint: (time: number | null) => void

  // Undo / Redo
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
}
