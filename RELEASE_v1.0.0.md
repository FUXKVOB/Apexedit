## Apexedit v1.0.0 — Desktop Video Editor

Native desktop video editor built with Tauri 2 + Rust + React (Next.js). No browser limits — runs as a real Windows app with hardware-accelerated canvas preview and FFmpeg-powered export.

### Features

- **Multi-track timeline** — add/remove tracks, drag clips between tracks, automatic ripple
- **Canvas preview** — real-time compositing via WebGL canvas with timeline scrubbing
- **Media import** — native file picker (`@tauri-apps/plugin-dialog`), supports MP4, WebM, MKV, MOV, AVI, MP3, WAV, OGG and more
- **Clip trimming** — drag left/right trim handles on any clip
- **Drag & drop** — drag media from library to timeline, reorder clips visually
- **Undo/Redo** — 50-step history (Ctrl+Z / Ctrl+Shift+Z)
- **Hotkeys** — Space (play/pause), Delete (remove clip), C (split), I/O (in/out points), J/K/L (jog shuttle)
- **Export**:
  - **Quick mode**: real-time canvas capture via MediaRecorder (WebM VP8/VP9)
  - **FFmpeg mode**: frame-by-frame rendering + FFmpeg encoding (H.264, H.265/HEVC, VP9, AV1)
  - Bitrate control (4–40 Mbps), resolution (480p → 4K), FPS (24/30/60/120)
- **Audio playback** — multi-clip audio mixer via rodio with play/pause/seek/volume
- **Frame-by-frame extraction** — extract RGBA frames from any media via ffmpeg
- **Waveform preview** — audio waveform visualization on timeline clips
- **Keyframe animation** — per-property keyframes for volume, opacity, position
- **Fade in/out** — per-clip fade transitions
- **Transitions** — fade, dissolve, wipe-left, wipe-right
- **Filters** — brightness, contrast, saturation, blur per clip
- **Frameless window** — custom titlebar with drag region, minimize/maximize/close
- **Auto-save** — project state saved to AppData every 30 seconds
- **Snap to grid** — automatic snapping when moving clips

### Installation

**Windows:**
- `Apexedit_1.0.0_x64-setup.exe` — NSIS installer
- `Apexedit_1.0.0_x64_en-US.msi` — MSI installer
- Or run `apexedit.exe` standalone (portable)

### Requirements

- Windows 10+
- FFmpeg in PATH (optional, for FFmpeg export mode)

### Built with

- [Tauri 2](https://v2.tauri.app)
- Rust (tokio, serde, rodio, image, symphonia)
- Next.js 16 (React, TypeScript)
- Zustand 5
