"use client"

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"
import {
  Film,
  Music,
  Plus,
  Scissors,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
  Brackets,
} from "lucide-react"
import { useEditorStore } from "@/lib/editor-store"
import { extractWaveform as extractWaveformRust } from "@/lib/tauri"
import { snapToGrid, formatTime, clamp } from "@/lib/video-editor/utils"
import type { Clip, MediaItem, Track } from "@/lib/video-editor/types"

const TRACK_HEIGHT = 56
const HEADER_WIDTH = 130
const RULER_HEIGHT = 28

/** Build tick marks for the ruler */
function getRulerTicks(duration: number, zoom: number): { time: number; label: string }[] {
  const targetTickPx = 80
  const rawStep = targetTickPx / zoom
  const niceSteps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120]
  const step = niceSteps.find((s) => s >= rawStep) ?? 120
  const ticks: { time: number; label: string }[] = []
  for (let t = 0; t <= duration + step; t += step) {
    ticks.push({ time: t, label: formatTime(t) })
  }
  return ticks
}

/** Decode audio buffer and extract waveform data */
async function extractWaveform(url: string, samples = 300): Promise<number[]> {
  try {
    const res = await fetch(url)
    const buf = await res.arrayBuffer()
    const ctx = new AudioContext()
    const decoded = await ctx.decodeAudioData(buf)
    await ctx.close()
    const raw = decoded.getChannelData(0)
    const blockSize = Math.floor(raw.length / samples)
    const result: number[] = []
    for (let i = 0; i < samples; i++) {
      let max = 0
      for (let j = 0; j < blockSize; j++) {
        max = Math.max(max, Math.abs(raw[i * blockSize + j]))
      }
      result.push(max)
    }
    return result
  } catch {
    return []
  }
}

