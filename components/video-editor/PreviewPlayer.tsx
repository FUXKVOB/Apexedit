"use client"

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import { useEditorStore } from "@/lib/editor-store"
import { formatTime, buildFilterString, interpolateKeyframes } from "@/lib/video-editor/utils"
import type { Clip, MediaItem } from "@/lib/video-editor/types"

const CANVAS_W = 1280
const CANVAS_H = 720

interface ActiveClip {
  clip: Clip
  media: MediaItem
  videoEl?: HTMLVideoElement
}

export default function PreviewPlayer() {
  const {
    tracks,
    mediaLibrary,
    playhead,
    duration,
    isPlaying,
    previewZoom,
    setPlayhead,
    setPlaying,
    setPreviewZoom,
  } = useEditorStore()

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const animFrameRef = useRef<number>(0)
  const playheadRef = useRef<number>(playhead)
  const isPlayingRef = useRef<boolean>(isPlaying)
  const durationRef = useRef<number>(duration)
  const lastTsRef = useRef<number>(0)
  const lastSyncRef = useRef<number>(0)
  const lastPlayheadRef = useRef<number>(0)
  const videoEls = useRef<Map<string, HTMLVideoElement>>(new Map())
  const [displayTime, setDisplayTime] = useState(0)
  const [fullscreen, setFullscreen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    isPlayingRef.current = isPlaying
    durationRef.current = duration
  }, [isPlaying, duration])

  useEffect(() => {
    if (!isPlaying) {
      playheadRef.current = playhead
      setDisplayTime(playhead)
    }
  }, [playhead, isPlaying])

  // Build hidden video elements for each media item
  useEffect(() => {
    const existing = new Set(videoEls.current.keys())
    mediaLibrary.forEach((m) => {
      if (m.type === "video" && !videoEls.current.has(m.id)) {
        const v = document.createElement("video")
        v.src = m.proxy_path ?? m.url
        v.preload = "auto"
        v.crossOrigin = "anonymous"
        v.muted = true
        v.playsInline = true
        videoEls.current.set(m.id, v)
      }
      existing.delete(m.id)
    })
    existing.forEach((id) => {
      const v = videoEls.current.get(id)
      if (v) { v.src = ""; videoEls.current.delete(id) }
    })
  }, [mediaLibrary])

  const getActiveClips = useCallback(
    (time: number): ActiveClip[] => {
      const result: ActiveClip[] = []
      for (const track of tracks) {
        for (const clip of track.clips) {
          const end = clip.startTime + clip.duration
          // Include clip slightly before start so transitions can render
          if (time >= clip.startTime - (clip.transition?.duration ?? 0) && time < end) {
            const media = mediaLibrary.find((m) => m.id === clip.mediaId)
            if (!media) continue
            result.push({ clip, media, videoEl: videoEls.current.get(media.id) })
          }
        }
      }
      return result
    },
    [tracks, mediaLibrary],
  )

  // Draw a single video clip to canvas with crop, scale, fade, keyframes, transitions
  const drawClip = useCallback(
    (ctx: CanvasRenderingContext2D, item: ActiveClip, time: number, allActive: ActiveClip[]) => {
      const { clip, videoEl } = item
      if (!videoEl) return

      const clipLocalTime = time - clip.startTime  // seconds into this clip

      // --- Keyframe-interpolated values ---
      const kfVolume = clip.keyframes?.volume
        ? interpolateKeyframes(clip.keyframes.volume, clipLocalTime, clip.volume)
        : clip.volume
      const kfOpacity = clip.keyframes?.opacity
        ? interpolateKeyframes(clip.keyframes.opacity, clipLocalTime, clip.opacity)
        : clip.opacity
      const kfPosX = clip.keyframes?.posX
        ? interpolateKeyframes(clip.keyframes.posX, clipLocalTime, clip.posX ?? 0)
        : (clip.posX ?? 0)
      const kfPosY = clip.keyframes?.posY
        ? interpolateKeyframes(clip.keyframes.posY, clipLocalTime, clip.posY ?? 0)
        : (clip.posY ?? 0)

      // Apply volume to audio (video element is muted for canvas; real audio uses separate element)
      videoEl.volume = clip.muted ? 0 : kfVolume

      // --- Fade In / Out ---
      let fadeAlpha = 1
      if (clip.fadeIn > 0 && clipLocalTime < clip.fadeIn) {
        fadeAlpha = Math.min(clipLocalTime / clip.fadeIn, 1)
      }
      if (clip.fadeOut > 0 && clipLocalTime > clip.duration - clip.fadeOut) {
        fadeAlpha = Math.min((clip.duration - clipLocalTime) / clip.fadeOut, 1)
      }

      // --- Transition alpha (incoming clip fades over outgoing) ---
      let transAlpha = 1
      const td = clip.transition?.duration ?? 0
      if (td > 0 && clip.transition?.type !== "none" && clipLocalTime < td) {
        const progress = clipLocalTime / td  // 0 → 1

        // Find the previous clip on same track to blend with
        const track = tracks.find((t) => t.id === clip.trackId)
        const prevClip = track?.clips
          .filter((c) => c.id !== clip.id && c.startTime < clip.startTime)
          .sort((a, b) => (b.startTime + b.duration) - (a.startTime + a.duration))[0]

        if (prevClip) {
          const prevMedia = mediaLibrary.find((m) => m.id === prevClip.mediaId)
          const prevEl = videoEls.current.get(prevMedia?.id ?? "")

          if (prevEl) {
            // Draw the previous clip first at full alpha
            ctx.save()
            ctx.globalAlpha = kfOpacity * fadeAlpha
            ctx.filter = buildFilterString(prevClip.filters)
            ctx.drawImage(prevEl, 0, 0, CANVAS_W, CANVAS_H)
            ctx.restore()
          }
        }

        if (clip.transition.type === "fade" || clip.transition.type === "dissolve") {
          transAlpha = progress
        } else if (clip.transition.type === "wipe-left") {
          // Clip over wipe from left — handled via clipping rect below
          ctx.save()
          ctx.beginPath()
          ctx.rect(0, 0, CANVAS_W * progress, CANVAS_H)
          ctx.clip()
        } else if (clip.transition.type === "wipe-right") {
          ctx.save()
          ctx.beginPath()
          ctx.rect(CANVAS_W * (1 - progress), 0, CANVAS_W, CANVAS_H)
          ctx.clip()
        }
      }

      const finalAlpha = kfOpacity * fadeAlpha * transAlpha

      // --- Crop + Scale + Position ---
      const crop = clip.crop ?? { x: 0, y: 0, width: 1, height: 1 }
      const scaleX = clip.scaleX ?? 1
      const scaleY = clip.scaleY ?? 1

      const srcX = crop.x * videoEl.videoWidth
      const srcY = crop.y * videoEl.videoHeight
      const srcW = crop.width * videoEl.videoWidth
      const srcH = crop.height * videoEl.videoHeight

      const destW = CANVAS_W * scaleX
      const destH = CANVAS_H * scaleY
      const destX = (CANVAS_W - destW) / 2 + kfPosX
      const destY = (CANVAS_H - destH) / 2 + kfPosY

      ctx.save()
      ctx.globalAlpha = finalAlpha
      ctx.filter = buildFilterString(clip.filters)
      if (srcW > 0 && srcH > 0) {
        ctx.drawImage(videoEl, srcX, srcY, srcW, srcH, destX, destY, destW, destH)
      } else {
        ctx.drawImage(videoEl, 0, 0, CANVAS_W, CANVAS_H)
      }
      ctx.restore()

      // Restore clip path if wipe transition was applied
      if (td > 0 && clipLocalTime < td &&
          (clip.transition?.type === "wipe-left" || clip.transition?.type === "wipe-right")) {
        ctx.restore()
      }

      // --- Text overlays ---
      for (const ov of clip.overlays) {
        ctx.save()
        ctx.globalAlpha = ov.opacity * finalAlpha
        ctx.font = `${ov.fontSize}px ${ov.fontFamily}`
        ctx.fillStyle = ov.color
        ctx.shadowColor = "rgba(0,0,0,0.8)"
        ctx.shadowBlur = 4
        ctx.fillText(ov.text, ov.x, ov.y)
        ctx.restore()
      }
    },
    [tracks, mediaLibrary],
  )

  const drawFrame = useCallback(
    (time: number) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext("2d")!
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H)
      ctx.fillStyle = "#000"
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)

      const active = getActiveClips(time)
      for (const item of active) {
        if (item.media.type === "video") {
          drawClip(ctx, item, time, active)
        }
      }
    },
    [getActiveClips, drawClip],
  )

  const syncVideos = useCallback(
    (time: number, playing: boolean) => {
      const active = getActiveClips(time)
      videoEls.current.forEach((v) => { if (!v.paused) v.pause() })

      for (const { clip, media, videoEl } of active) {
        if (!videoEl || media.type !== "video") continue
        const speed = clip.speed ?? 1
        const mediaTime = (time - clip.startTime) * speed + clip.trimStart
        if (Math.abs(videoEl.currentTime - mediaTime) > 0.2) {
          videoEl.currentTime = mediaTime
        }
        videoEl.playbackRate = speed
        videoEl.volume = clip.muted ? 0 : clip.volume
        if (playing && videoEl.paused) {
          videoEl.play().catch(() => {})
        }
      }
    },
    [getActiveClips],
  )

  // Main rAF loop
  useEffect(() => {
    if (!isPlaying) {
      cancelAnimationFrame(animFrameRef.current)
      drawFrame(playheadRef.current)
      syncVideos(playheadRef.current, false)
      return
    }

    lastTsRef.current = 0

    const loop = (ts: number) => {
      if (lastTsRef.current === 0) lastTsRef.current = ts
      const delta = (ts - lastTsRef.current) / 1000
      lastTsRef.current = ts

      const next = playheadRef.current + delta
      if (next >= durationRef.current) {
        playheadRef.current = 0
        setPlayhead(0)
        setPlaying(false)
        syncVideos(0, false)
        drawFrame(0)
        setDisplayTime(0)
        return
      }

      playheadRef.current = next
      drawFrame(next)

      if (ts - lastSyncRef.current > 500) {
        syncVideos(next, true)
        lastSyncRef.current = ts
      }

      if (ts - lastPlayheadRef.current > 66) {
        setPlayhead(next)
        setDisplayTime(next)
        lastPlayheadRef.current = ts
      }

      animFrameRef.current = requestAnimationFrame(loop)
    }

    syncVideos(playheadRef.current, true)
    animFrameRef.current = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(animFrameRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying])

  const handleScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isPlaying) setPlaying(false)
    const rect = e.currentTarget.getBoundingClientRect()
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const t = pct * duration
    playheadRef.current = t
    setPlayhead(t)
    setDisplayTime(t)
    syncVideos(t, false)
    drawFrame(t)
  }

  const toggleFullscreen = () => {
    if (!fullscreen) {
      containerRef.current?.requestFullscreen?.()
    } else {
      document.exitFullscreen?.()
    }
    setFullscreen(!fullscreen)
  }

  const progress = duration > 0 ? (displayTime / duration) * 100 : 0

  return (
    <div
      ref={containerRef}
      className="flex flex-col h-full select-none"
      style={{ background: "var(--editor-bg)" }}
    >
      {/* Canvas */}
      <div className="flex-1 flex items-center justify-center overflow-hidden" style={{ background: "#000" }}>
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          style={{
            aspectRatio: "16/9",
            maxWidth: "100%",
            maxHeight: "100%",
            transform: `scale(${previewZoom})`,
            transformOrigin: "center center",
            display: "block",
          }}
        />
      </div>

      {/* Controls bar */}
      <div
        className="flex flex-col"
        style={{
          background: "var(--panel-bg)",
          borderTop: "1px solid var(--border)",
          padding: "6px 12px 8px",
          gap: 6,
          flexShrink: 0,
        }}
      >
        {/* Scrub bar */}
        <div
          className="relative cursor-pointer group"
          style={{ height: 3, background: "var(--surface-active)", borderRadius: 2 }}
          onClick={handleScrub}
        >
          <div
            style={{
              height: "100%",
              width: `${progress}%`,
              background: "var(--accent)",
              borderRadius: 2,
              transition: "width 0.05s linear",
            }}
          />
          {/* Thumb */}
          <div
            className="absolute top-1/2 opacity-0 group-hover:opacity-100 transition-opacity"
            style={{
              width: 11,
              height: 11,
              borderRadius: "50%",
              background: "#fff",
              border: "2px solid var(--accent)",
              transform: "translate(-50%, -50%)",
              left: `${progress}%`,
              pointerEvents: "none",
            }}
          />
        </div>

        {/* Buttons */}
        <div className="flex items-center gap-1.5">
          {/* Rewind */}
          <button
            onClick={() => {
              playheadRef.current = 0
              setPlayhead(0)
              setPlaying(false)
              setDisplayTime(0)
            }}
            className="icon-btn"
            title="Rewind"
          >
            <SkipBack size={13} />
          </button>

          {/* Play/Pause */}
          <button
            onClick={() => setPlaying(!isPlaying)}
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 28,
              height: 28,
              borderRadius: "var(--radius-sm)",
              background: "var(--accent)",
              color: "#fff",
              flexShrink: 0,
            }}
          >
            {isPlaying ? <Pause size={13} strokeWidth={2.5} /> : <Play size={13} strokeWidth={2.5} />}
          </button>

          {/* Timecode */}
          <span
            className="font-mono"
            style={{ fontSize: 11, color: "var(--fg-secondary)", marginLeft: 4, letterSpacing: "0.02em" }}
          >
            {formatTime(displayTime)}
            <span style={{ color: "var(--muted)", margin: "0 3px" }}>/</span>
            {formatTime(duration)}
          </span>

          <div className="flex-1" />

          {/* Zoom controls */}
          <button
            onClick={() => setPreviewZoom(Math.max(0.25, previewZoom - 0.25))}
            className="icon-btn"
            title="Zoom out"
          >
            <ZoomOut size={13} />
          </button>
          <span
            className="font-mono"
            style={{ fontSize: 10, color: "var(--muted)", width: 30, textAlign: "center" }}
          >
            {Math.round(previewZoom * 100)}%
          </span>
          <button
            onClick={() => setPreviewZoom(Math.min(4, previewZoom + 0.25))}
            className="icon-btn"
            title="Zoom in"
          >
            <ZoomIn size={13} />
          </button>

          {/* Divider */}
          <div style={{ width: 1, height: 16, background: "var(--border)", margin: "0 2px" }} />

          {/* Fullscreen */}
          <button onClick={toggleFullscreen} className="icon-btn" title="Toggle fullscreen">
            {fullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>
    </div>
  )
}

// Export canvas ref for ExportPanel
export { }
