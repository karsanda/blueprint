// PROTOTYPE — throwaway. The Changes pane: what changed in the Folder this turn or this session,
// from git snapshots of the working tree, and the picked file's difference with a revision cloud
// round each changed block. Without Claude's hooks, every change is put down to Claude, and a turn
// starts when Enter is pressed in the Claude pane.
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use gpui::prelude::FluentBuilder;
use gpui::*;

use crate::ui::{self, label};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Range {
    Turn,
    Session,
}

#[derive(Clone, PartialEq)]
pub struct Change {
    pub path: String,
    pub kind: char,
    pub added: String,
    pub removed: String,
}

#[derive(Clone, PartialEq)]
enum State {
    Loading,
    NotGit,
    Changes(Vec<Change>),
}

#[derive(Clone, Copy, PartialEq)]
enum RowKind {
    Hunk,
    Context,
    Add,
    Del,
}

#[derive(Clone, PartialEq)]
struct Row {
    kind: RowKind,
    old: Option<u32>,
    new: Option<u32>,
    text: String,
    block: Option<usize>,
}

/// One file's unified patch as rows; each unbroken run of + and - rows is a block.
fn parse_patch(patch: &str) -> Vec<Row> {
    let mut rows = Vec::new();
    let (mut old, mut new) = (0u32, 0u32);
    let mut block: isize = -1;
    let mut in_block = false;
    let mut started = false;
    for line in patch.lines() {
        if let Some(rest) = line.strip_prefix("@@ -") {
            started = true;
            in_block = false;
            let mut parts = rest.split(' ');
            let o = parts.next().unwrap_or("0").split(',').next().unwrap_or("0");
            let n = parts.next().unwrap_or("+0").trim_start_matches('+').split(',').next().unwrap_or("0");
            old = o.parse().unwrap_or(0);
            new = n.parse().unwrap_or(0);
            rows.push(Row { kind: RowKind::Hunk, old: None, new: None, text: line.to_string(), block: None });
            continue;
        }
        if !started || line.starts_with('\\') {
            continue;
        }
        let (sign, text) = line.split_at(line.chars().next().map_or(0, |c| c.len_utf8()));
        match sign {
            "+" | "-" => {
                if !in_block {
                    block += 1;
                }
                in_block = true;
                let b = Some(block as usize);
                if sign == "+" {
                    rows.push(Row { kind: RowKind::Add, old: None, new: Some(new), text: text.into(), block: b });
                    new += 1;
                } else {
                    rows.push(Row { kind: RowKind::Del, old: Some(old), new: None, text: text.into(), block: b });
                    old += 1;
                }
            }
            _ => {
                in_block = false;
                rows.push(Row { kind: RowKind::Context, old: Some(old), new: Some(new), text: text.into(), block: None });
                old += 1;
                new += 1;
            }
        }
    }
    rows
}

/// Git work for one Folder: snapshots are trees written from a private index, so the Developer's
/// own index and files are never touched.
pub struct Git {
    repo: String,
    index: PathBuf,
}

impl Git {
    pub fn new(repo: &str) -> Option<Self> {
        let ok = Command::new("git")
            .args(["rev-parse", "--is-inside-work-tree"])
            .current_dir(repo)
            .output()
            .is_ok_and(|o| o.status.success());
        ok.then(|| Self {
            repo: repo.to_string(),
            index: std::env::temp_dir().join(format!("bp-gpui-spike-{}.index", std::process::id())),
        })
    }

    fn git(&self, args: &[&str]) -> Option<String> {
        self.git_with(&self.index, args)
    }

    fn git_with(&self, index: &PathBuf, args: &[&str]) -> Option<String> {
        let out = Command::new("git")
            .args(args)
            .current_dir(&self.repo)
            .env("GIT_INDEX_FILE", index)
            .output()
            .ok()?;
        out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
    }

    pub fn snapshot(&self) -> Option<String> {
        self.snapshot_with(&self.index)
    }

    /// A snapshot through its own private index, for work that runs beside the pane's polling.
    pub fn snapshot_into(&self, name: &str) -> Option<String> {
        let index = self.index.with_extension(format!("{name}.index"));
        self.snapshot_with(&index)
    }

    fn snapshot_with(&self, index: &PathBuf) -> Option<String> {
        if self.git_with(index, &["read-tree", "HEAD"]).is_none() {
            self.git_with(index, &["read-tree", "--empty"])?;
        }
        self.git_with(index, &["add", "-A"])?;
        Some(self.git_with(index, &["write-tree"])?.trim().to_string())
    }

