// PROTOTYPE — throwaway. The GPUI side of the Electron vs GPUI spike, drawn to look like the real
// Blueprint window: the header, the Folders sidebar, and the default layout of Claude, Shell and
// Changes panes on the drafting grid.
mod changes;
mod keys;
mod terminal;
mod theme;
mod ui;
mod view;

use std::sync::Arc;
use std::time::Duration;

use gpui::prelude::FluentBuilder;
use gpui::*;

use changes::{ChangesPane, Git};
use terminal::Kind;

use ui::{Status, label, light, tracked};
use view::{BenchLog, TerminalPane};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Pane {
    Claude,
    Shell,
    Changes,
}

struct Blueprint {
    claude: Entity<TerminalPane>,
    shell: Entity<TerminalPane>,
    changes: Entity<ChangesPane>,
    log: Entity<BenchLog>,
    folder: String,
    active: Pane,
    zoomed: Option<Pane>,
    menu: Option<Pane>,
    /// PROTO_EXTRA_CLAUDE=<n>: more Claude sessions, running but not shown, as tabs behind the first.
    _extra: Vec<Entity<TerminalPane>>,
    _ticker: Task<()>,
}

fn rss_mb() -> u64 {
    std::fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|s| {
            s.lines()
                .find(|l| l.starts_with("VmRSS:"))
                .and_then(|l| l.split_whitespace().nth(1)?.parse::<u64>().ok())
        })
        .map(|kb| kb / 1024)
        .unwrap_or(0)
}

fn resolve_folder() -> String {
    if let Some(arg) = std::env::args().nth(1) {
        if let Ok(p) = std::fs::canonicalize(arg) {
            return p.display().to_string();
        }
    }
    if let Ok(r) = std::env::var("BLUEPRINT_REPO") {
        return r;
    }
    let sandbox = concat!(env!("CARGO_MANIFEST_DIR"), "/../.sandbox/demo-repo");
    match std::fs::canonicalize(sandbox) {
        Ok(p) => p.display().to_string(),
        Err(_) => std::env::current_dir().unwrap().display().to_string(),
    }
}

/// The sidebar's name for a Folder: its last part, and the folder above it with home as `~`.
fn folder_label(folder: &str) -> (String, String) {
    let (parent, name) = folder.rsplit_once('/').unwrap_or(("", folder));
    let parent = if parent.is_empty() { "/".to_string() } else { parent.to_string() };
    let home = std::env::var("HOME").unwrap_or_default();
    let parent = match parent.strip_prefix(&home) {
        Some(rest) if !home.is_empty() => format!("~{rest}"),
        _ => parent,
    };
    (name.to_string(), parent)
}

