// PROTOTYPE — throwaway. A terminal tab's content: for Claude the column dimension line and its status,
// then the terminal grid, drawn with GPUI. The tab bar and the pane's rules are drawn by main.rs.
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use alacritty_terminal::grid::{Dimensions, Scroll};
use alacritty_terminal::index::{Column, Line, Point as GridPoint, Side};
use alacritty_terminal::selection::{Selection, SelectionType};
use alacritty_terminal::term::TermMode;
use alacritty_terminal::term::cell::Flags;
use alacritty_terminal::term::color::Colors;
use alacritty_terminal::vte::ansi::{Color, CursorShape, NamedColor};
use futures::StreamExt;
use gpui::prelude::FluentBuilder;
use gpui::*;

use crate::keys;
use crate::terminal::{Kind, Session, Waker};
use crate::theme::{self, Palette, Rgb8};
use crate::ui::{self, Status, label};

pub const FONT_FAMILY: &str = crate::ui::MONO_FONT;
/// The real app's terminal text: 14px, cells 10% taller than the font's own line.
pub const FONT_SIZE: f32 = 14.;
static STARTUP_DONE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub const LINE_HEIGHT: f32 = 1.1;

/// Counts painted terminal frames, for the top bar.
pub static PAINTS: AtomicU64 = AtomicU64::new(0);

#[derive(Clone)]
pub struct BenchRow {
    pub pane: &'static str,
    pub mb: f32,
    pub ms: u128,
    pub write_ms: u128,
    pub mbps: f32,
    pub frames: usize,
    pub long_frames: usize,
    pub worst_ms: u128,
}

pub struct BenchLog {
    pub rows: Vec<BenchRow>,
}

struct BenchRun {
    t0: Instant,
    parsed: Arc<Mutex<Option<Instant>>>,
    shown: Option<Instant>,
    last_frame: Instant,
    frames: usize,
    long_frames: usize,
    worst: Duration,
    last_busy: Duration,
}

/// The same workload as the Electron prototype: about 6 MB of coloured, wide-character lines.
pub fn workload() -> &'static Arc<Vec<u8>> {
    static W: OnceLock<Arc<Vec<u8>>> = OnceLock::new();
    W.get_or_init(|| {
        let words = ["alpha", "beta", "δέλτα", "中文字符", "emoji 🚀", "✔ done", "→ next", "naïve café"];
        let mut s = String::new();
        let mut chars = 0usize;
        let mut i = 0usize;
        while chars < 6_000_000 {
            let line = format!(
                "\x1b[2m{:>6}\x1b[0m \x1b[{}m{}\x1b[0m \x1b[38;5;{}m{}\x1b[0m \x1b[38;2;{};{};200mtruecolor\x1b[0m {}\r\n",
                i,
                31 + (i % 7),
                words[i % words.len()],
                i % 256,
                "█".repeat(i % 12),
                i % 255,
                (i * 3) % 255,
                "lorem ipsum dolor sit amet ".repeat(1 + (i % 4)),
            );
            chars += line.encode_utf16().count();
            s.push_str(&line);
            i += 1;
        }
        Arc::new(s.into_bytes())
    })
}

#[derive(Clone, Copy)]
struct Metrics {
    cell_w: Pixels,
    line_h: Pixels,
}

pub struct TerminalPane {
    pub label: &'static str,
    pub kind: Kind,
    pub session: Option<Session>,
    pub focus: FocusHandle,
    palette: Palette,
    cwd: String,
    metrics: Option<Metrics>,
    bounds: Bounds<Pixels>,
    selecting: bool,
    scroll_accum: f32,
    bench: Option<BenchRun>,
    log: Entity<BenchLog>,
    waker: Option<Waker>,
    /// Every frame's time and interval while a `cat` benchmark runs (PROTO_BENCH_CAT).
    pub frame_log: Option<(Instant, Vec<(Instant, Duration)>)>,
    /// PROTO_LATENCY: when the last key was handled and what the grid held then, and each key's
    /// time to the end of painting the first frame that shows its echo, in ms.
    pub latency: Option<(Option<(Instant, usize)>, Vec<(f64, f64)>)>,
    /// Called when Enter is pressed: a Claude tab starts a turn.
    pub on_enter: Option<Arc<dyn Fn() + Send + Sync>>,
    /// Called when the terminal is clicked, so its pane becomes the active one.
    pub on_focus: Option<Arc<dyn Fn(&mut App)>>,
    _wake_task: Option<Task<()>>,
}