export default function Timeline() {
  const store = useEditorStore()
  const {
    tracks,
    mediaLibrary,
    playhead,
    duration,
    zoom,
    selectedClipId,
    selectedClipIds,
    snapToGrid: doSnap,
    gridSize,
    inPoint,
    outPoint,
    setPlayhead,
    setZoom,
    addTrack,
    removeClip,
    updateClip,
    moveClip,
    splitClip,
    selectClip,
    selectClips,
    setInPoint,
    setOutPoint,
    undo,
    redo,
    canUndo,
    canRedo,
    addMediaToTimeline,
  } = store

  const scrollRef = useRef<HTMLDivElement>(null)
  const storeRef = useRef(store)
  storeRef.current = store
  const [waveforms, setWaveforms] = useState<Map<string, number[]>>(new Map())
  const [viewport, setViewport] = useState({ start: 0, end: 2000 })

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const updateViewport = () => {
      setViewport({
        start: el.scrollLeft,
        end: el.scrollLeft + el.clientWidth,
      })
    }
    updateViewport()
    el.addEventListener("scroll", updateViewport, { passive: true })
    return () => el.removeEventListener("scroll", updateViewport)
  }, [])

  const [dragging, setDragging] = useState<{
    clipId: string
    startX: number
    startTime: number
    origTrackId: string
    targetTrackId: string
  } | null>(null)

  const [trimming, setTrimming] = useState<{
    clipId: string
    side: "left" | "right"
    startX: number
    origTrimStart: number
    origTrimEnd: number
    origStartTime: number
    origDuration: number
  } | null>(null)

  const totalWidth = Math.max(duration * zoom + 200, 800)

  // Extract waveforms for audio media items
  useEffect(() => {
    for (const media of mediaLibrary) {
      if (media.type === "audio" && !waveforms.has(media.id)) {
        // Use Rust extractor for better performance
        extractWaveformRust(media.url, 200)
          .then((data) => {
            setWaveforms((prev) => new Map(prev).set(media.id, data))
          })
          .catch(() => {
            // Fallback to JS if Rust fails (e.g. outside Tauri)
            extractWaveform(media.url, 200).then((data) => {
              setWaveforms((prev) => new Map(prev).set(media.id, data))
            })
          })
      }
    }
  }, [mediaLibrary, waveforms])

  const onWheel = useCallback(
    (e: React.WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const delta = e.deltaY > 0 ? -10 : 10
        setZoom(zoom + delta)
      }
    },
    [zoom, setZoom],
  )

  const onRulerClick = (e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const x = e.clientX - rect.left + (scrollRef.current?.scrollLeft ?? 0)
    const time = x / zoom
    setPlayhead(Math.max(0, time))
  }

  const onRulerContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const x = e.clientX - rect.left + (scrollRef.current?.scrollLeft ?? 0)
    const time = Math.max(0, x / zoom)
    // Right-click sets out, middle-click would set in — use I/O keyboard shortcuts instead
    setOutPoint(time)
  }

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      if (tag === "INPUT" || tag === "TEXTAREA") return
      const s = storeRef.current
      switch (e.key) {
        case " ": {
          e.preventDefault()
          s.setPlaying(!s.isPlaying)
          break
        }
        case "j": s.setPlayhead(Math.max(0, s.playhead - 5)); break
        case "l": s.setPlayhead(Math.min(s.duration, s.playhead + 5)); break
        case "k": s.setPlaying(false); break
        case "c": {
          if (s.selectedClipId) s.splitClip(s.selectedClipId, s.playhead)
          break
        }
        case "i": s.setInPoint(s.playhead); break
        case "o": s.setOutPoint(s.playhead); break
        case "Delete":
        case "Backspace": {
          s.selectedClipIds.forEach((id: string) => s.removeClip(id))
          break
        }
        case "z":
          if (e.metaKey || e.ctrlKey) {
            e.shiftKey ? s.redo() : s.undo()
          }
          break
        case "Escape": {
          s.setInPoint(null)
          s.setOutPoint(null)
          break
        }
      }
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playhead, duration])

  const onMouseMove = useCallback(
    (e: MouseEvent) => {
      if (dragging) {
        const dx = e.clientX - dragging.startX
        const dt = dx / zoom
        let newStart = dragging.startTime + dt

        // ── Snapping ──────────────────────────────────────────────────────────
        if (doSnap) {
          const snapThreshold = 10 / zoom // 10 pixels in time
          const snapPoints: number[] = [playhead, 0]

          // Add other clips boundaries as snap points
          tracks.forEach((track) => {
            track.clips.forEach((c) => {
              if (c.id !== dragging.clipId) {
                snapPoints.push(c.startTime)
                snapPoints.push(c.startTime + c.duration)
              }
            })
          })

          const closestSnap = snapPoints.reduce((prev, curr) => {
            return Math.abs(curr - newStart) < Math.abs(prev - newStart) ? curr : prev
          }, Infinity)

          const currentClip = tracks
            .flatMap((t) => t.clips)
            .find((c) => c.id === dragging.clipId)
          const duration = currentClip?.duration || 0

          const closestSnapEnd = snapPoints.reduce((prev, curr) => {
            return Math.abs(curr - (newStart + duration)) <
              Math.abs(prev - (newStart + duration))
              ? curr
              : prev
          }, Infinity)

          if (Math.abs(closestSnap - newStart) < snapThreshold) {
            newStart = closestSnap
          } else if (
            Math.abs(closestSnapEnd - (newStart + duration)) < snapThreshold
          ) {
            newStart = closestSnapEnd - duration
          } else {
            newStart = snapToGrid(newStart, gridSize)
          }
        }

        newStart = Math.max(0, newStart)
        const timelineEl = scrollRef.current
        if (!timelineEl) return
        const rect = timelineEl.getBoundingClientRect()
        const relY = e.clientY - rect.top + timelineEl.scrollTop - RULER_HEIGHT
        const trackIdx = Math.floor(relY / TRACK_HEIGHT)
        const targetTrack =
          tracks[Math.max(0, Math.min(trackIdx, tracks.length - 1))]
        const tId = targetTrack?.id ?? dragging.origTrackId
        moveClip(dragging.clipId, newStart, tId)
        setDragging((d) => d && { ...d, targetTrackId: tId })
      }
      if (trimming) {
        const dx = e.clientX - trimming.startX
        const dt = dx / zoom
        if (trimming.side === "left") {
          const newTrimStart = clamp(
            trimming.origTrimStart + dt,
            0,
            trimming.origTrimStart + trimming.origDuration - 0.1,
          )
          const newStart = trimming.origStartTime + (newTrimStart - trimming.origTrimStart)
          const newDur = trimming.origDuration - (newTrimStart - trimming.origTrimStart)
          updateClip(trimming.clipId, { trimStart: newTrimStart, startTime: newStart, duration: newDur })
        } else {
          const newTrimEnd = clamp(trimming.origTrimEnd - dt, 0, trimming.origDuration - 0.1)
          const newDur = trimming.origDuration - (newTrimEnd - trimming.origTrimEnd)
          updateClip(trimming.clipId, { trimEnd: newTrimEnd, duration: newDur })
        }
      }
    },
    [dragging, trimming, zoom, doSnap, gridSize, tracks, moveClip, updateClip],
  )

  const onMouseUp = useCallback(() => {
    setDragging(null)
    setTrimming(null)
  }, [])

  useEffect(() => {
    if (dragging || trimming) {
      window.addEventListener("mousemove", onMouseMove)
      window.addEventListener("mouseup", onMouseUp)
    }
    return () => {
      window.removeEventListener("mousemove", onMouseMove)
      window.removeEventListener("mouseup", onMouseUp)
    }
  }, [dragging, trimming, onMouseMove, onMouseUp])

  const onDrop = (e: React.DragEvent, _trackId: string) => {
    e.preventDefault()
    const mediaId = e.dataTransfer.getData("application/x-media-id")
    if (!mediaId) return
    addMediaToTimeline(mediaId)
  }

  const playheadPx = playhead * zoom
  const inPx = inPoint != null ? inPoint * zoom : null
  const outPx = outPoint != null ? outPoint * zoom : null

  return (
    <div className="flex flex-col h-full bg-[var(--panel-bg)] border-t border-[var(--border)] select-none overflow-hidden">
      {/* Toolbar */}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[var(--border)] flex-shrink-0 flex-wrap">
        <button
          onClick={() => addTrack("video")}
          className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--fg)] transition-colors"
        >
          <Plus size={11} /><Film size={11} /> Video
        </button>
        <button
          onClick={() => addTrack("audio")}
          className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--fg)] transition-colors"
        >
          <Plus size={11} /><Music size={11} /> Audio
        </button>

        <div className="h-4 w-px bg-[var(--border)]" />

        <button
          onClick={() => {
            if (selectedClipId) splitClip(selectedClipId, playhead)
          }}
          className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--fg)] transition-colors"
          title="Split at playhead (C)"
        >
          <Scissors size={11} /> Split
        </button>

        <div className="h-4 w-px bg-[var(--border)]" />

        {/* In / Out markers */}
        <button
          onClick={() => setInPoint(playhead)}
          className={`flex items-center gap-1 text-xs px-2 py-1 rounded transition-colors ${
            inPoint != null ? "bg-amber-500/20 text-amber-400" : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
          }`}
          title="Set In point (I)"
        >
          <Brackets size={11} /> In
        </button>
        <button
          onClick={() => setOutPoint(playhead)}
          className={`flex items-center gap-1 text-xs px-2 py-1 rounded transition-colors ${
            outPoint != null ? "bg-amber-500/20 text-amber-400" : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
          }`}
          title="Set Out point (O)"
        >
          <Brackets size={11} className="rotate-180" /> Out
        </button>
        {(inPoint != null || outPoint != null) && (
          <button
            onClick={() => { setInPoint(null); setOutPoint(null) }}
            className="text-[10px] text-red-400 hover:text-red-300 transition-colors"
            title="Clear markers (Esc)"
          >
            Clear
          </button>
        )}

        <div className="h-4 w-px bg-[var(--border)]" />

        <button disabled={!canUndo} onClick={undo}
          className="text-xs px-2 py-1 rounded bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--fg)] disabled:opacity-30 transition-colors"
          title="Undo (Ctrl+Z)"
        >Undo</button>
        <button disabled={!canRedo} onClick={redo}
          className="text-xs px-2 py-1 rounded bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--fg)] disabled:opacity-30 transition-colors"
          title="Redo (Ctrl+Shift+Z)"
        >Redo</button>

        <div className="flex-1" />

        <button onClick={() => setZoom(zoom - 15)}
          className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--muted)] transition-colors"
        ><ZoomOut size={14} /></button>
        <span className="text-xs text-[var(--muted)] font-mono w-12 text-center">{zoom}px/s</span>
        <button onClick={() => setZoom(zoom + 15)}
          className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--muted)] transition-colors"
        ><ZoomIn size={14} /></button>
      </div>

      {/* Timeline body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Track headers */}
        <div
          className="flex-shrink-0 flex flex-col bg-[var(--panel-bg)] border-r border-[var(--border)] z-10"
          style={{ width: HEADER_WIDTH }}
        >
          <div style={{ height: RULER_HEIGHT }} className="border-b border-[var(--border)]" />
          {tracks.map((track) => (
            <TrackHeader key={track.id} track={track} />
          ))}
        </div>

        {/* Scrollable timeline */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div ref={scrollRef} className="flex-1 overflow-auto relative" onWheel={onWheel}>
          <div style={{ width: totalWidth, position: "relative" }}>

            {/* Ruler */}
            <div
              className="sticky top-0 z-20 bg-[var(--panel-bg)] border-b border-[var(--border)] cursor-pointer"
              style={{ height: RULER_HEIGHT }}
              onClick={onRulerClick}
              onContextMenu={onRulerContextMenu}
            >
              {/* In/Out range highlight */}
              {inPx != null && outPx != null && (
                <div
                  className="absolute top-0 bottom-0 bg-amber-400/15 pointer-events-none"
                  style={{ left: inPx, width: outPx - inPx }}
                />
              )}
              {getRulerTicks(duration, zoom).map(({ time, label }) => (
                <div
                  key={time}
                  className="absolute flex flex-col items-center"
                  style={{ left: time * zoom, top: 0, height: RULER_HEIGHT }}
                >
                  <div className="w-px bg-[var(--border)]" style={{ height: 10, marginTop: RULER_HEIGHT - 10 }} />
                  <span className="text-[9px] font-mono text-[var(--muted)] absolute top-1.5 -translate-x-1/2">
                    {label}
                  </span>
                </div>
              ))}
              {/* In marker */}
              {inPx != null && (
                <div className="absolute top-0 bottom-0 pointer-events-none" style={{ left: inPx }}>
                  <div className="w-0.5 h-full bg-amber-400 opacity-80" />
                  <span className="absolute top-0.5 left-1 text-[8px] text-amber-400 font-mono">I</span>
                </div>
              )}
              {/* Out marker */}
              {outPx != null && (
                <div className="absolute top-0 bottom-0 pointer-events-none" style={{ left: outPx }}>
                  <div className="w-0.5 h-full bg-amber-400 opacity-80" />
                  <span className="absolute top-0.5 left-1 text-[8px] text-amber-400 font-mono">O</span>
                </div>
              )}
            </div>

            {/* Tracks */}
            {tracks.map((track) => {
              // Sort clips by start time for transition detection
              const sorted = [...track.clips].sort((a, b) => a.startTime - b.startTime)
              
              // Virtualization: only render clips that overlap with the viewport
              const visibleClips = sorted.filter(clip => {
                const left = clip.startTime * zoom
                const right = (clip.startTime + clip.duration) * zoom
                // Buffer of 100px to prevent popping
                return right > viewport.start - 100 && left < viewport.end + 100
              })

              return (
                <div
                  key={track.id}
                  className="relative border-b border-[var(--border)]"
                  style={{ height: TRACK_HEIGHT }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => onDrop(e, track.id)}
                >
                  {/* Grid lines */}
                  {Array.from({ length: Math.ceil(duration / gridSize) }).map((_, i) => {
                    const left = i * gridSize * zoom
                    if (left < viewport.start - 100 || left > viewport.end + 100) return null
                    return (
                      <div
                        key={i}
                        className="absolute top-0 bottom-0 w-px bg-[var(--border)] opacity-20"
                        style={{ left }}
                      />
                    )
                  })}

                  {/* In/Out range highlight */}
                  {inPx != null && outPx != null && (
                    <div
                      className="absolute top-0 bottom-0 bg-amber-400/8 pointer-events-none"
                      style={{ left: inPx, width: outPx - inPx }}
                    />
                  )}

                  {visibleClips.map((clip, i) => {
                    // Transition detection needs to be based on sorted list, not just visible
                    const clipIdx = sorted.findIndex(c => c.id === clip.id)
                    const prevClip = sorted[clipIdx - 1]
                    const hasTransition = clip.transition?.type !== "none" && !!prevClip
                    const media = mediaLibrary.find((m) => m.id === clip.mediaId)
                    const waveformData = media?.type === "audio" ? waveforms.get(media.id) : undefined

                    return (
                      <ClipBlock
                        key={clip.id}
                        clip={clip}
                        zoom={zoom}
                        trackHeight={TRACK_HEIGHT}
                        isSelected={selectedClipIds.includes(clip.id)}
                        media={media}
                        waveformData={waveformData}
                        hasTransition={hasTransition}
                        onSelect={(e) => {
                          if (e.shiftKey) {
                            if (selectedClipIds.includes(clip.id)) {
                              selectClips(selectedClipIds.filter((id) => id !== clip.id))
                            } else {
                              selectClips([...selectedClipIds, clip.id])
                            }
                          } else {
                            selectClip(clip.id)
                          }
                        }}
                        onDragStart={(e) => {
                          if (!selectedClipIds.includes(clip.id)) selectClip(clip.id)
                          setDragging({
                            clipId: clip.id,
                            startX: e.clientX,
                            startTime: clip.startTime,
                            origTrackId: clip.trackId,
                            targetTrackId: clip.trackId,
                          })
                        }}
                        onTrimStart={(side, e) => {
                          e.stopPropagation()
                          selectClip(clip.id)
                          setTrimming({
                            clipId: clip.id,
                            side,
                            startX: e.clientX,
                            origTrimStart: clip.trimStart,
                            origTrimEnd: clip.trimEnd,
                            origStartTime: clip.startTime,
                            origDuration: clip.duration,
                          })
                        }}
                        onRemove={() => removeClip(clip.id)}
                      />
                    )
                  })}
                </div>
              )
            })}

            {/* Playhead */}
            <div
              className="absolute top-0 bottom-0 pointer-events-none z-30"
              style={{ left: playheadPx, width: 1 }}
            >
              <div className="w-0 h-0 border-l-[6px] border-r-[6px] border-t-[9px] border-l-transparent border-r-transparent border-t-[var(--accent)] -translate-x-[5px]" />
              <div className="w-px h-full bg-[var(--accent)] opacity-80" />
            </div>
          </div>
        </div>

        {/* Custom scrollbar */}
        <CustomScrollbar scrollRef={scrollRef} totalWidth={totalWidth} />
      </div>
    </div>
    </div>
  )
}