impl Blueprint {
    fn new(selftest: bool, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let folder = resolve_folder();
        let log = cx.new(|_| BenchLog { rows: Vec::new() });
        cx.observe(&log, |_, _, cx| cx.notify()).detach();
        let _ = selftest;
        let claude_kind = Kind::Claude;
        let claude = cx.new(|cx| TerminalPane::new("Claude", claude_kind, folder.clone(), log.clone(), cx));
        let shell = cx.new(|cx| TerminalPane::new("Shell", Kind::Shell, folder.clone(), log.clone(), cx));
        let changes = cx.new(|cx| ChangesPane::new(&folder, cx));

        // Enter in the Claude pane starts a turn: snapshot the Folder, so "This turn" counts from here.
        let bases = changes.read(cx).bases.clone();
        let turn_git = Git::new(&folder).map(Arc::new);
        let weak = cx.weak_entity();
        let focus_hook = |pane: Pane| -> Arc<dyn Fn(&mut App)> {
            let weak = weak.clone();
            Arc::new(move |cx: &mut App| {
                let _ = weak.update(cx, |b, cx| {
                    b.active = pane;
                    b.menu = None;
                    cx.notify();
                });
            })
        };
        claude.update(cx, |p, cx| {
            if let Some(git) = turn_git {
                p.on_enter = Some(Arc::new(move || {
                    let (git, bases) = (git.clone(), bases.clone());
                    std::thread::spawn(move || {
                        if let Some(tree) = git.snapshot_into("turn") {
                            bases.lock().unwrap().turn = Some(tree);
                        }
                    });
                }));
            }
            p.on_focus = Some(focus_hook(Pane::Claude));
            p.start(cx);
        });
        shell.update(cx, |p, cx| {
            p.on_focus = Some(focus_hook(Pane::Shell));
            p.start(cx);
        });
        window.focus(&claude.read(cx).focus);

        // Twice a second, check the Claude status, which follows the program's output, and redraw
        // the light and label only when it changed.
        let ticker = cx.spawn(async move |this, cx| {
            let mut last = None;
            loop {
                cx.background_executor().timer(Duration::from_millis(500)).await;
                if this
                    .update(cx, |b, cx| {
                        if std::env::var("PROTO_PAINTS").is_ok() {
                            eprintln!("PAINTS {} rss {}", view::PAINTS.load(std::sync::atomic::Ordering::Relaxed), rss_mb());
                        }
                        let status = b.claude.read(cx).status();
                        if last != Some(status) {
                            last = Some(status);
                            b.claude.update(cx, |_, cx| cx.notify());
                            cx.notify();
                        }
                    })
                    .is_err()
                {
                    break;
                }
            }
        });

        if let Ok(file) = std::env::var("PROTO_BENCH_CAT") {
            window.toggle_fullscreen();
            cx.spawn(async move |this, cx| cat_bench(this, cx, file).await).detach();
        } else if selftest {
            cx.spawn(async move |this, cx| selftest_run(this, cx).await).detach();
        } else if let Some(n) = std::env::var("PROTO_LATENCY").ok().and_then(|v| v.parse().ok()) {
            cx.spawn_in(window, async move |this, cx| latency_run(this, cx, n).await).detach();
        }

        let extra = (0..std::env::var("PROTO_EXTRA_CLAUDE").ok().and_then(|v| v.parse().ok()).unwrap_or(0))
            .map(|_| {
                let pane = cx.new(|cx| TerminalPane::new("Claude", Kind::Claude, folder.clone(), log.clone(), cx));
                pane.update(cx, |p, cx| p.start(cx));
                pane
            })
            .collect();
        // PROTO_TYPE=<text>: typed into the Shell pane once it is up, e.g. to fill its scrollback.
        if let Ok(text) = std::env::var("PROTO_TYPE") {
            let shell = shell.clone();
            cx.spawn(async move |_, cx| {
                cx.background_executor().timer(Duration::from_millis(1500)).await;
                let _ = shell.update(cx, |p, _| {
                    if let Some(s) = &p.session {
                        s.write(format!("{text}\r").as_bytes());
                    }
                });
            })
            .detach();
        }

        Self {
            claude,
            shell,
            changes,
            log,
            folder,
            active: Pane::Claude,
            zoomed: None,
            menu: None,
            _extra: extra,
            _ticker: ticker,
        }
    }

    fn header(&self, cx: &mut Context<Self>) -> Div {
        let bench = self.log.read(cx).rows.first().map(|r| {
            format!(
                "{} benchmark {:.0} MB/s · worst frame {} ms · {} over 50 ms · {} MB",
                r.pane,
                r.mbps,
                r.worst_ms,
                r.long_frames,
                rss_mb()
            )
        });
        div()
            .mx(px(14.))
            .px(px(2.))
            .py(px(8.))
            .flex()
            .items_baseline()
            .gap(px(16.))
            .border_b_1()
            .border_color(ui::line_faint())
            .text_color(ui::chrome())
            .child(tracked("BLUEPRINT", 13., 0.2).semibold())
            .child(
                div()
                    .min_w_0()
                    .truncate()
                    .font_family(ui::MONO_FONT)
                    .text_size(px(11.5))
                    .text_color(ui::muted())
                    .child(self.folder.clone()),
            )
            .child(div().flex_1())
            .when_some(bench, |d, b| {
                d.child(div().font_family(ui::MONO_FONT).text_size(px(11.)).text_color(ui::muted()).child(b))
            })
            .child(
                ui::self_center(div())
                    .id("settings")
                    .group("settings")
                    .p_1()
                    .child(ui::hover_icon("settings", 16., "settings")),
            )
    }

