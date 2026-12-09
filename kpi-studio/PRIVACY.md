# Privacy - Hospital KPI Studio v0.1

Plain statement of what the product does with data. This is a technical description, not legal advice, and it makes no certification or compliance claim.

## Your data files
- Files you load (CSV, XLSX) are read and processed inside your browser tab only.
- They are never uploaded, never sent to any server, never written to disk by the app, and never stored in localStorage.
- Closing or reloading the tab discards the loaded data.
- No analytics, no tracking, no cookies, no advertising, no error reporting, no third-party scripts or fonts.
- The page declares a Content Security Policy that only allows connections to `https://api.gumroad.com` (the licence check). In the extension this is enforced by the manifest.

## What is stored on your computer (localStorage of this app only)
| Key | Content | Contains data rows? |
|---|---|---|
| `kpistudio.lang` | interface language | no |
| `kpistudio.mapping` | the names of your columns for each field, date format | no (column names only) |
| `kpistudio.templates` | saved report templates (Pro): title, organisation text, footnote, section choices | no (do not type patient identifiers into these text fields) |
| `kpistudio.license` | licence key, time of last successful check | no |
| `kpistudio.trial` | trial start time | no |

You can remove them with the browser's "clear site data" (or the extension's storage controls). "Forget saved mapping" and "Remove licence" in the app delete the first and the licence entry.

## The only network request
When you enter a licence key, and again at most once every 30 days while Pro is active, the app sends an HTTPS POST to `https://api.gumroad.com/v2/licenses/verify` with:
- the Gumroad product ID,
- your licence key,
- `increment_uses_count=false` (or `true` on first activation).

Nothing else is sent: no file content, no file names, no settings, no device identifiers. The request is sent without cookies and without a referrer. Gumroad, like any server, sees your IP address and handles the request under its own terms and privacy policy. If the product ID is still the placeholder, no request is made at all. The free edition and the 7-day trial make no request.

## Hosting
If the web version is hosted on a static host (for example GitHub Pages), that host serves the page files and may log page requests (such as IP address) under its own policy. Your data files are not part of those requests.

## Your responsibilities
- The tool is built for operational, administrative analytics. Remove patient names, ID numbers and other direct identifiers before loading a file; the tool does not need them.
- You remain responsible for the legal basis, internal policy and local law for any data you load.
- The publisher does not receive your data and does not act as a processor of it. Support requests should not include data files.

## Extension permissions
Only the host permission `https://api.gumroad.com/*` (licence check). No tabs, history, storage, cookies, content-script or all-sites permissions.
