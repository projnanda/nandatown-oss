//! Strict JSON reading and RFC 8785 (JCS) writing for witness records.
//!
//! The format allows a subset of JSON in which every value has exactly one byte form:
//! integers only (within ±(2^53 − 1)), strings in Unicode NFC, printable-ASCII object keys,
//! and no duplicate keys. [`parse`] rejects anything outside that subset, and [`canonical`]
//! writes the RFC 8785 bytes of a [`Value`]. The bytes match the Python reference in
//! `dhritimandas/agent-evidence-schema`; `tests/vectors.rs` checks them against its vectors.
//! One difference in where a record is refused: this parser rejects keys that are not printable
//! ASCII, and nesting deeper than 64, at parse time. The Python reference rejects such keys at
//! schema validation, so both refuse the record.

use std::collections::BTreeMap;

use unicode_normalization::is_nfc;

use crate::Error;

/// The largest integer magnitude RFC 8785 can write exactly (2^53 − 1).
pub const MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;

/// Records nest a few levels deep; this bounds recursion on hostile input.
const MAX_DEPTH: usize = 64;

/// A JSON value in the strict subset.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Value {
    Null,
    Bool(bool),
    Int(i64),
    String(String),
    Array(Vec<Value>),
    Object(BTreeMap<String, Value>),
}

impl Value {
    /// The value at `key` if this is an object that has it.
    pub fn get(&self, key: &str) -> Option<&Value> {
        match self {
            Value::Object(map) => map.get(key),
            _ => None,
        }
    }

    /// The string, if this is a string.
    pub fn as_str(&self) -> Option<&str> {
        match self {
            Value::String(text) => Some(text),
            _ => None,
        }
    }
}

/// Parse record text under the strict rules. The top level must be an object.
pub fn parse(text: &str) -> Result<Value, Error> {
    let mut parser = Parser {
        bytes: text.as_bytes(),
        text,
        at: 0,
    };
    parser.skip_whitespace();
    let value = parser.value(0)?;
    parser.skip_whitespace();
    if parser.at != parser.bytes.len() {
        return Err(Error::Syntax(parser.at));
    }
    match value {
        Value::Object(_) => Ok(value),
        _ => Err(Error::NotObject),
    }
}

/// The RFC 8785 canonical bytes of `value`.
pub fn canonical(value: &Value) -> Vec<u8> {
    let mut out = Vec::new();
    write(value, &mut out);
    out
}

fn write(value: &Value, out: &mut Vec<u8>) {
    match value {
        Value::Null => out.extend_from_slice(b"null"),
        Value::Bool(true) => out.extend_from_slice(b"true"),
        Value::Bool(false) => out.extend_from_slice(b"false"),
        Value::Int(number) => out.extend_from_slice(number.to_string().as_bytes()),
        Value::String(text) => write_string(text, out),
        Value::Array(items) => {
            out.push(b'[');
            for (index, item) in items.iter().enumerate() {
                if index > 0 {
                    out.push(b',');
                }
                write(item, out);
            }
            out.push(b']');
        }
        Value::Object(map) => {
            // RFC 8785 sorts keys by UTF-16 code units. Keys are ASCII here, where that is the
            // same as byte order, but the general rule costs nothing.
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
            out.push(b'{');
            for (index, key) in keys.into_iter().enumerate() {
                if index > 0 {
                    out.push(b',');
                }
                write_string(key, out);
                out.push(b':');
                write(&map[key], out);
            }
            out.push(b'}');
        }
    }
}

/// ECMAScript `JSON.stringify` string form, which RFC 8785 adopts.
fn write_string(text: &str, out: &mut Vec<u8>) {
    out.push(b'"');
    for ch in text.chars() {
        match ch {
            '"' => out.extend_from_slice(b"\\\""),
            '\\' => out.extend_from_slice(b"\\\\"),
            '\u{08}' => out.extend_from_slice(b"\\b"),
            '\u{0C}' => out.extend_from_slice(b"\\f"),
            '\n' => out.extend_from_slice(b"\\n"),
            '\r' => out.extend_from_slice(b"\\r"),
            '\t' => out.extend_from_slice(b"\\t"),
            c if (c as u32) < 0x20 => {
                out.extend_from_slice(format!("\\u{:04x}", c as u32).as_bytes());
            }
            c => {
                let mut buffer = [0u8; 4];
                out.extend_from_slice(c.encode_utf8(&mut buffer).as_bytes());
            }
        }
    }
    out.push(b'"');
}

