# %% [markdown]
# # Step 1 - Generate a SYNTHETIC hospital dataset
# "Demo General Hospital" is fictional. Every row below is random, produced with a fixed seed.
# No real patients, no real names, no real hospital. Not for clinical use.

# %%
from pathlib import Path
import numpy as np
import pandas as pd

SEED = 20261209
OUT = Path("data")
OUT.mkdir(exist_ok=True)
rng = np.random.default_rng(SEED)

HOSPITAL = "Demo General Hospital (fictional)"
YEAR = 2025
DAYS = pd.date_range(f"{YEAR}-01-01", f"{YEAR}-12-31", freq="D")

# per department: beds, admissions/day, mean LOS, readmit prob, appts/day, no-show prob, satisfaction mean, staff FTE
DEPTS = {
    "Emergency":        dict(beds=30, adm=7.0, los=1.8, readmit=0.10, appts=0,  noshow=0.00, sat=3.7, fte=60),
    "Internal Medicine": dict(beds=60, adm=9.0, los=5.2, readmit=0.14, appts=45, noshow=0.11, sat=4.0, fte=70),
    "Surgery":          dict(beds=50, adm=7.0, los=4.1, readmit=0.07, appts=30, noshow=0.07, sat=4.2, fte=75),
    "Pediatrics":       dict(beds=35, adm=5.5, los=3.2, readmit=0.06, appts=40, noshow=0.13, sat=4.4, fte=45),
    "Maternity":        dict(beds=30, adm=5.0, los=2.6, readmit=0.04, appts=35, noshow=0.09, sat=4.5, fte=40),
    "Orthopedics":      dict(beds=40, adm=4.5, los=4.8, readmit=0.08, appts=38, noshow=0.10, sat=4.1, fte=50),
}


def season(day):
    """Mild winter bump for respiratory season, so trends look natural."""
    return 1 + 0.15 * np.cos((day.day_of_year - 20) / 365 * 2 * np.pi)


# %% [markdown]
# ## Admissions (one row per admission, with LOS, 30-day readmission flag, satisfaction 1-5)

# %%
rows = []
aid = 1
for d, p in DEPTS.items():
    for day in DAYS:
        n = rng.poisson(p["adm"] * season(day) * (0.85 if day.day_of_week >= 4 else 1.0))
        for _ in range(n):
            los = max(1, int(round(rng.gamma(shape=2.2, scale=p["los"] / 2.2))))
            sat = int(np.clip(round(rng.normal(p["sat"], 0.8)), 1, 5))
            rows.append((f"A{aid:06d}", f"P{rng.integers(1, 6000):05d}", d, day, day + pd.Timedelta(days=los),
                         los, int(rng.random() < p["readmit"]), sat))
            aid += 1
admissions = pd.DataFrame(rows, columns=["admission_id", "patient_ref", "department", "admit_date",
                                         "discharge_date", "los_days", "readmitted_30d", "satisfaction_1_5"])
# Patients with a discharge after the year end are still in hospital: keep them, discharge date stays set
admissions["admit_date"] = admissions["admit_date"].dt.strftime("%Y-%m-%d")
admissions["discharge_date"] = admissions["discharge_date"].dt.strftime("%Y-%m-%d")

# %% [markdown]
# ## ED visits (waiting time in minutes, log-normal so it has a realistic long tail)

# %%
rows = []
for day in DAYS:
    n = rng.poisson(55 * season(day) * (1.1 if day.day_of_week in (0, 6) else 1.0))
    waits = np.clip(rng.lognormal(mean=np.log(38), sigma=0.55, size=n) * (1 + 0.2 * (day.month in (1, 2, 12))), 3, 420)
    triage = rng.choice([1, 2, 3, 4, 5], size=n, p=[0.02, 0.13, 0.40, 0.35, 0.10])
    for w, t in zip(waits, triage):
        rows.append((day.strftime("%Y-%m-%d"), int(t), int(round(w))))
ed = pd.DataFrame(rows, columns=["visit_date", "triage_level", "wait_minutes"])
ed.insert(0, "visit_id", [f"E{i:06d}" for i in range(1, len(ed) + 1)])

# %% [markdown]
# ## Appointments (outpatient clinics; status = attended or no_show)

# %%
rows = []
for d, p in DEPTS.items():
    if p["appts"] == 0:
        continue
    for day in DAYS:
        if day.day_of_week in (4, 5):  # weekend in many regions; clinics closed
            continue
        n = rng.poisson(p["appts"])
        ns = rng.binomial(n, p["noshow"] * (1.15 if day.month in (6, 7, 8) else 1.0))
        rows.append((d, day.strftime("%Y-%m-%d"), n, int(ns)))
appointments = pd.DataFrame(rows, columns=["department", "appt_date", "appointments_booked", "no_shows"])

# %% [markdown]
# ## Daily bed census and monthly staff hours

# %%
rows = []
for d, p in DEPTS.items():
    occ = 0.75
    for day in DAYS:
        target = 0.78 * season(day) * (1.1 if d == "Emergency" else 1.0)
        occ = float(np.clip(0.7 * occ + 0.3 * target + rng.normal(0, 0.03), 0.4, 1.0))
        rows.append((d, day.strftime("%Y-%m-%d"), p["beds"], int(round(occ * p["beds"]))))
beds = pd.DataFrame(rows, columns=["department", "date", "beds_available", "beds_occupied"])

rows = []
for d, p in DEPTS.items():
    for m in range(1, 13):
        sched = p["fte"] * 160 * rng.normal(1.0, 0.01)
        winter = 1 + 0.08 * (m in (1, 2, 12))
        worked = sched * winter * rng.normal(1.0, 0.015)
        overtime = max(0.0, worked - sched) + sched * rng.uniform(0.01, 0.03)
        rows.append((d, f"{YEAR}-{m:02d}", round(sched, 1), round(worked, 1), round(overtime, 1)))
staff = pd.DataFrame(rows, columns=["department", "month", "scheduled_hours", "worked_hours", "overtime_hours"])

# %% [markdown]
# ## Inject data-quality problems on purpose
# Real exports are messy. The analysis step must find and fix these. Issues are recorded in the log by analysis.

# %%
# 1. missing values
admissions.loc[rng.choice(len(admissions), 60, replace=False), "satisfaction_1_5"] = np.nan
admissions.loc[rng.choice(len(admissions), 25, replace=False), "los_days"] = np.nan
ed.loc[rng.choice(len(ed), 40, replace=False), "wait_minutes"] = np.nan
# 2. exact duplicate rows
admissions = pd.concat([admissions, admissions.sample(30, random_state=1)], ignore_index=True)
ed = pd.concat([ed, ed.sample(50, random_state=2)], ignore_index=True)
# 3. outliers / impossible values
ed.loc[rng.choice(len(ed), 8, replace=False), "wait_minutes"] = 9999
admissions.loc[rng.choice(len(admissions), 6, replace=False), "los_days"] = -3
beds.loc[rng.choice(len(beds), 5, replace=False), "beds_occupied"] += 40
# 4. inconsistent label spelling
admissions.loc[rng.choice(len(admissions), 15, replace=False), "department"] = "surgery "

for name, df in dict(admissions=admissions, ed_visits=ed, appointments=appointments,
                     bed_census=beds, staff_hours=staff).items():
    df.to_csv(OUT / f"{name}.csv", index=False)
    print(f"{name}.csv: {len(df)} rows")
print("SYNTHETIC data written to", OUT.resolve())