impl TerminalPane {
    pub fn new(label: &'static str, kind: Kind, cwd: String, log: Entity<BenchLog>, cx: &mut Context<Self>) -> Self {
        Self {
            label,
            kind,
            session: None,
            focus: cx.focus_handle(),
            palette: Palette::blueprint(),
            cwd,
            metrics: None,
            bounds: Bounds::default(),
            selecting: false,
            scroll_accum: 0.,
            bench: None,
            log,
            waker: None,
            _wake_task: None,
            on_enter: None,
            on_focus: None,
            frame_log: None,
            latency: None,
        }
    }

    /// Starts (or restarts) the pane's program at the grid size the pane last had.
    pub fn start(&mut self, cx: &mut Context<Self>) {
        self.session = None;
        self.bench = None;
        let (tx, mut rx) = futures::channel::mpsc::unbounded::<()>();
        let waker = Waker::new(tx);
        let (cols, rows) = self.grid_size().unwrap_or((100, 30));
        match Session::spawn(self.kind, &self.cwd, cols, rows, self.palette.clone(), waker.clone()) {
            Ok(s) => self.session = Some(s),
            Err(e) => eprintln!("spawn failed: {e:#}"),
        }
        self.waker = Some(waker);
        self._wake_task = Some(cx.spawn(async move |this, cx| {
            while rx.next().await.is_some() {
                if this.update(cx, |_, cx| cx.notify()).is_err() {
                    break;
                }
            }
        }));
        cx.notify();
    }

    fn grid_size(&self) -> Option<(usize, usize)> {
        let m = self.metrics?;
        if self.bounds.size.width <= px(0.) {
            return None;
        }
        // xterm's FitAddon keeps 14px for the scrollbar.
        let cols = ((self.bounds.size.width - px(14.)) / m.cell_w).floor().max(2.) as usize;
        let rows = (self.bounds.size.height / m.line_h).floor().max(2.) as usize;
        Some((cols, rows))
    }

    pub fn run_benchmark(&mut self, cx: &mut Context<Self>) {
        let Some(s) = &self.session else { return };
        if self.bench.is_some() {
            return;
        }
        let parsed = Arc::new(Mutex::new(None));
        let now = Instant::now();
        self.bench = Some(BenchRun {
            t0: now,
            parsed: parsed.clone(),
            shown: None,
            last_frame: now,
            frames: 0,
            long_frames: 0,
            worst: Duration::ZERO,
            last_busy: Duration::ZERO,
        });
        s.feed_benchmark(workload().clone(), move |t| *parsed.lock().unwrap() = Some(t));
        cx.notify();
    }

    pub fn status(&self) -> Status {
        match &self.session {
            Some(s) if s.busy() => Status::Working,
            _ => Status::Idle,
        }
    }

    pub fn bench_running(&self) -> bool {
        self.bench.is_some()
    }

    /// Called once per frame while a benchmark runs; finishes it two seconds after the final
    /// screen was drawn, as the Electron prototype does.
    fn tick_benchmark(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(b) = &mut self.bench else { return };
        let now = Instant::now();
        let d = now - b.last_frame;
        b.last_frame = now;
        b.frames += 1;
        b.worst = b.worst.max(d);
        if d > Duration::from_millis(50) {
            b.long_frames += 1;
        }
        if d > Duration::from_millis(22) {
            b.last_busy = now - b.t0;
        }
        if b.shown.is_none() && b.parsed.lock().unwrap().is_some() {
            b.shown = Some(now);
        }
        match b.shown {
            Some(shown) if now - shown > Duration::from_secs(2) => {
                let write = shown - b.t0;
                let total = write.max(b.last_busy);
                let mb = workload().len() as f32 / 1e6;
                let row = BenchRow {
                    pane: self.label,
                    mb,
                    ms: total.as_millis(),
                    write_ms: write.as_millis(),
                    mbps: mb / total.as_secs_f32(),
                    frames: b.frames,
                    long_frames: b.long_frames,
                    worst_ms: b.worst.as_millis(),
                };
                self.bench = None;
                self.log.update(cx, |log, cx| {
                    log.rows.insert(0, row);
                    cx.notify();
                });
            }
            _ => window.request_animation_frame(),
        }
    }

    pub fn screen_text(&self) -> String {
        let Some(s) = &self.session else { return String::new() };
        let term = s.term.lock();
        let grid = term.grid();
        let mut out = String::new();
        for line in 0..grid.screen_lines() {
            for col in 0..grid.columns() {
                out.push(grid[Line(line as i32)][Column(col)].c);
            }
            out.push('\n');
        }
        out
    }