    fn sidebar(&self, status: Status) -> Div {
        let (name, parent) = folder_label(&self.folder);
        div()
            .w(px(200.))
            .flex_none()
            .flex()
            .flex_col()
            .border_r_1()
            .border_color(ui::line_faint())
            .child(
                div()
                    .flex_1()
                    .flex()
                    .flex_col()
                    .child(
                        div()
                            .flex()
                            .items_baseline()
                            .justify_between()
                            .pr(px(6.))
                            .child(div().px(px(14.)).pt(px(12.)).pb(px(6.)).text_color(ui::head()).child(label("Open", 11., 0.13)))
                            .child(
                                div()
                                    .id("hide-sidebar")
                                    .px(px(6.))
                                    .text_color(ui::muted())
                                    .hover(|d| d.text_color(ui::ink()))
                                    .child("«"),
                            ),
                    )
                    .child(
                        div()
                            .border_l_2()
                            .border_color(ui::line())
                            .bg(ui::sel())
                            .px(px(12.))
                            .py(px(6.))
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .text_color(ui::head())
                                    .child(light(status).mr(px(6.)))
                                    .child(div().min_w_0().truncate().child(name)),
                            )
                            .child(
                                div()
                                    .truncate()
                                    .font_family(ui::MONO_FONT)
                                    .text_size(px(11.))
                                    .text_color(ui::muted())
                                    .child(parent),
                            ),
                    ),
            )
            .child(
                div()
                    .id("add-folder")
                    .border_t_1()
                    .border_color(ui::line_faint())
                    .px(px(14.))
                    .py(px(8.))
                    .text_color(ui::muted())
                    .hover(|d| d.bg(ui::sel()).text_color(ui::ink()))
                    .child("+ Add Folder…"),
            )
    }

    /// One dockview group: the faint outer rule (agent yellow when active), the solid 1.5px rule,
    /// the 30px tab bar with its actions, and the pane's content.
    fn pane(&self, pane: Pane, status: Status, cx: &mut Context<Self>) -> Div {
        let active = self.active == pane;
        let zoomed = self.zoomed == Some(pane);
        let (title, body, light_status): (&str, AnyElement, Option<Status>) = match pane {
            Pane::Claude => ("Claude", self.claude.clone().into_any_element(), Some(status)),
            Pane::Shell => ("Shell", self.shell.clone().into_any_element(), None),
            Pane::Changes => ("Changes", self.changes.clone().into_any_element(), None),
        };
        let tab = div()
            .h_full()
            .relative()
            .flex()
            .items_center()
            .pl(px(10.))
            .pr(px(6.))
            .text_color(if active { ui::head() } else { ui::chrome() })
            .when_some(light_status, |d, s| d.child(light(s).mr(px(6.))))
            .child(label(title, 11.5, 0.1))
            .child(
                div()
                    .absolute()
                    .bottom_0()
                    .left_0()
                    .right_0()
                    .h(px(2.))
                    .bg(if active { ui::agent() } else { ui::line_soft() }),
            );
        let action = |id: &'static str, icon: &'static str| {
            div()
                .id(id)
                .group(id)
                .h_full()
                .flex()
                .items_center()
                .px_2()
                .child(ui::hover_icon(icon, 13., id))
        };
        let mut actions = div().h_full().flex().items_center();
        match pane {
            Pane::Claude => actions = actions.child(action("new-claude", "plus")),
            Pane::Shell => actions = actions.child(action("new-shell", "square-terminal")),
            Pane::Changes => {}
        }
        actions = actions
            .child(action("menu", "ellipsis").on_click(cx.listener(move |b, _, _, cx| {
                b.menu = if b.menu == Some(pane) { None } else { Some(pane) };
                cx.notify();
            })))
            .child(
                action("zoom", if zoomed { "minimize-2" } else { "maximize-2" }).on_click(cx.listener(
                    move |b, _, _, cx| {
                        b.zoomed = if b.zoomed == Some(pane) { None } else { Some(pane) };
                        b.active = pane;
                        cx.notify();
                    },
                )),
            );
        let bar = div()
            .h(px(30.))
            .flex_none()
            .flex()
            .border_b_1()
            .border_color(ui::line_soft())
            .text_size(px(11.5))
            .child(tab)
            .child(div().flex_1())
            .child(actions);
        let menu = (self.menu == Some(pane)).then(|| self.menu_popup(pane, cx));
        // dockview's 1.5px rule, which Chromium draws 1px wide at this scale.
        let group = div()
            .border_1()
            .size_full()
            .flex()
            .flex_col()
            .relative()
            .border_color(ui::line())
            .bg(ui::sheet())
            .child(bar)
            .child(div().flex_1().min_h_0().child(body))
            .when_some(menu, |d, m| d.child(m));
        div()
            .flex_1()
            .min_w_0()
            .min_h_0()
            .border_1()
            .border_color(if active { ui::agent() } else { ui::line_faint() })
            .p(px(3.))
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(move |b, _, _, cx| {
                    if b.active != pane {
                        b.active = pane;
                        cx.notify();
                    }
                }),
            )
            .child(group)
    }

    fn menu_popup(&self, pane: Pane, cx: &mut Context<Self>) -> impl IntoElement {
        let item = |id: &'static str, text: &'static str| {
            div().id(id).flex().items_center().px_3().py(px(6.)).hover(|d| d.bg(ui::line_soft())).child(text)
        };
        let target = match pane {
            Pane::Claude => Some(self.claude.clone()),
            Pane::Shell => Some(self.shell.clone()),
            Pane::Changes => None,
        };
        let mut popup = div()
            .absolute()
            .top(px(30.))
            .right(px(30.))
            .min_w(px(112.))
            .border_1()
            .border_color(ui::line())
            .bg(ui::sheet())
            .py_1()
            .text_size(px(11.5))
            .text_color(ui::ink())
            .shadow_lg()
            .occlude()
            .on_mouse_down_out(cx.listener(|b, _, _, cx| {
                b.menu = None;
                cx.notify();
            }));
        if let Some(t) = target {
            let (t1, t2) = (t.clone(), t);
            popup = popup
                .child(item("restart", "Restart").on_click(cx.listener(move |b, _, _, cx| {
                    t1.update(cx, |p, cx| p.start(cx));
                    b.menu = None;
                    cx.notify();
                })))
                .child(item("benchmark", "Run benchmark").on_click(cx.listener(move |b, _, _, cx| {
                    t2.update(cx, |p, cx| p.run_benchmark(cx));
                    b.menu = None;
                    cx.notify();
                })));
        } else {
            popup = popup.child(div().px_3().py(px(6.)).text_color(ui::muted()).child("Nothing here in the spike"));
        }
        popup
    }
}

