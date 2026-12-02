// PROTOTYPE — throwaway. Blueprint's look, from the real app's src/renderer/src/theme/tokens.css and
// workspace/dockview.css, as GPUI values and a few helpers.
use std::borrow::Cow;

use gpui::*;

pub const UI_FONT: &str = "BP Overpass";
pub const MONO_FONT: &str = "BP Cascadia";

fn hex(v: u32) -> Hsla {
    rgb(v).into()
}
fn line_a(a: f32) -> Hsla {
    Rgba { r: 207. / 255., g: 227. / 255., b: 1., a }.into()
}

pub fn bg() -> Hsla {
    hex(0x163b6a)
}
pub fn sheet() -> Hsla {
    hex(0x0f2c52)
}
pub fn grid1() -> Hsla {
    line_a(0.07)
}
pub fn grid2() -> Hsla {
    line_a(0.15)
}
pub fn chrome() -> Hsla {
    hex(0xdbe9ff)
}
pub fn head() -> Hsla {
    hex(0xe3efff)
}
pub fn ink() -> Hsla {
    hex(0xe6f0ff)
}
pub fn muted() -> Hsla {
    hex(0xa2bde2)
}
pub fn line() -> Hsla {
    hex(0xcfe3ff)
}
pub fn line_soft() -> Hsla {
    line_a(0.5)
}
pub fn line_faint() -> Hsla {
    line_a(0.3)
}
pub fn sel() -> Hsla {
    line_a(0.13)
}
pub fn agent() -> Hsla {
    hex(0xffd166)
}
pub fn wait() -> Hsla {
    hex(0xffa24c)
}
pub fn on_wait() -> Hsla {
    hex(0x0f2c52)
}
pub fn add() -> Hsla {
    hex(0x8fdc9c)
}
pub fn del() -> Hsla {
    hex(0xff8a7a)
}
pub fn add_bg() -> Hsla {
    Rgba { r: 143. / 255., g: 220. / 255., b: 156. / 255., a: 0.16 }.into()
}
pub fn del_bg() -> Hsla {
    Rgba { r: 1., g: 138. / 255., b: 122. / 255., a: 0.16 }.into()
}

/// Letter-spaced text, as CSS `letter-spacing: <em>em`. GPUI has no letter spacing, so this element
/// places each glyph itself at fractional x positions, with the spacing after every letter (the last
/// one included, as in CSS). It takes the inherited font family, colour and line height.
pub struct Tracked {
    text: SharedString,
    size: f32,
    em: f32,
    weight: FontWeight,
    normal_line_height: bool,
}

pub fn tracked(text: impl Into<SharedString>, size: f32, em: f32) -> Tracked {
    Tracked { text: text.into(), size, em, weight: FontWeight::NORMAL, normal_line_height: false }
}

/// An uppercase label: semibold, letter-spaced.
pub fn label(text: impl AsRef<str>, size: f32, em: f32) -> Tracked {
    Tracked { text: text.as_ref().to_uppercase().into(), size, em, weight: FontWeight::SEMIBOLD, normal_line_height: false }
}

impl Tracked {
    pub fn semibold(mut self) -> Self {
        self.weight = FontWeight::SEMIBOLD;
        self
    }

    /// `line-height: normal`, which elements styled with the CSS `font:` shorthand get.
    pub fn normal(mut self) -> Self {
        self.normal_line_height = true;
        self
    }
}

pub struct TrackedLayout {
    font: Font,
    xs: Vec<f32>,
}

impl IntoElement for Tracked {
    type Element = Self;
    fn into_element(self) -> Self {
        self
    }
}

impl Element for Tracked {
    type RequestLayoutState = TrackedLayout;
    type PrepaintState = ();

    fn id(&self) -> Option<ElementId> {
        None
    }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, TrackedLayout) {
        let inherited = window.text_style();
        let mut f = font(inherited.font_family.clone());
        f.weight = self.weight;
        let ts = window.text_system().clone();
        let id = ts.resolve_font(&f);
        let gap = self.size * self.em;
        let mut xs = Vec::new();
        let mut x = 0.;
        for c in self.text.chars() {
            xs.push(x);
            let adv = ts.advance(id, px(self.size), c).map(|s| f32::from(s.width)).unwrap_or(self.size * 0.6);
            x += adv + gap;
        }
        let line_h = if self.normal_line_height {
            normal_line_height(window, &f, self.size)
        } else {
            inherited.line_height.to_pixels(px(self.size).into(), window.rem_size())
        };
        let mut style = Style::default();
        style.size.width = px(x).into();
        style.size.height = line_h.into();
        style.flex_shrink = 0.;
        (window.request_layout(style, [], cx), TrackedLayout { font: f, xs })
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut TrackedLayout,
        _: &mut Window,
        _: &mut App,
    ) {
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut TrackedLayout,
        _: &mut (),
        window: &mut Window,
        cx: &mut App,
    ) {
        let color = window.text_style().color;
        for (c, x) in self.text.chars().zip(layout.xs.iter()) {
            if c == ' ' {
                continue;
            }
            let s = c.to_string();
            let run = TextRun {
                len: s.len(),
                font: layout.font.clone(),
                color,
                background_color: None,
                underline: None,
                strikethrough: None,
            };
            let shaped = window.text_system().shape_line(s.into(), px(self.size), &[run], None);
            let _ = shaped.paint(point(bounds.origin.x + px(*x), bounds.origin.y), bounds.size.height, window, cx);
        }
    }
}