    // ---------------- input ----------------

    fn on_key(&mut self, ev: &KeyDownEvent, _: &mut Window, cx: &mut Context<Self>) {
        let Some(s) = &self.session else { return };
        let ks = &ev.keystroke;
        let m = &ks.modifiers;
        let key = ks.key.to_ascii_lowercase();
        if m.control && m.shift && key == "c" {
            if let Some(text) = s.term.lock().selection_to_string() {
                cx.write_to_clipboard(ClipboardItem::new_string(text));
            }
            cx.stop_propagation();
            return;
        }
        if (m.control && m.shift && key == "v") || (m.shift && !m.control && key == "insert") {
            if let Some(text) = cx.read_from_clipboard().and_then(|c| c.text()) {
                self.paste(&text);
            }
            cx.stop_propagation();
            return;
        }
        if m.shift && (key == "pageup" || key == "pagedown") {
            s.term.lock().scroll_display(if key == "pageup" { Scroll::PageUp } else { Scroll::PageDown });
            cx.notify();
            cx.stop_propagation();
            return;
        }
        let app_cursor = s.term.lock().mode().contains(TermMode::APP_CURSOR);
        if ks.key == "a" {
            if let Some((pending, _)) = &mut self.latency {
                *pending = Some((Instant::now(), s.parsed.load(Ordering::Acquire)));
            }
        }
        if let Some(bytes) = keys::to_bytes(ks, app_cursor) {
            {
                let mut t = s.term.lock();
                t.scroll_display(Scroll::Bottom);
                t.selection = None;
            }
            s.type_bytes(&bytes);
            if ks.key == "enter" {
                if let Some(f) = &self.on_enter {
                    f();
                }
            }
            cx.stop_propagation();
        }
    }

    fn paste(&self, text: &str) {
        let Some(s) = &self.session else { return };
        let text = text.replace("\r\n", "\r").replace('\n', "\r");
        if s.term.lock().mode().contains(TermMode::BRACKETED_PASTE) {
            s.write(format!("\x1b[200~{}\x1b[201~", text.replace('\x1b', "")).as_bytes());
        } else {
            s.write(text.as_bytes());
        }
    }

    fn grid_point(&self, pos: Point<Pixels>) -> Option<(GridPoint, Side)> {
        let m = self.metrics?;
        let s = self.session.as_ref()?;
        let rel = pos - self.bounds.origin;
        let x = (rel.x / m.cell_w).max(0.);
        let y = (rel.y / m.line_h).max(0.);
        let col = (x.floor() as usize).min(s.cols.saturating_sub(1));
        let row = (y.floor() as usize).min(s.rows.saturating_sub(1));
        let side = if x.fract() < 0.5 { Side::Left } else { Side::Right };
        let offset = s.term.lock().grid().display_offset() as i32;
        Some((GridPoint::new(Line(row as i32 - offset), Column(col)), side))
    }

    fn on_mouse_down(&mut self, ev: &MouseDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        window.focus(&self.focus);
        if let Some(f) = self.on_focus.clone() {
            f(cx);
        }
        let Some((point, side)) = self.grid_point(ev.position) else { return };
        let ty = match ev.click_count {
            2 => SelectionType::Semantic,
            3 => SelectionType::Lines,
            _ => SelectionType::Simple,
        };
        if let Some(s) = &self.session {
            s.term.lock().selection = Some(Selection::new(ty, point, side));
        }
        self.selecting = true;
        cx.notify();
    }

    fn on_mouse_move(&mut self, ev: &MouseMoveEvent, _: &mut Window, cx: &mut Context<Self>) {
        if !self.selecting || ev.pressed_button != Some(MouseButton::Left) {
            return;
        }
        let Some((point, side)) = self.grid_point(ev.position) else { return };
        if let Some(s) = &self.session {
            if let Some(sel) = s.term.lock().selection.as_mut() {
                sel.update(point, side);
            }
        }
        cx.notify();
    }

    fn on_mouse_up(&mut self, _: &MouseUpEvent, _: &mut Window, cx: &mut Context<Self>) {
        self.selecting = false;
        if let Some(s) = &self.session {
            let mut t = s.term.lock();
            if t.selection.as_ref().is_some_and(|sel| sel.is_empty()) {
                t.selection = None;
            } else if let Some(text) = t.selection_to_string() {
                cx.write_to_primary(ClipboardItem::new_string(text));
            }
        }
        cx.notify();
    }

