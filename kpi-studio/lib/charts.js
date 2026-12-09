/* Hospital KPI Studio - SVG charts (string builders, no DOM, no libraries). Colours: Okabe-Ito blue/orange, colour-blind safe.
   Charts are drawn left-to-right inside a dir="ltr" container, also in Arabic UI. window.Charts. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; }
  root.Charts = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
"use strict";

var BLUE = "#0072B2", ORANGE = "#D55E00", GREY = "#8c99a6", GRID = "#e3e8ee";
var NS = "http://www.w3.org/2000/svg";

function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function fmt(v, d) { return v == null ? "n/a" : Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); }
function open(w, h) { return '<svg viewBox="0 0 ' + w + " " + h + '" xmlns="' + NS + '" focusable="false" aria-hidden="true">'; }

// points: [{ label, value|null }]
function line(points, o) {
  o = o || {};
  var W = 560, H = 300, L = 54, R = 14, T = 14, B = 34, d = o.d == null ? 1 : o.d;
  var vals = points.map(function (p) { return p.value; }).filter(function (v) { return v != null; });
  if (!vals.length) return "";
  var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals), pad = (max - min) * 0.15 || 1;
  var y0 = Math.max(0, min - pad), y1 = max + pad;
  var n = points.length;
  function X(i) { return n === 1 ? (L + (W - L - R) / 2) : L + i * (W - L - R) / (n - 1); }
  function Y(v) { return T + (H - T - B) * (1 - (v - y0) / (y1 - y0)); }
  var s = open(W, H), i;
  for (i = 0; i <= 4; i++) {
    var gv = y0 + (y1 - y0) * i / 4, gy = Y(gv);
    s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy.toFixed(1) + '" y2="' + gy.toFixed(1) + '" stroke="' + GRID + '"/><text x="' + (L - 6) + '" y="' + (gy + 4).toFixed(1) + '" font-size="15" text-anchor="end">' + fmt(gv, d > 1 ? 1 : d) + "</text>";
  }
  var step = Math.ceil(n / 6);
  points.forEach(function (p, j) {
    if (j % step !== 0 && j !== n - 1) return;
    if (j !== n - 1 && n - 1 - j < step) return;   // avoid overlapping the last label
    s += '<text x="' + X(j).toFixed(1) + '" y="' + (H - 12) + '" font-size="15" text-anchor="' + (n > 1 && j === n - 1 ? "end" : "middle") + '">' + esc(p.label) + "</text>";
  });
  var path = "";
  points.forEach(function (p, j) { if (p.value != null) path += (path ? "L" : "M") + X(j).toFixed(1) + " " + Y(p.value).toFixed(1); });
  s += '<path d="' + path + '" fill="none" stroke="' + BLUE + '" stroke-width="2.5"/>';
  points.forEach(function (p, j) { if (p.value != null) s += '<circle cx="' + X(j).toFixed(1) + '" cy="' + Y(p.value).toFixed(1) + '" r="4" fill="' + BLUE + '"><title>' + esc(p.label) + ": " + fmt(p.value, d) + (o.unit || "") + "</title></circle>"; });
  return s + "</svg>";
}

// rows: [{ label, value|null, hi (bool) }]  horizontal bars
function bars(rows, o) {
  o = o || {};
  var d = o.d == null ? 1 : o.d, W = 560, rowH = 36, H = rows.length * rowH + 16, L = 140, R = 80;
  var max = Math.max.apply(null, rows.map(function (r) { return r.value || 0; })) || 1;
  var s = open(W, H);
  rows.forEach(function (r, i) {
    var y = 8 + i * rowH, w = (W - L - R) * (r.value || 0) / max;
    var lab = r.label.length > 17 ? r.label.slice(0, 16) + "…" : r.label;
    s += '<text x="' + (L - 8) + '" y="' + (y + 19) + '" font-size="15" text-anchor="end">' + esc(lab) + "</text>";
    s += '<rect x="' + L + '" y="' + y + '" width="' + Math.max(0, w).toFixed(1) + '" height="26" rx="3" fill="' + (r.hi === false ? GREY : BLUE) + '"><title>' + esc(r.label) + ": " + fmt(r.value, d) + (o.unit || "") + "</title></rect>";
    s += '<text x="' + (L + w + 6).toFixed(1) + '" y="' + (y + 19) + '" font-size="15">' + fmt(r.value, d) + (o.unit || "") + "</text>";
  });
  return s + "</svg>";
}

// labels/counts from KPI.waitHistogram; bins from index overFrom onward are drawn orange (longer than 60 min)
function histogram(labels, counts, o) {
  o = o || {};
  var W = 560, H = 300, L = 54, R = 14, T = 14, B = 46, n = labels.length, overFrom = o.overFrom == null ? 4 : o.overFrom;
  var max = Math.max.apply(null, counts) || 1, bw = (W - L - R) / n, s = open(W, H), i;
  for (i = 0; i <= 4; i++) {
    var gv = max * i / 4, gy = T + (H - T - B) * (1 - i / 4);
    s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy.toFixed(1) + '" y2="' + gy.toFixed(1) + '" stroke="' + GRID + '"/><text x="' + (L - 6) + '" y="' + (gy + 4).toFixed(1) + '" font-size="15" text-anchor="end">' + Math.round(gv).toLocaleString("en-US") + "</text>";
  }
  counts.forEach(function (v, j) {
    var h = (H - T - B) * v / max, x = L + j * bw + 6;
    s += '<rect x="' + x.toFixed(1) + '" y="' + (H - B - h).toFixed(1) + '" width="' + (bw - 12).toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + (j >= overFrom ? ORANGE : BLUE) + '"><title>' + esc(labels[j]) + ": " + Math.round(v).toLocaleString("en-US") + "</title></rect>";
    s += '<text x="' + (x + (bw - 12) / 2).toFixed(1) + '" y="' + (H - B + 16) + '" font-size="15" text-anchor="middle">' + esc(labels[j]) + "</text>";
  });
  if (o.axis) s += '<text x="' + (W / 2) + '" y="' + (H - 6) + '" font-size="15" text-anchor="middle">' + esc(o.axis) + "</text>";
  return s + "</svg>";
}

return { line: line, bars: bars, histogram: histogram, esc: esc, fmt: fmt, BLUE: BLUE, ORANGE: ORANGE };
});
