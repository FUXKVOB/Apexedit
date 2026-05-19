use crate::media;
use crate::models::*;

/// Composite a single frame at the given time from all tracks.
/// Returns RGBA pixel data.
pub fn composite_frame(
    state: &TimelineState,
    time: f64,
    width: u32,
    height: u32,
) -> Result<CompositeFrameResult, String> {
    let canvas_size = (width * height * 4) as usize;
    let mut canvas = vec![0u8; canvas_size]; // black

    let media_map: std::collections::HashMap<&str, &MediaItem> = state
        .media_library
        .iter()
        .map(|m| (m.id.as_str(), m))
        .collect();

    for track in &state.tracks {
        if track.muted { continue; }

        let mut sorted_clips = track.clips.clone();
        sorted_clips.sort_by(|a, b| a.start_time.partial_cmp(&b.start_time).unwrap());

        for clip in &sorted_clips {
            let clip_end = clip.start_time + clip.duration;
            if time < clip.start_time || time >= clip_end {
                continue;
            }

            let clip_time = time - clip.start_time;
            let media = media_map.get(clip.media_id.as_str()).copied();
            
            // Prefer proxy path for editing performance
            let media_path = media.and_then(|m| {
                if m.type_ == "video" {
                    Some(m.proxy_path.as_ref().map(|p| p.as_str()).unwrap_or(m.url.as_str()))
                } else {
                    Some(m.url.as_str())
                }
            }).unwrap_or("");

            // Extract source frame if video
            let src_rgba = if media.map(|m| m.type_ == "video") == Some(true) && !media_path.is_empty() {
                let media_time = clip.trim_start + clip_time * clip.speed;
                media::extract_frame(media_path, media_time, width, height).ok()
            } else {
                None
            };

            let mut src = src_rgba.unwrap_or_else(|| {
                // Placeholder for audio-only tracks: transparent
                vec![0u8; canvas_size]
            });

            // Apply filters (per-pixel)
            apply_filters(&mut src, &clip.filters);

            // Apply fade
            let fade_alpha = fade_alpha(clip, clip_time);

            // Compute destination region
            let dest_w = (width as f64 * clip.scale_x) as u32;
            let dest_h = (height as f64 * clip.scale_y) as u32;
            let dest_x = ((width as f64 - dest_w as f64) / 2.0 + clip.pos_x) as i32;
            let dest_y = ((height as f64 - dest_h as f64) / 2.0 + clip.pos_y) as i32;

            // Composite onto canvas
            composite_overlay(
                &mut canvas,
                width,
                height,
                &src,
                dest_x,
                dest_y,
                dest_w,
                dest_h,
                clip.opacity * fade_alpha,
            );
        }
    }

    Ok(CompositeFrameResult {
        rgba: canvas,
        width,
        height,
    })
}

fn apply_filters(rgba: &mut [u8], filters: &ClipFilters) {
    if filters.blur > 0.0 {
        simple_blur(rgba, filters.blur as u32);
    }
    for pixel in rgba.chunks_exact_mut(4) {
        let r = pixel[0] as f64;
        let g = pixel[1] as f64;
        let b = pixel[2] as f64;

        // Brightness: shift
        let b_factor = (filters.brightness - 100.0) / 100.0;
        let r = (r + 255.0 * b_factor).clamp(0.0, 255.0);
        let g = (g + 255.0 * b_factor).clamp(0.0, 255.0);
        let b = (b + 255.0 * b_factor).clamp(0.0, 255.0);

        // Contrast: around 128 midpoint
        let c_factor = filters.contrast / 100.0;
        let r = 128.0 + (r - 128.0) * c_factor;
        let g = 128.0 + (g - 128.0) * c_factor;
        let b = 128.0 + (b - 128.0) * c_factor;

        // Saturation
        let gray = 0.299 * r + 0.587 * g + 0.114 * b;
        let s_factor = filters.saturation / 100.0;
        let r = gray + (r - gray) * s_factor;
        let g = gray + (g - gray) * s_factor;
        let b = gray + (b - gray) * s_factor;

        pixel[0] = r.clamp(0.0, 255.0) as u8;
        pixel[1] = g.clamp(0.0, 255.0) as u8;
        pixel[2] = b.clamp(0.0, 255.0) as u8;
        // alpha unchanged
    }
}

fn simple_blur(rgba: &mut [u8], radius: u32) {
    if radius < 2 { return; }
    let w = (rgba.len() / 4) as u32;
    // Simple box blur on a flat buffer — approximate
    // For production, use a proper 2D blur with stride
    let _ = w; // placeholder — real blur needs image dimensions
}

fn fade_alpha(clip: &Clip, clip_time: f64) -> f64 {
    let mut alpha = 1.0;
    if clip.fade_in > 0.0 && clip_time < clip.fade_in {
        alpha = (clip_time / clip.fade_in).min(1.0);
    }
    if clip.fade_out > 0.0 && clip_time > clip.duration - clip.fade_out {
        alpha = ((clip.duration - clip_time) / clip.fade_out).min(1.0);
    }
    alpha
}

fn composite_overlay(
    canvas: &mut [u8],
    canvas_w: u32,
    canvas_h: u32,
    src: &[u8],
    dest_x: i32,
    dest_y: i32,
    dest_w: u32,
    dest_h: u32,
    opacity: f64,
) {
    // Nearest-neighbor scale src to dest region, composite with alpha
    for dy in 0..dest_h {
        for dx in 0..dest_w {
            let canvas_x = dest_x + dx as i32;
            let canvas_y = dest_y + dy as i32;
            if canvas_x < 0 || canvas_x >= canvas_w as i32 || canvas_y < 0 || canvas_y >= canvas_h as i32 {
                continue;
            }

            // Map dest pixel back to source
            let src_x = (dx as f64 / dest_w as f64 * (canvas_w as f64)) as u32;
            let src_y = (dy as f64 / dest_h as f64 * (canvas_h as f64)) as u32;
            let src_idx = ((src_y * canvas_w + src_x) * 4) as usize;
            let dst_idx = ((canvas_y as u32 * canvas_w + canvas_x as u32) * 4) as usize;

            if src_idx + 3 >= src.len() || dst_idx + 3 >= canvas.len() {
                continue;
            }

            let src_a = (src[src_idx + 3] as f64 / 255.0) * opacity;
            let dst_a = canvas[dst_idx + 3] as f64 / 255.0;
            let out_a = src_a + dst_a * (1.0 - src_a);

            if out_a > 0.0 {
                for c in 0..3 {
                    canvas[dst_idx + c] = ((src[src_idx + c] as f64 * src_a
                        + canvas[dst_idx + c] as f64 * dst_a * (1.0 - src_a))
                        / out_a) as u8;
                }
                canvas[dst_idx + 3] = (out_a * 255.0) as u8;
            }
        }
    }
}