    fn on_scroll(&mut self, ev: &ScrollWheelEvent, _: &mut Window, cx: &mut Context<Self>) {
        let (Some(s), Some(m)) = (&self.session, self.metrics) else { return };
        let lines = match ev.delta {
            ScrollDelta::Lines(p) => p.y * 3.,
            ScrollDelta::Pixels(p) => p.y / m.line_h,
        };
        self.scroll_accum += lines;
        let whole = self.scroll_accum.trunc() as i32;
        if whole == 0 {
            return;
        }
        self.scroll_accum -= whole as f32;
        let mode = *s.term.lock().mode();
        if mode.contains(TermMode::ALT_SCREEN) && mode.contains(TermMode::ALTERNATE_SCROLL) {
            let seq: &[u8] = if whole > 0 { b"\x1bOA" } else { b"\x1bOB" };
            for _ in 0..whole.abs() {
                s.write(seq);
            }
        } else {
            s.term.lock().scroll_display(Scroll::Delta(whole));
            cx.notify();
        }
    }
}

// ---------------- drawing ----------------

struct Frame {
    parsed: usize,
    rects: Vec<(Bounds<Pixels>, Hsla)>,
    lines: Vec<(Point<Pixels>, ShapedLine)>,
    cursor: Option<(Bounds<Pixels>, bool)>,
}

fn resolve(c: Color, colors: &Colors, pal: &Palette) -> Rgb8 {
    let idx = match c {
        Color::Spec(rgb) => return Rgb8(rgb.r, rgb.g, rgb.b),
        Color::Named(n) => n as usize,
        Color::Indexed(i) => i as usize,
    };
    match colors[idx] {
        Some(rgb) => Rgb8(rgb.r, rgb.g, rgb.b),
        None => pal.index(idx),
    }
}

#[derive(Clone, PartialEq)]
struct Style {
    fg: Hsla,
    bold: bool,
    italic: bool,
    underline: bool,
    strike: bool,
}

