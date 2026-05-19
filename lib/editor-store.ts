"use client"

import { useSyncExternalStore, useCallback } from "react"
import { produce } from "immer"
import { invoke, isTauri } from "./tauri"
import type { Clip, MediaItem, TimelineState, ClipUpdate } from "./video-editor/types"

// ── Shared store (singleton) ──────────────────────────────────────────────

const DEFAULT_STATE: TimelineState = {
  tracks: [], mediaLibrary: [], playhead: 0, duration: 60,
  isPlaying: false, zoom: 80, selectedClipId: null,
  selectedClipIds: [], selectedTrackId: null,
  snapToGrid: true, gridSize: 1, inPoint: null, outPoint: null,
  previewZoom: 1, canUndo: false, canRedo: false,
}

let cachedState: TimelineState = DEFAULT_STATE
const listeners = new Set<() => void>()
function notify() { listeners.forEach((l) => l()) }

export function subscribeToStore(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

function getSnapshot() { return cachedState }

async function pullState() {
  try {
    cachedState = await invoke<TimelineState>("editor_get_state")
    notify()
  } catch { /* outside Tauri */ }
}

type EditorEvent = 
  | { type: "FullState", payload: TimelineState }
  | { type: "PlayheadMoved", payload: number }
  | { type: "PlayingChanged", payload: boolean }
  | { type: "ClipMoved", payload: { clipId: string, startTime: number, trackId: string } }
  | { type: "ClipUpdated", payload: ClipUpdate }
  | { type: "ClipAdded", payload: Clip }
  | { type: "ClipRemoved", payload: string }
  | { type: "TrackAdded", payload: any }
  | { type: "TrackRemoved", payload: string }
  | { type: "MediaAdded", payload: MediaItem }
  | { type: "MediaRemoved", payload: string }
  | { type: "UndoRedoAvailable", payload: { can_undo: boolean, can_redo: boolean } };

async function setupEventListener() {
  if (!isTauri) return
  const { listen } = await import("@tauri-apps/api/event")
  
  await listen<EditorEvent>("editor-event", (event) => {
    const { type, payload } = event.payload
    
    cachedState = produce(cachedState, (draft) => {
      switch (type) {
        case "FullState":
          return payload as TimelineState
        case "PlayheadMoved":
          draft.playhead = payload as number
          break
        case "PlayingChanged":
          draft.isPlaying = payload as boolean
          break
        case "ClipMoved": {
          const { clipId, startTime, trackId } = payload as any
          // Remove from old track
          for (const track of draft.tracks) {
            const idx = track.clips.findIndex(c => c.id === clipId)
            if (idx !== -1) {
              const [clip] = track.clips.splice(idx, 1)
              clip.startTime = startTime
              clip.trackId = trackId
              // Add to new track
              const targetTrack = draft.tracks.find(t => t.id === trackId)
              if (targetTrack) targetTrack.clips.push(clip)
              break
            }
          }
          break
        }
        case "ClipUpdated": {
          const up = payload as ClipUpdate
          for (const track of draft.tracks) {
            const clip = track.clips.find(c => c.id === up.clip_id)
            if (clip) {
              Object.assign(clip, up)
              // If it's a move/trim, also handle rename or complex fields
              if (up.start_time !== undefined) clip.startTime = up.start_time
              if (up.trim_start !== undefined) clip.trimStart = up.trim_start
              if (up.trim_end !== undefined) clip.trimEnd = up.trim_end
              break
            }
          }
          break
        }
        case "ClipAdded":
          const newClip = payload as Clip
          const track = draft.tracks.find(t => t.id === newClip.trackId)
          if (track) track.clips.push(newClip)
          break
        case "ClipRemoved":
          for (const track of draft.tracks) {
            track.clips = track.clips.filter(c => c.id !== payload)
          }
          break
        case "TrackAdded":
          draft.tracks.push(payload as any)
          break
        case "TrackRemoved":
          draft.tracks = draft.tracks.filter(t => t.id !== payload)
          break
        case "MediaAdded":
          if (!draft.mediaLibrary) draft.mediaLibrary = []
          draft.mediaLibrary.push(payload as MediaItem)
          break
        case "MediaRemoved":
          if (draft.mediaLibrary) {
            draft.mediaLibrary = draft.mediaLibrary.filter(m => m.id !== payload)
          }
          break
        case "UndoRedoAvailable":
          const { can_undo, can_redo } = payload as any
          draft.canUndo = can_undo
          draft.canRedo = can_redo
          break
      }
    })
    notify()
  })
}

function buildUpdates(clipId: string, p: Record<string, unknown>) {
  return { clipId, ...p }
}

// ── Hook ──────────────────────────────────────────────────────────────────

export function useEditorStore() {
  const state = useSyncExternalStore(subscribeToStore, getSnapshot, getSnapshot)

  const call = useCallback(async (cmd: string, args?: Record<string, unknown>) => {
    try { 
      await invoke(cmd, args) 
      // We no longer pullState() here because we rely on events
    } catch (e) { 
      console.error(`Error calling ${cmd}:`, e)
      // On error, maybe pull state to be safe
      await pullState()
    }
  }, [])

  const addMedia = useCallback((item: MediaItem) => call("editor_add_media", { item }), [call])
  const removeMedia = useCallback((id: string) => call("editor_remove_media", { id }), [call])
  const addTrack = useCallback((type: string) => call("editor_add_track", { type }), [call])
  const removeTrack = useCallback((id: string) => call("editor_remove_track", { id }), [call])
  const addClip = useCallback((clip: Clip) => call("editor_add_clip", { clip }), [call])
  const removeClip = useCallback((clipId: string) => call("editor_remove_clip", { clipId }), [call])
  const updateClip = useCallback((clipId: string, updates: Record<string, unknown>) =>
    call("editor_update_clip", buildUpdates(clipId, updates)), [call])
  const moveClip = useCallback((clipId: string, newStartTime: number, newTrackId: string) =>
    call("editor_move_clip", { clipId, newStartTime, newTrackId }), [call])
  const splitClip = useCallback((clipId: string, atTime: number) =>
    call("editor_split_clip", { clipId, atTime }), [call])
  const trimClip = useCallback((clipId: string, trimStart: number, trimEnd: number) =>
    call("editor_trim_clip", { clipId, trimStart, trimEnd }), [call])
  const setPlayhead = useCallback((time: number) => call("editor_set_playhead", { time }), [call])
  const setPlaying = useCallback((playing: boolean) => call("editor_set_playing", { playing }), [call])
  const setZoom = useCallback((zoom: number) => call("editor_set_zoom", { zoom }), [call])
  const setPreviewZoom = useCallback((zoom: number) => call("editor_set_preview_zoom", { zoom }), [call])
  const selectClip = useCallback((clipId: string | null) => call("editor_select_clip", { clipId }), [call])
  const selectClips = useCallback((clipIds: string[]) => call("editor_select_clips", { clipIds }), [call])
  const selectTrack = useCallback((trackId: string | null) => call("editor_select_track", { trackId }), [call])
  const setInPoint = useCallback((time: number | null) => call("editor_set_in_point", { time }), [call])
  const setOutPoint = useCallback((time: number | null) => call("editor_set_out_point", { time }), [call])
  const undo = useCallback(() => call("editor_undo"), [call])
  const redo = useCallback(() => call("editor_redo"), [call])
  const addMediaToTimeline = useCallback((mediaId: string) => call("editor_add_media_to_timeline", { mediaId }), [call])

  return {
    tracks: state.tracks,
    mediaLibrary: state.mediaLibrary ?? [],
    playhead: state.playhead,
    duration: state.duration,
    isPlaying: state.isPlaying,
    zoom: state.zoom,
    selectedClipId: state.selectedClipId,
    selectedClipIds: state.selectedClipIds ?? [],
    selectedTrackId: state.selectedTrackId,
    snapToGrid: state.snapToGrid,
    gridSize: state.gridSize,
    inPoint: state.inPoint,
    outPoint: state.outPoint,
    previewZoom: state.previewZoom,
    canUndo: state.canUndo,
    canRedo: state.canRedo,
    addMedia, removeMedia,
    addTrack, removeTrack,
    addClip, removeClip, updateClip, moveClip, splitClip, trimClip,
    setPlayhead, setPlaying, setZoom, setPreviewZoom,
    selectClip, selectClips, selectTrack,
    setInPoint, setOutPoint,
    undo, redo,
    addMediaToTimeline,
  }
}

// Init
pullState()
setupEventListener()
