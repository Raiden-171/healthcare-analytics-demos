/* Hospital KPI Studio - Pro licence check (Gumroad) and local 7-day trial.
   Same approach as LocaleGuard: POST product_id + license_key + increment_uses_count=false to
   https://api.gumroad.com/v2/licenses/verify. This is the ONLY network call in the product.
   Only the licence key and the product id are sent. Health data, file names and settings are never sent.
   With the placeholder product id the key check is skipped and no licence is accepted (the trial still works, it is local).
   Pro-only product (DEC-040): no licence and no active trial means the app shows the gate screen. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; }
  root.KSLicense = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
"use strict";

var GUMROAD_PRODUCT_ID = "FDAZlkjWzr6_v8HCZ7QVqA==";
var GUMROAD_PURCHASE_URL = "https://hamedgx.gumroad.com/l/acvueo";   // e.g. https://<account>.gumroad.com/l/<permalink>
var GUMROAD_VERIFY_URL = "https://api.gumroad.com/v2/licenses/verify";
var DAY = 24 * 3600 * 1000;
var RECHECK_MS = 30 * DAY;
var GRACE_MS = 30 * DAY;      // extra offline grace after a recheck is due
var TRIAL_MS = 7 * DAY;       // DEC-037: 7-day free trial
var MAX_USES = 3;
var LIC_KEY = "kpistudio.license";
var TRIAL_KEY = "kpistudio.trial";

function isConfigured(id) { return !/^REPLACE/.test(id == null ? GUMROAD_PRODUCT_ID : id); }
function purchaseUrl() { return /^https:\/\//.test(GUMROAD_PURCHASE_URL) ? GUMROAD_PURCHASE_URL : ""; }

// deps: { fetch, now(), store: { get(k), set(k, v) }, productId }. All injectable for tests.
function create(deps) {
  var doFetch = deps.fetch;
  var now = deps.now || Date.now;
  var store = deps.store;
  var productId = deps.productId == null ? GUMROAD_PRODUCT_ID : deps.productId;

  async function verify(key, countUse) {
    if (!isConfigured(productId)) return { status: "unconfigured" };
    var body = new URLSearchParams();
    body.set("product_id", productId);
    body.set("license_key", key);
    body.set("increment_uses_count", countUse ? "true" : "false");
    var res;
    try { res = await doFetch(GUMROAD_VERIFY_URL, { method: "POST", body: body }); } catch (e) { return { status: "network" }; }
    if (res.status === 429 || res.status >= 500) return { status: "network" };
    var j = null;
    try { j = await res.json(); } catch (e2) { /* non-JSON */ }
    if (!j) return { status: "network" };
    if (!j.success) return { status: (res.status === 200 || res.status === 404) ? "invalid" : "network" };
    var p = j.purchase || {};
    if (p.refunded || p.chargebacked || p.disputed) return { status: "invalid" };
    if (p.subscription_cancelled_at || p.subscription_failed_at) return { status: "invalid" };
    if (typeof j.uses === "number" && j.uses > MAX_USES) return { status: "invalid" };
    return { status: "ok", uses: j.uses };
  }

  async function activate(key) {
    key = String(key || "").trim();
    if (!key) return "invalid";
    var r = await verify(key, true);
    if (r.status === "ok") store.set(LIC_KEY, { key: key, verifiedAt: now(), ok: true });
    return r.status;
  }
  function remove() { store.set(LIC_KEY, undefined); }

  async function hasLicence() {
    var lic = store.get(LIC_KEY);
    if (!lic || !lic.ok) return false;
    var age = now() - lic.verifiedAt;
    if (age < RECHECK_MS) return true;
    var r = await verify(lic.key, false);
    if (r.status === "ok") { store.set(LIC_KEY, { key: lic.key, verifiedAt: now(), ok: true }); return true; }
    if (r.status === "invalid") { store.set(LIC_KEY, { key: lic.key, verifiedAt: lic.verifiedAt, ok: false }); return false; }
    return age < RECHECK_MS + GRACE_MS;
  }

  // Trial: the start date is kept in this browser only. Clearing site data resets it (documented limitation).
  function trialStatus() {
    var t = store.get(TRIAL_KEY);
    if (!t || typeof t.start !== "number") return { started: false, active: false, daysLeft: 0 };
    var left = TRIAL_MS - (now() - t.start);
    return { started: true, active: left > 0 && left <= TRIAL_MS + DAY, daysLeft: left > 0 ? Math.ceil(left / DAY) : 0, start: t.start };
  }
  function startTrial() {
    if (trialStatus().started) return trialStatus();
    store.set(TRIAL_KEY, { start: now() });
    return trialStatus();
  }

  // edition (DEC-040, Pro-only): "pro" (licence) | "trial" | "none" (locked: show the gate; trialStatus().started tells "ended" from "never started")
  async function edition() {
    if (await hasLicence()) return "pro";
    if (trialStatus().active) return "trial";
    return "none";
  }

  return { verify: verify, activate: activate, remove: remove, hasLicence: hasLicence, trialStatus: trialStatus, startTrial: startTrial, edition: edition };
}

// localStorage-backed store (values stored as JSON). Falls back to memory when storage is blocked.
function localStore() {
  var mem = {}, ls = null;
  try { ls = window.localStorage; ls.getItem("x"); } catch (e) { ls = null; }
  return {
    get: function (k) { try { var s = ls ? ls.getItem(k) : mem[k]; return s ? JSON.parse(s) : undefined; } catch (e) { return undefined; } },
    set: function (k, v) {
      try {
        if (v === undefined) { if (ls) ls.removeItem(k); else delete mem[k]; }
        else { var s = JSON.stringify(v); if (ls) ls.setItem(k, s); else mem[k] = s; }
      } catch (e) { /* storage full or blocked */ }
    }
  };
}

return { create: create, localStore: localStore, isConfigured: isConfigured, purchaseUrl: purchaseUrl, GUMROAD_VERIFY_URL: GUMROAD_VERIFY_URL, RECHECK_MS: RECHECK_MS, GRACE_MS: GRACE_MS, TRIAL_MS: TRIAL_MS, MAX_USES: MAX_USES };
});