struct Parser<'a> {
    bytes: &'a [u8],
    text: &'a str,
    at: usize,
}

impl Parser<'_> {
    fn skip_whitespace(&mut self) {
        while let Some(b' ' | b'\t' | b'\n' | b'\r') = self.bytes.get(self.at) {
            self.at += 1;
        }
    }

    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.at).copied()
    }

    fn expect(&mut self, byte: u8) -> Result<(), Error> {
        if self.peek() == Some(byte) {
            self.at += 1;
            Ok(())
        } else {
            Err(Error::Syntax(self.at))
        }
    }

    fn value(&mut self, depth: usize) -> Result<Value, Error> {
        if depth > MAX_DEPTH {
            return Err(Error::TooDeep);
        }
        match self.peek() {
            Some(b'{') => self.object(depth),
            Some(b'[') => self.array(depth),
            Some(b'"') => Ok(Value::String(self.string()?)),
            Some(b'-' | b'0'..=b'9') => self.number(),
            Some(b't') => self.literal("true", Value::Bool(true)),
            Some(b'f') => self.literal("false", Value::Bool(false)),
            Some(b'n') => self.literal("null", Value::Null),
            Some(b'N' | b'I') => Err(Error::NonFinite),
            _ => Err(Error::Syntax(self.at)),
        }
    }

    fn literal(&mut self, word: &str, value: Value) -> Result<Value, Error> {
        if self.bytes[self.at..].starts_with(word.as_bytes()) {
            self.at += word.len();
            Ok(value)
        } else {
            Err(Error::Syntax(self.at))
        }
    }

    fn object(&mut self, depth: usize) -> Result<Value, Error> {
        self.expect(b'{')?;
        let mut map = BTreeMap::new();
        self.skip_whitespace();
        if self.peek() == Some(b'}') {
            self.at += 1;
            return Ok(Value::Object(map));
        }
        loop {
            self.skip_whitespace();
            if self.peek() != Some(b'"') {
                return Err(Error::Syntax(self.at));
            }
            let key = self.string()?;
            if !key.bytes().all(|b| (0x20..=0x7e).contains(&b)) {
                return Err(Error::NonAsciiKey(key));
            }
            self.skip_whitespace();
            self.expect(b':')?;
            self.skip_whitespace();
            let value = self.value(depth + 1)?;
            if map.contains_key(&key) {
                return Err(Error::DuplicateKey(key));
            }
            map.insert(key, value);
            self.skip_whitespace();
            match self.peek() {
                Some(b',') => self.at += 1,
                Some(b'}') => {
                    self.at += 1;
                    return Ok(Value::Object(map));
                }
                _ => return Err(Error::Syntax(self.at)),
            }
        }
    }

    fn array(&mut self, depth: usize) -> Result<Value, Error> {
        self.expect(b'[')?;
        let mut items = Vec::new();
        self.skip_whitespace();
        if self.peek() == Some(b']') {
            self.at += 1;
            return Ok(Value::Array(items));
        }
        loop {
            self.skip_whitespace();
            items.push(self.value(depth + 1)?);
            self.skip_whitespace();
            match self.peek() {
                Some(b',') => self.at += 1,
                Some(b']') => {
                    self.at += 1;
                    return Ok(Value::Array(items));
                }
                _ => return Err(Error::Syntax(self.at)),
            }
        }
    }

    fn number(&mut self) -> Result<Value, Error> {
        let start = self.at;
        if self.peek() == Some(b'-') {
            self.at += 1;
        }
        match self.peek() {
            Some(b'0') => self.at += 1,
            Some(b'1'..=b'9') => {
                while let Some(b'0'..=b'9') = self.peek() {
                    self.at += 1;
                }
            }
            _ => return Err(Error::Syntax(self.at)),
        }
        if let Some(b'.' | b'e' | b'E') = self.peek() {
            return Err(Error::Float(start));
        }
        if let Some(b'0'..=b'9') = self.peek() {
            // A leading zero followed by digits, such as `01`.
            return Err(Error::Syntax(self.at));
        }
        let token = &self.text[start..self.at];
        // `-0` reads as 0, as in the Python reference.
        let number: i128 = token.parse().map_err(|_| Error::Syntax(start))?;
        if number.unsigned_abs() > MAX_SAFE_INTEGER as u128 {
            return Err(Error::IntegerRange(start));
        }
        Ok(Value::Int(number as i64))
    }

    fn string(&mut self) -> Result<String, Error> {
        let start = self.at;
        self.expect(b'"')?;
        let mut out = String::new();
        loop {
            let Some(byte) = self.peek() else {
                return Err(Error::Syntax(start));
            };
            match byte {
                b'"' => {
                    self.at += 1;
                    break;
                }
                b'\\' => {
                    self.at += 1;
                    let escaped = self.peek().ok_or(Error::Syntax(self.at))?;
                    self.at += 1;
                    match escaped {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{08}'),
                        b'f' => out.push('\u{0C}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => out.push(self.unicode_escape()?),
                        _ => return Err(Error::Syntax(self.at - 1)),
                    }
                }
                0x00..=0x1f => return Err(Error::Syntax(self.at)),
                _ => {
                    // Copy one UTF-8 character. `text` is a &str, so it is valid UTF-8.
                    let rest = &self.text[self.at..];
                    let ch = rest.chars().next().ok_or(Error::Syntax(self.at))?;
                    out.push(ch);
                    self.at += ch.len_utf8();
                }
            }
        }
        if !is_nfc(&out) {
            return Err(Error::NotNfc(out));
        }
        Ok(out)
    }

    fn hex4(&mut self) -> Result<u32, Error> {
        let digits = self
            .text
            .get(self.at..self.at + 4)
            .ok_or(Error::Syntax(self.at))?;
        let code = u32::from_str_radix(digits, 16).map_err(|_| Error::Syntax(self.at))?;
        if !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(Error::Syntax(self.at));
        }
        self.at += 4;
        Ok(code)
    }

    /// One `\uXXXX` escape (after the `\u`), joining a surrogate pair. A lone surrogate has no
    /// UTF-8 form, so it is rejected.
    fn unicode_escape(&mut self) -> Result<char, Error> {
        let first = self.hex4()?;
        let code = match first {
            0xD800..=0xDBFF => {
                if !self.bytes[self.at..].starts_with(b"\\u") {
                    return Err(Error::LoneSurrogate);
                }
                self.at += 2;
                let second = self.hex4()?;
                if !(0xDC00..=0xDFFF).contains(&second) {
                    return Err(Error::LoneSurrogate);
                }
                0x10000 + ((first - 0xD800) << 10) + (second - 0xDC00)
            }
            0xDC00..=0xDFFF => return Err(Error::LoneSurrogate),
            other => other,
        };
        char::from_u32(code).ok_or(Error::LoneSurrogate)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn canon(text: &str) -> String {
        String::from_utf8(canonical(&parse(text).unwrap())).unwrap()
    }

    #[test]
    fn writes_sorted_keys_without_whitespace() {
        assert_eq!(
            canon(r#"{ "b": 1, "a": [true, null, "x"] }"#),
            r#"{"a":[true,null,"x"],"b":1}"#
        );
    }

    #[test]
    fn escapes_like_json_stringify() {
        assert_eq!(
            canon(r#"{"a":"q\"b\\s\/\b\f\n\r\t\u0001\u001f\u007f\u2028é"}"#),
            "{\"a\":\"q\\\"b\\\\s/\\b\\f\\n\\r\\t\\u0001\\u001f\u{7f}\u{2028}é\"}"
        );
    }

    #[test]
    fn reads_negative_zero_as_zero_and_keeps_the_safe_range() {
        assert_eq!(
            canon(r#"{"a":-0,"b":9007199254740991,"c":-9007199254740991}"#),
            r#"{"a":0,"b":9007199254740991,"c":-9007199254740991}"#
        );
        assert!(matches!(
            parse(r#"{"a":9007199254740992}"#),
            Err(Error::IntegerRange(_))
        ));
        assert!(matches!(
            parse(r#"{"a":-99999999999999999999999}"#),
            Err(Error::IntegerRange(_))
        ));
    }

    #[test]
    fn joins_surrogate_pairs_and_rejects_lone_ones() {
        assert_eq!(canon(r#"{"a":"\ud83d\ude00"}"#), "{\"a\":\"\u{1F600}\"}");
        for text in [
            r#"{"a":"\ud83d"}"#,
            r#"{"a":"\ude00"}"#,
            r#"{"a":"\ud83d\u0041"}"#,
        ] {
            assert!(matches!(parse(text), Err(Error::LoneSurrogate)), "{text}");
        }
    }

    #[test]
    fn rejects_everything_outside_the_strict_subset() {
        type Case = (&'static str, fn(&Error) -> bool);
        let cases: &[Case] = &[
            (r#"{"a":1.0}"#, |e| matches!(e, Error::Float(_))),
            (r#"{"a":1e2}"#, |e| matches!(e, Error::Float(_))),
            (r#"{"a":NaN}"#, |e| matches!(e, Error::NonFinite)),
            (r#"{"a":Infinity}"#, |e| matches!(e, Error::NonFinite)),
            (r#"{"a":1,"a":2}"#, |e| matches!(e, Error::DuplicateKey(_))),
            ("{\"é\":1}", |e| matches!(e, Error::NonAsciiKey(_))),
            ("{\"a\":\"cafe\u{301}\"}", |e| matches!(e, Error::NotNfc(_))),
            (r#"{"a":"cafe\u0301"}"#, |e| matches!(e, Error::NotNfc(_))),
            ("[1]", |e| matches!(e, Error::NotObject)),
            (r#"{"a":01}"#, |e| matches!(e, Error::Syntax(_))),
            (r#"{"a":1} x"#, |e| matches!(e, Error::Syntax(_))),
            ("{\"a\":\"\u{1}\"}", |e| matches!(e, Error::Syntax(_))),
            (r#"{"a":"\x"}"#, |e| matches!(e, Error::Syntax(_))),
            (r#"{"a":"\u12G4"}"#, |e| matches!(e, Error::Syntax(_))),
            (r#"{"a":tru}"#, |e| matches!(e, Error::Syntax(_))),
            (r#"{"a" 1}"#, |e| matches!(e, Error::Syntax(_))),
            (r#"{"a":[1 2]}"#, |e| matches!(e, Error::Syntax(_))),
            (r#"{"a":"open"#, |e| matches!(e, Error::Syntax(_))),
            (r#"{1:2}"#, |e| matches!(e, Error::Syntax(_))),
            (r#"{"a":-}"#, |e| matches!(e, Error::Syntax(_))),
            ("", |e| matches!(e, Error::Syntax(_))),
        ];
        for (text, check) in cases {
            let error = parse(text).expect_err(text);
            assert!(check(&error), "{text}: {error:?}");
        }
    }

    #[test]
    fn bounds_nesting_depth() {
        let deep = format!("{{\"a\":{}1{}}}", "[".repeat(100), "]".repeat(100));
        assert!(matches!(parse(&deep), Err(Error::TooDeep)));
        let ok = format!("{{\"a\":{}1{}}}", "[".repeat(10), "]".repeat(10));
        assert!(parse(&ok).is_ok());
    }

    #[test]
    fn accessors_return_none_on_other_shapes() {
        let value = parse(r#"{"a":"x","b":[]}"#).unwrap();
        assert_eq!(value.get("a").and_then(Value::as_str), Some("x"));
        assert_eq!(value.get("b").and_then(Value::as_str), None);
        assert_eq!(value.get("a").and_then(|a| a.get("x")), None);
        assert_eq!(canon(r#"{"e":{},"f":[]}"#), r#"{"e":{},"f":[]}"#);
    }
}
