# %% [markdown]
# # Step 2 - Clean the data and compute KPIs
# Input: the synthetic CSVs in `data/`. Output: `report/kpis.json`, `report/data-quality-log.md`,
# and the JSON embedded in `index.html` (when that file exists next to this script).

# %%
import json
import re
from pathlib import Path
import numpy as np
import pandas as pd

DATA, REPORT = Path("data"), Path("report")
REPORT.mkdir(exist_ok=True)
log = []  # (dataset, issue, found, action)


def note(ds, issue, found, action):
    log.append((ds, issue, int(found), action))


adm = pd.read_csv(DATA / "admissions.csv")
ed = pd.read_csv(DATA / "ed_visits.csv")
appt = pd.read_csv(DATA / "appointments.csv")
beds = pd.read_csv(DATA / "bed_census.csv")
staff = pd.read_csv(DATA / "staff_hours.csv")
raw_counts = {"admissions": len(adm), "ed_visits": len(ed), "appointments": len(appt),
              "bed_census": len(beds), "staff_hours": len(staff)}

# %% [markdown]
# ## Cleaning

# %%
# --- admissions
adm["department"] = adm["department"].str.strip().str.title()
n_fix = (pd.read_csv(DATA / "admissions.csv")["department"] != adm["department"]).sum()
note("admissions", "Inconsistent department labels (case/whitespace)", n_fix, "Stripped whitespace and normalised case")

n = adm.duplicated().sum()
adm = adm.drop_duplicates().reset_index(drop=True)
note("admissions", "Exact duplicate rows", n, "Dropped duplicates, kept first occurrence")

for c in ["admit_date", "discharge_date"]:
    adm[c] = pd.to_datetime(adm[c])
calc_los = (adm["discharge_date"] - adm["admit_date"]).dt.days
bad = adm["los_days"].isna() | (adm["los_days"] < 0)
note("admissions", "Missing length of stay", adm["los_days"].isna().sum(), "Recomputed from admit/discharge dates")
note("admissions", "Negative (impossible) length of stay", (adm["los_days"] < 0).sum(), "Recomputed from admit/discharge dates")
adm.loc[bad, "los_days"] = calc_los[bad]

n = adm["satisfaction_1_5"].isna().sum()
note("admissions", "Missing satisfaction score", n, "Left blank and excluded from satisfaction averages (not imputed)")

# --- ED visits
n = ed.duplicated().sum()
ed = ed.drop_duplicates().reset_index(drop=True)
note("ed_visits", "Exact duplicate rows", n, "Dropped duplicates")
n = ed["wait_minutes"].isna().sum()
note("ed_visits", "Missing ED wait time", n, "Excluded from wait statistics (not imputed)")
out = ed["wait_minutes"] > 480
note("ed_visits", "Outlier wait times (> 480 min, treated as recording errors)", out.sum(),
     "Set to blank and excluded from wait statistics")
ed.loc[out, "wait_minutes"] = np.nan

# --- bed census
over = beds["beds_occupied"] > beds["beds_available"]
note("bed_census", "Occupied beds exceed available beds", over.sum(), "Capped at available beds")
beds.loc[over, "beds_occupied"] = beds.loc[over, "beds_available"]

# --- final checks
note("appointments", "Rows with no-shows > booked", (appt["no_shows"] > appt["appointments_booked"]).sum(), "None needed")
note("staff_hours", "Missing values", staff.isna().sum().sum(), "None needed")

# %% [markdown]
# ## KPIs per department and month
# Counts and sums are stored so that any filter (one department or all) can be re-aggregated correctly.

# %%
adm["month"] = adm["admit_date"].dt.strftime("%Y-%m")
adm["dmonth"] = adm["discharge_date"].dt.strftime("%Y-%m")
beds["month"] = beds["date"].str[:7]
appt["month"] = appt["appt_date"].str[:7]
ed["month"] = ed["visit_date"].str[:7]

k = adm.groupby(["department", "month"]).agg(
    admissions=("admission_id", "count"), los_sum=("los_days", "sum"), los_n=("los_days", "count"),
    readmits=("readmitted_30d", "sum"), sat_sum=("satisfaction_1_5", "sum"), sat_n=("satisfaction_1_5", "count"))
dis = adm[adm["dmonth"].str.startswith("2025")].groupby(["department", "dmonth"]).size().rename("discharges")
dis.index.names = ["department", "month"]
k = k.join(dis, how="outer")
k = k.join(beds.groupby(["department", "month"]).agg(occupied_bed_days=("beds_occupied", "sum"),
                                                     available_bed_days=("beds_available", "sum")), how="outer")