/// The drafting grid behind everything: faint 20px squares, stronger every 100px.
fn paint_grid(bounds: Bounds<Pixels>, window: &mut Window) {
    window.paint_quad(fill(bounds, ui::bg()));
    let (w, h) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
    let o = bounds.origin;
    let mut x = 0.;
    while x < w {
        let line = Bounds::new(point(o.x + px(x), o.y), size(px(1.), bounds.size.height));
        window.paint_quad(fill(line, ui::grid1()));
        if (x as i32) % 100 == 0 {
            window.paint_quad(fill(line, ui::grid2()));
        }
        x += 20.;
    }
    let mut y = 0.;
    while y < h {
        let line = Bounds::new(point(o.x, o.y + px(y)), size(bounds.size.width, px(1.)));
        window.paint_quad(fill(line, ui::grid1()));
        if (y as i32) % 100 == 0 {
            window.paint_quad(fill(line, ui::grid2()));
        }
        y += 20.;
    }
}

impl Render for Blueprint {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let status = self.claude.read(cx).status();
        let area = div().flex_1().min_w_0().min_h_0().flex().px(px(10.)).pb(px(10.)).gap(px(6.));
        let area = match self.zoomed {
            Some(p) => area.child(self.pane(p, status, cx)),
            None => area
                .child(
                    // dockview splits 1054px as 524 and 530, not in halves.
                    ui::grow(div(), 524.)
                        .min_w_0()
                        .flex()
                        .flex_col()
                        .gap(px(6.))
                        .child(ui::grow(self.pane(Pane::Claude, status, cx), 372.))
                        .child(ui::grow(self.pane(Pane::Shell, status, cx), 371.)),
                )
                .child(ui::grow(div(), 530.).min_w_0().flex().child(self.pane(Pane::Changes, status, cx))),
        };
        div()
            .size_full()
            .relative()
            .font_family(ui::UI_FONT)
            .text_size(px(13.))
            .line_height(relative(1.45))
            .text_color(ui::ink())
            .child(canvas(|_, _, _| (), |bounds, _, window, _| paint_grid(bounds, window)).absolute().size_full())
            .child(
                div()
                    .size_full()
                    .flex()
                    .flex_col()
                    .child(self.header(cx))
                    .child(div().flex_1().min_h_0().flex().child(self.sidebar(status)).child(area)),
            )
    }
}

