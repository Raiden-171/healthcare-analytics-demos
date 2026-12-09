/* Hospital KPI Studio - minimal .xlsx reader.
   Uses only browser built-ins (DataView, DecompressionStream, DOMParser). No third-party code.
   Reads the first worksheet (or a chosen one) as text cells. Formulas are not evaluated; cached values are used.
   Dates arrive as Excel serial numbers and are converted by KPI.parseDate. window.XLSXLib. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; }
  root.XLSXLib = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
"use strict";

var MAX_PART_BYTES = 250 * 1024 * 1024;
var MAX_ROWS = 500000;

async function inflateRaw(u8) {
  var ds = new DecompressionStream("deflate-raw");
  var stream = new Blob([u8]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function openZip(buf) {
  var u8 = new Uint8Array(buf), dv = new DataView(buf), i, eocd = -1;
  for (i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a valid .xlsx file (zip directory not found)");
  var total = dv.getUint16(eocd + 10, true), p = dv.getUint32(eocd + 16, true), dec = new TextDecoder("utf-8"), entries = {};
  for (i = 0; i < total; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("Corrupt zip directory");
    var method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    var nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lh = dv.getUint32(p + 42, true);
    var name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    entries[name] = { method: method, csize: csize, usize: usize, lh: lh };
    p += 46 + nl + xl + cl;
  }
  async function get(name) {
    var e = entries[name];
    if (!e) return null;
    if (e.csize === 0xFFFFFFFF || e.usize === 0xFFFFFFFF) throw new Error("Zip64 files are not supported");
    if (e.usize > MAX_PART_BYTES) throw new Error("File part too large");
    var n2 = dv.getUint16(e.lh + 26, true), x2 = dv.getUint16(e.lh + 28, true), start = e.lh + 30 + n2 + x2;
    var data = u8.subarray(start, start + e.csize);
    var out;
    if (e.method === 0) out = data;
    else if (e.method === 8) out = await inflateRaw(data);
    else throw new Error("Unsupported zip compression method " + e.method);
    return dec.decode(out);
  }
  return { entries: entries, get: get };
}

function parseXml(text) {
  var doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("Invalid XML inside the .xlsx file");
  return doc;
}

function colIndex(ref) {
  var m = /^([A-Za-z]+)/.exec(ref || ""), n = 0;
  if (!m) return -1;
  for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].toUpperCase().charCodeAt(i) - 64);
  return n - 1;
}

function textOf(el) {
  // concatenate <t> descendants, skipping phonetic runs (<rPh>)
  var out = "", ts = el.getElementsByTagName("t");
  for (var i = 0; i < ts.length; i++) {
    var inPh = false, a = ts[i].parentNode;
    while (a && a !== el) { if (a.nodeName === "rPh") { inPh = true; break; } a = a.parentNode; }
    if (!inPh) out += ts[i].textContent;
  }
  return out;
}

// Returns { sheetNames, headers, rows }. sheetIndex defaults to 0.
async function read(buf, sheetIndex) {
  var zip = openZip(buf);
  sheetIndex = sheetIndex || 0;
  var names = [], target = null, i;
  var wbText = await zip.get("xl/workbook.xml");
  if (wbText) {
    var wb = parseXml(wbText), sheets = wb.getElementsByTagName("sheet"), rels = {};
    var relText = await zip.get("xl/_rels/workbook.xml.rels");
    if (relText) {
      var rl = parseXml(relText).getElementsByTagName("Relationship");
      for (i = 0; i < rl.length; i++) rels[rl[i].getAttribute("Id")] = rl[i].getAttribute("Target");
    }
    for (i = 0; i < sheets.length; i++) names.push(sheets[i].getAttribute("name") || ("Sheet" + (i + 1)));
    var sh = sheets[sheetIndex];
    if (sh) {
      var rid = sh.getAttribute("r:id"), t = rid && rels[rid];
      if (t) target = t.charAt(0) === "/" ? t.slice(1) : "xl/" + t;
    }
  }
  if (!target || !zip.entries[target]) target = "xl/worksheets/sheet" + (sheetIndex + 1) + ".xml";
  var sheetText = await zip.get(target);
  if (!sheetText) throw new Error("Worksheet not found in the .xlsx file");

  var shared = [], ssText = await zip.get("xl/sharedStrings.xml");
  if (ssText) {
    var sis = parseXml(ssText).getElementsByTagName("si");
    for (i = 0; i < sis.length; i++) shared.push(textOf(sis[i]));
  }

  var doc = parseXml(sheetText), rowEls = doc.getElementsByTagName("row"), grid = [], maxCol = 0, k, c;
  if (rowEls.length > MAX_ROWS) throw new Error("Too many rows (limit " + MAX_ROWS + ")");
  for (i = 0; i < rowEls.length; i++) {
    var cells = rowEls[i].getElementsByTagName("c"), line = [], next = 0;
    for (k = 0; k < cells.length; k++) {
      c = cells[k];
      var ci = colIndex(c.getAttribute("r"));
      if (ci < 0) ci = next;
      var t2 = c.getAttribute("t"), v = "", vEl = c.getElementsByTagName("v")[0];
      if (t2 === "inlineStr") v = textOf(c);
      else if (vEl) {
        v = vEl.textContent;
        if (t2 === "s") v = shared[parseInt(v, 10)] || "";
        else if (t2 === "b") v = v === "1" ? "TRUE" : "FALSE";
        else if (t2 === "e") v = "";
      }
      while (line.length < ci) line.push("");
      line[ci] = v;
      next = ci + 1;
      if (ci + 1 > maxCol) maxCol = ci + 1;
    }
    grid.push(line);
  }
  var h = 0;
  while (h < grid.length && grid[h].every(function (x) { return x === "" || x == null; })) h++;
  if (h >= grid.length) return { sheetNames: names, headers: [], rows: [] };
  var headers = [];
  for (k = 0; k < maxCol; k++) { var hv = String(grid[h][k] == null ? "" : grid[h][k]).trim(); headers.push(hv === "" ? "Column " + (k + 1) : hv); }
  var rows = [];
  for (i = h + 1; i < grid.length; i++) {
    var r = [];
    for (k = 0; k < maxCol; k++) r.push(grid[i][k] == null ? "" : String(grid[i][k]));
    rows.push(r);
  }
  return { sheetNames: names, headers: headers, rows: rows };
}

return { read: read };
});