k = k.join(appt.groupby(["department", "month"]).agg(appointments=("appointments_booked", "sum"),
                                                     no_shows=("no_shows", "sum")), how="outer")
staff = staff.rename(columns={"month": "month"}).set_index(["department", "month"])
k = k.join(staff, how="outer").fillna(0).reset_index()
for c in ["admissions", "los_n", "readmits", "sat_n", "discharges", "occupied_bed_days",
          "available_bed_days", "appointments", "no_shows"]:
    k[c] = k[c].astype(int)
k["occupancy_pct"] = (100 * k["occupied_bed_days"] / k["available_bed_days"]).round(1)
k["avg_los_days"] = (k["los_sum"] / k["los_n"].replace(0, np.nan)).round(2)
k["readmission_rate_pct"] = (100 * k["readmits"] / k["admissions"].replace(0, np.nan)).round(1)
k["no_show_rate_pct"] = (100 * k["no_shows"] / k["appointments"].replace(0, np.nan)).round(1)
k["avg_satisfaction"] = (k["sat_sum"] / k["sat_n"].replace(0, np.nan)).round(2)
k["staff_hours_per_admission"] = (k["worked_hours"] / k["admissions"].replace(0, np.nan)).round(1)
k = k.replace({np.nan: None})

# ED wait: monthly stats + distribution
bins = [0, 15, 30, 45, 60, 90, 120, 180, 480]
labels = ["0-15", "15-30", "30-45", "45-60", "60-90", "90-120", "120-180", "180+"]
edv = ed.dropna(subset=["wait_minutes"]).copy()
edv["bin"] = pd.cut(edv["wait_minutes"], bins=bins, labels=labels, right=True, include_lowest=True)
ed_months = sorted(edv["month"].unique())
ed_out = {"bins": labels, "months": ed_months, "counts_by_month": [], "monthly": []}
for m in ed_months:
    s = edv[edv["month"] == m]
    ed_out["counts_by_month"].append([int((s["bin"] == b).sum()) for b in labels])
    ed_out["monthly"].append({"month": m, "visits": int(len(s)), "mean": round(s["wait_minutes"].mean(), 1),
                              "median": round(s["wait_minutes"].median(), 1),
                              "p90": round(s["wait_minutes"].quantile(0.9), 1)})
ed_out["overall"] = {"visits": int(len(edv)), "mean": round(edv["wait_minutes"].mean(), 1),
                     "median": round(edv["wait_minutes"].median(), 1),
                     "p90": round(edv["wait_minutes"].quantile(0.9), 1)}

out = {
    "meta": {"hospital": "Demo General Hospital (fictional)", "label": "SYNTHETIC DATA - not real patient data - not for clinical use",
             "period": "2025-01 to 2025-12", "generated_with": "analysis.py (pandas)",
             "raw_rows": raw_counts,
             "clean_rows": {"admissions": len(adm), "ed_visits": len(ed), "appointments": len(appt),
                            "bed_census": len(beds), "staff_hours": len(staff)}},
    "departments": sorted(k["department"].unique().tolist()),
    "months": sorted(k["month"].unique().tolist()),
    "kpis": k.to_dict(orient="records"),
    "ed_wait": ed_out,
    "data_quality": [{"dataset": a, "issue": b, "found": c, "action": d} for a, b, c, d in log],
}
(REPORT / "kpis.json").write_text(json.dumps(out, indent=1), encoding="utf-8")

# %% [markdown]
# ## Data-quality log

# %%
md = ["# Data quality log", "", "SYNTHETIC data. Issues were injected on purpose by `generate_data.py` to show the cleaning step.", "",
      "| Dataset | Issue | Rows affected | Action |", "|---|---|---|---|"]
md += [f"| {a} | {b} | {c} | {d} |" for a, b, c, d in log]
md += ["", "Row counts (raw -> clean): " + ", ".join(f"{t} {raw_counts[t]} -> {out['meta']['clean_rows'][t]}" for t in raw_counts), ""]
(REPORT / "data-quality-log.md").write_text("\n".join(md), encoding="utf-8")
print("\n".join(md))

# %% [markdown]
# ## Embed the KPI JSON into the dashboard (only when running locally with index.html present)

# %%
html_path = Path("index.html")
if html_path.exists():
    payload = json.dumps(out, separators=(",", ":")).replace("</", "<\\/")
    html = html_path.read_text(encoding="utf-8")
    pat = re.compile(r'(<script id="kpi-data" type="application/json">)(.*?)(</script>)', re.S)
    html = pat.sub(lambda m: m.group(1) + payload + m.group(3), html, count=1)
    html_path.write_text(html, encoding="utf-8")
    print("Embedded KPI JSON into index.html")
