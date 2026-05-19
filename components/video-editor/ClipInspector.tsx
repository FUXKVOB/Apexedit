"use client"

import { useState } from "react"
import { Plus, Trash2, Diamond } from "lucide-react"
import { useEditorStore } from "@/lib/editor-store"
import type { ClipFilters, TextOverlay, Keyframe, TransitionType } from "@/lib/video-editor/types"
import { uid, formatTime } from "@/lib/video-editor/utils"

// ── Shared sub-components ───────────────────────────────────────────────────

function InspectorSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  onChange: (v: number) => void
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between" style={{ fontSize: 10, color: "var(--muted)" }}>
        <span>{label}</span>
        <span className="font-mono" style={{ color: "var(--fg)" }}>
          {value.toFixed(step < 1 ? 2 : 0)}{unit}
        </span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="inspector-range w-full"
      />
    </div>
  )
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div
      style={{
        fontSize: 9,
        fontWeight: 600,
        letterSpacing: "0.08em",
        textTransform: "uppercase",
        color: "var(--muted)",
        paddingTop: 14,
        paddingBottom: 6,
        borderBottom: "1px solid var(--border-subtle)",
        marginBottom: 8,
      }}
    >
      {title}
    </div>
  )
}

function NumericInput({
  label, value, onChange, min, max, step = 1, unit = "",
}: {
  label: string; value: number; onChange: (v: number) => void
  min?: number; max?: number; step?: number; unit?: string
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <label style={{ fontSize: 9, color: "var(--muted)" }}>{label}</label>
      <div
        className="flex items-center gap-1"
        style={{
          background: "var(--surface-active)",
          borderRadius: "var(--radius-xs)",
          padding: "2px 6px",
          border: "1px solid var(--border)",
        }}
      >
        <input
          type="number" value={value} min={min} max={max} step={step}
          onChange={(e) => onChange(Number(e.target.value))}
          style={{ width: "100%", fontSize: 11, background: "transparent", color: "var(--fg)", outline: "none", fontFamily: "var(--font-mono)" }}
        />
        {unit && <span style={{ fontSize: 10, color: "var(--muted)", flexShrink: 0 }}>{unit}</span>}
      </div>
    </div>
  )
}

// ── Main component ──────────────────────────────────────────────────────────

type Tab = "clip" | "transform" | "filters" | "overlays" | "keyframes"

const TRANSITION_OPTIONS: { value: TransitionType; label: string }[] = [
  { value: "none", label: "None" },
  { value: "fade", label: "Fade" },
  { value: "dissolve", label: "Dissolve" },
  { value: "wipe-left", label: "Wipe Left" },
  { value: "wipe-right", label: "Wipe Right" },
]

