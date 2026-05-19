"use client"

import { useRef, useState } from "react"
import { Download, Film, Minus, Square, X } from "lucide-react"
import MediaLibrary from "./MediaLibrary"
import PreviewPlayer from "./PreviewPlayer"
import Timeline from "./Timeline"
import ClipInspector from "./ClipInspector"
import ExportPanel from "./ExportPanel"

function WinButton({
  onClick,
  children,
  hoverBg,
}: {
  onClick: () => void
  children: React.ReactNode
  hoverBg: string
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center justify-center transition-colors"
      style={{ width: 46, height: 42, color: "var(--fg)" }}
      onMouseEnter={(e) => { e.currentTarget.style.background = hoverBg }}
      onMouseLeave={(e) => { e.currentTarget.style.background = "transparent" }}
    >
      {children}
    </button>
  )
}

export default function VideoEditor() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [showExport, setShowExport] = useState(false)

  const minimize = () => {
    import("@tauri-apps/api/window").then((w) => w.getCurrentWindow().minimize())
  }
  const maximize = () => {
    import("@tauri-apps/api/window").then((w) => w.getCurrentWindow().toggleMaximize())
  }
  const close = () => {
    import("@tauri-apps/api/window").then((w) => w.getCurrentWindow().close())
  }

  return (
    <div
      className="flex flex-col h-screen overflow-hidden select-none"
      style={{ background: "var(--editor-bg)", color: "var(--fg)" }}
    >
      {/* ── Top bar ─────────────────────────────────────────────────────── */}
      <header
        className="flex items-center justify-between"
        data-tauri-drag-region
        style={{
          height: 42,
          flexShrink: 0,
          borderBottom: "1px solid var(--border)",
          background: "var(--panel-bg)",
        }}
      >
        {/* Wordmark */}
        <div className="flex items-center gap-2.5 px-4" data-tauri-drag-region>
          <div
            className="flex items-center justify-center rounded"
            style={{
              width: 24,
              height: 24,
              background: "var(--accent)",
            }}
          >
            <Film size={13} color="#fff" strokeWidth={2.5} />
          </div>
          <span
            className="font-semibold tracking-tight"
            style={{ fontSize: 13, color: "var(--fg)" }}
          >
            ApexEdit
          </span>
          <span
            className="rounded font-medium"
            style={{
              fontSize: 9,
              padding: "1px 5px",
              background: "var(--surface-active)",
              color: "var(--muted)",
              letterSpacing: "0.06em",
              textTransform: "uppercase",
            }}
          >
            Beta
          </span>
        </div>

        {/* Spacer for drag */}
        <div className="flex-1" data-tauri-drag-region />

        {/* Export */}
        <button
          onClick={() => setShowExport(true)}
          className="flex items-center gap-1.5 font-medium transition-opacity hover:opacity-80"
          style={{
            fontSize: 12,
            padding: "5px 12px",
            borderRadius: "var(--radius-sm)",
            background: "var(--accent)",
            color: "#fff",
          }}
        >
          <Download size={12} strokeWidth={2.5} />
          Export
        </button>

        {/* Window controls */}
        <div className="flex items-center ml-2">
          <WinButton onClick={minimize} hoverBg="var(--surface-hover)">
            <Minus size={13} strokeWidth={2} />
          </WinButton>
          <WinButton onClick={maximize} hoverBg="var(--surface-hover)">
            <Square size={11} strokeWidth={2} />
          </WinButton>
          <WinButton onClick={close} hoverBg="rgba(255,59,48,0.9)">
            <X size={13} strokeWidth={2} />
          </WinButton>
        </div>
      </header>

      {/* ── Main layout ─────────────────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: media library */}
        <div
          className="flex-shrink-0 overflow-hidden"
          style={{ width: 216, borderRight: "1px solid var(--border)" }}
        >
          <MediaLibrary />
        </div>

        {/* Center: preview + timeline */}
        <div className="flex-1 flex flex-col overflow-hidden min-w-0">
          {/* Preview */}
          <div className="overflow-hidden" style={{ flex: "0 0 56%" }}>
            <PreviewPlayerWithRef canvasRef={canvasRef} />
          </div>

          {/* Divider */}
          <div style={{ height: 1, background: "var(--border)", flexShrink: 0 }} />

          {/* Timeline */}
          <div className="flex-1 overflow-hidden">
            <Timeline />
          </div>
        </div>

        {/* Right: inspector */}
        <div
          className="flex-shrink-0 overflow-hidden"
          style={{ width: 232, borderLeft: "1px solid var(--border)" }}
        >
          <ClipInspector />
        </div>
      </div>

      {/* Export modal */}
      {showExport && (
        <ExportPanel canvasRef={canvasRef} onClose={() => setShowExport(false)} />
      )}
    </div>
  )
}

function PreviewPlayerWithRef({
  canvasRef,
}: {
  canvasRef: React.RefObject<HTMLCanvasElement | null>
}) {
  const wrapperRef = (el: HTMLDivElement | null) => {
    if (!el) return
    const canvas = el.querySelector("canvas")
    if (canvas) canvasRef.current = canvas
  }

  return (
    <div ref={wrapperRef} className="h-full">
      <PreviewPlayer />
    </div>
  )
}