function CustomScrollbar({
  scrollRef,
  totalWidth,
}: {
  scrollRef: React.RefObject<HTMLDivElement | null>
  totalWidth: number
}) {
  const [scrollLeft, setScrollLeft] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const thumbRef = useRef<HTMLDivElement>(null)
  const dragStartRef = useRef({ mouseX: 0, scrollLeft: 0 })

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onScroll = () => setScrollLeft(el.scrollLeft)
    el.addEventListener("scroll", onScroll, { passive: true })
    return () => el.removeEventListener("scroll", onScroll)
  }, [scrollRef])

  const containerWidth = scrollRef.current?.clientWidth ?? 0
  const scrollableWidth = totalWidth - containerWidth
  const thumbRatio = containerWidth / totalWidth
  const thumbWidth = Math.max(thumbRatio * containerWidth, 40)
  const thumbLeft = scrollableWidth > 0 ? (scrollLeft / scrollableWidth) * (containerWidth - thumbWidth) : 0

  const onThumbMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    dragStartRef.current = { mouseX: e.clientX, scrollLeft }
    setIsDragging(true)
  }

  useEffect(() => {
    if (!isDragging) return
    const { mouseX, scrollLeft: startScroll } = dragStartRef.current

    const onMove = (e: MouseEvent) => {
      if (scrollableWidth <= 0) return
      const dx = e.clientX - mouseX
      const ratio = scrollableWidth / (containerWidth - thumbWidth)
      const newScroll = Math.max(0, Math.min(scrollableWidth, startScroll + dx * ratio))
      if (scrollRef.current) scrollRef.current.scrollLeft = newScroll
    }
    const onUp = () => setIsDragging(false)

    window.addEventListener("mousemove", onMove)
    window.addEventListener("mouseup", onUp)
    return () => {
      window.removeEventListener("mousemove", onMove)
      window.removeEventListener("mouseup", onUp)
    }
  }, [isDragging, scrollableWidth, containerWidth, thumbWidth, scrollRef])

  if (scrollableWidth <= 0) return null

  return (
    <div
      className="flex-shrink-0 relative group cursor-pointer"
      style={{ height: 14, background: "var(--surface-active)" }}
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const clickRatio = (e.clientX - rect.left) / rect.width
        const newScroll = clickRatio * scrollableWidth
        if (scrollRef.current) scrollRef.current.scrollLeft = newScroll
      }}
    >
      {/* Track */}
      <div
        className="absolute left-0 right-0 rounded-full transition-colors"
        style={{
          height: 4,
          top: 5,
          background: "var(--border)",
          opacity: 0.5,
        }}
      />
      {/* Thumb */}
      <div
        ref={thumbRef}
        className="absolute rounded-full transition-all duration-150"
        style={{
          left: thumbLeft,
          width: Math.max(thumbWidth, 40),
          height: 8,
          top: 3,
          background: isDragging ? "#fff" : "var(--muted)",
          opacity: 1,
          boxShadow: isDragging ? "0 0 6px rgba(255,255,255,0.3)" : "none",
        }}
        onMouseDown={onThumbMouseDown}
      />
    </div>
  )
}

