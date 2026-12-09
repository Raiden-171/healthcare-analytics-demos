# Hospital Performance Dashboard (demo)

**Demonstration with synthetic data. Not real patient data. Not for clinical use.**

Raiden Labs - healthcare data analytics and automation demo (OPP-35).

## What it is
A portfolio demo of an operational hospital KPI pipeline and dashboard for a fictional "Demo General Hospital" (6 departments, 12 months). It shows how raw, messy administrative exports become a cleaned dataset, a KPI file and a dashboard. It covers operations only (volumes, length of stay, occupancy, waiting times, no-shows, readmission rate, satisfaction, staff hours). It gives no medical advice and makes no clinical claims.

## Files
| File | Purpose |
|---|---|
| `generate_data.py` | Creates the synthetic CSVs in `data/` (fixed seed, deliberately injected data-quality problems) |
| `analysis.py` | Cleans data, logs every fix, computes KPIs per department and month, writes `report/kpis.json` and `report/data-quality-log.md`, embeds the JSON into `index.html` |
| `index.html` | Static, self-contained dashboard (vanilla JS, inline SVG, no external requests) |
| `notebook.ipynb` | Same steps as an educational notebook, runs top to bottom in Google Colab or Jupyter |
| `TEST-RECORD.md` | What was actually tested |

## How to run
```
python -m pip install pandas numpy
python generate_data.py
python analysis.py
```
Then open `index.html` in any browser (double-click; no server needed). For Colab, upload `notebook.ipynb` and run all cells; it generates its own data.

## Metrics
Admissions, discharges, average length of stay, bed occupancy (occupied / available bed-days), appointment no-show rate, 30-day readmission rate (admissions flagged as readmitted / admissions), average satisfaction (1-5), staff hours per admission, and emergency department wait distribution (median, mean, 90th percentile). Missing values are excluded, not invented.

## What a client gets (hire us for a version on your own data)
- The same pipeline adapted to your export formats and your own KPI definitions.
- A cleaning log showing every issue found and how it was handled.
- A static dashboard you can host internally or open from a file.
- Source code and documentation. **You run the code on your side**, inside your own environment. We never need identifiable patient data: aggregated or de-identified administrative extracts are enough, and we can develop and test entirely against a synthetic dataset that mirrors your column layout.
- Scope, price and timeline are agreed individually before any work starts.

## Limits
Synthetic data only. Not validated against any real hospital. Not a medical device, not clinical decision support. Charts have not been checked across all browsers (see `TEST-RECORD.md`).
