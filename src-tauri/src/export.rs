use crate::models::*;

/// Find ffmpeg: check PATH first, then bundled resource dir.
pub fn resolve_ffmpeg() -> Result<String, String> {
    // Check PATH via `which` crate
    if let Ok(path) = which::which("ffmpeg") {
        return Ok(path.to_string_lossy().to_string());
    }
    // Fallback: bundled in resource dir
    #[cfg(target_os = "windows")]
    {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                let bundled = dir.join("ffmpeg.exe");
                if bundled.exists() {
                    return Ok(bundled.to_string_lossy().to_string());
                }
            }
        }
    }
    Err("ffmpeg not found in PATH or bundled resources".into())
}

/// Check if ffmpeg is available on the system
pub fn check_ffmpeg() -> FfmpegInfo {
    match resolve_ffmpeg() {
        Ok(path) => {
            let output = std::process::Command::new(&path)
                .arg("-version")
                .output();
            match output {
                Ok(out) => {
                    let version = String::from_utf8_lossy(&out.stdout)
                        .lines()
                        .next()
                        .unwrap_or("unknown")
                        .to_string();
                    FfmpegInfo {
                        available: true,
                        version,
                        path,
                    }
                }
                Err(_) => FfmpegInfo {
                    available: false,
                    version: String::new(),
                    path,
                },
            }
        }
        Err(_) => FfmpegInfo {
            available: false,
            version: String::new(),
            path: String::new(),
        },
    }
}

/// Encode video frames into a file using system ffmpeg pipe.
/// Falls back to writing a raw frame dump if ffmpeg is unavailable.
pub fn encode_video<F: Fn(u64, u64)>(
    format: &str,
    output_path: &str,
    width: u32,
    height: u32,
    bitrate: u32,
    fps: u32,
    frames: Vec<FrameData>,
    on_progress: F,
) -> Result<String, String> {
    let ffmpeg_info = check_ffmpeg();
    let total = frames.len() as u64;

    if ffmpeg_info.available {
        encode_via_ffmpeg(format, output_path, width, height, bitrate, fps, frames, total, on_progress)
    } else {
        encode_fallback(format, output_path, width, height, frames, total, on_progress)
    }
}

fn encode_via_ffmpeg<F: Fn(u64, u64)>(
    format: &str,
    output_path: &str,
    width: u32,
    height: u32,
    bitrate: u32,
    fps: u32,
    frames: Vec<FrameData>,
    total: u64,
    on_progress: F,
) -> Result<String, String> {
    let codec = match format {
        "webm-vp9" => "libvpx-vp9",
        "webm-vp8" => "libvpx",
        "mp4" => "libx264",
        _ => "libx264",
    };

    let ext = match format {
        "webm-vp9" | "webm-vp8" => "webm",
        "mp4" => "mp4",
        _ => "mkv",
    };

    let final_path = if output_path.ends_with(&format!(".{}", ext)) {
        output_path.to_string()
    } else {
        format!("{}.{}", output_path, ext)
    };

    let mut child = std::process::Command::new("ffmpeg")
        .args([
            "-y",
            "-f", "rawvideo",
            "-pix_fmt", "rgba",
            "-s", &format!("{}x{}", width, height),
            "-r", &fps.to_string(),
            "-i", "-",
            "-c:v", codec,
            "-b:v", &bitrate.to_string(),
            "-pix_fmt", "yuv420p",
            &final_path,
        ])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to spawn ffmpeg: {}", e))?;

    let mut stdin = child.stdin.take().unwrap();

    use std::io::Write;
    for (i, frame) in frames.iter().enumerate() {
        stdin
            .write_all(&frame.rgba)
            .map_err(|e| format!("Failed to write frame data: {}", e))?;
        on_progress(i as u64 + 1, total);
    }

    drop(stdin);
    child
        .wait()
        .map_err(|e| format!("ffmpeg process error: {}", e))?;

    Ok(final_path)
}

/// Fallback: write frames as individual PNG files when ffmpeg is unavailable.
fn encode_fallback<F: Fn(u64, u64)>(
    _format: &str,
    output_path: &str,
    width: u32,
    height: u32,
    frames: Vec<FrameData>,
    total: u64,
    on_progress: F,
) -> Result<String, String> {
    let dir = format!("{}_frames", output_path);
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create output directory: {}", e))?;

    let px_count = (width * height) as usize;
    for (i, frame) in frames.iter().enumerate() {
        let frame_path = format!("{}/frame_{:06}.png", dir, i);
        let rgba = &frame.rgba[..px_count.min(frame.rgba.len()) * 4];
        let img = image::RgbaImage::from_raw(width, height, rgba.to_vec())
            .ok_or("Failed to create image from frame data")?;
        let _ = img.save(&frame_path);

        on_progress(i as u64 + 1, total);
    }

    Ok(dir)
}
