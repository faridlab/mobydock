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

#[cfg(test)]
mod tests {
    use super::utc;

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
