# Verdict

**Decided (2026-11-21): Electron + xterm.js 6 + WebGL.** In hands-on use it was "much, much better" than the alternatives, which matches the benchmarks below. Tauri, ghostty-web and Restty are out for now.

**Decided (2026-11-21): the Blueprint look**, with Default, Light and Dark schemes, after comparing it with Riso on live terminals (`pnpm looks`). Pane text (terminals, diff, paths) uses Cascadia Code; the window chrome uses Overpass. Riso is out.

Machine: Ubuntu 26.04, Wayland, AMD Radeon RX 9070 XT. Electron 45.4.1 (Chromium 156). Tauri 2.12.7 (WebKitGTK 2.52.6).

## Automated checks (`pnpm selftest`, `pnpm selftest:tauri`, 2026-11-21)

| Check | Electron | Tauri |
|---|---|---|
| Shell runs in a PTY, output reaches xterm.js + WebGL | pass | pass |
| Same with ghostty-web | pass | pass |
| Same with Restty | pass | pass (WebGL2 only: no WebGPU in WebKitGTK) |
| Git snapshot with a temporary index sees a file edit and shows its diff | pass | pass |
| Hook command (curl) reaches the app's hook listener | pass | pass |
| GPU in use | yes: ANGLE on the Radeon RX 9070 XT | can't tell: WebKit reports "Apple GPU" to hide the real GPU |

## Benchmark: 6.5 MB of colored, wide-character output written straight into the engine

| Engine | Electron: speed / worst frame | Tauri: speed / worst frame |
|---|---|---|
| xterm.js 6 + WebGL | **14 MB/s / 18 ms** (no frames over 50 ms) | 8.6 MB/s / 94 ms (2 frames over 50 ms) |
| ghostty-web 0.4 (canvas) | 10.8 MB/s / 12 ms | 4.2 MB/s / 19 ms |
| Restty 0.3 | 58 MB/s / 67 ms (WebGPU) | 3.3 MB/s / 119 ms (WebGL2) |

Every engine is faster in Electron: about 1.6× for xterm.js, 2.6× for ghostty-web, and much more for Restty, whose advantage depends on WebGPU. Tauri's worst frames are also longer for the GPU engines. Re-run in the interactive window, since results vary.

| Size and memory | Electron | Tauri |
|---|---|---|
| Runtime on disk | 274 MB (Electron's own files) | 13 MB (the whole app binary) |
| App processes' memory after the self-test | about 1,050 MB in 9 processes | about 890 MB in 6 processes |

Both memory numbers come right after creating three engines' terminals in a row with 6.5 MB of scrollback each. Compare idle numbers from normal use before deciding anything on memory.

## Still to decide by hand

- [ ] Claude's screen looks right and feels smooth in: xterm.js / ghostty-web / Restty
- [ ] Paste, selection, resizing and scrollback work in each
- [ ] Your own hooks still run inside the embedded Claude (`--settings` merges)
- [ ] Hook events arrive for a real Claude turn, and changes are attributed to the right pane
- [x] Tauri: builds (40 s release build) and all automated checks pass
- [ ] Tauri: the WebKitGTK rendering feels acceptable with a real Claude session
- [ ] Idle memory: Electron ___ MB vs Tauri ___ MB

## Findings so far

- Ubuntu's AppArmor blocks Chromium's sandbox for unpackaged Electron. Use `--no-sandbox` in development and ship an AppArmor profile in the package.
- Restty fetches fonts from a CDN by default. The real app must bundle them.
- Restty's `write()` calls back immediately, and while its runtime is still starting it only queues the input. (The first self-test run reported 12 ms for 6.5 MB this way.) Its callback isn't a reliable flow-control signal; the real app would need its own backpressure.

## Electron vs GPUI (2026-12-02)

Not decided yet. These are the measurements; how it feels in hands-on use is still to judge.

Compared: the real Blueprint app (Electron 45, xterm.js 6 + WebGL), and `gpui-proto/`, a Rust copy of its window on GPUI 0.2.2 with alacritty_terminal 0.26 (`pnpm proto:gpui`). The copy matches the Electron window to about a pixel at 1280×800: the same fonts, theme, layout, 8×17 terminal cells and 61-column Claude pane. Same machine as above.

### Speed: `cat` of 65 MB in the Shell pane, window full screen (2560×1440)

The file holds coloured, wide-character lines from the benchmark generator above, ten times over. Timed from Enter until the output stops; both apps had the same grid. Two runs each; the ranges cover both.

| | Electron | GPUI |
|---|---|---|
| Default layout (140×37): speed | 75–77 MB/s | **182–185 MB/s** |
| Default layout: worst frame | 24 ms | **11–13 ms** |
| Shell pane zoomed (288×78): speed | 78–79 MB/s | **134–135 MB/s** |
| Zoomed: worst frame | 18 ms | **7–8 ms** |
| Frames over 50 ms | 0 | 0 |

- Electron's time includes the hop from its main process to the page. GPUI reads the PTY on a background thread and draws once a frame.
- GPUI's clock stops at the last output it reads, and its paint follows within a frame (about 7 ms). Electron's stops at xterm's last draw.
- A first round with 6.5 MB pointed the same way (Electron 41–62 MB/s, GPUI 85–126 MB/s), but runs that short (50–160 ms) are noisy.
- How to rerun: `PROTO_BENCH_CAT=<file>` runs the GPUI side full screen. The Electron side was a throwaway Playwright spec on the real app, with `BLUEPRINT_E2E_HEADED=1`.

### Memory, while benchmarking full screen

| | Electron | GPUI |
|---|---|---|
| Default layout | 1,077 MB in several processes | **123 MB in 1 process** |
| Shell pane zoomed | 1,275 MB | **160 MB** |

Both exclude the shell. Electron's figure adds up its processes' RSS, which counts some shared memory more than once.

### Size

| | Electron (Blueprint 0.2.0) | GPUI |
|---|---|---|
| Download | 103 MB `.deb` | ≈5 MB (the binary with xz: 4.9 MB) |
| Installed | 282 MB | 16 MB, one file, fonts included (1.9 MB) |
| Needs | GTK 3, libnotify, NSS, libsecret and more | libxcb, libxkbcommon |

Nearly all of Electron's size is Chromium: the runtime is about 260 MB, and Blueprint's own code, node-pty included, is 7.7 MB. The GPUI figure is the `dist` profile build (stripped, link-time optimised), which passes the self-test.

### What the GPUI copy lacks

Claude's hooks (so every change counts as Claude's, Working means "printing output", and Needs you never shows), syntax colours in the difference, dragging panes and sashes, tabs, more Folders, Settings, IME and mouse reporting. A full port would grow; syntax highlighting with tree-sitter grammars is the only likely large addition, probably a few MB.

### Still to decide by hand

- [ ] Typing, scrolling, selection and resizing feel at least as smooth in GPUI as in Electron, with a real Claude session
- [ ] Text rendering (Cascadia Code, ligatures, CJK, emoji) looks as good in GPUI
- [ ] Worth porting: whether the gains above justify rebuilding the app in Rust