function TrackHeader({ track }: { track: Track }) {
  const { updateClip } = useEditorStore()

  const toggleMute = () => {
    track.clips.forEach((c) => updateClip(c.id, { muted: !c.muted }))
  }

  return (
    <div
      className="flex items-center gap-2 px-2 border-b border-[var(--border)] flex-shrink-0"
      style={{ height: TRACK_HEIGHT }}
    >
      <div className="flex-1 min-w-0">
        <span className="text-xs font-medium text-[var(--fg)] truncate block">{track.name}</span>
        <span className="text-[10px] text-[var(--muted)] uppercase">{track.type}</span>
      </div>
      <button
        onClick={toggleMute}
        className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--muted)] transition-colors"
        title="Mute track"
      >
        {track.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
      </button>
    </div>
  )
}

interface ClipBlockProps {
  clip: Clip
  zoom: number
  trackHeight: number
  isSelected: boolean
  media?: MediaItem
  waveformData?: number[]
  hasTransition: boolean
  onSelect: (e: React.MouseEvent) => void
  onDragStart: (e: React.MouseEvent) => void
  onTrimStart: (side: "left" | "right", e: React.MouseEvent) => void
  onRemove: () => void
}

function ClipBlock({
  clip,
  zoom,
  trackHeight,
  isSelected,
  media,
  waveformData,
  hasTransition,
  onSelect,
  onDragStart,
  onTrimStart,
  onRemove,
}: ClipBlockProps) {
  const left = clip.startTime * zoom
  const width = Math.max(clip.duration * zoom, 4)
  const isAudio = media?.type === "audio"
  const transitionWidth = Math.min((clip.transition?.duration ?? 0) * zoom, width * 0.4)

  return (
    <div
      className={`absolute top-1 rounded overflow-hidden flex flex-col cursor-grab active:cursor-grabbing group transition-shadow ${
        isSelected
          ? "ring-2 ring-[var(--accent)] shadow-lg"
          : "ring-1 ring-black/30"
      }`}
      style={{
        left,
        width,
        height: trackHeight - 8,
        background: clip.color,
        opacity: clip.opacity,
      }}
      onClick={onSelect}
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).dataset.trim) return
        onDragStart(e)
      }}
    >
      {/* Thumbnail strip */}
      {!isAudio && media?.thumbnails && media.thumbnails.length > 0 && (
        <div className="flex h-full overflow-hidden opacity-30">
          {Array.from({ length: Math.ceil(width / 80) + 1 }).map((_, i) => {
            const src = media.thumbnails[i % media.thumbnails.length]
            return (
              <img key={i} src={src} alt="" className="h-full object-cover flex-shrink-0" style={{ width: 80 }} />
            )
          })}
        </div>
      )}

      {/* Real waveform for audio */}
      {isAudio && waveformData && waveformData.length > 0 && (
        <svg
          className="absolute inset-0 w-full h-full"
          preserveAspectRatio="none"
          viewBox={`0 0 ${waveformData.length} 100`}
        >
          {waveformData.map((amp, i) => {
            const barH = amp * 80
            return (
              <rect
                key={i}
                x={i}
                y={(100 - barH) / 2}
                width={1}
                height={barH}
                fill="rgba(255,255,255,0.5)"
              />
            )
          })}
        </svg>
      )}

      {/* Fake waveform while decoding */}
      {isAudio && (!waveformData || waveformData.length === 0) && (
        <div className="absolute inset-0 flex items-center overflow-hidden opacity-40">
          {Array.from({ length: Math.ceil(width / 3) }).map((_, i) => (
            <div
              key={i}
              className="w-0.5 flex-shrink-0 bg-white mx-px"
              style={{ height: `${20 + Math.sin(i * 0.7) * 30 + Math.cos(i * 1.3) * 20}%` }}
            />
          ))}
        </div>
      )}

      {/* Transition badge */}
      {hasTransition && transitionWidth > 0 && clip.transition.type !== "none" && (
        <div
          className="absolute left-0 top-0 bottom-0 bg-white/20 flex items-center justify-center z-10 pointer-events-none"
          style={{ width: transitionWidth }}
        >
          <span className="text-[8px] font-semibold text-white/80 truncate px-0.5 uppercase tracking-wide">
            {clip.transition.type.replace("-", " ")}
          </span>
        </div>
      )}

      {/* Fade in indicator */}
      {clip.fadeIn > 0 && (
        <div
          className="absolute left-0 top-0 bottom-0 pointer-events-none z-10"
          style={{ width: Math.min(clip.fadeIn * zoom, width * 0.5) }}
        >
          <svg className="w-full h-full" preserveAspectRatio="none" viewBox="0 0 1 1">
            <defs>
              <linearGradient id={`fade-in-${clip.id}`} x1="0" x2="1">
                <stop offset="0%" stopColor="black" stopOpacity="0.5" />
                <stop offset="100%" stopColor="black" stopOpacity="0" />
              </linearGradient>
            </defs>
            <rect width="1" height="1" fill={`url(#fade-in-${clip.id})`} />
          </svg>
        </div>
      )}

      {/* Fade out indicator */}
      {clip.fadeOut > 0 && (
        <div
          className="absolute right-0 top-0 bottom-0 pointer-events-none z-10"
          style={{ width: Math.min(clip.fadeOut * zoom, width * 0.5) }}
        >
          <svg className="w-full h-full" preserveAspectRatio="none" viewBox="0 0 1 1">
            <defs>
              <linearGradient id={`fade-out-${clip.id}`} x1="0" x2="1">
                <stop offset="0%" stopColor="black" stopOpacity="0" />
                <stop offset="100%" stopColor="black" stopOpacity="0.5" />
              </linearGradient>
            </defs>
            <rect width="1" height="1" fill={`url(#fade-out-${clip.id})`} />
          </svg>
        </div>
      )}

      {/* Label */}
      <div className="absolute inset-x-2 top-1 flex items-center justify-between z-20">
        <span className="text-[10px] font-semibold text-white/90 truncate drop-shadow">
          {clip.name}
          {clip.speed !== 1 && (
            <span className="ml-1 text-white/60">{clip.speed}x</span>
          )}
        </span>
        <button
          onClick={(e) => { e.stopPropagation(); onRemove() }}
          className="text-white/70 hover:text-white opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded"
        >
          &times;
        </button>
      </div>

      {/* Trim handles */}
      <div
        data-trim="left"
        className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/30 hover:bg-white/60 transition-colors z-20"
        onMouseDown={(e) => onTrimStart("left", e)}
      />
      <div
        data-trim="right"
        className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/30 hover:bg-white/60 transition-colors z-20"
        onMouseDown={(e) => onTrimStart("right", e)}
      />
    </div>
  )
}