fn build_frame(
    session: &Session,
    pal: &Palette,
    m: Metrics,
    origin: Point<Pixels>,
    focused: bool,
    window: &mut Window,
) -> Frame {
    let term = session.term.lock();
    let parsed = session.parsed.load(Ordering::Acquire);
    let content = term.renderable_content();
    let offset = content.display_offset as i32;
    let colors = content.colors;
    let default_bg = theme::BACKGROUND;
    let font_size = px(FONT_SIZE);
    let mut rects: Vec<(Bounds<Pixels>, Hsla)> = Vec::new();
    let mut lines = Vec::new();
    let sel = content.selection;
    let cursor_point = content.cursor.point;
    let cursor_visible = content.cursor.shape != CursorShape::Hidden;
    let text_system = window.text_system().clone();

    let mut batch = String::new();
    let mut batch_style: Option<Style> = None;
    let mut batch_col = 0usize;
    let mut cur_row: i32 = i32::MIN;

    let flush = |batch: &mut String, style: &Option<Style>, col: usize, row: i32, lines: &mut Vec<(Point<Pixels>, ShapedLine)>| {
        if batch.trim_end().is_empty() {
            batch.clear();
            return;
        }
        let text = batch.trim_end().to_string();
        batch.clear();
        let st = style.clone().unwrap();
        let mut f = font(FONT_FAMILY);
        if st.bold {
            f.weight = FontWeight::BOLD;
        }
        if st.italic {
            f.style = FontStyle::Italic;
        }
        let run = TextRun {
            len: text.len(),
            font: f,
            color: st.fg,
            background_color: None,
            underline: st.underline.then(|| UnderlineStyle { thickness: px(1.), color: Some(st.fg), wavy: false }),
            strikethrough: st.strike.then(|| StrikethroughStyle { thickness: px(1.), color: Some(st.fg) }),
        };
        let shaped = text_system.shape_line(text.into(), font_size, &[run], Some(m.cell_w));
        let p = point(origin.x + m.cell_w * col as f32, origin.y + m.line_h * row as f32);
        lines.push((p, shaped));
    };

    let mut cursor = None;
    for indexed in content.display_iter {
        let row = indexed.point.line.0 + offset;
        let col = indexed.point.column.0;
        if row != cur_row {
            flush(&mut batch, &batch_style, batch_col, cur_row, &mut lines);
            cur_row = row;
            batch_col = col;
            batch_style = None;
        }
        let cell = indexed.cell;
        if cell.flags.contains(Flags::WIDE_CHAR_SPACER) || cell.flags.contains(Flags::LEADING_WIDE_CHAR_SPACER) {
            continue;
        }
        let wide = cell.flags.contains(Flags::WIDE_CHAR);
        let width = if wide { 2. } else { 1. };

        let mut fg_c = cell.fg;
        if cell.flags.contains(Flags::BOLD) {
            if let Color::Named(n) = fg_c {
                if (n as usize) < 8 {
                    fg_c = Color::Indexed(n as u8 + 8);
                }
            }
        }
        let mut fg = resolve(fg_c, colors, pal);
        let mut bg = resolve(cell.bg, colors, pal);
        let bg_is_default = matches!(cell.bg, Color::Named(NamedColor::Background));
        if cell.flags.contains(Flags::DIM) {
            fg = theme::dim(fg);
        }
        let inverse = cell.flags.contains(Flags::INVERSE);
        if inverse {
            std::mem::swap(&mut fg, &mut bg);
        }
        if cell.flags.contains(Flags::HIDDEN) {
            fg = bg;
        }
        let x = origin.x + m.cell_w * col as f32;
        let y = origin.y + m.line_h * row as f32;
        let cell_bounds = Bounds::new(point(x, y), size(m.cell_w * width, m.line_h));
        if inverse || !bg_is_default {
            let color = bg.hsla();
            match rects.last_mut() {
                Some((b, c)) if *c == color && b.origin.y == y && (b.origin.x + b.size.width - x).abs() < px(0.5) => {
                    b.size.width += cell_bounds.size.width;
                }
                _ => rects.push((cell_bounds, color)),
            }
        }
        let is_cursor = cursor_visible && indexed.point == cursor_point;
        if is_cursor {
            cursor = Some((cell_bounds, focused));
            if focused {
                fg = default_bg;
            }
        }
        if sel.is_some_and(|s| s.contains(indexed.point)) {
            rects.push((cell_bounds, theme::selection()));
        }

        let style = Style {
            fg: fg.hsla(),
            bold: cell.flags.contains(Flags::BOLD),
            italic: cell.flags.contains(Flags::ITALIC),
            underline: cell.flags.intersects(Flags::ALL_UNDERLINES),
            strike: cell.flags.contains(Flags::STRIKEOUT),
        };
        if wide || batch_style.as_ref() != Some(&style) {
            flush(&mut batch, &batch_style, batch_col, row, &mut lines);
            batch_col = col;
            batch_style = Some(style.clone());
        }
        batch.push(cell.c);
        if wide {
            flush(&mut batch, &batch_style, batch_col, row, &mut lines);
            batch_col = col + 2;
            batch_style = None;
        }
    }
    flush(&mut batch, &batch_style, batch_col, cur_row, &mut lines);
    Frame { parsed, rects, lines, cursor }
}

/// The column-width dimension line above a Claude pane: |—— 96 COL ——|. Each half is a 7px-tall
/// box with its top rule and an end tick, moved down 3px so the rule runs through the label's middle.
fn dimension_line(cols: usize) -> Div {
    let half = |left: bool| {
        div()
            .flex_1()
            .h(px(7.))
            .relative()
            .top(px(3.))
            .border_t_1()
            .border_color(ui::muted())
            .map(|d| if left { d.border_l_1() } else { d.border_r_1() })
    };
    div()
        .flex()
        .flex_1()
        .min_w_0()
        .items_center()
        .gap(px(6.))
        .pt(px(2.))
        .px(px(2.))
        .pb(px(4.))
        .font_family(ui::UI_FONT)
        .text_color(ui::muted())
        .child(half(true))
        .child(label(format!("{cols} col"), 10., 0.1).normal())
        .child(half(false))
}

fn status_label(status: Status) -> Div {
    let d = div().ml(px(6.)).px(px(4.)).child(label(status.label(), 10., 0.1).normal());
    match status {
        Status::Idle => d.text_color(ui::muted()),
        Status::Working => d.text_color(ui::agent()),
        Status::NeedsYou => d.text_color(ui::on_wait()).bg(ui::wait()),
    }
}

