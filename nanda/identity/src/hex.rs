//! Reading hex the way Python's `bytes.fromhex` does, which is how the harness reads every key and signature: each
//! byte is two hex digits in either case, and ASCII whitespace may stand between bytes (never inside one). A key the
//! harness accepts must be accepted here, or a verdict would differ (tests/reference/verify.jsonl).

/// `bytes.fromhex(text)`, or None where Python raises ValueError.
pub(crate) fn from_hex(text: &str) -> Option<Vec<u8>> {
    let mut bytes = Vec::with_capacity(text.len() / 2);
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if is_ascii_space(c) {
            continue;
        }
        let high = c.to_digit(16)?;
        let low = chars.next()?.to_digit(16)?;
        bytes.push(u8::try_from(high * 16 + low).ok()?);
    }
    Some(bytes)
}

/// Python's `Py_ISSPACE` for ASCII: space, tab, newline, vertical tab, form feed and carriage return.
fn is_ascii_space(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n' | '\x0b' | '\x0c' | '\r')
}

#[cfg(test)]
mod tests {
    use super::from_hex;

    #[test]
    fn reads_bytes_in_either_case() {
        assert_eq!(from_hex("00ffAb"), Some(vec![0x00, 0xff, 0xab]));
        assert_eq!(from_hex(""), Some(vec![]));
    }

    #[test]
    fn skips_whitespace_between_bytes_only() {
        assert_eq!(from_hex(" 0a \t0b\n"), Some(vec![0x0a, 0x0b]));
        assert_eq!(from_hex("\x0b0c\x0c\r"), Some(vec![0x0c]));
        assert_eq!(from_hex("0 a"), None);
    }

    #[test]
    fn refuses_odd_lengths_and_non_hex() {
        assert_eq!(from_hex("abc"), None);
        assert_eq!(from_hex("zz"), None);
        // Not ASCII whitespace: Python refuses these too.
        assert_eq!(from_hex("\u{a0}00"), None);
        assert_eq!(from_hex("٠٠"), None);
    }
}
