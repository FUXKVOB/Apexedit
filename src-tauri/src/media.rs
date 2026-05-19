use crate::export::resolve_ffmpeg;
use base64::Engine;
use std::process::{Command, Stdio};
use std::path::Path;

#[derive(Debug, Clone, serde::Serialize)]
pub struct MediaProbeResult {
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub has_video: bool,
    pub has_audio: bool,
    pub thumbnails: Vec<String>, // base64 JPEG data URLs
    pub proxy_path: Option<String>,
}

/// Probe a media file for metadata, thumbnails, and generate/find a proxy.
pub fn probe_media(path: &str, thumb_count: u32) -> Result<MediaProbeResult, String> {
    let ffmpeg = resolve_ffmpeg()?;
    let duration = probe_duration(path, &ffmpeg).unwrap_or(10.0);
    let (width, height, has_video) = probe_resolution(path, &ffmpeg);
    let has_audio = probe_has_audio(path, &ffmpeg);
    let raw_thumbs = extract_thumbnails(path, thumb_count).unwrap_or_default();
    let engine = base64::engine::general_purpose::STANDARD;
    let thumbnails: Vec<String> = raw_thumbs
        .iter()
        .map(|bytes| format!("data:image/jpeg;base64,{}", engine.encode(bytes)))
        .collect();

    // Proxy generation
    let proxy_path = if has_video {
        generate_proxy(path, &ffmpeg).ok()
    } else {
        None
    };

    Ok(MediaProbeResult { duration, width, height, has_video, has_audio, thumbnails, proxy_path })
}