/// PROTO_BENCH_CAT=<file>: full screen, then `cat <file>` in the Shell pane, first in the default
/// layout and then zoomed. Times Enter to the last output the screen shows, and the frames between.
async fn cat_bench(this: WeakEntity<Blueprint>, cx: &mut AsyncApp, file: String) {
    use std::sync::atomic::Ordering;
    let exec = cx.background_executor().clone();
    let timer = |ms| exec.timer(Duration::from_millis(ms));
    timer(2500).await;
    let Ok(shell) = this.read_with(cx, |b, _| b.shell.clone()) else { return };
    let mb = std::fs::metadata(&file).map(|m| m.len() as f64 / 1e6).unwrap_or(0.);
    for variant in ["layout", "zoomed"] {
        if variant == "zoomed" {
            let _ = this.update(cx, |b, cx| {
                b.zoomed = Some(Pane::Shell);
                b.active = Pane::Shell;
                cx.notify();
            });
        }
        let _ = shell.update(cx, |p, _| p.session.as_ref().map(|s| s.type_bytes(b"clear\r")));
        timer(1500).await;
        let size = shell.read_with(cx, |p, _| p.session.as_ref().map(|s| (s.cols, s.rows))).ok().flatten();
        let t0_ms = terminal::now_ms();
        let t0 = std::time::Instant::now();
        let _ = shell.update(cx, |p, cx| {
            p.frame_log = Some((t0, Vec::new()));
            if let Some(s) = &p.session {
                s.type_bytes(format!("cat {file}\r").as_bytes());
            }
            cx.notify();
        });
        let mut done_ok = false;
        for _ in 0..3000 {
            timer(20).await;
            let (seen, quiet) = shell
                .read_with(cx, |p, _| {
                    let last = p.session.as_ref().map_or(0, |s| s.last_output.load(Ordering::Relaxed));
                    (p.screen_text().contains("BENCH_DONE"), terminal::now_ms().saturating_sub(last) > 700)
                })
                .unwrap_or((false, false));
            if seen && quiet {
                done_ok = true;
                break;
            }
        }
        let last_ms = shell
            .read_with(cx, |p, _| p.session.as_ref().map_or(0, |s| s.last_output.load(Ordering::Relaxed)))
            .unwrap_or(0);
        let frames = shell.update(cx, |p, _| p.frame_log.take().map(|f| f.1).unwrap_or_default()).unwrap_or_default();
        let total_ms = last_ms.saturating_sub(t0_ms).max(1);
        let end = t0 + Duration::from_millis(total_ms + 20);
        let busy: Vec<_> = frames.iter().filter(|(t, _)| *t <= end).collect();
        let worst = busy.iter().map(|(_, d)| d.as_millis()).max().unwrap_or(0);
        let long = busy.iter().filter(|(_, d)| d.as_millis() > 50).count();
        println!(
            "BENCH app=gpui variant={variant} grid={size:?} mb={mb:.1} ms={total_ms} mbps={:.1} frames={} long={long} worst_ms={worst} rss_mb={} done={done_ok}",
            mb / (total_ms as f64 / 1000.),
            busy.len(),
            rss_mb()
        );
    }
    let _ = cx.update(|cx| cx.quit());
}

