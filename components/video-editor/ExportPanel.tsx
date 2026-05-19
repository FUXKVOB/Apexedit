"use client"

import { useRef, useState, useCallback } from "react"
import { Download, X, Film } from "lucide-react"
import { useEditorStore } from "@/lib/editor-store"
import { formatTime } from "@/lib/video-editor/utils"
import { exportVideo, getFfmpegInfo, isTauri } from "@/lib/tauri"

interface ExportPanelProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  onClose: () => void
}

type ResolutionKey = "4K" | "1080p" | "720p" | "480p"
type FormatKey = "webm-vp9" | "webm-vp8" | "mp4" | "hevc" | "av1"

const RESOLUTIONS: Record<ResolutionKey, { w: number; h: number; label: string }> = {
  "4K":    { w: 3840, h: 2160, label: "4K (2160p)" },
  "1080p": { w: 1920, h: 1080, label: "Full HD (1080p)" },
  "720p":  { w: 1280, h:  720, label: "HD (720p)" },
  "480p":  { w:  854, h:  480, label: "SD (480p)" },
}

const FORMATS: Record<FormatKey, { mime: string; label: string; ext: string; needsFfmpeg: boolean }> = {
  "webm-vp9": { mime: "video/webm;codecs=vp9", label: "WebM / VP9", ext: "webm", needsFfmpeg: false },
  "webm-vp8": { mime: "video/webm;codecs=vp8", label: "WebM / VP8", ext: "webm", needsFfmpeg: false },
  "mp4":      { mime: "video/mp4;codecs=h264",  label: "MP4 / H.264", ext: "mp4", needsFfmpeg: true },
  "hevc":     { mime: "video/mp4;codecs=h265",  label: "MP4 / H.265 HEVC", ext: "mp4", needsFfmpeg: true },
  "av1":      { mime: "video/mp4;codecs=av1",   label: "MP4 / AV1", ext: "mp4", needsFfmpeg: true },
}

const BITRATES: { label: string; value: number }[] = [
  { label: "Low (4 Mbps)",    value: 4_000_000 },
  { label: "Medium (8 Mbps)", value: 8_000_000 },
  { label: "High (16 Mbps)", value: 16_000_000 },
  { label: "Max (40 Mbps)",  value: 40_000_000 },
]

const FPS_CHOICES = [24, 30, 60, 120]

