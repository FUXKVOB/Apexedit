export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window

let invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>

if (isTauri) {
  invoke = async (cmd, args) => {
    const { invoke: tauriInvoke } = await import("@tauri-apps/api/core")
    return tauriInvoke(cmd, args)
  }
} else {
  invoke = async () => {
    throw new Error("Tauri not available")
  }
}

export { invoke }

// ── Media extraction ─────────────────────────────────────────────────────

export async function extractThumbnails(
  path: string,
  count = 5,
): Promise<string[]> {
  if (!isTauri) throw new Error("Requires Tauri")
  const result = await invoke<{ thumbnails: string[] }>("extract_thumbnails", {
    path,
    count,
  })
  return result.thumbnails
}

export async function extractWaveform(
  path: string,
  samples = 300,
): Promise<number[]> {
  if (!isTauri) throw new Error("Requires Tauri")
  const result = await invoke<{ samples: number[] }>("extract_waveform", {
    path,
    samples,
  })
  return result.samples
}

export interface FrameExtractResult {
  rgba: number[]
  width: number
  height: number
}

export async function extractFrame(
  path: string,
  timeSecs: number,
  width: number,
  height: number,
): Promise<FrameExtractResult> {
  if (!isTauri) throw new Error("Requires Tauri")
  return invoke<FrameExtractResult>("extract_frame", {
    path,
    timeSecs,
    width,
    height,
  })
}

// ── Export ───────────────────────────────────────────────────────────────

export interface ExportRequest {
  width: number
  height: number
  bitrate: number
  format: string
  fps: number
  outputPath: string
  frameData: { rgba: number[]; durationMs: number }[]
}

export async function exportVideo(request: ExportRequest): Promise<string> {
  if (!isTauri) throw new Error("Requires Tauri")
  return invoke<string>("export_video", { request })
}

export interface FfmpegInfo {
  available: boolean
  version: string
  path: string
}

export async function getFfmpegInfo(): Promise<FfmpegInfo> {
  if (!isTauri) return { available: false, version: "", path: "" }
  return invoke<FfmpegInfo>("get_ffmpeg_info")
}

export interface MediaProbeResult {
  duration: number
  width: number
  height: number
  has_video: boolean
  has_audio: boolean
  thumbnails: string[] // base64 JPEG
}

export async function importMedia(
  path: string,
  thumbCount?: number,
): Promise<MediaProbeResult> {
  if (!isTauri) throw new Error("Requires Tauri")
  return invoke<MediaProbeResult>("import_media", { path, thumbCount })
}

export async function readFileAsUrl(path: string): Promise<string> {
  if (!isTauri) throw new Error("Requires Tauri")
  return invoke<string>("read_file_as_url", { path })
}

// ── Audio playback ───────────────────────────────────────────────────────

export interface AudioPlayRequest {
  clipId: string
  filePath: string
  trimStart: number
  clipStart: number
  clipDuration: number
  speed: number
  volume: number
  muted: boolean
}

export interface AudioState {
  isPlaying: boolean
  currentTime: number
}

export async function audioPlay(
  clips: AudioPlayRequest[],
  startTime: number,
): Promise<void> {
  if (!isTauri) throw new Error("Requires Tauri")
  return invoke("audio_play", { clips, startTime })
}

export async function audioStop(): Promise<void> {
  if (!isTauri) throw new Error("Requires Tauri")
  return invoke("audio_stop")
}

export async function audioPause(): Promise<void> {
  if (!isTauri) throw new Error("Requires Tauri")
  return invoke("audio_pause")
}

export async function audioSeek(time: number): Promise<void> {
  if (!isTauri) throw new Error("Requires Tauri")
  return invoke("audio_seek", { time })
}

export async function audioSetVolume(
  clipId: string,
  volume: number,
): Promise<void> {
  if (!isTauri) throw new Error("Requires Tauri")
  return invoke("audio_set_volume", { clipId, volume })
}

export async function audioGetState(): Promise<AudioState> {
  if (!isTauri) return { isPlaying: false, currentTime: 0 }
  return invoke<AudioState>("audio_get_state")
}