impl Render for TerminalPane {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if self.metrics.is_none() {
            // As xterm.js measures on this machine (dpr 1): the advance floored to whole device
            // pixels (8.2 -> 8), and 17px rows for Cascadia Code at 14px with lineHeight 1.1.
            let ts = window.text_system();
            let id = ts.resolve_font(&font(FONT_FAMILY));
            let sf = window.scale_factor();
            let adv = ts.advance(id, px(FONT_SIZE), 'm').map(|s| f32::from(s.width)).unwrap_or(8.2);
            let cell_w = px((adv * sf).floor() / sf);
            self.metrics = Some(Metrics { cell_w, line_h: px(17.) });
        }
        self.tick_benchmark(window, cx);
        if let Some((last, frames)) = &mut self.frame_log {
            let now = Instant::now();
            frames.push((now, now - *last));
            *last = now;
            window.request_animation_frame();
        }
        if let Some(w) = &self.waker {
            w.clear();
        }

        let focused = self.focus.is_focused(window);
        let this = cx.entity();
        let this2 = this.clone();
        let pal = self.palette.clone();
        let metrics = self.metrics.unwrap();
        let is_claude = self.kind == Kind::Claude;
        let cols = self.session.as_ref().map_or(0, |s| s.cols);
        let status = self.status();

        div()
            .flex()
            .flex_col()
            .size_full()
            .min_w_0()
            .bg(ui::sheet())
            .p(px(6.))
            .when(is_claude, |d| {
                d.child(div().flex().items_center().child(dimension_line(cols)).child(status_label(status)))
            })
            .child(
                div()
                    .id("term")
                    .flex_1()
                    .min_h_0()
                    .bg(theme::BACKGROUND.hsla())
                    .track_focus(&self.focus)
                    .cursor(CursorStyle::IBeam)
                    .on_key_down(cx.listener(Self::on_key))
                    .on_mouse_down(MouseButton::Left, cx.listener(Self::on_mouse_down))
                    .on_mouse_move(cx.listener(Self::on_mouse_move))
                    .on_mouse_up(MouseButton::Left, cx.listener(Self::on_mouse_up))
                    .on_mouse_up_out(MouseButton::Left, cx.listener(Self::on_mouse_up))
                    .on_scroll_wheel(cx.listener(Self::on_scroll))
                    .child(
                        canvas(
                            move |bounds, window, cx| {
                                // Fit the grid to the pane, then lay out the frame under the lock.
                                this.update(cx, |pane, cx| {
                                    pane.bounds = bounds;
                                    if let (Some((cols, rows)), Some(m)) = (pane.grid_size(), pane.metrics) {
                                        if let Some(s) = &mut pane.session {
                                            s.resize(cols, rows, f32::from(m.cell_w), f32::from(m.line_h));
                                        }
                                    }
                                    let _ = cx;
                                });
                                let pane = this.read(cx);
                                pane.session
                                    .as_ref()
                                    .map(|s| build_frame(s, &pal, metrics, bounds.origin, focused, window))
                            },
                            move |bounds, frame, window, cx| {
                                PAINTS.fetch_add(1, Ordering::Relaxed);
                                let Some(frame) = frame else { return };
                                window.with_content_mask(Some(ContentMask { bounds }), |window| {
                                    for (b, c) in &frame.rects {
                                        window.paint_quad(fill(*b, *c));
                                    }
                                    if let Some((b, focused)) = frame.cursor {
                                        if focused {
                                            window.paint_quad(fill(b, theme::CURSOR.hsla()));
                                        } else {
                                            window.paint_quad(outline(b, theme::CURSOR.hsla(), BorderStyle::Solid));
                                        }
                                    }
                                    for (p, line) in &frame.lines {
                                        let _ = line.paint(*p, metrics.line_h, window, cx);
                                    }
                                });
                                this2.update(cx, |pane, _| {
                                    // PROTO_STARTUP=<file>: when the Shell pane first painted its prompt.
                                    if pane.kind == Kind::Shell && frame.parsed > 0 && !STARTUP_DONE.swap(true, Ordering::Relaxed) {
                                        if let Ok(path) = std::env::var("PROTO_STARTUP") {
                                            let ns = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
                                            let _ = std::fs::write(path, ns.to_string());
                                        }
                                    }
                                    if let Some((pending, samples)) = &mut pane.latency {
                                        if let Some((t0, base)) = *pending {
                                            if frame.parsed > base {
                                                let parsed_at = pane.session.as_ref().map(|s| *s.parsed_at.lock().unwrap());
                                                let parse_ms = parsed_at.map_or(0., |p| (p - t0).as_secs_f64() * 1000.);
                                                samples.push((parse_ms, t0.elapsed().as_secs_f64() * 1000.));
                                                *pending = None;
                                            }
                                        }
                                    }
                                });
                            },
                        )
                        .size_full(),
                    ),
            )
    }
}