    pub fn changes(&self, base: &str, now: &str) -> Vec<Change> {
        let kinds = self.git(&["diff", "--no-renames", "--name-status", base, now]).unwrap_or_default();
        let counts = self.git(&["diff", "--no-renames", "--numstat", base, now]).unwrap_or_default();
        kinds
            .lines()
            .filter_map(|l| {
                let (k, path) = l.split_once('\t')?;
                let (added, removed) = counts
                    .lines()
                    .find_map(|c| {
                        let mut p = c.splitn(3, '\t');
                        let (a, r, f) = (p.next()?, p.next()?, p.next()?);
                        (f == path).then(|| (a.to_string(), r.to_string()))
                    })
                    .unwrap_or_default();
                Some(Change { path: path.to_string(), kind: k.chars().next()?, added, removed })
            })
            .collect()
    }

    pub fn diff(&self, base: &str, now: &str, path: &str) -> String {
        self.git(&["diff", "--no-renames", base, now, "--", path]).unwrap_or_default()
    }
}

/// The snapshots the pane compares, shared with the Claude pane (which starts a turn).
#[derive(Default)]
pub struct Bases {
    pub session: Option<String>,
    pub turn: Option<String>,
}

pub struct ChangesPane {
    git: Option<Arc<Git>>,
    pub bases: Arc<Mutex<Bases>>,
    range: Range,
    state: State,
    now: Option<String>,
    picked: Option<String>,
    rows: Vec<Row>,
    pub session_name: String,
    pub width: Pixels,
    _poll: Task<()>,
}

impl ChangesPane {
    pub fn new(repo: &str, cx: &mut Context<Self>) -> Self {
        let git = Git::new(repo).map(Arc::new);
        let bases = Arc::new(Mutex::new(Bases::default()));
        let poll = {
            let git = git.clone();
            let bases = bases.clone();
            cx.spawn(async move |this, cx| {
                let Some(git) = git else {
                    let _ = this.update(cx, |p, cx| {
                        p.state = State::NotGit;
                        cx.notify();
                    });
                    return;
                };
                loop {
                    let range = this.read_with(cx, |p, _| p.range).unwrap_or(Range::Session);
                    // PROTO_PICK=<path> picks a change by itself, for screenshots.
                    let picked = this
                        .read_with(cx, |p, _| p.picked.clone())
                        .ok()
                        .flatten()
                        .or_else(|| std::env::var("PROTO_PICK").ok());
                    let (git2, bases2) = (git.clone(), bases.clone());
                    let result = cx
                        .background_executor()
                        .spawn(async move {
                            let now = git2.snapshot()?;
                            let base = {
                                let mut b = bases2.lock().unwrap();
                                let session = b.session.get_or_insert_with(|| now.clone()).clone();
                                match range {
                                    Range::Turn => b.turn.clone().unwrap_or(session),
                                    Range::Session => session,
                                }
                            };
                            let changes = git2.changes(&base, &now);
                            let patch = picked.map(|p| git2.diff(&base, &now, &p));
                            Some((now, changes, patch))
                        })
                        .await;
                    if let Some((now, changes, patch)) = result {
                        // Redraw only when the list or the difference changed, as the real app does.
                        let ok = this.update(cx, |p, cx| {
                            p.now = Some(now);
                            let state = State::Changes(changes);
                            let mut changed = p.state != state;
                            p.state = state;
                            if let Some(patch) = patch {
                                let rows = parse_patch(&patch);
                                changed |= p.rows != rows;
                                p.rows = rows;
                                if p.picked.is_none() && !p.rows.is_empty() {
                                    p.picked = std::env::var("PROTO_PICK").ok();
                                    changed = true;
                                }
                            }
                            if changed {
                                cx.notify();
                            }
                        });
                        if ok.is_err() {
                            break;
                        }
                    }
                    cx.background_executor().timer(Duration::from_millis(2000)).await;
                }
            })
        };
        Self {
            git,
            bases,
            range: Range::Turn,
            state: State::Loading,
            now: None,
            picked: None,
            rows: Vec::new(),
            session_name: "Claude".into(),
            width: px(600.),
            _poll: poll,
        }
    }

    fn pick(&mut self, path: String, cx: &mut Context<Self>) {
        self.picked = Some(path.clone());
        if let (Some(git), Some(now)) = (&self.git, &self.now) {
            let b = self.bases.lock().unwrap();
            let base = match self.range {
                Range::Turn => b.turn.clone().or(b.session.clone()),
                Range::Session => b.session.clone(),
            };
            if let Some(base) = base {
                self.rows = parse_patch(&git.diff(&base, now, &path));
            }
        }
        cx.notify();
    }

