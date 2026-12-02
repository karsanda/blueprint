// PROTOTYPE — throwaway. One terminal session: a program in a PTY, parsed by alacritty_terminal on
// a reader thread. The UI only locks the grid to draw it.
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use alacritty_terminal::event::{Event, EventListener, WindowSize};
use alacritty_terminal::grid::Dimensions;
use alacritty_terminal::sync::FairMutex;
use alacritty_terminal::term::{Config, Term};
use alacritty_terminal::vte::ansi::{Processor, Rgb, StdSyncHandler};
use futures::channel::mpsc::UnboundedSender;
use portable_pty::{CommandBuilder, MasterPty, PtySize, native_pty_system};

use crate::theme::Palette;

pub type Writer = Arc<Mutex<Box<dyn Write + Send>>>;

pub fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// What the parser hands back: answers to the program's queries go straight to its PTY,
/// everything else just means "draw again".
#[derive(Clone)]
pub struct Listener {
    writer: Writer,
    wake: Waker,
    palette: Palette,
    window_size: Arc<Mutex<WindowSize>>,
    pub title: Arc<Mutex<Option<String>>>,
}

impl EventListener for Listener {
    fn send_event(&self, event: Event) {
        match event {
            Event::PtyWrite(s) => {
                let _ = self.writer.lock().unwrap().write_all(s.as_bytes());
            }
            Event::ColorRequest(index, format) => {
                let c = self.palette.index(index);
                let reply = format(Rgb { r: c.0, g: c.1, b: c.2 });
                let _ = self.writer.lock().unwrap().write_all(reply.as_bytes());
            }
            Event::TextAreaSizeRequest(format) => {
                let reply = format(*self.window_size.lock().unwrap());
                let _ = self.writer.lock().unwrap().write_all(reply.as_bytes());
            }
            Event::Title(t) => *self.title.lock().unwrap() = Some(t),
            Event::ResetTitle => *self.title.lock().unwrap() = None,
            _ => {}
        }
        self.wake.wake();
    }
}

/// Coalesces "something changed" into at most one pending message, so a flood of output becomes
/// one redraw per frame instead of one per read.
#[derive(Clone)]
pub struct Waker {
    pending: Arc<AtomicBool>,
    tx: UnboundedSender<()>,
}

impl Waker {
    pub fn new(tx: UnboundedSender<()>) -> Self {
        Self { pending: Arc::new(AtomicBool::new(false)), tx }
    }
    pub fn wake(&self) {
        if !self.pending.swap(true, Ordering::AcqRel) {
            let _ = self.tx.unbounded_send(());
        }
    }
    /// Called by the UI right before it reads the grid.
    pub fn clear(&self) {
        self.pending.store(false, Ordering::Release);
    }
}