/// Generate a low-resolution proxy file (360p, low bitrate) for smoother editing.
pub fn generate_proxy(path: &str, ffmpeg: &str) -> Result<String, String> {
    let path_obj = Path::new(path);
    let stem = path_obj.file_stem().and_then(|s| s.to_str()).unwrap_or("proxy");
    let _ext = path_obj.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
    let proxy_filename = format!("{}_proxy.mp4", stem);
    
    // Use AppData for proxies
    let app_data = std::env::var("APPDATA").map_err(|e| e.to_string())?;
    let proxy_dir = Path::new(&app_data).join("Apexedit").join("proxies");
    std::fs::create_dir_all(&proxy_dir).map_err(|e| e.to_string())?;
    let proxy_path = proxy_dir.join(proxy_filename);
    let proxy_path_str = proxy_path.to_str().ok_or("Invalid proxy path")?;

    if proxy_path.exists() {
        return Ok(proxy_path_str.to_string());
    }

    // Generate 360p proxy: fast-start, low bitrate, h264
    let status = Command::new(ffmpeg)
        .args([
            "-i", path,
            "-vf", "scale=640:-2",
            "-c:v", "libx264",
            "-crf", "28",
            "-preset", "ultrafast",
            "-c:a", "aac",
            "-b:a", "64k",
            "-movflags", "+faststart",
            "-y",
            proxy_path_str,
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("ffmpeg proxy spawn: {}", e))?;

    if status.success() {
        Ok(proxy_path_str.to_string())
    } else {
        Err("ffmpeg proxy generation failed".into())
    }
}

fn probe_resolution(path: &str, ffmpeg: &str) -> (u32, u32, bool) {
    let probe = ffmpeg.replace("ffmpeg", "ffprobe");
    let output = Command::new(&probe)
        .args([
            "-v", "error",
            "-select_streams", "v:0",
            "-show_entries", "stream=width,height",
            "-of", "csv=p=0",
            path,
        ])
        .output()
        .or_else(|_| {
            Command::new(ffmpeg)
                .args(["-i", path])
                .stderr(Stdio::piped())
                .output()
        });
    match output {
        Ok(out) => {
            let text = String::from_utf8_lossy(&out.stdout);
            if let Some(line) = text.lines().next() {
                let parts: Vec<&str> = line.split(',').collect();
                if parts.len() == 2 {
                    if let (Ok(w), Ok(h)) = (parts[0].trim().parse::<u32>(), parts[1].trim().parse::<u32>()) {
                        return (w, h, true);
                    }
                }
            }
            // Fallback: parse ffmpeg stderr for Stream #0:0: Video: ... 1920x1080
            let stderr = String::from_utf8_lossy(&out.stderr);
            for line in stderr.lines() {
                if line.contains("Video:") && line.contains('x') {
                    if let Some(part) = line.split("Video:").nth(1) {
                        for word in part.split(|c: char| c.is_whitespace() || c == ',') {
                            if let Some(x) = word.find('x') {
                                if let (Ok(w), Ok(h)) = (word[..x].parse::<u32>(), word[x+1..].parse::<u32>()) {
                                    if w > 0 && h > 0 && w < 10000 && h < 10000 {
                                        return (w, h, true);
                                    }
                                }
                            }
                        }
                    }
                }
            }
            (0, 0, false)
        }
        Err(_) => (0, 0, false),
    }
}

fn probe_has_audio(path: &str, ffmpeg: &str) -> bool {
    let probe = ffmpeg.replace("ffmpeg", "ffprobe");
    let output = Command::new(&probe)
        .args([
            "-v", "error",
            "-select_streams", "a:0",
            "-show_entries", "stream=index",
            "-of", "csv=p=0",
            path,
        ])
        .output();
    match output {
        Ok(out) => !out.stdout.is_empty(),
        Err(_) => false,
    }
}

/// Extract JPEG thumbnail frames from a video/audio file using ffmpeg CLI.
/// Spawns `ffmpeg -i <path> -vf "fps=1/<step>,scale=160:90" -frames:v <count> -f image2pipe -vcodec mjpeg -`
pub fn extract_thumbnails(path: &str, count: u32) -> Result<Vec<Vec<u8>>, String> {
    let ffmpeg = resolve_ffmpeg()?;
    let count = count.max(1);

    // Probe duration first so we can space thumbnails evenly
    let duration = probe_duration(path, &ffmpeg).unwrap_or(10.0);
    let step = (duration / count as f64).max(0.5);

    // For image files, just open directly
    if let Ok(img) = image::open(path) {
        let thumb = img.thumbnail(160, 90);
        let mut buf = std::io::Cursor::new(Vec::new());
        thumb
            .write_to(&mut buf, image::ImageFormat::Jpeg)
            .map_err(|e| format!("JPEG encode: {}", e))?;
        let frame = buf.into_inner();
        return Ok(std::iter::repeat(frame).take(count as usize).collect());
    }

    let mut child = Command::new(&ffmpeg)
        .args([
            "-i", path,
            "-vf", &format!("fps=1/{:.3},scale=160:90", step),
            "-frames:v", &count.to_string(),
            "-f", "image2pipe",
            "-vcodec", "mjpeg",
            "-q:v", "5",
            "-",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("ffmpeg spawn: {}", e))?;

    let stdout = child.stdout.take().unwrap();
    let parser = jpeg_parser(stdout);
    let thumbs = parser.take(count as usize).collect::<Vec<_>>();

    child.wait().ok();

    if thumbs.is_empty() {
        return Err("ffmpeg produced no thumbnails".into());
    }
    Ok(thumbs)
}

/// Parse consecutive JPEG frames from a byte reader by scanning for SOI markers (0xFFD8).
fn jpeg_parser<R: std::io::Read>(
    reader: R,
) -> impl Iterator<Item = Vec<u8>> {
    let mut buf = Vec::new();
    let mut reader = reader;
    let _ = std::io::Read::read_to_end(&mut reader, &mut buf);

    let mut frames: Vec<Vec<u8>> = Vec::new();
    let mut start = None;

    for i in 0..buf.len().saturating_sub(1) {
        if buf[i] == 0xFF && buf[i + 1] == 0xD8 {
            if let Some(prev) = start {
                frames.push(buf[prev..i].to_vec());
            }
            start = Some(i);
        }
    }
    if let Some(s) = start {
        frames.push(buf[s..].to_vec());
    }

    frames.into_iter()
}

/// Probe media duration using ffprobe or ffmpeg.
fn probe_duration(path: &str, ffmpeg: &str) -> Option<f64> {
    let probe = ffmpeg.replace("ffmpeg", "ffprobe");
    let args = ["-v", "error", "-show_entries", "format=duration",
                 "-of", "default=noprint_wrappers=1:nokey=1", path];

    // Try ffprobe first
    let output = Command::new(&probe)
        .args(&args)
        .output()
        .or_else(|_| Command::new(ffmpeg)
            .args(["-i", path, "-f", "null", "-"])
            .stderr(Stdio::piped())
            .output());

    match output {
        Ok(out) => {
            let text = String::from_utf8_lossy(&out.stdout);
            if let Ok(dur) = text.trim().parse::<f64>() {
                return Some(dur);
            }
            // Parse ffmpeg stderr as fallback: "Duration: 00:01:23.45"
            let stderr = String::from_utf8_lossy(&out.stderr);
            if let Some(line) = stderr.lines().find(|l| l.contains("Duration:")) {
                if let Some(part) = line.split("Duration:").nth(1) {
                    let part = part.trim().split(',').next().unwrap_or("0");
                    let hms: Vec<f64> = part.split(':')
                        .filter_map(|s| s.parse::<f64>().ok())
                        .collect();
                    if hms.len() == 3 {
                        return Some(hms[0] * 3600.0 + hms[1] * 60.0 + hms[2]);
                    }
                }
            }
            None
        }
        Err(_) => None,
    }
}

/// Extract waveform amplitude data from an audio file using ffmpeg.
/// Decodes to f32le PCM and computes RMS per bucket.
pub fn extract_waveform(path: &str, samples: u32) -> Result<Vec<f32>, String> {
    let ffmpeg = resolve_ffmpeg()?;
    let samples = samples.max(16) as usize;

    let output = Command::new(&ffmpeg)
        .args([
            "-i", path,
            "-f", "f32le",
            "-acodec", "pcm_f32le",
            "-ac", "1",
            "-ar", "22050",
            "-",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .map_err(|e| format!("ffmpeg waveform spawn: {}", e))?;

    let raw = output.stdout;
    if raw.is_empty() {
        return Err("ffmpeg produced no audio data".into());
    }

    // Interpret bytes as f32 samples
    let samples_f32: &[f32] = unsafe {
        std::slice::from_raw_parts(
            raw.as_ptr() as *const f32,
            raw.len() / 4,
        )
    };

    if samples_f32.is_empty() {
        return Err("no audio samples decoded".into());
    }

    let bucket_size = samples_f32.len() / samples;
    let bucket_size = bucket_size.max(1);

    let waveform: Vec<f32> = samples_f32
        .chunks(bucket_size)
        .take(samples)
        .map(|chunk| {
            let rms = chunk.iter().map(|s| s * s).sum::<f32>() / chunk.len() as f32;
            (rms.sqrt() as f64 * 2.0).clamp(0.0, 1.0) as f32
        })
        .collect();

    Ok(waveform)
}

/// Extract a single RGBA frame from video at a given timestamp using ffmpeg.
pub fn extract_frame(path: &str, time_secs: f64, width: u32, height: u32) -> Result<Vec<u8>, String> {
    let ffmpeg = resolve_ffmpeg()?;
    let out_w = width.max(32).min(3840);
    let out_h = height.max(32).min(2160);
    let pix_fmt = "rgba";

    let output = Command::new(&ffmpeg)
        .args([
            "-ss", &format!("{:.3}", time_secs),
            "-i", path,
            "-vframes", "1",
            "-f", "rawvideo",
            "-pix_fmt", pix_fmt,
            "-s", &format!("{}x{}", out_w, out_h),
            "-",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .map_err(|e| format!("ffmpeg frame extract spawn: {}", e))?;

    let expected = (out_w * out_h * 4) as usize;
    if output.stdout.len() < expected {
        return Err(format!(
            "ffmpeg returned {} bytes, expected {}", output.stdout.len(), expected
        ));
    }

    Ok(output.stdout[..expected].to_vec())
}
