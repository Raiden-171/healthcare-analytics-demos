/* Hospital KPI Studio - pure calculation module (no DOM, no network).
   Loads in the browser as window.KPI and in Node as module.exports.
   All numbers shown in the dashboard come from these functions. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; }
  root.KPI = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
"use strict";

var UNASSIGNED = "(unassigned)";
var MAX_WAIT_MIN = 1440;   // a wait above 24 h is treated as impossible
var MAX_SAT = 10;          // satisfaction outside 0..10 is treated as impossible (scale itself is the user's)
var WAIT_BINS = [0, 15, 30, 45, 60, 90, 120, 180, Infinity];
var WAIT_BIN_LABELS = ["0-15", "15-30", "30-45", "45-60", "60-90", "90-120", "120-180", "180+"];

// Mappable fields. syn = normalised header names (lowercase, letters and digits only).
var FIELDS = [
  { key: "date", syn: ["date", "visitdate", "admitdate", "admissiondate", "encounterdate", "appointmentdate", "apptdate", "servicedate", "arrivaldate", "تاريخ", "تاريخالزيارة", "تاريخالدخول"] },
  { key: "dept", syn: ["department", "dept", "ward", "clinic", "unit", "service", "specialty", "speciality", "القسم", "قسم", "العيادة"] },
  { key: "count", syn: ["visits", "admissions", "encounters", "count", "numvisits", "admissionscount", "عددالزيارات"] },
  { key: "discharge", syn: ["dischargedate", "discharge", "discharged", "enddate", "تاريخالخروج"] },
  { key: "los", syn: ["los", "lengthofstay", "lengthofstaydays", "losdays", "staydays", "مدةالإقامة", "مدةالبقاء"] },
  { key: "wait", syn: ["waitminutes", "waittime", "wait", "waitingtime", "waitingminutes", "waitmin", "وقتالانتظار"] },
  { key: "noshow", syn: ["noshow", "noshowflag", "dna", "didnotattend", "missed", "غياب", "لميحضر"] },
  { key: "readm", syn: ["readmitted", "readmission", "readmitted30d", "readmission30d", "readmit", "إعادةالدخول"] },
  { key: "sat", syn: ["satisfaction", "satisfactionscore", "satisfaction15", "patientsatisfaction", "score", "rating", "الرضا"] },
  { key: "staff", syn: ["staffhours", "hoursworked", "staffhour", "workedhours", "ساعاتالعمل"] }
];
var FIELD_KEYS = FIELDS.map(function (f) { return f.key; });

function normHeader(h) { return String(h == null ? "" : h).toLowerCase().replace(/[^a-z0-9؀-ۿ]/g, ""); }

// Returns { key: columnIndex or -1 }.
function guessMapping(headers) {
  var map = {}, used = {}, i;
  FIELD_KEYS.forEach(function (k) { map[k] = -1; });
  var norm = headers.map(normHeader);
  FIELDS.forEach(function (f) {
    for (i = 0; i < norm.length; i++) {
      if (!used[i] && f.syn.indexOf(norm[i]) >= 0) { map[f.key] = i; used[i] = true; return; }
    }
  });
  FIELDS.forEach(function (f) {
    if (map[f.key] >= 0 || f.key === "date" || f.key === "count") return;
    for (i = 0; i < norm.length; i++) {
      if (used[i]) continue;
      var hit = f.syn.some(function (s) { return s.length >= 4 && norm[i].indexOf(s) >= 0; });
      if (hit) { map[f.key] = i; used[i] = true; return; }
    }
  });
  return map;
}

function toLatinDigits(s) {
  return s.replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 0x0660); })
          .replace(/[۰-۹]/g, function (c) { return String(c.charCodeAt(0) - 0x06F0); });
}

function parseNumber(v) {
  if (v == null) return null;
  var s = toLatinDigits(String(v).trim());
  if (s === "") return null;
  s = s.replace(/٫/g, ".").replace(/٬/g, ",").replace(/\s/g, "");
  if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (/^[-+]?\d+,\d+$/.test(s)) s = s.replace(",", ".");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return null;
  var n = Number(s);
  return isFinite(n) ? n : null;
}

function pad(n, w) { var s = String(n); while (s.length < (w || 2)) s = "0" + s; return s; }
function validYMD(y, m, d) {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  var dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return pad(y, 4) + "-" + pad(m) + "-" + pad(d);
}

// fmt: "dmy" or "mdy" decides dd/mm/yyyy versus mm/dd/yyyy. ISO yyyy-mm-dd and Excel serial numbers always work.
function parseDate(v, fmt) {
  if (v == null) return null;
  var s = toLatinDigits(String(v).trim());
  if (s === "") return null;
  var m;
  if (/^\d{4,6}(\.\d+)?$/.test(s)) {
    var n = parseFloat(s);
    if (n >= 20000 && n <= 80000) {
      return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000).toISOString().slice(0, 10);
    }
    return null;
  }
  m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (m) return validYMD(+m[1], +m[2], +m[3]);
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return validYMD(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})(?:[T\s].*)?$/.exec(s);
  if (m) {
    var a = +m[1], b = +m[2], y = +m[3];
    return fmt === "mdy" ? validYMD(y, a, b) : validYMD(y, b, a);
  }
  return null;
}

// Looks at all non-ISO dd/mm/yyyy style values. Returns { format, ambiguous }.
function detectDateFormat(values) {
  var dmy = false, mdy = false, seen = 0, i, m;
  for (i = 0; i < values.length; i++) {
    m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/.exec(toLatinDigits(String(values[i] || "").trim()));
    if (!m) continue;
    seen++;
    if (+m[1] > 12) dmy = true;
    if (+m[2] > 12) mdy = true;
  }
  if (dmy && !mdy) return { format: "dmy", ambiguous: false };
  if (mdy && !dmy) return { format: "mdy", ambiguous: false };
  return { format: "dmy", ambiguous: seen > 0 };
}

var YES = ["1", "y", "yes", "true", "t", "نعم", "ن", "صح"];
var NO = ["0", "n", "no", "false", "f", "لا", "خطأ"];
// Returns number of units (0 or 1 for a flag, or a count for aggregated rows), or null when unreadable/blank.
function parseFlag(v) {
  if (v == null) return null;
  var s = toLatinDigits(String(v).trim()).toLowerCase();
  if (s === "") return null;
  if (YES.indexOf(s) >= 0) return 1;
  if (NO.indexOf(s) >= 0) return 0;
  var n = parseNumber(s);
  return (n != null && n >= 0) ? n : null;
}

function normaliseLabel(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }

/* prepare(table, map, opts)
   table = { headers: [...], rows: [[...]] } (all strings)
   map   = { date, dept, count, discharge, los, wait, noshow, readm, sat, staff } -> column index or -1
   opts  = { fixes: {dedupe, labels, los, wait, sat} (default all true), dateFormat: "auto"|"dmy"|"mdy",
             limits: null | { maxRows, maxMonths } }
   Order: drop empty rows -> duplicates -> label clean-up -> parse -> fixes -> free-edition limits. */
