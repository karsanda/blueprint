// PROTOTYPE — throwaway. Blueprint's default terminal theme, copied from the real app's
// src/renderer/src/theme/xterm.ts, so this looks like the terminal you already use.
use alacritty_terminal::vte::ansi::NamedColor;
use gpui::{Hsla, Rgba};

#[derive(Clone, Copy)]
pub struct Rgb8(pub u8, pub u8, pub u8);

impl Rgb8 {
    pub fn hsla(self) -> Hsla {
        Rgba { r: self.0 as f32 / 255., g: self.1 as f32 / 255., b: self.2 as f32 / 255., a: 1. }.into()
    }
}

const fn hex(v: u32) -> Rgb8 {
    Rgb8((v >> 16) as u8, (v >> 8) as u8, v as u8)
}

pub const BACKGROUND: Rgb8 = hex(0x0f2c52);
pub const FOREGROUND: Rgb8 = hex(0xe6f0ff);
pub const CURSOR: Rgb8 = hex(0xffd166);
/// rgba(207,227,255,.28) in the real app.
pub fn selection() -> Hsla {
    Rgba { r: 207. / 255., g: 227. / 255., b: 1., a: 0.28 }.into()
}

const ANSI: [u32; 16] = [
    0x0b1a33, 0xff8a7a, 0x8fdc9c, 0xffd166, 0x7fb4ff, 0xe3a6ff, 0x8fe3f0, 0xdbe6f5, // normal
    0x6d8bb8, 0xffb0a5, 0xb6efc0, 0xffe3a0, 0xa9cdff, 0xf0c8ff, 0xb8f1f8, 0xffffff, // bright
];

/// The 256-colour palette plus the named colours, as xterm.js builds it.
#[derive(Clone)]
pub struct Palette(pub [Rgb8; 270]);

impl Palette {
    pub fn blueprint() -> Self {
        let mut p = [Rgb8(0, 0, 0); 270];
        for (i, v) in ANSI.iter().enumerate() {
            p[i] = hex(*v);
        }
        let steps = [0u8, 95, 135, 175, 215, 255];
        for i in 0..216 {
            p[16 + i] = Rgb8(steps[i / 36], steps[(i / 6) % 6], steps[i % 6]);
        }
        for i in 0..24 {
            let v = 8 + 10 * i as u8;
            p[232 + i] = Rgb8(v, v, v);
        }
        p[NamedColor::Foreground as usize] = FOREGROUND;
        p[NamedColor::Background as usize] = BACKGROUND;
        p[NamedColor::Cursor as usize] = CURSOR;
        p[NamedColor::BrightForeground as usize] = hex(0xffffff);
        p[NamedColor::DimForeground as usize] = dim(FOREGROUND);
        for i in 0..8 {
            p[NamedColor::DimBlack as usize + i] = dim(p[i]);
        }
        Palette(p)
    }

    pub fn index(&self, i: usize) -> Rgb8 {
        self.0.get(i).copied().unwrap_or(FOREGROUND)
    }
}

pub fn dim(c: Rgb8) -> Rgb8 {
    Rgb8((c.0 as f32 * 0.66) as u8, (c.1 as f32 * 0.66) as u8, (c.2 as f32 * 0.66) as u8)
}