/// PROTO_LATENCY=<n>: types `a` into the Shell pane n times, through the window's key dispatch, at
/// 60-140 ms apart, and prints the time from key handler to the end of painting the echo's frame.
/// A backspace after each key, not timed, keeps the line short.
async fn latency_run(this: WeakEntity<Blueprint>, cx: &mut AsyncWindowContext, n: usize) {
    let exec = cx.background_executor().clone();
    exec.timer(Duration::from_millis(2500)).await;
    let Ok(shell) = this.read_with(cx, |b, _| b.shell.clone()) else { return };
    let _ = this.update_in(cx, |b, window, cx| {
        window.focus(&b.shell.read(cx).focus);
        b.shell.update(cx, |p, _| p.latency = Some((None, Vec::new())));
    });
    let mut seed = terminal::now_ms() | 1;
    let mut rand = move |lo: u64, hi: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        lo + seed % (hi - lo)
    };
    let key = |cx: &mut AsyncWindowContext, k: &str| {
        let ks = Keystroke::parse(k).unwrap();
        let _ = this.update_in(cx, |_, window, cx| window.dispatch_keystroke(ks, cx));
    };
    for _ in 0..n {
        exec.timer(Duration::from_millis(rand(60, 140))).await;
        key(cx, "a");
        for _ in 0..200 {
            exec.timer(Duration::from_millis(2)).await;
            if shell.read_with(cx, |p, _| p.latency.as_ref().is_some_and(|l| l.0.is_none())).unwrap_or(true) {
                break;
            }
        }
        exec.timer(Duration::from_millis(40)).await;
        key(cx, "backspace");
    }
    let samples = shell.read_with(cx, |p, _| p.latency.clone().map(|l| l.1)).ok().flatten().unwrap_or_default();
    let stats = |mut v: Vec<f64>| {
        v.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let q = |f: f64| v[((v.len() - 1) as f64 * f).round() as usize];
        format!("median={:.2} p95={:.2} max={:.2} min={:.2}", q(0.5), q(0.95), q(1.0), q(0.0))
    };
    println!("LATENCY app=gpui n={} parsed: {}", samples.len(), stats(samples.iter().map(|s| s.0).collect()));
    println!("LATENCY app=gpui n={} painted: {}", samples.len(), stats(samples.iter().map(|s| s.1).collect()));
    let _ = cx.update(|_, cx| cx.quit());
}

/// PROTO_SELFTEST=1: echo through the shell's PTY, benchmark the shell pane, print, quit.
async fn selftest_run(this: WeakEntity<Blueprint>, cx: &mut AsyncApp) {
    let exec = cx.background_executor().clone();
    let timer = |ms| exec.timer(Duration::from_millis(ms));
    timer(1500).await;
    let Ok(shell) = this.read_with(cx, |b, _| b.shell.clone()) else { return };
    let _ = shell.update(cx, |p, _| {
        if let Some(s) = &p.session {
            s.write(b"echo BP_$((40+2))\r");
        }
    });
    let mut echo_ok = false;
    for _ in 0..50 {
        timer(100).await;
        if shell.read_with(cx, |p, _| p.screen_text().contains("BP_42")).unwrap_or(false) {
            echo_ok = true;
            break;
        }
    }
    let size = shell.read_with(cx, |p, _| p.session.as_ref().map(|s| (s.cols, s.rows))).ok().flatten();
    if std::env::var("PROTO_SKIP_BENCH").is_err() {
        let _ = shell.update(cx, |p, cx| p.run_benchmark(cx));
        for _ in 0..300 {
            timer(100).await;
            if !shell.read_with(cx, |p, _| p.bench_running()).unwrap_or(false) {
                break;
            }
        }
    }
    let rows = this.read_with(cx, |b, cx| b.log.read(cx).rows.clone()).unwrap_or_default();
    println!("SELFTEST pty_echo={echo_ok} grid={size:?} rss_mb={}", rss_mb());
    for r in rows {
        println!(
            "SELFTEST bench pane={} mb={:.1} ms={} write_ms={} mbps={:.1} frames={} long={} worst_ms={}",
            r.pane, r.mb, r.ms, r.write_ms, r.mbps, r.frames, r.long_frames, r.worst_ms
        );
    }
    let hold = std::env::var("PROTO_HOLD").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
    timer(hold).await;
    let _ = cx.update(|cx| cx.quit());
}

fn main() {
    let selftest = std::env::var("PROTO_SELFTEST").is_ok_and(|v| v == "1");
    Application::new().with_assets(ui::Assets).run(move |cx: &mut App| {
        cx.text_system().add_fonts(ui::fonts()).expect("fonts");
        let bounds = Bounds::centered(None, size(px(1280.), px(800.)), cx);
        cx.open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                titlebar: Some(TitlebarOptions { title: Some("Blueprint".into()), ..Default::default() }),
                app_id: Some("blueprint-gpui-spike".into()),
                ..Default::default()
            },
            |window, cx| cx.new(|cx| Blueprint::new(selftest, window, cx)),
        )
        .unwrap();
        cx.on_window_closed(|cx| cx.quit()).detach();
        cx.activate(true);
    });
}