export default function ClipInspector() {
  const { tracks, selectedClipId, updateClip, playhead } = useEditorStore()
  const [activeTab, setActiveTab] = useState<Tab>("clip")

  let clip = null
  for (const track of tracks) {
    const found = track.clips.find((c) => c.id === selectedClipId)
    if (found) { clip = found; break }
  }

  if (!clip) {
    return (
      <aside
        className="flex flex-col h-full items-center justify-center p-4"
        style={{ background: "var(--panel-bg)" }}
      >
        <span style={{ fontSize: 11, color: "var(--muted)", textAlign: "center", lineHeight: 1.6 }}>
          Select a clip to inspect its properties
        </span>
      </aside>
    )
  }

  const update = (p: Parameters<typeof updateClip>[1]) => updateClip(clip!.id, p)
  const updateFilter = (key: keyof ClipFilters, v: number) =>
    update({ filters: { ...clip!.filters, [key]: v } })

  // Keyframe helpers
  const addKeyframe = (prop: "volume" | "opacity" | "posX" | "posY") => {
    const localTime = playhead - clip!.startTime
    const propVal = prop === "volume" ? clip!.volume
      : prop === "opacity" ? clip!.opacity
      : prop === "posX" ? (clip!.posX ?? 0)
      : (clip!.posY ?? 0)
    const existing = clip!.keyframes?.[prop] ?? []
    const kf: Keyframe = { time: Math.max(0, localTime), value: propVal }
    const updated = [...existing.filter((k) => Math.abs(k.time - kf.time) > 0.05), kf]
      .sort((a, b) => a.time - b.time)
    update({ keyframes: { ...clip!.keyframes, [prop]: updated } })
  }

  const removeKeyframe = (prop: "volume" | "opacity" | "posX" | "posY", time: number) => {
    const updated = (clip!.keyframes?.[prop] ?? []).filter((k) => Math.abs(k.time - time) > 0.01)
    update({ keyframes: { ...clip!.keyframes, [prop]: updated } })
  }

  // Overlay helpers
  const addOverlay = () => {
    const ov: TextOverlay = {
      id: uid(), text: "New Text", x: 100, y: 100,
      fontSize: 48, fontFamily: "Inter, sans-serif", color: "#ffffff", opacity: 1,
    }
    update({ overlays: [...clip!.overlays, ov] })
  }

  const updateOverlay = (id: string, p: Partial<TextOverlay>) =>
    update({ overlays: clip!.overlays.map((o) => (o.id === id ? { ...o, ...p } : o)) })

  const removeOverlay = (id: string) =>
    update({ overlays: clip!.overlays.filter((o) => o.id !== id) })

  const TABS: { id: Tab; label: string }[] = [
    { id: "clip", label: "Clip" },
    { id: "transform", label: "Transform" },
    { id: "filters", label: "Filters" },
    { id: "overlays", label: "Text" },
    { id: "keyframes", label: "Keys" },
  ]

  return (
    <aside
      className="flex flex-col h-full select-none"
      style={{ background: "var(--panel-bg)" }}
    >
      {/* Header */}
      <div
        style={{
          padding: "8px 12px",
          borderBottom: "1px solid var(--border)",
          flexShrink: 0,
        }}
      >
        <p
          className="truncate font-semibold"
          style={{ fontSize: 12, color: "var(--fg)" }}
        >
          {clip.name}
        </p>
        <p style={{ fontSize: 10, color: "var(--muted)" }}>Clip Inspector</p>
      </div>

      {/* Tabs */}
      <div
        className="flex flex-shrink-0 overflow-x-auto editor-scroll"
        style={{ borderBottom: "1px solid var(--border)" }}
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            style={{
              flexShrink: 0,
              fontSize: 9,
              fontWeight: 600,
              letterSpacing: "0.07em",
              textTransform: "uppercase",
              padding: "7px 9px",
              color: activeTab === tab.id ? "var(--accent)" : "var(--muted)",
              borderBottom: activeTab === tab.id ? "2px solid var(--accent)" : "2px solid transparent",
              transition: "color 0.1s",
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto editor-scroll" style={{ padding: "0 12px 16px" }}>

        {/* ── Clip tab ── */}
        {activeTab === "clip" && (
          <>
            <SectionHeader title="Timing" />
            <div className="grid grid-cols-2 gap-2 mb-3">
              {[
                { label: "Start", value: clip.startTime.toFixed(2) + "s" },
                { label: "Duration", value: clip.duration.toFixed(2) + "s" },
                { label: "Trim In", value: clip.trimStart.toFixed(2) + "s" },
                { label: "Trim Out", value: clip.trimEnd.toFixed(2) + "s" },
              ].map(({ label, value }) => (
                <div key={label} className="bg-[var(--surface)] rounded p-2">
                  <p className="text-[9px] text-[var(--muted)]">{label}</p>
                  <p className="text-xs font-mono text-[var(--fg)]">{value}</p>
                </div>
              ))}
            </div>

            <SectionHeader title="Playback" />
            <div className="flex flex-col gap-3">
              {/* Speed */}
              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-[10px] text-[var(--muted)]">
                  <span>Speed</span>
                  <span className="font-mono text-[var(--fg)]">{(clip.speed ?? 1).toFixed(2)}x</span>
                </div>
                <input
                  type="range" min={0.25} max={4} step={0.05} value={clip.speed ?? 1}
                  onChange={(e) => update({ speed: Number(e.target.value) })}
                  className="inspector-range w-full"
                />
                <div className="flex gap-1 mt-0.5">
                  {[0.25, 0.5, 1, 1.5, 2, 4].map((s) => (
                    <button
                      key={s} onClick={() => update({ speed: s })}
                      className={`flex-1 text-[10px] py-0.5 rounded transition-colors ${
                        Math.abs((clip.speed ?? 1) - s) < 0.01
                          ? "bg-[var(--accent)] text-white"
                          : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                      }`}
                    >{s}x</button>
                  ))}
                </div>
              </div>

              <InspectorSlider label="Volume" value={Math.round(clip.volume * 100)} min={0} max={100} unit="%" onChange={(v) => update({ volume: v / 100 })} />
              <InspectorSlider label="Opacity" value={Math.round(clip.opacity * 100)} min={0} max={100} unit="%" onChange={(v) => update({ opacity: v / 100 })} />

              <div className="flex items-center justify-between">
                <span className="text-[10px] text-[var(--muted)]">Mute</span>
                <button
                  onClick={() => update({ muted: !clip!.muted })}
                  className={`w-8 h-4 rounded-full transition-colors ${clip.muted ? "bg-[var(--accent)]" : "bg-[var(--surface)]"} relative`}
                >
                  <div className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-transform ${clip.muted ? "translate-x-4" : "translate-x-0.5"}`} />
                </button>
              </div>
            </div>

            <SectionHeader title="Fade" />
            <div className="flex flex-col gap-3">
              <InspectorSlider label="Fade In" value={clip.fadeIn ?? 0} min={0} max={Math.min(clip.duration / 2, 10)} step={0.1} unit="s" onChange={(v) => update({ fadeIn: v })} />
              <InspectorSlider label="Fade Out" value={clip.fadeOut ?? 0} min={0} max={Math.min(clip.duration / 2, 10)} step={0.1} unit="s" onChange={(v) => update({ fadeOut: v })} />
            </div>

            <SectionHeader title="Transition (from prev clip)" />
            <div className="flex flex-col gap-2">
              <div className="flex gap-1 flex-wrap">
                {TRANSITION_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => update({ transition: { ...clip!.transition, type: opt.value } })}
                    className={`text-[10px] px-2 py-1 rounded transition-colors ${
                      clip.transition?.type === opt.value
                        ? "bg-[var(--accent)] text-white"
                        : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {clip.transition?.type !== "none" && (
                <InspectorSlider
                  label="Duration"
                  value={clip.transition?.duration ?? 0.5}
                  min={0.1} max={3} step={0.1} unit="s"
                  onChange={(v) => update({ transition: { ...clip!.transition, duration: v } })}
                />
              )}
            </div>
          </>
        )}

        {/* ── Transform tab ── */}
        {activeTab === "transform" && (
          <>
            <SectionHeader title="Position" />
            <div className="grid grid-cols-2 gap-2">
              <NumericInput label="X Offset (px)" value={clip.posX ?? 0} onChange={(v) => update({ posX: v })} step={1} unit="px" />
              <NumericInput label="Y Offset (px)" value={clip.posY ?? 0} onChange={(v) => update({ posY: v })} step={1} unit="px" />
            </div>
            <button
              onClick={() => update({ posX: 0, posY: 0 })}
              className="mt-2 text-[10px] text-[var(--muted)] hover:text-[var(--fg)]"
            >
              Reset position
            </button>

            <SectionHeader title="Scale" />
            <div className="grid grid-cols-2 gap-2">
              <NumericInput label="Scale X" value={clip.scaleX ?? 1} onChange={(v) => update({ scaleX: v })} min={0.1} max={4} step={0.05} />
              <NumericInput label="Scale Y" value={clip.scaleY ?? 1} onChange={(v) => update({ scaleY: v })} min={0.1} max={4} step={0.05} />
            </div>
            <div className="flex gap-2 mt-2">
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
                <button
                  key={s}
                  onClick={() => update({ scaleX: s, scaleY: s })}
                  className={`flex-1 text-[10px] py-0.5 rounded transition-colors ${
                    Math.abs((clip.scaleX ?? 1) - s) < 0.01 && Math.abs((clip.scaleY ?? 1) - s) < 0.01
                      ? "bg-[var(--accent)] text-white"
                      : "bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>
            <button
              onClick={() => update({ scaleX: 1, scaleY: 1 })}
              className="mt-2 text-[10px] text-[var(--muted)] hover:text-[var(--fg)]"
            >
              Reset scale
            </button>

            <SectionHeader title="Crop (relative 0–1)" />
            <div className="grid grid-cols-2 gap-2">
              <NumericInput label="Crop X" value={clip.crop?.x ?? 0} min={0} max={0.99} step={0.01} onChange={(v) => update({ crop: { ...clip!.crop, x: v } })} />
              <NumericInput label="Crop Y" value={clip.crop?.y ?? 0} min={0} max={0.99} step={0.01} onChange={(v) => update({ crop: { ...clip!.crop, y: v } })} />
              <NumericInput label="Width" value={clip.crop?.width ?? 1} min={0.01} max={1} step={0.01} onChange={(v) => update({ crop: { ...clip!.crop, width: v } })} />
              <NumericInput label="Height" value={clip.crop?.height ?? 1} min={0.01} max={1} step={0.01} onChange={(v) => update({ crop: { ...clip!.crop, height: v } })} />
            </div>
            <button
              onClick={() => update({ crop: { x: 0, y: 0, width: 1, height: 1 } })}
              className="mt-2 text-[10px] text-[var(--muted)] hover:text-[var(--fg)]"
            >
              Reset crop
            </button>
          </>
        )}

        {/* ── Filters tab ── */}
        {activeTab === "filters" && (
          <>
            <SectionHeader title="Color" />
            <div className="flex flex-col gap-3">
              <InspectorSlider label="Brightness" value={clip.filters.brightness} min={0} max={200} unit="%" onChange={(v) => updateFilter("brightness", v)} />
              <InspectorSlider label="Contrast" value={clip.filters.contrast} min={0} max={200} unit="%" onChange={(v) => updateFilter("contrast", v)} />
              <InspectorSlider label="Saturation" value={clip.filters.saturation} min={0} max={200} unit="%" onChange={(v) => updateFilter("saturation", v)} />
            </div>
            <SectionHeader title="Blur" />
            <InspectorSlider label="Gaussian Blur" value={clip.filters.blur} min={0} max={20} step={0.5} unit="px" onChange={(v) => updateFilter("blur", v)} />
            <button
              onClick={() => update({ filters: { brightness: 100, contrast: 100, saturation: 100, blur: 0 } })}
              className="mt-4 w-full text-xs py-1.5 rounded bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--muted)] transition-colors"
            >
              Reset Filters
            </button>
          </>
        )}

        {/* ── Overlays (text) tab ── */}
        {activeTab === "overlays" && (
          <>
            <div className="flex items-center justify-between mt-2 mb-2">
              <span className="text-[10px] text-[var(--muted)]">
                {clip.overlays.length} overlay{clip.overlays.length !== 1 ? "s" : ""}
              </span>
              <button
                onClick={addOverlay}
                className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-[var(--accent)] text-white hover:opacity-80 transition-opacity"
              >
                <Plus size={11} /> Add Text
              </button>
            </div>

            {clip.overlays.length === 0 && (
              <p className="text-[10px] text-[var(--muted)] text-center py-4">No overlays. Click &quot;Add Text&quot;.</p>
            )}

            {clip.overlays.map((ov) => (
              <div key={ov.id} className="bg-[var(--surface)] rounded-lg p-2 mb-2 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <input
                    type="text" value={ov.text}
                    onChange={(e) => updateOverlay(ov.id, { text: e.target.value })}
                    className="text-xs bg-transparent text-[var(--fg)] flex-1 outline-none border-b border-[var(--border)] pb-0.5"
                  />
                  <button onClick={() => removeOverlay(ov.id)} className="ml-2 p-1 rounded hover:bg-red-500/20 text-red-400">
                    <Trash2 size={11} />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <NumericInput label="Font Size" value={ov.fontSize} min={8} max={200} onChange={(v) => updateOverlay(ov.id, { fontSize: v })} unit="px" />
                  <div>
                    <label className="text-[9px] text-[var(--muted)]">Color</label>
                    <input type="color" value={ov.color}
                      onChange={(e) => updateOverlay(ov.id, { color: e.target.value })}
                      className="w-full h-6 rounded cursor-pointer bg-transparent border border-[var(--border)]"
                    />
                  </div>
                  <NumericInput label="X" value={Math.round(ov.x)} onChange={(v) => updateOverlay(ov.id, { x: v })} />
                  <NumericInput label="Y" value={Math.round(ov.y)} onChange={(v) => updateOverlay(ov.id, { y: v })} />
                </div>
                <InspectorSlider label="Opacity" value={Math.round(ov.opacity * 100)} min={0} max={100} unit="%" onChange={(v) => updateOverlay(ov.id, { opacity: v / 100 })} />
              </div>
            ))}
          </>
        )}

        {/* ── Keyframes tab ── */}
        {activeTab === "keyframes" && (
          <>
            <div className="text-[10px] text-[var(--muted)] pt-2 pb-3 leading-relaxed">
              Playhead is at <span className="font-mono text-[var(--fg)]">{formatTime(Math.max(0, playhead - clip.startTime))}</span> in this clip.
              Click a button to add a keyframe at the current position.
            </div>

            {(["volume", "opacity", "posX", "posY"] as const).map((prop) => {
              const kfs = clip.keyframes?.[prop] ?? []
              const label = prop === "volume" ? "Volume" : prop === "opacity" ? "Opacity" : prop === "posX" ? "X Pos" : "Y Pos"
              return (
                <div key={prop} className="mb-4">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-semibold text-[var(--fg)]">{label}</span>
                    <button
                      onClick={() => addKeyframe(prop)}
                      className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-[var(--accent)] text-white hover:opacity-80 transition-opacity"
                      title={`Add keyframe for ${label} at current playhead`}
                    >
                      <Diamond size={9} /> Add KF
                    </button>
                  </div>

                  {kfs.length === 0 ? (
                    <p className="text-[10px] text-[var(--muted)]">No keyframes. Constant value.</p>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {kfs.map((kf) => (
                        <div key={kf.time} className="flex items-center gap-2 bg-[var(--surface)] rounded px-2 py-1">
                          <Diamond size={8} className="text-[var(--accent)] flex-shrink-0" />
                          <span className="font-mono text-[10px] text-[var(--muted)] flex-shrink-0">
                            {formatTime(kf.time)}
                          </span>
                          <input
                            type="number"
                            value={kf.value.toFixed(3)}
                            step={0.01}
                            onChange={(e) => {
                              const updated = (clip!.keyframes?.[prop] ?? []).map((k) =>
                                Math.abs(k.time - kf.time) < 0.01 ? { ...k, value: Number(e.target.value) } : k
                              )
                              update({ keyframes: { ...clip!.keyframes, [prop]: updated } })
                            }}
                            className="flex-1 text-xs bg-transparent text-[var(--fg)] outline-none font-mono text-right"
                          />
                          <button
                            onClick={() => removeKeyframe(prop, kf.time)}
                            className="p-0.5 rounded hover:bg-red-500/20 text-red-400 flex-shrink-0"
                          >
                            <Trash2 size={9} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </>
        )}
      </div>
    </aside>
  )
}
