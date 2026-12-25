//! Which characters may be in text that people read beside other text, such as the name of a key in
//! the activity.

/// Whether a character is seen as itself: no control, format, line or paragraph separator, other
/// space than the plain one, or character of no width. These can hide text, turn it around, or make
/// one name look like another.
pub(crate) fn is_plain(character: char) -> bool {
    !character.is_control()
        && !matches!(
            u32::from(character),
            // Spaces other than U+0020, and the separators of lines and paragraphs.
            0xa0 | 0x1680 | 0x2000..=0x200a | 0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000
            // Format characters of Unicode (category Cf).
            | 0xad | 0x600..=0x605 | 0x61c | 0x6dd | 0x70f | 0x890 | 0x891 | 0x8e2
            | 0x200b..=0x200f | 0x202a..=0x202e | 0x2060..=0x206f | 0xfeff | 0xfff0..=0xfffb
            | 0x110bd | 0x110cd | 0x13430..=0x1343f | 0x1bca0..=0x1bca3 | 0x1d173..=0x1d17a
            // Others that are shown as nothing: joiners, fillers, variation selectors, tags.
            | 0x34f | 0x115f | 0x1160 | 0x17b4 | 0x17b5 | 0x180b..=0x180f | 0x2800 | 0x3164
            | 0xfe00..=0xfe0f | 0xffa0 | 0xe0000..=0xe0fff
        )
}

/// The text with every other character replaced by U+FFFD, so that it shows that something was
/// there.
pub(crate) fn plain(text: &str) -> String {
    text.chars()
        .map(|character| {
            if is_plain(character) {
                character
            } else {
                '\u{fffd}'
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_not_seen_as_itself_is_replaced() {
        for wrong in "\n\u{7f}\u{ad}\u{a0}\u{200b}\u{200d}\u{200f}\u{2028}\u{2029}\u{202e}\u{2066}\u{feff}\u{e0041}".chars() {
            assert!(!is_plain(wrong), "{wrong:?}");
        }
        assert_eq!(
            plain("a b \u{e9}\u{4e2d}\u{202e}"),
            "a b \u{e9}\u{4e2d}\u{fffd}"
        );
    }
}
