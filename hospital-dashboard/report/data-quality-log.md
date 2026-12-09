# Data quality log

SYNTHETIC data. Issues were injected on purpose by `generate_data.py` to show the cleaning step.

| Dataset | Issue | Rows affected | Action |
|---|---|---|---|
| admissions | Inconsistent department labels (case/whitespace) | 15 | Stripped whitespace and normalised case |
| admissions | Exact duplicate rows | 30 | Dropped duplicates, kept first occurrence |
| admissions | Missing length of stay | 25 | Recomputed from admit/discharge dates |
| admissions | Negative (impossible) length of stay | 6 | Recomputed from admit/discharge dates |
| admissions | Missing satisfaction score | 60 | Left blank and excluded from satisfaction averages (not imputed) |
| ed_visits | Exact duplicate rows | 50 | Dropped duplicates |
| ed_visits | Missing ED wait time | 40 | Excluded from wait statistics (not imputed) |
| ed_visits | Outlier wait times (> 480 min, treated as recording errors) | 8 | Set to blank and excluded from wait statistics |
| bed_census | Occupied beds exceed available beds | 5 | Capped at available beds |
| appointments | Rows with no-shows > booked | 0 | None needed |
| staff_hours | Missing values | 0 | None needed |

Row counts (raw -> clean): admissions 12901 -> 12871, ed_visits 20393 -> 20343, appointments 1305 -> 1305, bed_census 2190 -> 2190, staff_hours 72 -> 72