/// What Chromium gives `line-height: normal`: the font's ascent and descent, each rounded.
pub fn normal_line_height(window: &Window, f: &Font, size: f32) -> Pixels {
    let ts = window.text_system();
    let id = ts.resolve_font(f);
    let a = f32::from(ts.ascent(id, px(size))).round();
    let d = f32::from(ts.descent(id, px(size))).abs().round();
    px(a + d)
}

/// A lucide icon. GPUI paints an SVG only in a colour set on the SVG itself, so the hover colour
/// comes from the button's group.
pub fn icon(name: &'static str, size: f32) -> Svg {
    svg().path(format!("icons/{name}.svg")).size(px(size)).flex_none().text_color(muted())
}

pub fn hover_icon(name: &'static str, size: f32, group: &'static str) -> Svg {
    icon(name, size).group_hover(group, |s| s.text_color(ink()))
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Status {
    Idle,
    Working,
    NeedsYou,
}

impl Status {
    pub fn label(self) -> &'static str {
        match self {
            Status::Idle => "Idle",
            Status::Working => "Working",
            Status::NeedsYou => "Needs you",
        }
    }
}

/// The 7px square that shows a Claude session's status.
pub fn light(status: Status) -> Div {
    let d = div().size(px(7.)).flex_none();
    match status {
        Status::Working => d.bg(agent()),
        Status::NeedsYou => d.bg(wait()),
        Status::Idle => d.border_1().border_color(muted()),
    }
}

/// Sets every border to `w` pixels, for widths the Tailwind-style helpers don't have (1.5px).
#[allow(dead_code)]
pub fn border_w<E: Styled>(mut e: E, w: f32) -> E {
    let width: AbsoluteLength = px(w).into();
    let b = &mut e.style().border_widths;
    b.top = Some(width);
    b.right = Some(width);
    b.bottom = Some(width);
    b.left = Some(width);
    e
}

/// Fonts and icons, built into the binary.
pub struct Assets;

impl AssetSource for Assets {
    fn load(&self, path: &str) -> anyhow::Result<Option<Cow<'static, [u8]>>> {
        let bytes: &'static [u8] = match path {
            "icons/plus.svg" => include_bytes!("../assets/icons/plus.svg"),
            "icons/square-terminal.svg" => include_bytes!("../assets/icons/square-terminal.svg"),
            "icons/ellipsis.svg" => include_bytes!("../assets/icons/ellipsis.svg"),
            "icons/maximize-2.svg" => include_bytes!("../assets/icons/maximize-2.svg"),
            "icons/minimize-2.svg" => include_bytes!("../assets/icons/minimize-2.svg"),
            "icons/settings.svg" => include_bytes!("../assets/icons/settings.svg"),
            _ => return Ok(None),
        };
        Ok(Some(Cow::Borrowed(bytes)))
    }
    fn list(&self, _: &str) -> anyhow::Result<Vec<SharedString>> {
        Ok(Vec::new())
    }
}

pub fn fonts() -> Vec<Cow<'static, [u8]>> {
    vec![
        Cow::Borrowed(include_bytes!("../assets/fonts/BPOverpass-Regular.ttf").as_slice()),
        Cow::Borrowed(include_bytes!("../assets/fonts/BPOverpass-SemiBold.ttf").as_slice()),
        Cow::Borrowed(include_bytes!("../assets/fonts/BPCascadia-Regular.ttf").as_slice()),
        Cow::Borrowed(include_bytes!("../assets/fonts/BPCascadia-SemiBold.ttf").as_slice()),
        Cow::Borrowed(include_bytes!("../assets/fonts/BPCascadia-Bold.ttf").as_slice()),
        Cow::Borrowed(include_bytes!("../assets/fonts/BPCascadia-Italic.ttf").as_slice()),
    ]
}

/// `align-self: center`, which GPUI's helpers don't have.
pub fn self_center<E: Styled>(mut e: E) -> E {
    e.style().align_self = Some(AlignSelf::Center);
    e
}

/// `flex: <grow> 1 0`, for panes that split their space unevenly, as dockview's do.
pub fn grow<E: Styled>(mut e: E, grow: f32) -> E {
    let st = e.style();
    st.flex_grow = Some(grow);
    st.flex_shrink = Some(1.);
    st.flex_basis = Some(px(0.).into());
    e
}