    fn list(&self, cx: &mut Context<Self>) -> Div {
        let toggle = |id: &'static str, text: &'static str, range: Range, pressed: bool, first: bool| {
            div()
                .id(id)
                .when(!first, |d| d.ml(px(-1.)))
                .px_2()
                .py_0p5()
                .border_1()
                .border_color(if pressed { ui::line() } else { ui::line_faint() })
                .when(pressed, |d| d.bg(ui::sel()))
                .text_color(if pressed { ui::head() } else { ui::muted() })
                .hover(|d| d.text_color(ui::ink()))
                .child(label(text, 10., 0.1))
                .on_click(cx.listener(move |p, _, _, cx| {
                    p.range = range;
                    p.picked = None;
                    p.rows.clear();
                    cx.notify();
                }))
        };
        let head = div()
            .flex()
            .gap_1()
            .mb(px(6.))
            .child(ui::self_center(div()).mr_1().text_color(ui::head()).child(label(&self.session_name, 10., 0.1).normal()))
            .child(
                div()
                    .flex()
                    .items_center()
                    .child(toggle("turn", "This turn", Range::Turn, self.range == Range::Turn, true))
                    .child(toggle("session", "This session", Range::Session, self.range == Range::Session, false)),
            );
        let note = |t: &str| div().text_color(ui::muted()).child(t.to_string());
        let body: AnyElement = match &self.state {
            State::Loading => div().into_any_element(),
            State::NotGit => note("Review needs Git. This Folder is not a Git repository.").into_any_element(),
            State::Changes(c) if c.is_empty() => note("No changes yet.").into_any_element(),
            State::Changes(c) => div()
                .flex()
                .flex_col()
                .children(c.iter().enumerate().map(|(i, c)| {
                    let picked = self.picked.as_deref() == Some(c.path.as_str());
                    let path = c.path.clone();
                    let kind_color = match c.kind {
                        'A' => ui::add(),
                        'D' => ui::del(),
                        _ => ui::muted(),
                    };
                    div()
                        .id(("change", i))
                        .h(px(23.4))
                        .flex()
                        .items_baseline()
                        .gap(px(6.))
                        .px_1()
                        .py_0p5()
                        .when(picked, |d| d.bg(ui::sel()))
                        .hover(|d| d.bg(ui::sel()))
                        .child(ui::self_center(div()).size(px(5.)).rounded_full().bg(ui::agent()))
                        .child(div().text_size(px(10.2)).text_color(ui::muted()).child(self.session_name.clone()))
                        .child(div().font_weight(FontWeight::SEMIBOLD).text_color(kind_color).child(c.kind.to_string()))
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .truncate()
                                .font_family(ui::MONO_FONT)
                                .text_size(px(12.5))
                                .child(c.path.clone()),
                        )
                        .child(
                            div()
                                .flex_none()
                                .font_family(ui::MONO_FONT)
                                .text_size(px(11.))
                                .text_color(ui::muted())
                                .child(format!("+{} −{}", c.added, c.removed)),
                        )
                        .on_click(cx.listener(move |p, _, _, cx| p.pick(path.clone(), cx)))
                }))
                .into_any_element(),
        };
        div().child(head).child(body)
    }

    fn difference(&self, window: &mut Window) -> AnyElement {
        let Some(path) = &self.picked else {
            return div().text_color(ui::muted()).child("Pick a change to see its difference.").into_any_element();
        };
        let ch = window
            .text_system()
            .advance(window.text_system().resolve_font(&font(ui::MONO_FONT)), px(12.5), '0')
            .map(|s| s.width)
            .unwrap_or(px(7.3));
        let row = |r: &Row| {
            let (bg, sign, sign_color) = match r.kind {
                RowKind::Add => (Some(ui::add_bg()), "+", ui::add()),
                RowKind::Del => (Some(ui::del_bg()), "−", ui::del()),
                RowKind::Context => (None, " ", ui::muted()),
                RowKind::Hunk => (None, "", ui::muted()),
            };
            let num = |n: Option<u32>| {
                div()
                    .flex_none()
                    .w(ch * 6.)
                    .pr(ch)
                    .flex()
                    .justify_end()
                    .text_color(ui::muted())
                    .child(n.map(|n| n.to_string()).unwrap_or_default())
            };
            div()
                .flex()
                .whitespace_nowrap()
                .when_some(bg, |d, bg| d.bg(bg))
                .when(r.kind == RowKind::Hunk, |d| d.text_color(ui::muted()))
                .child(num(r.old))
                .child(num(r.new))
                .child(div().flex_none().w(ch * 2.).text_color(sign_color).child(sign))
                .child(div().child(if r.text.is_empty() { " ".to_string() } else { r.text.replace('\t', "    ") }))
        };
        let mut out: Vec<AnyElement> = Vec::new();
        let mut i = 0;
        while i < self.rows.len() {
            let block = self.rows[i].block;
            let mut j = i + 1;
            if block.is_some() {
                while j < self.rows.len() && self.rows[j].block == block {
                    j += 1;
                }
            }
            let rows: Vec<_> = self.rows[i..j].iter().map(row).collect();
            if block.is_none() {
                out.extend(rows.into_iter().map(|r| r.into_any_element()));
            } else {
                out.push(
                    div()
                        .relative()
                        .my(px(12.))
                        .children(rows)
                        .child(
                            canvas(|_, _, _| (), |bounds, _, window, _| paint_cloud(bounds, window))
                                .absolute()
                                .top_0()
                                .left_0()
                                .size_full(),
                        )
                        .into_any_element(),
                );
            }
            i = j;
        }
        let path_lh = ui::normal_line_height(window, &font(ui::MONO_FONT), 12.5);
        div()
            .child(
                div()
                    .mb(px(6.))
                    .line_height(path_lh)
                    .font_family(ui::MONO_FONT)
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_size(px(12.5))
                    .text_color(ui::head())
                    .child(path.clone()),
            )
            .child(
                div()
                    .px(px(20.))
                    .font_family(ui::MONO_FONT)
                    .text_size(px(12.5))
                    .line_height(relative(1.5))
                    .children(out),
            )
            .into_any_element()
    }
}

