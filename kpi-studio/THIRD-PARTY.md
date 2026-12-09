# Third-party components

**None are bundled in v0.1.** All code in this folder was written for this product and uses only browser built-ins (DOM, `DecompressionStream`, `DOMParser`, `Blob`, `localStorage`, `fetch`).

## SheetJS Community Edition (considered, not used)
The task allowed bundling SheetJS community edition if its licence is Apache-2.0. The licence could not be verified in this build: there was no web access and no package install is permitted, so neither the licence text nor the library file could be obtained or checked. Status: UNVERIFIED, not bundled.

Instead, `lib/xlsx.js` is a small own reader (zip directory, shared strings, inline strings, numbers, booleans, first worksheet). Known limits: no formula evaluation (saved values are used), no `.xls`, no Zip64, dates arrive as serial numbers and are converted by `KPI.parseDate`, first worksheet only, no password-protected files. If broader XLSX support is needed later, verify the SheetJS licence from its repository first and record it here.

## Data
`sample/sample-data.csv` is synthetic: generated with a fixed random seed by `tests/make_sample.py` (numpy, pandas). It contains no real patients, no real hospital, no real figures.

## Design reference
Chart style and palette follow the OPP-35 hospital-dashboard demo (own work). Colours are the Okabe-Ito colour-blind-safe blue and orange.
