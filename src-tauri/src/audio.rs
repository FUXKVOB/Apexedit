use crate::models::*;
use crossbeam_channel::{Receiver, Sender, unbounded};
use rodio::{Decoder, OutputStream, Sink, Source};
use std::fs::File;
use std::io::BufReader;
use std::sync::{Arc, Mutex};
use std::thread;

pub struct AudioEngine {
    pub command_tx: Sender<AudioCommand>,
    pub state: Arc<Mutex<AudioState>>,
}

impl AudioEngine {
    pub fn new() -> Self {
        let (cmd_tx, cmd_rx) = unbounded();
        let state = Arc::new(Mutex::new(AudioState {
            is_playing: false,
            current_time: 0.0,
        }));

        let st = state.clone();
        thread::spawn(move || run_audio_thread(cmd_rx, st));

        Self { command_tx: cmd_tx, state }
    }

    pub fn send(&self, cmd: AudioCommand) -> Result<(), String> {
        self.command_tx.send(cmd).map_err(|e| format!("audio cmd: {}", e))
    }
}

fn run_audio_thread(cmd_rx: Receiver<AudioCommand>, state: Arc<Mutex<AudioState>>) {
    let (_stream, stream_handle) = match OutputStream::try_default() {
        Ok(s) => s,
        Err(e) => { eprintln!("audio: no output: {}", e); return; }
    };

    let mut sink: Option<Sink> = None;

    loop {
        match cmd_rx.recv() {
            Ok(AudioCommand::Play { clips, start_time }) => {
                // Stop previous playback
                if let Some(s) = sink.take() { s.stop(); }

                let new_sink = Sink::try_new(&stream_handle).unwrap();
                let mut has_audio = false;

                for clip in &clips {
                    if clip.muted || clip.volume < 0.01 { continue; }
                    let file = match File::open(&clip.file_path) {
                        Ok(f) => f,
                        Err(e) => { eprintln!("audio: open {}: {}", clip.file_path, e); continue; }
                    };

                    let source = match Decoder::new(BufReader::new(file)) {
                        Ok(s) => s,
                        Err(e) => { eprintln!("audio: decode {}: {}", clip.file_path, e); continue; }
                    };

                    let vol = clip.volume;
                    let speed = clip.speed as f32;
                    let source = source
                        .amplify(vol)
                        .speed(speed);

                    // Apply trim by skipping
                    let trim_start = clip.trim_start as f32;
                    if trim_start > 0.0 {
                        let source = source.skip_duration(std::time::Duration::from_secs_f32(trim_start));
                        new_sink.append(source.convert_samples::<f32>());
                    } else {
                        new_sink.append(source.convert_samples::<f32>());
                    }

                    has_audio = true;
                }

                if has_audio {
                    sink = Some(new_sink);
                }

                if let Ok(mut s) = state.lock() {
                    s.is_playing = has_audio;
                    s.current_time = start_time;
                }
            }

            Ok(AudioCommand::Stop) => {
                if let Some(s) = sink.take() { s.stop(); }
                if let Ok(mut s) = state.lock() {
                    s.is_playing = false;
                    s.current_time = 0.0;
                }
            }

            Ok(AudioCommand::Pause) => {
                if let Some(ref s) = sink { s.pause(); }
                if let Ok(mut s) = state.lock() { s.is_playing = false; }
            }

            Ok(AudioCommand::Seek { time }) => {
                if let Ok(mut s) = state.lock() { s.current_time = time; }
            }

            Ok(AudioCommand::SetVolume { clip_id, volume }) => {
                let _ = (clip_id, volume);
            }

            Err(_) => break,
        }
    }
}
