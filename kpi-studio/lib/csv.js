/* Hospital KPI Studio - CSV reader (RFC 4180 style). Pure, no DOM, no network. window.CSVLib / module.exports. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; }
  root.CSVLib = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
"use strict";

function detectDelimiter(text) {
  // look at the first non-empty line outside quotes
  var counts = { ",": 0, ";": 0, "\t": 0, "|": 0 }, inQ = false, seen = false;
  for (var i = 0; i < text.length && i < 20000; i++) {
    var ch = text[i];
    if (ch === '"') inQ = !inQ;
    else if (!inQ) {
      if (ch === "\n" || ch === "\r") { if (seen) break; else continue; }
      seen = true;
      if (counts[ch] !== undefined) counts[ch]++;
    }
  }
  var best = ",", bestN = 0;
  Object.keys(counts).forEach(function (d) { if (counts[d] > bestN) { best = d; bestN = counts[d]; } });
  return best;
}

// Returns { headers, rows, delimiter }. First row is the header row. Rows are padded to the header width.
function parse(text, delimiter) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  var d = delimiter || detectDelimiter(text);
  var out = [], row = [], field = "", inQ = false, i = 0, n = text.length, ch;
  while (i < n) {
    ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQ = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === "") { inQ = true; i++; continue; }
    if (ch === d) { row.push(field); field = ""; i++; continue; }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = ""; out.push(row); row = []; i++; continue;
    }
    field += ch; i++;
  }
  if (field !== "" || row.length) { row.push(field); out.push(row); }
  // drop completely empty lines
  out = out.filter(function (r) { return !(r.length === 1 && r[0] === ""); });
  if (!out.length) return { headers: [], rows: [], delimiter: d };
  var headers = out[0].map(function (h, k) { h = String(h).trim(); return h === "" ? "Column " + (k + 1) : h; });
  var w = headers.length, rows = [];
  for (var r = 1; r < out.length; r++) {
    var cells = out[r];
    if (cells.length < w) { cells = cells.slice(); while (cells.length < w) cells.push(""); }
    else if (cells.length > w) cells = cells.slice(0, w);
    rows.push(cells);
  }
  return { headers: headers, rows: rows, delimiter: d };
}

return { parse: parse, detectDelimiter: detectDelimiter };
});