/// A scalloped outline of arcs round the block, 4px out, clockwise, as review/cloud.ts draws it.
fn paint_cloud(bounds: Bounds<Pixels>, window: &mut Window) {
    const INSET: f32 = 4.;
    let w = f32::from(bounds.size.width) + INSET * 2.;
    let h = f32::from(bounds.size.height) + INSET * 2.;
    let x0 = f32::from(bounds.origin.x) - INSET;
    let y0 = f32::from(bounds.origin.y) - INSET;
    let nx = (w / 13.).round().max(2.) as usize;
    let ny = (h / 13.).round().max(1.) as usize;
    let (sx, sy) = (w / nx as f32, h / ny as f32);
    let r = sx.max(sy) * 0.62;
    let mut b = PathBuilder::stroke(px(1.6));
    let (mut x, mut y) = (x0, y0);
    b.move_to(point(px(x), px(y)));
    let mut arc = |b: &mut PathBuilder, dx: f32, dy: f32| {
        x += dx;
        y += dy;
        b.arc_to(point(px(r), px(r)), px(0.), false, true, point(px(x), px(y)));
    };
    for _ in 0..nx {
        arc(&mut b, sx, 0.);
    }
    for _ in 0..ny {
        arc(&mut b, 0., sy);
    }
    for _ in 0..nx {
        arc(&mut b, -sx, 0.);
    }
    for _ in 0..ny {
        arc(&mut b, 0., -sy);
    }
    b.close();
    if let Ok(path) = b.build() {
        window.paint_path(path, ui::agent());
    }
}

impl Render for ChangesPane {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let beside = self.width >= px(800.);
        let list = div()
            .id("changes-list")
            .overflow_scroll()
            .p(px(6.))
            .map(|d| if beside { d.h_full().w(relative(0.3)) } else { d.w_full().h(relative(0.35)) })
            .child(self.list(cx));
        let rule = div().flex_none().bg(ui::line_faint()).map(|d| if beside { d.w(px(1.)).h_full() } else { d.h(px(1.)).w_full() });
        let diff = div()
            .id("changes-difference")
            .flex_1()
            .min_w_0()
            .min_h_0()
            .overflow_scroll()
            .p(px(6.))
            .child(self.difference(window));
        div()
            .size_full()
            .flex()
            .map(|d| if beside { d.flex_row() } else { d.flex_col() })
            .text_size(px(12.))
            .text_color(ui::ink())
            .child(list)
            .child(rule)
            .child(diff)
            .child(
                // Measures the pane, for the beside/above arrangement.
                canvas(
                    {
                        let this = cx.entity();
                        move |bounds, _, cx| {
                            this.update(cx, |p, cx| {
                                if (p.width - bounds.size.width).abs() > px(1.) {
                                    p.width = bounds.size.width;
                                    cx.notify();
                                }
                            })
                        }
                    },
                    |_, _, _, _| {},
                )
                .absolute()
                .size_full(),
            )
    }
}