function prepare(table, map, opts) {
  opts = opts || {};
  var fx = { dedupe: true, labels: true, los: true, wait: true, sat: true };
  if (opts.fixes) Object.keys(opts.fixes).forEach(function (k) { fx[k] = !!opts.fixes[k]; });
  function has(k) { return map[k] != null && map[k] >= 0; }
  var width = table.headers.length, rows = [], emptyRows = 0, i, j;
  for (i = 0; i < table.rows.length; i++) {
    var src = table.rows[i], cells = [], any = false;
    for (j = 0; j < width; j++) {
      var c = src[j] == null ? "" : String(src[j]).trim();
      if (c !== "") any = true;
      cells.push(c);
    }
    if (any) rows.push(cells); else emptyRows++;
  }
  var rowsRead = rows.length;

  // duplicates (exact match on every column)
  var dupes = 0, seen = new Map(), kept = [];
  rows.forEach(function (r) {
    var k = r.join("\u0001");
    if (seen.has(k)) { dupes++; if (!fx.dedupe) kept.push(r); }
    else { seen.set(k, 1); kept.push(r); }
  });
  rows = kept;

  // inconsistent labels (case, spacing). Canonical = most common form, ties -> smaller string.
  var canon = new Map(), labelsChanged = 0;
  if (has("dept")) {
    var forms = new Map();
    rows.forEach(function (r) {
      var f = normaliseLabel(r[map.dept]);
      if (f === "") return;
      var low = f.toLowerCase();
      if (!forms.has(low)) forms.set(low, new Map());
      var fm = forms.get(low);
      fm.set(f, (fm.get(f) || 0) + 1);
    });
    forms.forEach(function (fm, low) {
      var best = null, bestN = -1;
      fm.forEach(function (n, f) { if (n > bestN || (n === bestN && f < best)) { best = f; bestN = n; } });
      canon.set(low, best);
    });
    rows.forEach(function (r) {
      var raw = r[map.dept];
      if (raw === "") return;
      if (canon.get(normaliseLabel(raw).toLowerCase()) !== raw) labelsChanged++;
    });
  }

  // date format
  var fmt = opts.dateFormat || "auto", fmtInfo = { format: fmt, ambiguous: false };
  if (has("date") && fmt === "auto") {
    fmtInfo = detectDateFormat(rows.map(function (r) { return r[map.date]; }).concat(has("discharge") ? rows.map(function (r) { return r[map.discharge]; }) : []));
    fmt = fmtInfo.format;
  }

  var miss = {}, noDate = 0, badCount = 0, losNeg = 0, losNegFixed = 0, losMissFixed = 0, waitBad = 0, satBad = 0;
  ["dept", "los", "discharge", "wait", "noshow", "readm", "sat", "staff"].forEach(function (k) { miss[k] = 0; });
  var recs = [];
  rows.forEach(function (r) {
    var date = null, month = null;
    if (has("date")) {
      date = parseDate(r[map.date], fmt);
      if (!date) { noDate++; return; }
      month = date.slice(0, 7);
    }
    var count = 1;
    if (has("count")) {
      var cn = parseNumber(r[map.count]);
      if (cn == null || cn < 0) { badCount++; return; }
      count = cn;
    }
    var dept = null;
    if (has("dept")) {
      var raw = r[map.dept];
      if (raw === "") { dept = UNASSIGNED; miss.dept++; }
      else dept = fx.labels ? canon.get(normaliseLabel(raw).toLowerCase()) : raw;
    }
    // length of stay
    var los = null, fromDates = null;
    if (has("discharge")) {
      var dd = parseDate(r[map.discharge], fmt);
      if (dd == null) miss.discharge++;
      if (date && dd) fromDates = Math.round((Date.parse(dd + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / 86400000);
    }
    if (has("los")) {
      var lraw = parseNumber(r[map.los]);
      if (lraw == null) miss.los++;
      if (lraw != null && lraw < 0) losNeg++;
      if (fx.los && (lraw == null || lraw < 0)) {
        if (fromDates != null && fromDates >= 0) {
          los = fromDates;
          if (lraw == null) losMissFixed++; else losNegFixed++;
        } else { los = null; if (lraw != null) losNegFixed++; }
      } else los = lraw;
    } else if (has("discharge")) {
      los = fromDates;
      if (fromDates != null && fromDates < 0) { losNeg++; if (fx.los) { los = null; losNegFixed++; } }
    }
    var wait = null;
    if (has("wait")) {
      wait = parseNumber(r[map.wait]);
      if (wait == null) miss.wait++;
      else if (wait < 0 || wait > MAX_WAIT_MIN) { waitBad++; if (fx.wait) wait = null; }
    }
    var sat = null;
    if (has("sat")) {
      sat = parseNumber(r[map.sat]);
      if (sat == null) miss.sat++;
      else if (sat < 0 || sat > MAX_SAT) { satBad++; if (fx.sat) sat = null; }
    }
    var staff = null;
    if (has("staff")) {
      staff = parseNumber(r[map.staff]);
      if (staff != null && staff < 0) staff = null;
      if (staff == null) miss.staff++;
    }
    var noshow = null, readm = null;
    if (has("noshow")) { noshow = parseFlag(r[map.noshow]); if (noshow == null) miss.noshow++; else noshow = Math.min(noshow, count); }
    if (has("readm")) { readm = parseFlag(r[map.readm]); if (readm == null) miss.readm++; else readm = Math.min(readm, count); }
    recs.push({ date: date, month: month, dept: dept, count: count, los: los, wait: wait, noshow: noshow, readm: readm, sat: sat, staff: staff });
  });

  var cleanRows = recs.length;
  var monthsAll = uniqueSorted(recs.map(function (r) { return r.month; }).filter(Boolean));
  var limitInfo = { limited: false, hiddenMonths: 0, hiddenRows: 0 };
  var lim = opts.limits;
  if (lim) {
    if (lim.maxMonths && has("date") && monthsAll.length > lim.maxMonths) {
      var keepM = monthsAll.slice(monthsAll.length - lim.maxMonths);
      limitInfo.hiddenMonths = monthsAll.length - keepM.length;
      var before = recs.length;
      recs = recs.filter(function (r) { return keepM.indexOf(r.month) >= 0; });
      limitInfo.hiddenRows += before - recs.length;
    }
    if (lim.maxRows && recs.length > lim.maxRows) {
      limitInfo.hiddenRows += recs.length - lim.maxRows;
      recs = recs.slice(0, lim.maxRows);
    }
    limitInfo.limited = limitInfo.hiddenMonths > 0 || limitInfo.hiddenRows > 0;
  }
  var months = uniqueSorted(recs.map(function (r) { return r.month; }).filter(Boolean));
  var depts = uniqueSorted(recs.map(function (r) { return r.dept; }).filter(function (d) { return d != null; }));

  var dq = [];
  dq.push({ id: "duplicates", found: dupes, fixed: fx.dedupe ? dupes : 0, fix: "dedupe" });
  if (has("date")) dq.push({ id: "nodate", found: noDate, fixed: 0, fix: null });
  if (has("count")) dq.push({ id: "badcount", found: badCount, fixed: 0, fix: null });
  if (has("dept")) {
    dq.push({ id: "labels", found: labelsChanged, fixed: fx.labels ? labelsChanged : 0, fix: "labels" });
    dq.push({ id: "missing", field: "dept", found: miss.dept, fixed: 0, fix: null });
  }
  if (has("discharge")) dq.push({ id: "missing", field: "discharge", found: miss.discharge, fixed: 0, fix: null });
  if (has("los")) dq.push({ id: "missing", field: "los", found: miss.los, fixed: losMissFixed, fix: "los" });
  if (has("los") || has("discharge")) dq.push({ id: "los_impossible", found: losNeg, fixed: fx.los ? losNegFixed : 0, fix: "los" });
  if (has("wait")) {
    dq.push({ id: "missing", field: "wait", found: miss.wait, fixed: 0, fix: null });
    dq.push({ id: "wait_impossible", found: waitBad, fixed: fx.wait ? waitBad : 0, fix: "wait" });
  }
  ["noshow", "readm"].forEach(function (k) { if (has(k)) dq.push({ id: "missing", field: k, found: miss[k], fixed: 0, fix: null }); });
  if (has("sat")) {
    dq.push({ id: "missing", field: "sat", found: miss.sat, fixed: 0, fix: null });
    dq.push({ id: "sat_impossible", found: satBad, fixed: fx.sat ? satBad : 0, fix: "sat" });
  }
  if (has("staff")) dq.push({ id: "missing", field: "staff", found: miss.staff, fixed: 0, fix: null });

  return {
    records: recs, dq: dq, months: months, monthsAll: monthsAll, departments: depts,
    meta: { emptyRows: emptyRows, rowsRead: rowsRead, rowsClean: cleanRows, rowsShown: recs.length, dateFormat: fmtInfo, limit: limitInfo, fixes: fx }
  };
}

function uniqueSorted(a) {
  var s = Object.create(null), out = [];
  a.forEach(function (x) { if (!s[x]) { s[x] = 1; out.push(x); } });
  return out.sort();
}

// q-quantile. Unit weights: linear interpolation (same as numpy/pandas default). Otherwise weighted, no interpolation.
function quantile(vals, wts, q) {
  var n = vals.length, i;
  if (!n) return null;
  var idx = vals.map(function (_, k) { return k; }).sort(function (a, b) { return (vals[a] - vals[b]) || (a - b); });
  var unit = true;
  for (i = 0; i < n; i++) if (wts[i] !== 1) { unit = false; break; }
  if (unit) {
    var pos = (n - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    var vlo = vals[idx[lo]], vhi = vals[idx[hi]];
    return vlo + (vhi - vlo) * (pos - lo);
  }
  var total = 0;
  for (i = 0; i < n; i++) total += wts[i];
  if (total <= 0) return null;
  var target = q * total, cum = 0;
  for (i = 0; i < n; i++) {
    var k = idx[i];
    cum += wts[k];
    if (wts[k] > 0 && cum >= target) return vals[k];
  }
  return vals[idx[n - 1]];
}

function aggregate(recs) {
  var a = { enc: 0, losS: 0, losN: 0, wV: [], wW: [], wN: 0, wS: 0, w60: 0, satS: 0, satN: 0, nsU: 0, nsN: 0, rdU: 0, rdN: 0, stS: 0, stN: 0 };
  recs.forEach(function (r) {
    var w = r.count;
    a.enc += w;
    if (r.los != null) { a.losS += r.los * w; a.losN += w; }
    if (r.wait != null) { a.wV.push(r.wait); a.wW.push(w); a.wN += w; a.wS += r.wait * w; if (r.wait > 60) a.w60 += w; }
    if (r.sat != null) { a.satS += r.sat * w; a.satN += w; }
    if (r.noshow != null) { a.nsU += r.noshow; a.nsN += w; }
    if (r.readm != null) { a.rdU += r.readm; a.rdN += w; }
    if (r.staff != null) { a.stS += r.staff; a.stN += w; }
  });
  return {
    rows: recs.length,
    encounters: a.enc,
    avgLos: a.losN ? a.losS / a.losN : null,
    waitN: a.wN,
    waitMean: a.wN ? a.wS / a.wN : null,
    waitMedian: quantile(a.wV, a.wW, 0.5),
    waitP90: quantile(a.wV, a.wW, 0.9),
    waitOver60: a.wN ? a.w60 / a.wN * 100 : null,
    noShow: a.nsN ? a.nsU / a.nsN * 100 : null,
    readm: a.rdN ? a.rdU / a.rdN * 100 : null,
    sat: a.satN ? a.satS / a.satN : null,
    staffHours: a.stN ? a.stS : null,
    staffPerEnc: a.stN ? a.stS / a.stN : null
  };
}

function filterRecs(recs, f) {
  f = f || {};
  return recs.filter(function (r) {
    if (f.dept && f.dept !== "All" && r.dept !== f.dept) return false;
    if (r.month != null) {
      if (f.from && r.month < f.from) return false;
      if (f.to && r.month > f.to) return false;
    }
    return true;
  });
}

function groupBy(recs, keyFn) {
  var g = new Map();
  recs.forEach(function (r) { var k = keyFn(r); if (k == null) return; if (!g.has(k)) g.set(k, []); g.get(k).push(r); });
  var keys = Array.from(g.keys()).sort();
  return keys.map(function (k) { return { key: k, m: aggregate(g.get(k)) }; });
}
function byMonth(recs) { return groupBy(recs, function (r) { return r.month; }); }
function byDept(recs) { return groupBy(recs, function (r) { return r.dept; }); }

function waitHistogram(recs) {
  var counts = WAIT_BIN_LABELS.map(function () { return 0; });
  recs.forEach(function (r) {
    if (r.wait == null || r.wait < 0) return;
    for (var b = 0; b < WAIT_BINS.length - 1; b++) {
      if (r.wait >= WAIT_BINS[b] && r.wait < WAIT_BINS[b + 1]) { counts[b] += r.count; break; }
    }
  });
  return { labels: WAIT_BIN_LABELS.slice(), counts: counts };
}

// Metric catalogue. any = shown only when at least one of these fields is mapped. tile = shown as a KPI tile.
var METRICS = [
  { id: "encounters", d: 0, unit: "", tile: true },
  { id: "avgLos", d: 1, unit: "", any: ["los", "discharge"], tile: true },
  { id: "waitMedian", d: 1, unit: "", any: ["wait"], tile: true },
  { id: "waitP90", d: 1, unit: "", any: ["wait"], tile: false },
  { id: "waitOver60", d: 1, unit: "%", any: ["wait"], tile: true },
  { id: "noShow", d: 1, unit: "%", any: ["noshow"], tile: true },
  { id: "readm", d: 1, unit: "%", any: ["readm"], tile: true },
  { id: "sat", d: 2, unit: "", any: ["sat"], tile: true },
  { id: "staffHours", d: 0, unit: "", any: ["staff"], tile: true },
  { id: "staffPerEnc", d: 2, unit: "", any: ["staff"], tile: true }
];
function availableMetrics(map) {
  return METRICS.filter(function (m) { return !m.any || m.any.some(function (k) { return map[k] != null && map[k] >= 0; }); });
}

// Flat KPI table for CSV export: scope x period.
function kpiTable(recs, map, labelFn, allLabel, allPeriodLabel) {
  var metrics = availableMetrics(map);
  var header = ["scope", "period"].concat(metrics.map(function (m) { return labelFn(m.id); }));
  var scopes = [{ name: allLabel, recs: recs }];
  if (map.dept != null && map.dept >= 0) byDept(recs).forEach(function (d) { scopes.push({ name: d.key, recs: recs.filter(function (r) { return r.dept === d.key; }) }); });
  var rows = [];
  scopes.forEach(function (sc) {
    function line(period, rs) {
      var ag = aggregate(rs);
      rows.push([sc.name, period].concat(metrics.map(function (m) { var v = ag[m.id]; return v == null ? "" : Math.round(v * 10000) / 10000; })));
    }
    line(allPeriodLabel, sc.recs);
    byMonth(sc.recs).forEach(function (mo) { line(mo.key, sc.recs.filter(function (r) { return r.month === mo.key; })); });
  });
  return { header: header, rows: rows };
}

// CSV text. Text cells that start with = + - @ are prefixed with ' so spreadsheets do not run them as formulas.
function toCsv(table) {
  function cell(v) {
    if (v == null) return "";
    if (typeof v === "number") return String(v);
    var s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  var lines = [table.header].concat(table.rows).map(function (r) { return r.map(cell).join(","); });
  return "﻿" + lines.join("\r\n") + "\r\n";
}

return {
  FIELDS: FIELDS, FIELD_KEYS: FIELD_KEYS, METRICS: METRICS, UNASSIGNED: UNASSIGNED,
  MAX_WAIT_MIN: MAX_WAIT_MIN, MAX_SAT: MAX_SAT, WAIT_BIN_LABELS: WAIT_BIN_LABELS,
  guessMapping: guessMapping, parseNumber: parseNumber, parseDate: parseDate, parseFlag: parseFlag,
  detectDateFormat: detectDateFormat, normaliseLabel: normaliseLabel, prepare: prepare,
  quantile: quantile, aggregate: aggregate, filterRecs: filterRecs, byMonth: byMonth, byDept: byDept,
  waitHistogram: waitHistogram, availableMetrics: availableMetrics, kpiTable: kpiTable, toCsv: toCsv
};
});
