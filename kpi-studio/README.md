# Hospital KPI Studio (working name) - v0.1.1

Local-first operational analytics for hospitals and clinics. Load a CSV or XLSX export in the browser, map your columns, check data quality, and get a KPI dashboard, a printable monthly report and a KPI CSV.

> For operational and administrative analytics. Not a medical device. Not for diagnosis, treatment or clinical decisions.

**Your data stays on your computer. Nothing is uploaded. No analytics.** The only network request the product makes is the licence check (see PRIVACY.md).

Pro-only product (DEC-040): on first open the app shows a gate with three choices (start the 7-day free trial, buy Pro, enter a licence key). There is no free edition.

Status: v0.1.1 build, tested in headless Microsoft Edge only (see TEST-RECORD.md). Not published. Not tested as an installed extension in a real browser profile, and not tested on Chrome or Firefox.

## Ways to run it

| Way | How |
|---|---|
| Local folder | Open `index.html` in a browser (works from `file://`, no server needed). |
| Static hosting (e.g. GitHub Pages) | Publish the contents of `dist\hospital-kpi-studio-web-<ver>.zip`. |
| Browser extension | Edge/Chrome: `edge://extensions` or `chrome://extensions`, Developer mode, "Load unpacked", choose this folder (or unzip the chrome package). Firefox: `about:debugging`, "This Firefox", "Load Temporary Add-on", choose `manifest.json` from the unzipped firefox package. The toolbar button opens the app in a tab. |

Build packages: `powershell -ExecutionPolicy Bypass -File tools\package.ps1` creates `dist\` zips for Chrome/Edge, Firefox (rename to `.xpi` for signing or self-distribution) and the static web app. The script fails if the manifests disagree on version or if any permission other than `https://api.gumroad.com/*` appears.

## Features (v0.1.1)

1. Load CSV (delimiter auto-detected, encoding selectable) or XLSX (first worksheet; own minimal reader, no third-party code). Drag and drop or file picker.
2. Column mapping for date, department, visit count, discharge date, length of stay, wait minutes, no-show flag, readmission flag, satisfaction score and staff hours. All optional; KPIs appear only for mapped fields. Mapping is remembered as column names only.
3. Data-quality step with switchable fixes: duplicates, inconsistent labels, missing values (reported, never imputed), impossible values (negative length of stay, waits below 0 or above 24 h, satisfaction outside 0-10).
4. Dashboard: KPI tiles with change versus the previous month, monthly trend, department comparison, wait distribution, department and month filters, table view for every chart, colour-blind-safe palette.
5. Printable report (browser print, "Save as PDF") with a print stylesheet, and a KPI CSV (month x department).
6. One paid edition, Pro: no row or month limits, no watermark, saved report templates. Unlocked by a Gumroad licence key (USD 29 one-time) or a 7-day local trial (full Pro, no card). With no licence and no active trial the app shows only the gate screen (privacy and "not a medical device" banners stay visible). If a stored licence is later refunded or disputed, the app returns to the gate at the next check.
7. Synthetic sample dataset button (4,040 invented rows with deliberate data problems), available during the trial only.
8. English and Arabic (right-to-left). More languages: add an object to `lib/i18n.js`.

### Row rules
One row is one visit/admission. If you map a count column, averages and rates are weighted by it, wait median and 90th percentile are weighted without interpolation. No row or month limits are applied.

### KPI definitions (`lib/kpi.js`)
| KPI | Definition |
|---|---|
| Visits / admissions | number of usable rows (or sum of the count column) |
| Average length of stay | mean LOS in days, from the LOS column or discharge date minus date |
| Median / 90th percentile wait | linear-interpolation quantiles of wait minutes (same as numpy/pandas default) |
| Waits over 60 min | share of rows with a known wait above 60 |
| No-show rate, readmission rate | flagged rows / rows with a known flag (yes/no/true/false/1/0, Arabic yes/no also read) |
| Average satisfaction | mean of scores in range (scale is the user's) |
| Staff hours (total) / per visit | sum of staff hours / visits with known staff hours |

## Licence setup
`lib/license.js` holds `GUMROAD_PRODUCT_ID` and `GUMROAD_PURCHASE_URL` (both configured). If the product id were reset to the `REPLACE_` placeholder the key check would be skipped, no request made and no key accepted; the 7-day trial still works because it is local.

Limits of client-side licensing: the check lives in the browser, so a determined user can edit the code. It keeps honest customers honest; it is not copy protection. The trial start date is in localStorage, so clearing site data restarts it.

## Open risk: CORS on the web version
The licence check is a browser `fetch` POST to `https://api.gumroad.com/v2/licenses/verify`. In the extension, the manifest host permission lets it through. On a normal website (GitHub Pages or a local file) the browser only lets the page read the answer if Gumroad sends CORS headers. This was not verified (no web access during the build). If it fails the app shows a "could not reach the licence server" message; the extension route is unaffected on Chrome/Edge. In Firefox, extension host permissions are optional by default in Manifest V3, so the user may have to grant them.

## Tests
Python (pandas) writes the expected values, headless Edge runs the browser side:
```
python tests\make_sample.py
python tests\kpi-cross-check.py
python tests\make_xlsx_fixture.py
powershell -ExecutionPolicy Bypass -File tools\run-tests.ps1
powershell -ExecutionPolicy Bypass -File tools\run-tests.ps1 -Page tests\ui-smoke.html
```
`tests\shot.html#gate-en` (also `#gate-ar`, `#gate-expired-en`, `#dash-trial-en`, `#dash-trial-ar`, `#map-trial-en`, `#quality-trial-en`, `#report-trial-ar`, `#pdf-trial-prev`; the trial modes start a trial first) is a helper for screenshots with `msedge --headless --screenshot`.

## Files
`index.html`, `css/app.css`, `js/app.js` (UI), `lib/kpi.js` (all calculations), `lib/csv.js`, `lib/xlsx.js`, `lib/charts.js`, `lib/license.js`, `lib/i18n.js`, `sample/`, `manifest.json`, `background.js`, `icons/`, `tools/`, `tests/`, PRIVACY.md, THIRD-PARTY.md, TEST-RECORD.md, LICENSE.md.

## Open decisions
- Final product name (Hospital KPI Studio is a working name; check trademark and store-name clashes before publishing).
- Price and billing model (one-off versus subscription; the licence check already rejects cancelled subscriptions).
- Firefox/AMO: whether to declare `data_collection_permissions` (licence key is sent to Gumroad); not set in the manifest.
- Store listings, publishing and hosting: not done, not part of this build.
