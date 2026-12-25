//! Moments as people and databases write them.

/// Seconds since 1970 as `2026-12-25 10:00:00+00`, in UTC. PostgreSQL reads this form.
#[must_use]
pub fn utc(seconds: u64) -> String {
    let (days, rest) = (seconds / 86_400, seconds % 86_400);
    // Civil date from days, after Howard Hinnant's `civil_from_days`, for dates after 1970.
    let z = days + 719_468;
    let (era, day_of_era) = (z / 146_097, z % 146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted_month = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * shifted_month + 2) / 5 + 1;
    let month = if shifted_month < 10 {
        shifted_month + 3
    } else {
        shifted_month - 9
    };
    let year = year_of_era + era * 400 + u64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02} {:02}:{:02}:{:02}+00",
        rest / 3_600,
        rest / 60 % 60,
        rest % 60
    )
}

/// Seconds since 1970 of a moment such as `Feb 22 23:53:08 2027 GMT` or
/// `Mon, 22 Feb 2027 23:53:08 GMT`, as programs write the end of a certificate.
#[must_use]
pub fn from_words(text: &str) -> Option<u64> {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let (mut year, mut month, mut day, mut time) = (None, None, None, None);
    for word in text.split_whitespace() {
        if let Some(place) = MONTHS.iter().position(|name| *name == word) {
            month = u64::try_from(place + 1).ok();
        } else if let Ok(number) = word.parse::<u64>() {
            match number {
                1..=31 => day = Some(number),
                1970..=9999 => year = Some(number),
                _ => return None,
            }
        } else if word.contains(':') {
            let mut seconds = 0;
            for part in word.split(':') {
                seconds = seconds * 60 + part.parse::<u64>().ok().filter(|part| *part < 61)?;
            }
            time = Some(seconds);
        }
    }
    let (year, month, day) = (year?, month?, day?);
    // `days_from_civil`, the other way round from `utc`.
    let year = if month <= 2 { year - 1 } else { year };
    let shifted_month = if month > 2 { month - 3 } else { month + 9 };
    let day_of_year = (153 * shifted_month + 2) / 5 + day - 1;
    let day_of_era = year % 400 * 365 + year % 400 / 4 - year % 400 / 100 + day_of_year;
    (year / 400 * 146_097 + day_of_era)
        .checked_sub(719_468)
        .map(|days| days * 86_400 + time.unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::{from_words, utc};

    #[test]
    fn reads_the_end_of_a_certificate() {
        for text in ["Feb 22 23:53:08 2027 GMT", "Mon, 22 Feb 2027 23:53:08 GMT"] {
            assert_eq!(utc(from_words(text).unwrap()), "2027-02-22 23:53:08+00");
        }
        assert_eq!(from_words("Feb 29 00:00:00 2000 GMT"), Some(951_782_400));
        assert_eq!(from_words("soon"), None);
        assert_eq!(from_words("Feb 22 99:99:99 2027 GMT"), None);
    }

    #[test]
    fn writes_known_moments() {
        for (seconds, text) in [
            (0, "1970-01-01 00:00:00+00"),
            (951_782_399, "2000-02-28 23:59:59+00"),
            (951_782_400, "2000-02-29 00:00:00+00"),
            (1_798_761_599, "2026-12-31 23:59:59+00"),
            (4_107_542_400, "2100-03-01 00:00:00+00"),
        ] {
            assert_eq!(utc(seconds), text);
        }
    }
}
