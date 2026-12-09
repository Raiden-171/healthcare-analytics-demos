/* Hospital KPI Studio - UI controller. All processing happens in this page. No data leaves the browser.
   The only network request in the product is the optional licence check in lib/license.js. */
(function () {
"use strict";
/* Builds DOM from markup whose dynamic parts were already escaped with esc().
   Uses DOMParser + replaceChildren instead of innerHTML (AMO linter rule). */
function setHTML(el, html) {
  var tag = el.tagName, wrap = tag === "TBODY" ? ["<table><tbody>", "</tbody></table>", "tbody"] : tag === "SELECT" ? ["<select>", "</select>", "select"] : ["", "", null];
  var doc = new DOMParser().parseFromString("<!doctype html><body>" + wrap[0] + html + wrap[1] + "</body>", "text/html");
  var src = wrap[2] ? doc.querySelector(wrap[2]) : doc.body;
  el.replaceChildren.apply(el, Array.prototype.slice.call(src.childNodes).map(function (n) { return document.importNode(n, true); }));
}


var $ = function (id) { return document.getElementById(id); };
var esc = Charts.esc, fmt = Charts.fmt;
var MAP_KEY = "kpistudio.mapping", TPL_KEY = "kpistudio.templates", LANG_KEY = "kpistudio.lang";
var MAX_FILE_BYTES = 100 * 1024 * 1024;

var store = KSLicense.localStore();
var lic = KSLicense.create({
  store: store,
  fetch: function (url, opts) { return window.fetch(url, Object.assign({ credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" }, opts)); }
});

var S = {
  lang: "en", name: "", buf: null, isXlsx: false, table: null, map: null, fmt: "auto",
  fixes: { dedupe: true, labels: true, los: true, wait: true, sat: true },
  prep: null, edition: "checking", f: { dept: "All", from: "", to: "", metric: "encounters" }, panel: "load"
};
var t = I18N.make("en");

/* ---------- language ---------- */
function applyStatic() {
  Array.prototype.forEach.call(document.querySelectorAll("[data-i18n]"), function (el) { el.textContent = t(el.getAttribute("data-i18n")); });
  Array.prototype.forEach.call(document.querySelectorAll("[data-i18n-aria]"), function (el) { el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria"))); });
  document.title = t("app.title");
  $("btn-lang").textContent = S.lang === "ar" ? "English" : "العربية";
  $("btn-lang").setAttribute("lang", S.lang === "ar" ? "en" : "ar");
  if (!$("r-title").value || $("r-title").getAttribute("data-auto") === "1") { $("r-title").value = t("r.defaultTitle"); $("r-title").setAttribute("data-auto", "1"); }
}
function setLang(l) {
  S.lang = I18N.LANGS[l] ? l : "en";
  t = I18N.make(S.lang);
  document.documentElement.lang = S.lang;
  document.documentElement.dir = I18N.LANGS[S.lang].dir;
  store.set(LANG_KEY, S.lang);
  applyStatic();
  updateBadge();
  if (S.table) renderAll();
}

/* ---------- edition and gate (DEC-040: Pro-only; no licence and no active trial = gate screen) ---------- */
function editionLabel() {
  if (S.edition === "pro") return t("badge.pro");
  if (S.edition === "trial") return t("badge.trial", { n: lic.trialStatus().daysLeft });
  return t("badge.none");
}
function updateBadge() {
  var b = $("edition-badge");
  b.textContent = S.edition === "checking" ? "" : editionLabel();
  b.className = "badge" + (S.edition === "pro" ? " pro" : S.edition === "trial" ? " trial" : "");
  var url = KSLicense.purchaseUrl();
  $("badge-buy").hidden = S.edition !== "trial" || !url;
  if (url) $("badge-buy").href = url;
}
function isPro() { return S.edition === "pro" || S.edition === "trial"; }
function updateGate() {
  var gated = S.edition === "none", ts = lic.trialStatus(), url = KSLicense.purchaseUrl();
  $("panel-gate").hidden = !gated;
  $("steps").hidden = !isPro();
  $("btn-gate-trial").hidden = ts.started;
  $("gate-note").hidden = ts.started;
  $("gate-ended").hidden = !(ts.started && !ts.active);
  $("gate-buy").hidden = !url;
  if (url) $("gate-buy").href = url;
  $("btn-sample").hidden = S.edition !== "trial";
  $("sample-note").hidden = S.edition !== "trial";
  if (gated) {
    ["load", "map", "quality", "dash", "report"].forEach(function (p) { $("panel-" + p).hidden = true; });
    S.table = null; S.prep = null; S.buf = null; enableTabs(false);   // locked: drop any loaded data from memory
    setHTML($("print-report"), "");
  } else if (S.panel && $("panel-" + S.panel).hidden) showPanel(S.table ? S.panel : "load");
}
var checking = false;
async function refreshEdition() {
  if (checking) return;
  checking = true;
  var before = S.edition;
  try { S.edition = await lic.edition(); } catch (e) { S.edition = "none"; }
  checking = false;
  updateBadge();
  if (before === S.edition && S.edition !== "none") return;   // unchanged (re-check on focus): leave the screen alone; the gate is always refreshed
  updateGate();
  if (S.table) recompute();
  renderTemplates();
}
/* ---------- panels ---------- */
function showPanel(name) {
  S.panel = name;
  ["load", "map", "quality", "dash", "report"].forEach(function (p) {
    $("panel-" + p).hidden = p !== name;
    $("tab-" + p).setAttribute("aria-selected", p === name ? "true" : "false");
  });
}
function enableTabs(on) { ["map", "quality", "dash", "report"].forEach(function (p) { $("tab-" + p).disabled = !on; }); }

/* ---------- loading ---------- */
function setStatus(msg, isErr) { var el = $("load-status"); el.textContent = msg || ""; el.className = "status" + (isErr ? " err" : ""); }

function decodeCsv(encoding, auto) {
  var text;
  if (auto) {
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(S.buf); $("enc").value = "utf-8"; }
    catch (e) { $("enc").value = "windows-1252"; text = new TextDecoder("windows-1252").decode(S.buf); }
  } else text = new TextDecoder(encoding).decode(S.buf);
  return CSVLib.parse(text);
}

async function loadFile(file) {
  if (!file) return;
  setStatus(t("load.busy"));
  try {
    if (file.size > MAX_FILE_BYTES) throw new Error("file larger than 100 MB");
    var table;
    S.buf = await file.arrayBuffer();
    if (/\.xlsx$/i.test(file.name)) { S.isXlsx = true; table = await XLSXLib.read(S.buf); $("enc-row").hidden = true; }
    else if (/\.(csv|tsv|txt)$/i.test(file.name)) { S.isXlsx = false; table = decodeCsv("utf-8", true); $("enc-row").hidden = false; }
    else { setStatus(t("load.err.type"), true); return; }
    acceptTable(table, file.name);
  } catch (e) { setStatus(t("load.err.read", { msg: e && e.message ? e.message : String(e) }), true); }
}

function acceptTable(table, name) {
  if (!isPro()) return;   // locked (e.g. licence refunded while a file was still being read)
  if (!table.headers.length || !table.rows.length) { setStatus(t("load.err.empty"), true); return; }
  S.table = table; S.name = name;
  S.fixes = { dedupe: true, labels: true, los: true, wait: true, sat: true };
  S.f = { dept: "All", from: "", to: "", metric: "encounters" };
  var saved = store.get(MAP_KEY) || {};
  var guess = KPI.guessMapping(table.headers), map = {};
  KPI.FIELD_KEYS.forEach(function (k) {
    map[k] = guess[k];
    var nm = saved.fields && saved.fields[k];
    if (nm) {
      var idx = -1;
      table.headers.forEach(function (h, i) { if (idx < 0 && h.toLowerCase() === String(nm).toLowerCase()) idx = i; });
      if (idx >= 0) map[k] = idx;
    }
  });
  S.map = map;
  S.fmt = saved.dateFormat || "auto";
  setStatus(t("load.loaded", { name: name, rows: table.rows.length.toLocaleString("en-US"), cols: table.headers.length }));
  enableTabs(true);
  recompute();
  renderMap();
  showPanel("map");
}

/* ---------- mapping ---------- */
function saveMapping() {
  if (!$("remember").checked || !S.table) return;
  var fields = {};
  KPI.FIELD_KEYS.forEach(function (k) { fields[k] = S.map[k] >= 0 ? S.table.headers[S.map[k]] : ""; });
  store.set(MAP_KEY, { fields: fields, dateFormat: S.fmt });
}
function renderMap() {
  var body = $("map-body"), h = "";
  KPI.FIELD_KEYS.forEach(function (k) {
    var opts = '<option value="-1">' + esc(t("map.none")) + "</option>";
    S.table.headers.forEach(function (name, i) { opts += '<option value="' + i + '"' + (S.map[k] === i ? " selected" : "") + ">" + esc(name) + "</option>"; });
    h += '<tr><th scope="row"><label for="map-' + k + '">' + esc(t("f." + k)) + '</label></th><td><select id="map-' + k + '" data-key="' + k + '">' + opts + "</select></td></tr>";
  });
  setHTML(body, h);
  Array.prototype.forEach.call(body.querySelectorAll("select"), function (sel) {
    sel.addEventListener("change", function () { S.map[sel.getAttribute("data-key")] = parseInt(sel.value, 10); saveMapping(); recompute(); });
  });
  $("datefmt").value = S.fmt;
  var p = "<table><thead><tr>" + S.table.headers.map(function (x) { return "<th>" + esc(x) + "</th>"; }).join("") + "</tr></thead><tbody>";
  S.table.rows.slice(0, 5).forEach(function (r) { p += "<tr>" + r.map(function (c) { return "<td>" + esc(c) + "</td>"; }).join("") + "</tr>"; });
  setHTML($("preview"), p + "</tbody></table>");
  updateMapWarn();
}
function updateMapWarn() {
  var msgs = [];
  if (S.prep) {
    if (S.map.date < 0) msgs.push(t("map.noDate"));
    if (S.fmt === "auto" && S.prep.meta.dateFormat.ambiguous) msgs.push(t("map.dateAmbiguous"));
  }
  $("map-warn").hidden = !msgs.length;
  $("map-warn").textContent = msgs.join(" ");
}

/* ---------- pipeline ---------- */
function recompute() {
  if (!S.table) return;
  S.prep = KPI.prepare(S.table, S.map, { fixes: S.fixes, dateFormat: S.fmt });
  renderQuality();
  renderDash();
  updateMapWarn();
}
function renderAll() { renderMap(); recompute(); renderTemplates(); }

/* ---------- data quality ---------- */
function renderQuality() {
  var P = S.prep, h = "", any = false, focusId = document.activeElement && document.activeElement.id;
  $("q-summary").textContent = t("q.summary", { read: P.meta.rowsRead.toLocaleString("en-US"), clean: P.meta.rowsClean.toLocaleString("en-US") }) + (P.meta.emptyRows ? " " + t("q.empty", { n: P.meta.emptyRows }) : "");
  h += "<table><thead><tr><th>" + esc(t("q.col.issue")) + '</th><th class="num">' + esc(t("q.col.found")) + '</th><th class="num">' + esc(t("q.col.fixed")) + "</th><th>" + esc(t("q.col.action")) + "</th><th>" + esc(t("q.col.toggle")) + "</th></tr></thead><tbody>";
  P.dq.forEach(function (d) {
    if (d.found > 0) any = true;
    var issue = d.id === "missing" ? t("q.missing", { field: t("f." + d.field) }) : t("q." + d.id);
    var action = d.id === "missing" ? (d.field === "los" ? t("a.missing.los") : t("a.missing")) : t("a." + d.id);
    var tog = "";
    if (d.fix && d.id !== "missing") tog = '<input type="checkbox" id="fx-' + d.fix + "-" + d.id + '" data-fix="' + d.fix + '"' + (S.fixes[d.fix] ? " checked" : "") + ' aria-label="' + esc(issue) + '">';
    h += "<tr><td>" + esc(issue) + '</td><td class="num">' + d.found.toLocaleString("en-US") + '</td><td class="num">' + d.fixed.toLocaleString("en-US") + "</td><td>" + esc(action) + "</td><td>" + tog + "</td></tr>";
  });
  h += "</tbody></table>";
  if (!any) h += '<p class="hint">' + esc(t("q.none")) + "</p>";
  setHTML($("q-table"), h);
  Array.prototype.forEach.call($("q-table").querySelectorAll("input[data-fix]"), function (cb) {
    cb.addEventListener("change", function () { S.fixes[cb.getAttribute("data-fix")] = cb.checked; var id = cb.id; recompute(); var again = $(id); if (again) again.focus(); });
  });
  if (focusId && $(focusId) && focusId.indexOf("fx-") === 0) $(focusId).focus();
}

/* ---------- dashboard ---------- */
function metricDef(id) { return KPI.METRICS.filter(function (m) { return m.id === id; })[0]; }
function mFmt(def, v) { return v == null ? "n/a" : fmt(v, def.d) + (def.unit || ""); }
function monthsInRange() { return S.prep.months.filter(function (m) { return (!S.f.from || m >= S.f.from) && (!S.f.to || m <= S.f.to); }); }

function fillSelect(sel, items, current, fallback) {
  var html = "";
  items.forEach(function (it) { html += '<option value="' + esc(it.value) + '">' + esc(it.label) + "</option>"; });
  setHTML(sel, html);
  var ok = items.some(function (it) { return it.value === current; });
  sel.value = ok ? current : fallback;
  return sel.value;
}

function renderFilters() {
  var P = S.prep, hasDept = S.map.dept >= 0 && P.departments.length > 0, hasMonths = P.months.length > 0;
  var deptItems = [{ value: "All", label: t("d.all") }].concat(P.departments.map(function (d) { return { value: d, label: d }; }));
  S.f.dept = fillSelect($("f-dept"), deptItems, S.f.dept, "All");
  var mItems = P.months.map(function (m) { return { value: m, label: m }; });
  var first = P.months[0] || "", last = P.months[P.months.length - 1] || "";
  S.f.from = fillSelect($("f-from"), mItems, S.f.from, first);
  S.f.to = fillSelect($("f-to"), mItems, S.f.to, last);
  if (S.f.from > S.f.to && S.f.to) { S.f.from = S.f.to; $("f-from").value = S.f.from; }
  var mets = KPI.availableMetrics(S.map).map(function (m) { return { value: m.id, label: t("m." + m.id) }; });
  S.f.metric = fillSelect($("f-metric"), mets, S.f.metric, "encounters");
  $("f-dept").previousElementSibling.hidden = $("f-dept").hidden = !hasDept;
  [$("f-from"), $("f-to")].forEach(function (s) { s.hidden = !hasMonths; s.previousElementSibling.hidden = !hasMonths; });
  $("d-nodate").hidden = hasMonths;
}

function tilesHtml(recs) {
  var P = S.prep, ag = KPI.aggregate(recs), h = "";
  var rng = monthsInRange(), last = rng[rng.length - 1], prev = rng[rng.length - 2], agL = null, agP = null;
  if (last && prev) {
    var base = { dept: S.f.dept };
    agL = KPI.aggregate(KPI.filterRecs(P.records, { dept: base.dept, from: last, to: last }));
    agP = KPI.aggregate(KPI.filterRecs(P.records, { dept: base.dept, from: prev, to: prev }));
  }
  KPI.availableMetrics(S.map).forEach(function (m) {
    if (!m.tile) return;
    var delta = "";
    if (agL && agL[m.id] != null && agP[m.id] != null) {
      var diff = agL[m.id] - agP[m.id];
      delta = t("d.delta", { m: last, v: mFmt(m, agL[m.id]), diff: (diff >= 0 ? "+" : "") + fmt(diff, m.d), pm: prev });
    }
    h += '<div class="tile"><div class="n">' + esc(t("m." + m.id)) + '</div><div class="v">' + mFmt(m, ag[m.id]) + '</div><div class="d">' + esc(delta) + "</div></div>";
  });
  return h;
}

function deptRows(def) {
  var rows = KPI.byDept(KPI.filterRecs(S.prep.records, { from: S.f.from, to: S.f.to })).map(function (d) {
    return { label: d.key, value: d.m[def.id], hi: S.f.dept === "All" || S.f.dept === d.key };
  });
  rows.sort(function (a, b) { return (b.value == null ? -Infinity : b.value) - (a.value == null ? -Infinity : a.value); });
  return rows;
}
function trendPoints(def) {
  return KPI.byMonth(KPI.filterRecs(S.prep.records, { dept: S.f.dept })).map(function (m) { return { label: m.key, value: m.m[def.id] }; });
}
function simpleTable(headers, rows) {
  var h = "<table><thead><tr>" + headers.map(function (x, i) { return "<th" + (i ? ' class="num"' : "") + ">" + esc(x) + "</th>"; }).join("") + "</tr></thead><tbody>";
  rows.forEach(function (r) { h += "<tr>" + r.map(function (c, i) { return "<td" + (i ? ' class="num"' : "") + ">" + esc(c) + "</td>"; }).join("") + "</tr>"; });
  return h + "</tbody></table>";
}

function renderDash() {
  var P = S.prep;
  renderFilters();
  var def = metricDef(S.f.metric) || metricDef("encounters");
  var recs = KPI.filterRecs(P.records, { dept: S.f.dept, from: S.f.from, to: S.f.to });
  $("d-empty").hidden = recs.length > 0;
  setHTML($("tiles"), tilesHtml(recs));

  // trend
  var hasMonths = P.months.length > 0, label = t("m." + def.id);
  $("card-trend").hidden = !hasMonths;
  if (hasMonths) {
    var pts = trendPoints(def), title = t("d.trend") + ": " + label + " (" + (S.f.dept === "All" ? t("d.all") : S.f.dept) + ")";
    $("t-trend").textContent = title;
    setHTML($("c-trend"), Charts.line(pts, { d: def.d, unit: def.unit }));
    $("c-trend").setAttribute("aria-label", title);
    setHTML($("tb-trend"), simpleTable([t("t.month"), label], pts.map(function (p) { return [p.label, mFmt(def, p.value)]; })));
  }
  // department comparison
  var showComp = S.map.dept >= 0 && P.departments.length > 1;
  $("card-comp").hidden = !showComp;
  if (showComp) {
    var rows = deptRows(def), ctitle = t("d.comp") + ": " + label;
    $("t-comp").textContent = ctitle;
    setHTML($("c-comp"), Charts.bars(rows, { d: def.d, unit: def.unit }));
    $("c-comp").setAttribute("aria-label", ctitle);
    setHTML($("tb-comp"), simpleTable([t("t.dept"), label], rows.map(function (r) { return [r.label, mFmt(def, r.value)]; })));
  }
  // wait distribution
  var showWait = S.map.wait >= 0;
  $("card-wait").hidden = !showWait;
  if (showWait) {
    var ag = KPI.aggregate(recs), hist = KPI.waitHistogram(recs);
    $("n-wait").textContent = t("d.waitNote", { median: ag.waitMedian == null ? "n/a" : fmt(ag.waitMedian, 1), p90: ag.waitP90 == null ? "n/a" : fmt(ag.waitP90, 1), n: Math.round(ag.waitN).toLocaleString("en-US") });
    setHTML($("c-wait"), Charts.histogram(hist.labels, hist.counts, { overFrom: 4, axis: t("t.bin") }));
    $("c-wait").setAttribute("aria-label", t("d.wait"));
    setHTML($("tb-wait"), simpleTable([t("t.bin"), t("t.visits")], hist.labels.map(function (l, i) { return [l, Math.round(hist.counts[i]).toLocaleString("en-US")]; })));
  }
}

/* ---------- report and export ---------- */
function sectionsOn() {
  return { tiles: $("s-tiles").checked, trend: $("s-trend").checked, comp: $("s-comp").checked, wait: $("s-wait").checked, tables: $("s-tables").checked };
}
function periodText() {
  var m = monthsInRange();
  if (!m.length) return t("t.all");
  return m.length === 1 ? m[0] : m[0] + " - " + m[m.length - 1];
}
function buildReport() {
  var P = S.prep, sec = sectionsOn(), def = metricDef(S.f.metric) || metricDef("encounters"), label = t("m." + def.id);
  var recs = KPI.filterRecs(P.records, { dept: S.f.dept, from: S.f.from, to: S.f.to });
  var h = "";
  h += "<h1>" + esc($("r-title").value || t("r.defaultTitle")) + "</h1>";
  var meta = [];
  if ($("r-org").value.trim()) meta.push(esc($("r-org").value.trim()));
  meta.push(esc(t("r.period")) + ": " + esc(periodText()));
  if (S.map.dept >= 0) meta.push(esc(t("r.deptLabel")) + ": " + esc(S.f.dept === "All" ? t("d.all") : S.f.dept));
  meta.push(esc(t("r.generated")) + ": " + new Date().toISOString().slice(0, 10));
  h += '<div class="meta">' + meta.join(" &middot; ") + "</div>";
  if (sec.tiles) h += '<div class="sec"><div class="tiles">' + tilesHtml(recs) + "</div></div>";
  if (sec.trend && P.months.length) {
    var pts = trendPoints(def);
    h += '<div class="sec"><h2>' + esc(t("d.trend") + ": " + label) + '</h2><div class="chart" dir="ltr">' + Charts.line(pts, { d: def.d, unit: def.unit }) + "</div>";
    if (sec.tables) h += simpleTable([t("t.month"), label], pts.map(function (p) { return [p.label, mFmt(def, p.value)]; }));
    h += "</div>";
  }
  if (sec.comp && S.map.dept >= 0 && P.departments.length > 1) {
    var rows = deptRows(def);
    h += '<div class="sec"><h2>' + esc(t("d.comp") + ": " + label) + '</h2><div class="chart" dir="ltr">' + Charts.bars(rows, { d: def.d, unit: def.unit }) + "</div>";
    if (sec.tables) h += simpleTable([t("t.dept"), label], rows.map(function (r) { return [r.label, mFmt(def, r.value)]; }));
    h += "</div>";
  }
  if (sec.wait && S.map.wait >= 0) {
    var ag = KPI.aggregate(recs), hist = KPI.waitHistogram(recs);
    h += '<div class="sec"><h2>' + esc(t("d.wait")) + "</h2><p>" + esc(t("d.waitNote", { median: ag.waitMedian == null ? "n/a" : fmt(ag.waitMedian, 1), p90: ag.waitP90 == null ? "n/a" : fmt(ag.waitP90, 1), n: Math.round(ag.waitN).toLocaleString("en-US") })) + '</p><div class="chart" dir="ltr">' + Charts.histogram(hist.labels, hist.counts, { overFrom: 4, axis: t("t.bin") }) + "</div>";
    if (sec.tables) h += simpleTable([t("t.bin"), t("t.visits")], hist.labels.map(function (l, i) { return [l, Math.round(hist.counts[i]).toLocaleString("en-US")]; }));
    h += "</div>";
  }
  var note = $("r-note").value.trim();
  h += '<div class="disc">' + (note ? "<p>" + esc(note) + "</p>" : "") + "<p><strong>" + esc(t("disclaimer")) + "</strong></p><p>" + esc(t("r.footer")) + "</p></div>";
  return h;
}
function printReport() {
  if (!S.prep) return;
  setHTML($("print-report"), buildReport());
  window.print();
}
function downloadCsv() {
  if (!S.prep) return;
  var recs = KPI.filterRecs(S.prep.records, { dept: S.f.dept, from: S.f.from, to: S.f.to });
  var tbl = KPI.kpiTable(recs, S.map, function (id) { return t("m." + id); }, t("d.all"), t("t.all"));
  tbl.header[0] = t("t.dept"); tbl.header[1] = t("r.period");
  var blob = new Blob([KPI.toCsv(tbl)], { type: "text/csv;charset=utf-8" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "kpi-studio-kpis-" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
}

/* ---------- saved report templates (Pro): settings only, never data ---------- */
function getTemplates() { var v = store.get(TPL_KEY); return Array.isArray(v) ? v : []; }
function renderTemplates() {
  var list = getTemplates(), ul = $("tpl-list"), pro = isPro();
  $("btn-tpl-save").disabled = !pro; $("tpl-name").disabled = !pro;
  setHTML(ul, "");
  if (!list.length) { var li0 = document.createElement("li"); li0.textContent = t("r.tplNone"); ul.appendChild(li0); return; }
  list.forEach(function (tp, i) {
    var li = document.createElement("li"), sp = document.createElement("span");
    sp.textContent = tp.name;
    var b1 = document.createElement("button"), b2 = document.createElement("button");
    b1.type = b2.type = "button"; b1.className = "btn small secondary"; b2.className = "btn small link";
    b1.textContent = t("r.tplLoad"); b2.textContent = t("r.tplDelete");
    b1.disabled = !pro;
    b1.addEventListener("click", function () { loadTemplate(i); });
    b2.addEventListener("click", function () { var l = getTemplates(); l.splice(i, 1); store.set(TPL_KEY, l); renderTemplates(); });
    li.appendChild(sp); li.appendChild(b1); li.appendChild(b2); ul.appendChild(li);
  });
}
function saveTemplate() {
  var name = $("tpl-name").value.trim();
  if (!isPro()) return;
  if (!name) { $("tpl-msg").textContent = t("r.tplNeedName"); return; }
  var l = getTemplates().filter(function (x) { return x.name !== name; });
  l.push({ name: name, title: $("r-title").value, org: $("r-org").value, note: $("r-note").value, sections: sectionsOn(), metric: S.f.metric });
  store.set(TPL_KEY, l);
  $("tpl-msg").textContent = t("r.tplSaved");
  renderTemplates();
}
function loadTemplate(i) {
  var tp = getTemplates()[i];
  if (!tp || !isPro()) return;
  $("r-title").value = tp.title || ""; $("r-title").removeAttribute("data-auto");
  $("r-org").value = tp.org || ""; $("r-note").value = tp.note || "";
  var s = tp.sections || {};
  ["tiles", "trend", "comp", "wait", "tables"].forEach(function (k) { $("s-" + k).checked = !!s[k]; });
  if (tp.metric && KPI.availableMetrics(S.map).some(function (m) { return m.id === tp.metric; })) { S.f.metric = tp.metric; $("f-metric").value = tp.metric; renderDash(); }
}

/* ---------- licence dialog ---------- */
function openLicence() {
  var d = $("dlg-licence");
  $("l-edition").textContent = t("l.edition", { e: editionLabel() });
  var url = KSLicense.purchaseUrl();
  $("l-buy").hidden = !url;
  if (url) $("l-buy").href = url;
  $("l-msg").textContent = "";
  if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
}
async function activateKey() {
  var msg = $("l-msg");
  if (!KSLicense.isConfigured()) { msg.textContent = t("l.unconfigured"); return; }
  var r = await lic.activate($("l-key").value);
  msg.textContent = r === "ok" ? t("l.ok") : r === "invalid" ? t("l.invalid") : r === "unconfigured" ? t("l.unconfigured") : t("l.network");
  if (r === "ok") { $("l-key").value = ""; await refreshEdition(); $("l-edition").textContent = t("l.edition", { e: editionLabel() }); }
}

/* ---------- wiring ---------- */
function init() {
  var saved = store.get(LANG_KEY), nav = (navigator.language || "en").toLowerCase();
  setLang(saved || (nav.indexOf("ar") === 0 ? "ar" : "en"));

  $("btn-lang").addEventListener("click", function () { setLang(S.lang === "ar" ? "en" : "ar"); });
  $("btn-licence").addEventListener("click", openLicence);
  // re-check when the tab comes back: catches an expired trial or a refunded licence while the app stays open
  window.addEventListener("focus", function () { refreshEdition(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refreshEdition(); });
  $("btn-gate-key").addEventListener("click", openLicence);
  $("btn-gate-trial").addEventListener("click", async function () { lic.startTrial(); S.f = { dept: "All", from: "", to: "", metric: "encounters" }; await refreshEdition(); });
  $("btn-dlg-close").addEventListener("click", function () { $("dlg-licence").close(); });
  $("btn-activate").addEventListener("click", activateKey);
  $("btn-remove-lic").addEventListener("click", async function () { lic.remove(); $("l-msg").textContent = t("l.removed"); await refreshEdition(); $("l-edition").textContent = t("l.edition", { e: editionLabel() }); });

  Array.prototype.forEach.call(document.querySelectorAll("#steps button"), function (b) {
    b.addEventListener("click", function () { if (!b.disabled) showPanel(b.getAttribute("data-panel")); });
  });

  var dz = $("dropzone"), fi = $("file");
  $("btn-choose").addEventListener("click", function () { fi.click(); });
  fi.addEventListener("change", function () { if (fi.files && fi.files[0]) loadFile(fi.files[0]); fi.value = ""; });
  dz.addEventListener("keydown", function (e) { if ((e.key === "Enter" || e.key === " ") && e.target === dz) { e.preventDefault(); fi.click(); } });
  ["dragenter", "dragover"].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add("over"); }); });
  ["dragleave", "drop"].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove("over"); }); });
  dz.addEventListener("drop", function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) loadFile(f); });
  window.addEventListener("dragover", function (e) { e.preventDefault(); });
  window.addEventListener("drop", function (e) { e.preventDefault(); });
  $("enc").addEventListener("change", function () {
    if (!S.buf || S.isXlsx) return;
    var tb = decodeCsv($("enc").value, false);
    acceptTable(tb, S.name);
  });
  $("btn-sample").addEventListener("click", function () {
    S.buf = null; S.isXlsx = false; $("enc-row").hidden = true;
    acceptTable(CSVLib.parse(window.KPI_SAMPLE_CSV), "sample-data.csv (synthetic)");
  });

  $("datefmt").addEventListener("change", function () { S.fmt = $("datefmt").value; saveMapping(); recompute(); });
  $("remember").addEventListener("change", function () { if ($("remember").checked) saveMapping(); else store.set(MAP_KEY, undefined); });
  $("btn-clear-map").addEventListener("click", function () { store.set(MAP_KEY, undefined); $("map-warn").hidden = false; $("map-warn").textContent = t("map.cleared"); });
  $("btn-map-next").addEventListener("click", function () { saveMapping(); showPanel("quality"); });
  $("btn-q-next").addEventListener("click", function () { showPanel("dash"); });

  ["f-dept", "f-from", "f-to", "f-metric"].forEach(function (id) {
    $(id).addEventListener("change", function () {
      S.f.dept = $("f-dept").value; S.f.from = $("f-from").value; S.f.to = $("f-to").value; S.f.metric = $("f-metric").value;
      if (S.f.from > S.f.to) { if (id === "f-from") { S.f.to = S.f.from; } else { S.f.from = S.f.to; } }
      renderDash();
    });
  });
  $("btn-print").addEventListener("click", printReport);
  $("btn-csv").addEventListener("click", downloadCsv);
  $("btn-tpl-save").addEventListener("click", saveTemplate);
  $("r-title").addEventListener("input", function () { $("r-title").removeAttribute("data-auto"); });
  window.addEventListener("afterprint", function () { setHTML($("print-report"), ""); });

  renderTemplates();
  showPanel("load");
  $("panel-load").hidden = true; $("steps").hidden = true;   // nothing shown until the edition check finishes (no gate flash for licensed users)
  refreshEdition();
}

init();
})();
