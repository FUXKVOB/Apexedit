"use client"

import { useCallback, useRef, useState } from "react"
import { Film, Music, Plus, Trash2, Upload } from "lucide-react"
import { useEditorStore } from "@/lib/editor-store"
import { importMedia } from "@/lib/tauri"
import { convertFileSrc } from "@tauri-apps/api/core"
import { open } from "@tauri-apps/plugin-dialog"
import type { MediaItem } from "@/lib/video-editor/types"
import { formatTime } from "@/lib/video-editor/utils"

export default function MediaLibrary() {
  const { mediaLibrary, addMedia, removeMedia, addMediaToTimeline } = useEditorStore()
  const [draggingOver, setDraggingOver] = useState(false)
  const [loading, setLoading] = useState(false)

  const importFiles = useCallback(async () => {
    const files = await open({
      multiple: true,
      filters: [
        { name: "Video & Audio", extensions: ["mp4", "webm", "mkv", "mov", "avi", "wmv", "flv", "m4v", "mp3", "wav", "ogg", "flac", "aac", "m4a"] },
      ],
    })
    if (!files) return
    const paths = Array.isArray(files) ? files : [files]
    setLoading(true)
    for (const filePath of paths) {
      try {
        const result = await importMedia(filePath)
        const url = convertFileSrc(filePath)
        const name = filePath.split(/[\/\\]/).pop()?.replace(/\.[^.]+$/, "") || "Untitled"
        const item: MediaItem = {
          id: `media-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name,
          type: result.has_video ? "video" : "audio",
          url,
          duration: result.duration,
          width: result.width || undefined,
          height: result.height || undefined,
          thumbnails: result.thumbnails,
        }
        addMedia(item)
      } catch (err) {
        console.error("Failed to import:", filePath, err)
      }
    }
    setLoading(false)
  }, [addMedia])

  return (
    <aside
      className="flex flex-col h-full editor-scroll overflow-y-auto"
      style={{ background: "var(--panel-bg)" }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3 sticky top-0 z-10"
        style={{
          height: 36,
          borderBottom: "1px solid var(--border)",
          background: "var(--panel-bg)",
        }}
      >
        <span className="label-caps">Media</span>
        <button
          onClick={importFiles}
          className="flex items-center gap-1 font-medium transition-opacity hover:opacity-70"
          style={{
            fontSize: 11,
            padding: "3px 8px",
            borderRadius: "var(--radius-xs)",
            background: "var(--surface-active)",
            color: "var(--fg)",
            border: "1px solid var(--border)",
          }}
        >
          <Plus size={11} strokeWidth={2.5} />
          Import
        </button>
      </div>

      {/* Drop zone / list */}
      <div
        className="flex-1 p-2"
        onDragOver={(e) => { e.preventDefault(); setDraggingOver(true) }}
        onDragLeave={() => setDraggingOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDraggingOver(false)
          // Drag-drop from filesystem handled via Tauri in future
        }}
      >
        {mediaLibrary.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center gap-2 rounded-lg border-dashed border-2 transition-colors"
            style={{
              height: 128,
              borderColor: draggingOver ? "var(--accent)" : "var(--surface-active)",
              background: draggingOver ? "var(--accent-subtle)" : "transparent",
            }}
          >
            <Upload size={20} style={{ color: "var(--muted)" }} />
            <span style={{ fontSize: 11, color: "var(--muted)", textAlign: "center", lineHeight: 1.5, padding: "0 12px" }}>
              Click Import or drop files
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {mediaLibrary.map((item) => (
              <MediaCard
                key={item.id}
                item={item}
                onRemove={() => removeMedia(item.id)}
                onAdd={() => addMediaToTimeline(item.id)}
              />
            ))}
            {draggingOver && (
              <div
                className="rounded border-2 border-dashed flex items-center justify-center"
                style={{ height: 48, borderColor: "var(--accent)", background: "var(--accent-subtle)" }}
              >
                <span style={{ fontSize: 11, color: "var(--accent)" }}>Drop to import</span>
              </div>
            )}
          </div>
        )}

        {loading && (
          <div className="flex items-center justify-center py-4" style={{ color: "var(--muted)", fontSize: 11 }}>
            Processing...
          </div>
        )}
      </div>
    </aside>
  )
}

function MediaCard({
  item,
  onRemove,
  onAdd,
}: {
  item: MediaItem
  onRemove: () => void
  onAdd: () => void
}) {
  const [hovered, setHovered] = useState(false)

  return (
    <div
      className="group flex items-center gap-2 rounded cursor-pointer transition-colors"
      style={{
        padding: "5px 6px",
        background: hovered ? "var(--surface-hover)" : "transparent",
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onDoubleClick={onAdd}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("application/x-media-id", item.id)
      }}
    >
      {/* Thumbnail */}
      <div
        className="relative flex-shrink-0 overflow-hidden flex items-center justify-center"
        style={{
          width: 52,
          height: 32,
          borderRadius: "var(--radius-xs)",
          background: "var(--surface-active)",
        }}
      >
        {item.thumbnails[0] ? (
          <img src={item.thumbnails[0]} alt={item.name} className="w-full h-full object-cover" />
        ) : item.type === "video" ? (
          <Film size={14} style={{ color: "var(--muted)" }} />
        ) : (
          <Music size={14} style={{ color: "var(--muted)" }} />
        )}
        <span
          className="absolute bottom-0 right-0 font-mono"
          style={{ fontSize: 8, padding: "1px 3px", background: "rgba(0,0,0,0.7)", color: "#fff" }}
        >
          {formatTime(item.duration)}
        </span>
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <p className="truncate font-medium" style={{ fontSize: 11, color: "var(--fg)" }}>
          {item.name}
        </p>
        <p style={{ fontSize: 10, color: "var(--muted)" }}>
          {item.type.toUpperCase()}
          {item.width ? ` · ${item.width}×${item.height}` : ""}
        </p>
      </div>

      {/* Actions */}
      <div
        className="flex gap-0.5 flex-shrink-0 transition-opacity"
        style={{ opacity: hovered ? 1 : 0 }}
      >
        <button
          onClick={(e) => { e.stopPropagation(); onAdd() }}
          title="Add to timeline"
          className="icon-btn"
          style={{ color: "var(--accent)" }}
        >
          <Plus size={12} />
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onRemove() }}
          title="Remove"
          className="icon-btn"
          style={{ color: "var(--danger)" }}
        >
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  )
}