export default function ExportPanel({ canvasRef, onClose }: ExportPanelProps) {
  const { duration, inPoint, outPoint, setPlayhead, setPlaying } = useEditorStore()

  const [resolution, setResolution] = useState<ResolutionKey>("1080p")
  const [format, setFormat] = useState<FormatKey>("webm-vp9")
  const [fps, setFps] = useState(30)
  const [bitrate, setBitrate] = useState(8_000_000)
  const [useRange, setUseRange] = useState(inPoint != null && outPoint != null)
  const [mode, setMode] = useState<"quick" | "ffmpeg">("quick")

  const [status, setStatus] = useState<"idle" | "rendering" | "done">("idle")
  const [progress, setProgress] = useState(0)
  const [progressLabel, setProgressLabel] = useState("")
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const cancelRef = useRef(false)

  const rangeStart = inPoint ?? 0
  const rangeEnd = outPoint ?? duration
  const exportDuration = useRange ? Math.max(0.1, rangeEnd - rangeStart) : duration

  const hasRange = inPoint != null && outPoint != null
  const fmt = FORMATS[format]

  // ── Quick export via MediaCapture ──
  const startQuickExport = useCallback(async () => {
    const canvas = canvasRef.current
    if (!canvas) return

    setStatus("rendering")
    setProgress(0)
    setBlobUrl(null)
    cancelRef.current = false

    const start = useRange ? rangeStart : 0
    setPlayhead(start)

    const mimeType = MediaRecorder.isTypeSupported(fmt.mime) ? fmt.mime : "video/webm"

    const stream = canvas.captureStream(fps)
    const chunks: Blob[] = []

    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrate })
    recorderRef.current = recorder

    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data) }
    recorder.onstop = () => {
      if (cancelRef.current) return
      const blob = new Blob(chunks, { type: "video/webm" })
      setBlobUrl(URL.createObjectURL(blob))
      setStatus("done")
      setPlaying(false)
    }

    recorder.start(100)
    setPlaying(true)

    const startTs = Date.now()
    const totalMs = exportDuration * 1000
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTs
      const pct = Math.min((elapsed / totalMs) * 100, 100)
      setProgress(pct)
      setProgressLabel(`${Math.round(pct)}%`)
      if (elapsed >= totalMs || cancelRef.current) {
        clearInterval(interval)
        recorder.stop()
        setPlaying(false)
      }
    }, 200)
  }, [canvasRef, format, fmt, fps, bitrate, useRange, rangeStart, exportDuration, setPlayhead, setPlaying])

  // ── FFmpeg export via Rust export_video ──
  const startFfmpegExport = useCallback(async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    if (!isTauri) {
      alert("FFmpeg export requires Tauri runtime")
      return
    }

    setStatus("rendering")
    setProgress(0)
    setBlobUrl(null)
    cancelRef.current = false

    const start = useRange ? rangeStart : 0
    const res = RESOLUTIONS[resolution]
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const totalFrames = Math.ceil(exportDuration * fps)
    const frameDuration = 1 / fps
    const frameData: { rgba: number[]; durationMs: number }[] = []

    for (let i = 0; i < totalFrames; i++) {
      if (cancelRef.current) break
      const time = start + i * frameDuration
      setPlayhead(time)
      setProgressLabel(`Frame ${i + 1} / ${totalFrames}`)
      setProgress(((i + 1) / totalFrames) * 100)
      await new Promise((r) => setTimeout(r, 10))
      const raw = ctx.getImageData(0, 0, res.w, res.h)
      frameData.push({ rgba: Array.from(raw.data), durationMs: frameDuration * 1000 })
    }

    if (cancelRef.current) return

    setProgressLabel("Encoding via FFmpeg...")
    setProgress(99)

    try {
      const outputPath = await exportVideo({
        width: res.w, height: res.h, bitrate,
        format: format as string, fps,
        outputPath: `export_${Date.now()}`,
        frameData,
      })
      setProgressLabel("Done!")
      setProgress(100)
      setBlobUrl(`file://${outputPath}`)
      setStatus("done")
    } catch (err) {
      console.error("Export failed:", err)
      setProgressLabel(`Error: ${err}`)
      setStatus("idle")
    }

    setPlaying(false)
  }, [canvasRef, resolution, format, fps, bitrate, useRange, rangeStart, exportDuration, setPlayhead, setPlaying])

  const startExport = useCallback(() => {
    if (mode === "quick") startQuickExport()
    else startFfmpegExport()
  }, [mode, startQuickExport, startFfmpegExport])

  const cancelExport = () => {
    cancelRef.current = true
    recorderRef.current?.stop()
    setPlaying(false)
    setStatus("idle")
    setProgress(0)
  }

  const ext = fmt.ext
  const filename = `export-${resolution}${useRange ? "-range" : ""}.${ext}`

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="bg-[var(--panel-bg)] border border-[var(--border)] rounded-xl shadow-2xl w-96 p-5 flex flex-col gap-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Film size={16} className="text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--fg)]">Export Video</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--muted)]"
          >
            <X size={14} />
          </button>
        </div>

        {status === "idle" && (
          <>
            {isTauri && (
              <div className="flex gap-1.5">
                <button
                  onClick={() => setMode("quick")}
                  className={`flex-1 text-xs py-1.5 px-2 rounded transition-colors ${
                    mode === "quick"
                      ? "bg-[var(--accent)] text-white"
                      : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  Quick (Browser)
                </button>
                <button
                  onClick={() => setMode("ffmpeg")}
                  className={`flex-1 text-xs py-1.5 px-2 rounded transition-colors ${
                    mode === "ffmpeg"
                      ? "bg-[var(--accent)] text-white"
                      : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  FFmpeg (HQ)
                </button>
              </div>
            )}

            {/* Resolution */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Resolution</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(RESOLUTIONS) as ResolutionKey[]).map((key) => (
                  <button
                    key={key}
                    onClick={() => setResolution(key)}
                    className={`text-xs py-1.5 px-2 rounded text-left transition-colors ${
                      resolution === key
                        ? "bg-[var(--accent)] text-white"
                        : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {RESOLUTIONS[key].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Format */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Format</label>
              <div className="flex gap-1.5 flex-wrap">
                {(Object.keys(FORMATS) as FormatKey[]).map((key) => {
                  const f = FORMATS[key]
                  const disabled = mode === "quick" && f.needsFfmpeg
                  return (
                    <button
                      key={key}
                      onClick={() => setFormat(key)}
                      disabled={disabled}
                      className={`flex-1 text-xs py-1.5 px-2 rounded transition-colors ${
                        format === key
                          ? "bg-[var(--accent)] text-white"
                          : disabled
                            ? "bg-[var(--surface)] text-[var(--muted)] opacity-40 cursor-not-allowed"
                            : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                      }`}
                    >
                      {f.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Bitrate */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Bitrate</label>
              <div className="grid grid-cols-2 gap-1.5">
                {BITRATES.map((b) => (
                  <button
                    key={b.value}
                    onClick={() => setBitrate(b.value)}
                    className={`text-xs py-1.5 px-2 rounded text-left transition-colors ${
                      bitrate === b.value
                        ? "bg-[var(--accent)] text-white"
                        : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>

            {/* FPS */}
            {mode === "ffmpeg" && (
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Frame Rate</label>
                <div className="flex gap-1.5">
                  {FPS_CHOICES.map((f) => (
                    <button
                      key={f}
                      onClick={() => setFps(f)}
                      className={`flex-1 text-xs py-1.5 px-2 rounded transition-colors ${
                        fps === f
                          ? "bg-[var(--accent)] text-white"
                          : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                      }`}
                    >
                      {f} fps
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Range */}
            {hasRange && (
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Export Range</label>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => setUseRange(false)}
                    className={`flex-1 text-xs py-1.5 px-2 rounded transition-colors ${
                      !useRange ? "bg-[var(--accent)] text-white" : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    Full ({formatTime(duration)})
                  </button>
                  <button
                    onClick={() => setUseRange(true)}
                    className={`flex-1 text-xs py-1.5 px-2 rounded transition-colors ${
                      useRange ? "bg-[var(--accent)] text-white" : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    In→Out ({formatTime(exportDuration)})
                  </button>
                </div>
              </div>
            )}

            {/* Summary */}
            <div className="text-[10px] text-[var(--muted)] bg-[var(--surface)] rounded-lg p-2.5 leading-relaxed">
              {mode === "quick"
                ? `Captures canvas at ${RESOLUTIONS[resolution].w}×${RESOLUTIONS[resolution].h}, ${fps}fps, ${(bitrate / 1_000_000).toFixed(0)} Mbps in real-time.`
                : `Renders ${Math.ceil(exportDuration * fps)} frames at ${RESOLUTIONS[resolution].w}×${RESOLUTIONS[resolution].h}, ${fps}fps, then encodes via FFmpeg.`
              }
            </div>

            <button
              onClick={startExport}
              className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[var(--accent)] text-white text-sm font-medium hover:opacity-80 transition-opacity"
            >
              <Download size={14} /> Start Export
            </button>
          </>
        )}

        {status === "rendering" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs text-[var(--muted)]">
              <span>{progressLabel}</span>
              <span className="font-mono">{Math.round(progress)}%</span>
            </div>
            <div className="h-1.5 bg-[var(--surface)] rounded-full overflow-hidden">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-200 rounded-full"
                style={{ width: `${Math.min(progress, 100)}%` }}
              />
            </div>
            <button onClick={cancelExport} className="text-xs text-red-400 hover:text-red-300 text-center">
              Cancel
            </button>
          </div>
        )}

        {status === "done" && blobUrl && (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-emerald-400 text-center font-medium">Export complete!</p>
            {mode === "quick" ? (
              <a
                href={blobUrl}
                download={filename}
                className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:opacity-80 transition-opacity"
              >
                <Download size={14} /> Download {filename}
              </a>
            ) : (
              <p className="text-xs text-[var(--muted)] text-center break-all">
                Saved to <span className="text-[var(--fg)]">{blobUrl.replace("file://", "")}</span>
              </p>
            )}
            <button
              onClick={() => setStatus("idle")}
              className="text-xs text-[var(--muted)] hover:text-[var(--fg)] text-center"
            >
              Export again with different settings
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