pub struct Size {
    pub cols: usize,
    pub rows: usize,
}
impl Dimensions for Size {
    fn total_lines(&self) -> usize {
        self.rows
    }
    fn screen_lines(&self) -> usize {
        self.rows
    }
    fn columns(&self) -> usize {
        self.cols
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Claude,
    Shell,
}

pub struct Session {
    pub term: Arc<FairMutex<Term<Listener>>>,
    pub writer: Writer,
    pub listener: Listener,
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
    pub bytes_in: Arc<AtomicUsize>,
    /// Bytes the parser has put on the grid; read under the grid's lock, so a frame knows what it shows.
    pub parsed: Arc<AtomicUsize>,
    /// When the parser last finished a read.
    pub parsed_at: Arc<Mutex<Instant>>,
    #[allow(dead_code)]
    pub exited: Arc<AtomicBool>,
    /// When the program last wrote, and when the Developer last typed, in ms since the epoch.
    pub last_output: Arc<AtomicU64>,
    pub last_input: Arc<AtomicU64>,
    pub cols: usize,
    pub rows: usize,
    pub wake: Waker,
}

impl Session {
    pub fn spawn(
        kind: Kind,
        cwd: &str,
        cols: usize,
        rows: usize,
        palette: Palette,
        wake: Waker,
    ) -> anyhow::Result<Self> {
        let pair = native_pty_system().openpty(PtySize {
            rows: rows as u16,
            cols: cols as u16,
            pixel_width: 0,
            pixel_height: 0,
        })?;
        let mut cmd = match kind {
            Kind::Claude => CommandBuilder::new("claude"),
            Kind::Shell => CommandBuilder::new(std::env::var("SHELL").unwrap_or("/bin/bash".into())),
        };
        cmd.cwd(cwd);
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd.env_remove("CLAUDECODE");
        cmd.env_remove("CLAUDE_CODE_ENTRYPOINT");
        let child = pair.slave.spawn_command(cmd)?;
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader()?;
        let writer: Writer = Arc::new(Mutex::new(pair.master.take_writer()?));

        let listener = Listener {
            writer: writer.clone(),
            wake: wake.clone(),
            palette,
            window_size: Arc::new(Mutex::new(WindowSize {
                num_lines: rows as u16,
                num_cols: cols as u16,
                cell_width: 8,
                cell_height: 18,
            })),
            title: Arc::new(Mutex::new(None)),
        };
        let config = Config { scrolling_history: 10_000, ..Config::default() };
        let term = Arc::new(FairMutex::new(Term::new(config, &Size { cols, rows }, listener.clone())));

        let bytes_in = Arc::new(AtomicUsize::new(0));
        let parsed = Arc::new(AtomicUsize::new(0));
        let parsed_at = Arc::new(Mutex::new(Instant::now()));
        let exited = Arc::new(AtomicBool::new(false));
        let last_output = Arc::new(AtomicU64::new(0));
        let last_input = Arc::new(AtomicU64::new(0));
        {
            let term = term.clone();
            let bytes_in = bytes_in.clone();
            let parsed = parsed.clone();
            let parsed_at = parsed_at.clone();
            let last_output = last_output.clone();
            let exited = exited.clone();
            let wake = wake.clone();
            std::thread::Builder::new().name("pty-reader".into()).spawn(move || {
                let mut parser: Processor<StdSyncHandler> = Processor::new();
                let mut buf = vec![0u8; 64 * 1024];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            bytes_in.fetch_add(n, Ordering::Relaxed);
                            last_output.store(now_ms(), Ordering::Relaxed);
                            {
                                let mut t = term.lock();
                                parser.advance(&mut *t, &buf[..n]);
                                parsed.fetch_add(n, Ordering::Release);
                            }
                            *parsed_at.lock().unwrap() = Instant::now();
                            wake.wake();
                        }
                    }
                }
                exited.store(true, Ordering::Release);
                parser.advance(
                    &mut *term.lock(),
                    b"\r\n\x1b[33m[process exited. Press Restart.]\x1b[0m\r\n",
                );
                wake.wake();
            })?;
        }

        Ok(Self { term, writer, listener, master: pair.master, child, bytes_in, parsed, parsed_at, exited, last_output, last_input, cols, rows, wake })
    }

    /// Keys the Developer typed: also marks the time, so their echo isn't taken for work.
    pub fn type_bytes(&self, bytes: &[u8]) {
        self.last_input.store(now_ms(), Ordering::Relaxed);
        self.write(bytes);
    }

    /// Working while the program keeps writing on its own, not just echoing what was typed.
    pub fn busy(&self) -> bool {
        let out = self.last_output.load(Ordering::Relaxed);
        let input = self.last_input.load(Ordering::Relaxed);
        now_ms().saturating_sub(out) < 900 && out.saturating_sub(input) > 350
    }

    pub fn write(&self, bytes: &[u8]) {
        let mut w = self.writer.lock().unwrap();
        let _ = w.write_all(bytes);
        let _ = w.flush();
    }

    pub fn resize(&mut self, cols: usize, rows: usize, cell_w: f32, cell_h: f32) {
        if cols == self.cols && rows == self.rows {
            return;
        }
        self.cols = cols;
        self.rows = rows;
        *self.listener.window_size.lock().unwrap() = WindowSize {
            num_lines: rows as u16,
            num_cols: cols as u16,
            cell_width: cell_w as u16,
            cell_height: cell_h as u16,
        };
        self.term.lock().resize(Size { cols, rows });
        let _ = self.master.resize(PtySize {
            rows: rows as u16,
            cols: cols as u16,
            pixel_width: (cols as f32 * cell_w) as u16,
            pixel_height: (rows as f32 * cell_h) as u16,
        });
    }

    /// Writes a workload straight into the parser, as the Electron prototype does with
    /// xterm's write(). Returns when the whole workload is parsed.
    pub fn feed_benchmark(&self, data: Arc<Vec<u8>>, done: impl FnOnce(Instant) + Send + 'static) {
        let term = self.term.clone();
        let wake = self.wake.clone();
        std::thread::spawn(move || {
            let mut parser: Processor<StdSyncHandler> = Processor::new();
            for chunk in data.chunks(64 * 1024) {
                parser.advance(&mut *term.lock(), chunk);
                wake.wake();
            }
            done(Instant::now());
            wake.wake();
        });
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.child.kill();
    }
}
