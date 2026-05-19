/** Format seconds → MM:SS:FF (frame-accurate at 30fps) */
export function formatTime(seconds: number, fps = 30): string {
  const s = Math.floor(seconds)
  const mm = String(Math.floor(s / 60)).padStart(2, "0")
  const ss = String(s % 60).padStart(2, "0")
  const ff = String(Math.floor((seconds - s) * fps)).padStart(2, "0")
  return `${mm}:${ss}:${ff}`
}

/** Snap value to grid size */
export function snapToGrid(value: number, gridSize: number): number {
  return Math.round(value / gridSize) * gridSize
}

/** Clamp value between min and max */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** Build CSS filter string from clip filters */
export function buildFilterString(filters: {
  brightness: number
  contrast: number
  saturation: number
  blur: number
}): string {
  return [
    `brightness(${filters.brightness}%)`,
    `contrast(${filters.contrast}%)`,
    `saturate(${filters.saturation}%)`,
    filters.blur > 0 ? `blur(${filters.blur}px)` : "",
  ]
    .filter(Boolean)
    .join(" ")
}

/** Generate a unique ID */
export function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/** Linear interpolation between keyframes */
export function interpolateKeyframes(
  keyframes: { time: number; value: number }[],
  time: number,
  defaultValue: number,
): number {
  if (!keyframes || keyframes.length === 0) return defaultValue
  const sorted = [...keyframes].sort((a, b) => a.time - b.time)
  if (time <= sorted[0].time) return sorted[0].value
  if (time >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1]
    if (time >= a.time && time <= b.time) {
      const t = (time - a.time) / (b.time - a.time)
      return a.value + (b.value - a.value) * t
    }
  }
  return defaultValue
}
