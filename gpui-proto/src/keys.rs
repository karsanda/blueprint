// PROTOTYPE — throwaway. GPUI keystrokes to the bytes xterm sends for them.
use gpui::Keystroke;

pub fn to_bytes(ks: &Keystroke, app_cursor: bool) -> Option<Vec<u8>> {
    let m = &ks.modifiers;
    // xterm's modifier parameter: 1 + shift + 2*alt + 4*ctrl.
    let param = 1 + m.shift as u8 + 2 * m.alt as u8 + 4 * m.control as u8;
    let csi = |final_: char| -> Vec<u8> {
        if param > 1 {
            format!("\x1b[1;{param}{final_}").into_bytes()
        } else if app_cursor {
            format!("\x1bO{final_}").into_bytes()
        } else {
            format!("\x1b[{final_}").into_bytes()
        }
    };
    let tilde = |n: u8| -> Vec<u8> {
        if param > 1 { format!("\x1b[{n};{param}~").into_bytes() } else { format!("\x1b[{n}~").into_bytes() }
    };
    let alt = |b: &[u8]| -> Vec<u8> {
        if m.alt { [b"\x1b".as_slice(), b].concat() } else { b.to_vec() }
    };
    let bytes = match ks.key.as_str() {
        "up" => csi('A'),
        "down" => csi('B'),
        "right" => csi('C'),
        "left" => csi('D'),
        "home" => csi('H'),
        "end" => csi('F'),
        "pageup" => tilde(5),
        "pagedown" => tilde(6),
        "insert" => tilde(2),
        "delete" => tilde(3),
        "f1" => b"\x1bOP".to_vec(),
        "f2" => b"\x1bOQ".to_vec(),
        "f3" => b"\x1bOR".to_vec(),
        "f4" => b"\x1bOS".to_vec(),
        "f5" => tilde(15),
        "f6" => tilde(17),
        "f7" => tilde(18),
        "f8" => tilde(19),
        "f9" => tilde(20),
        "f10" => tilde(21),
        "f11" => tilde(23),
        "f12" => tilde(24),
        "enter" => alt(b"\r"),
        "escape" => alt(b"\x1b"),
        "tab" if m.shift => b"\x1b[Z".to_vec(),
        "tab" => alt(b"\t"),
        "backspace" if m.control => alt(b"\x08"),
        "backspace" => alt(b"\x7f"),
        "space" if m.control => b"\x00".to_vec(),
        key if m.control && !m.platform => {
            let c = key.chars().next()?;
            if key.chars().count() != 1 {
                return None;
            }
            let b = match c.to_ascii_lowercase() {
                c @ 'a'..='z' => c as u8 - b'a' + 1,
                '@' | '2' => 0,
                '[' | '3' => 0x1b,
                '\\' | '4' => 0x1c,
                ']' | '5' => 0x1d,
                '^' | '6' => 0x1e,
                '_' | '-' | '7' => 0x1f,
                '/' => 0x1f,
                '8' => 0x7f,
                _ => return None,
            };
            alt(&[b])
        }
        _ => {
            let text = ks.key_char.clone().or_else(|| (ks.key == "space").then(|| " ".to_string()))?;
            if m.platform {
                return None;
            }
            alt(text.as_bytes())
        }
    };
    Some(bytes)
}
