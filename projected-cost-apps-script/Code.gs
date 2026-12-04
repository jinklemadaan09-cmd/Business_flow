/**
 * PROJECTED COST — separate Apps Script project (independent of the GR P&L dashboard).
 *
 * Where the data comes from
 *   History  : GR PNL Engine, read-only. Archive half-years come from Cloudflare R2 when R2_* keys are set (else Drive GR_ARCHIVE).
 *              1) the engine's token API (same Web App URL + API token the GR P&L dashboard uses), and
 *              2) the engine's half-year archive JSON in Drive (GR_ARCHIVE / GR_MASTER_<period>.json.gz)
 *                 for months the engine no longer holds (frozen half-years, e.g. FY25-26).
 *              Months before HISTORY_FROM (Apr-2025) are ignored.
 *   New data : the Drive folder "Projected cost" (NEW_DATA_FOLDER_ID). One Excel/CSV file per month per company
 *              (Parivahan, Express). The company comes from the file name (…PARIVAHAN… / …EXPRESS…),
 *              else from a sub-folder name, else from the COMPANY column.
 *              A monthly file REPLACES the engine rows of the same month + company (the file is the full month).
 *
 * What it stores (Drive folder PROJECTED_COST_CACHE, created next to nothing else, owned by the deploying user)
 *   ENG_<yyyy-mm>.json.gz   engine/archive rows of one month (compact)
 *   NEW_<fileId>.json.gz    rows of one new-folder file (compact)
 *   MONTH_<yyyy-mm>.json.gz merged rows of one month (what the page shows)
 *   AGG_<yyyy-mm>.json.gz   per Load Type + Company + Branch + Delivery Point: [lt, co, branch, dp, zone, circle, Σexp, Σaw, n,
 *                           plain GRs (not DOOR, Pickup Charge 0): Σexp, Σaw, n,  Σaw of DOOR GRs, Σaw of pickup GRs]
 *   INDEX.json              what is cached, file signatures, log
 *
 * Compact row: [GR NO, GR DT (yyyy-MM-dd), LOAD TYPE, COMPANY, ZONE, CIRCLE, BRANCH, DESTINATION, DELIVERY POINT,
 *               CONSIGNOR, DELIVERY TYPE, AWEIGHT kg, TOTAL FREIGHT ₹, TOTAL EXPENSE ₹, PICKUP EXPENSE ₹, PICKUP CHARGE ₹]
 *
 * Run once from the editor: pcSetup()   (asks for Drive permission, installs the hourly refresh)
 * Script properties (Project Settings → Script properties):
 *   Nothing is required when this project runs on the same Google account as the GR PNL Engine:
 *   engine data is read straight from its Drive files and history half-years from Drive GR_ARCHIVE.
 *   ACCESS_KEY         password for the website (recommended)
 *   optional: ENGINE_STATE_FILE_ID (skip the search), ARCHIVE_FOLDER_ID (blank = folder named GR_ARCHIVE),
 *             ENGINE_URL + ENGINE_TOKEN (use the engine token API instead of Drive),
 *             R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY (archive from Cloudflare R2 instead of Drive)
 */

var PC = {
  NEW_DATA_FOLDER_ID: '1-dUY-vOllzXUkdUMLGlWlT6BTOGIVdh_',
  HISTORY_FROM: '2025-04',
  LOCKED_TO: '2026-10',   // history Apr-2025 → this month is locked: read once, never re-read (only "Rebuild history")
  LOCK_DAY: 10,           // a later month locks on this day of the next month (Nov-2026 locks on 10-Dec-2026)
  USE_FOLDER_FILES: false, // the Drive folder "Projected cost" is not used: new months come only from the GR P&L master
  CACHE_FOLDER_NAME: 'PROJECTED_COST_CACHE',
  ARCHIVE_FOLDER_NAME: 'GR_ARCHIVE',
  TIME_LIMIT_MS: 4.5 * 60 * 1000,
  COMPANIES: ['PARIVAHAN', 'EXPRESS'],
  AGG_VER: 6,    // benchmark sums layout; a change only rebuilds the month sums (v3: outliers left out; v4: + Merge Station / Destination sums; v5: + door-only, pickup-only, door+pickup sums; v6: + weight band sums AGGB)
  BANDS: [50, 200, 1000],
  REFRESH_MIN: 10,   // how often the server checks the GR P&L master for new data (minutes: 1, 5, 10, 15 or 30)   // weight bands for the GR rate: < 50 kg, 50-200, 200-1000, 1000+ kg
  MS_VER: 1,     // Merge Station column; a change re-reads the sources in place (the cache stays in use meanwhile)
  SCHEMA: 2      // cache layout; a change empties the cache and reads everything again (v2: PICKUP CHARGE + plain-GR benchmark sums)
};
var C = { GR: 0, DT: 1, LT: 2, CO: 3, ZONE: 4, CIRCLE: 5, BRANCH: 6, DEST: 7, DP: 8, CNGR: 9, DTYPE: 10, AW: 11, REV: 12, EXP: 13, PICK: 14, PCHG: 15, MS: 16 };

/* ======================= web app ======================= */
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.fn !== undefined) return pcPageCall_(String(p.fn), p.a, p.k);       // website on Cloudflare Pages
  if (PropertiesService.getScriptProperties().getProperty('ACCESS_KEY'))
    return HtmlService.createHtmlOutput('<p style="font-family:sans-serif">Open the Project Cost Analysis website (Cloudflare Pages).</p>');
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Project Cost Analysis')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---------- website (Cloudflare Pages) → same calls as google.script.run ----------
   GET <exec URL>?fn=pcMeta&a=[...]&k=<ACCESS_KEY>  →  {"v": <result>}  or  {"__err": "..."}
   ACCESS_KEY (script property) is the password the website asks for once; blank = no password. */
var PC_PAGE_FUNCTIONS_ = { pcMeta: true, pcMonth: true, pcMonthAgg: true, pcBench: true, pcRefreshNow: true, pcRebuildHistoryNow: true };
/** Last locked month: LOCKED_TO, or a later month once the LOCK_DAY of the month after it has come. */
function pcLockedTo_() {
  var now = new Date(), ist = Utilities.formatDate(now, 'Asia/Kolkata', 'yyyy-MM-dd'), y = +ist.slice(0, 4), m = +ist.slice(5, 7), d = +ist.slice(8, 10);
  m -= (d >= PC.LOCK_DAY ? 1 : 2); while (m < 1) { m += 12; y--; }
  var x = y + '-' + ('0' + m).slice(-2);
  return x > PC.LOCKED_TO ? x : PC.LOCKED_TO;
}
/* Page "Rebuild history": read the locked months again too (archive + engine), in the background. */
function pcRebuildHistoryNow() {
  var idx = pcIndex_(); idx.histRebuild = true;
  Object.keys(idx.archive || {}).forEach(function (k) { idx.archive[k].sig = ''; });
  if (idx.engine) { idx.engine.buildId = ''; idx.engine.version = ''; }
  pcLog_(idx, 'Rebuild history asked: locked months will be read again'); pcSaveIndex_(idx);
  return pcRefreshNow();
}
function doPost(e) {
  var req = {};
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (x) {}
  return pcPageCall_(String(req.fn || ''), req.args, req.k);
}
function pcPageCall_(fn, args, key) {
  var out;
  try {
    var need = PropertiesService.getScriptProperties().getProperty('ACCESS_KEY');
    if (need && String(key || '') !== need) throw new Error('ACCESS_KEY');
    if (!PC_PAGE_FUNCTIONS_[fn]) throw new Error('Not allowed: ' + fn);
    if (typeof args === 'string') args = JSON.parse(args || '[]');
    if (!Array.isArray(args)) args = [];
    out = { v: this[fn].apply(null, args) };
  } catch (err) { out = { __err: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** Page: what is available. */
function pcMeta() {
  var idx = pcIndex_();
  var months = Object.keys(idx.months).sort().map(function (m) { return { m: m, rows: idx.months[m].rows, src: idx.months[m].src, ver: idx.months[m].ver || '' }; });
  return JSON.stringify({ ok: true, months: months, historyFrom: PC.HISTORY_FROM, refreshedAt: idx.refreshedAt || '',
    engine: idx.engine || {}, archive: Object.keys(idx.archive || {}).map(function (k) { return idx.archive[k].name; }),
    files: Object.keys(idx.newFiles || {}).map(function (k) { var f = idx.newFiles[k]; return { name: f.name, company: f.company, months: f.months, rows: f.rows, note: f.note || '' }; }),
    dataVer: String(idx.dataVer || ''), lockedTo: pcLockedTo_(), log: (idx.log || []).slice(-15), running: !!PropertiesService.getScriptProperties().getProperty('PC_QUEUE') });
}

/* ---------- fast answers for the page: results kept in the script cache until the data changes ----------
   (CacheService holds 100 KB per key, so a long answer is split in parts.) */
function pcDataVer_() {   // kept in script properties (fast); INDEX.json only when missing
  var v = PropertiesService.getScriptProperties().getProperty('PC_DATAVER'); if (v) return v;
  v = String(pcIndex_().dataVer || ''); if (v) PropertiesService.getScriptProperties().setProperty('PC_DATAVER', v); return v;
}
function pcCacheGet_(key) {
  var c = CacheService.getScriptCache(), head = c.get(key + ':n'); if (!head) return null;
  var n = +head, keys = []; for (var i = 0; i < n; i++) keys.push(key + ':' + i);
  var got = c.getAll(keys), out = '';
  for (var j = 0; j < n; j++) { if (got[keys[j]] == null) return null; out += got[keys[j]]; }
  return out;
}
function pcCachePut_(key, text) {
  try {
    var size = 95000, n = Math.ceil(text.length / size), obj = {};
    if (n > 90) return;   // too large for the cache: just not cached
    for (var i = 0; i < n; i++) obj[key + ':' + i] = text.substr(i * size, size);
    obj[key + ':n'] = String(n);
    CacheService.getScriptCache().putAll(obj, 21600);
  } catch (e) { /* not cached */ }
}
function pcCached_(key, make) {
  var k = key + '|' + pcDataVer_(), hit = pcCacheGet_(k); if (hit) return hit;
  var v = make(); pcCachePut_(k, v); return v;
}
/** Page: every GR of one month (gzip, base64). */
function pcMonth(m) { return pcCached_('M|' + m, function () { return pcMonthMake_(m); }); }
function pcMonthMake_(m) {
  var f = pcCacheFile_('MONTH_' + m + '.json.gz');
  if (!f) return JSON.stringify({ ok: true, rows: [] });
  return JSON.stringify({ ok: true, enc: 'gzip-b64', data: Utilities.base64Encode(f.getBlob().getBytes()) });
}

/** Page: one month's benchmark sums (the page adds months itself and keeps each month until its ver changes). */
function pcMonthAgg(m) { return pcCached_('A|' + m, function () {
  var a = pcCacheFile_('AGG_' + m + '.json.gz'), x = pcCacheFile_('AGGX_' + m + '.json.gz'), b = pcCacheFile_('AGGB_' + m + '.json.gz');
  var out = { ok: true, m: m, agg: a ? pcReadGz_(a) : [], aggx: x ? pcReadGz_(x) : {}, aggb: b ? pcReadGz_(b) : [] };
  var gz = Utilities.gzip(Utilities.newBlob(JSON.stringify(out), 'application/json'));
  return JSON.stringify({ ok: true, enc: 'gzip-b64', data: Utilities.base64Encode(gz.getBytes()) });
}); }

/** Page: benchmark sums for months from..to (inclusive). Rows: [lt, company, branch, dp, zone, circle, Σexp, Σaw, n]. */
function pcBench(from, to, h) {
  if (from < PC.HISTORY_FROM) from = PC.HISTORY_FROM;
  var hb = (h === undefined || h === null || h === '') ? null : Math.max(0, +h || 0);
  return pcCached_('B|' + from + '|' + to + (hb === null ? '' : '|h' + hb), function () { return pcBenchMake_(from, to, hb); });
}
function pcBenchMake_(from, to, hb) {
  var idx = pcIndex_(), sum = {};
  Object.keys(idx.months).sort().forEach(function (m) {
    if (m < from || m > to) return;
    var f = pcCacheFile_('AGG_' + m + '.json.gz'); if (!f) return;
    pcReadGz_(f).forEach(function (a) {
      var k = a[0] + '|' + a[1] + '|' + a[2] + '|' + a[3], s = sum[k];
      if (!s) sum[k] = a.slice(); else for (var i = 6; i < a.length; i++) s[i] = (s[i] || 0) + a[i];
    });
  });
  var rows = Object.keys(sum).map(function (k) { return sum[k]; });
  // fallback levels (Branch + Merge Station, Branch + Destination) and each Delivery Point's usual Merge Station
  var sm = {}, sd = {}, dp = {};
  var addTo = function (o, a) { var k = a[0] + '|' + a[1] + '|' + a[2] + '|' + a[3], s = o[k]; if (!s) o[k] = a.slice(); else for (var i = 6; i < a.length; i++) s[i] = (s[i] || 0) + a[i]; };
  Object.keys(idx.months).sort().forEach(function (m) {
    if (m > to) return;   // Merge Station of a Delivery Point: all months up to the benchmark end
    var f = pcCacheFile_('AGGX_' + m + '.json.gz'); if (!f) return;
    var x = pcReadGz_(f);
    (x.dpMs || []).forEach(function (p) { var k = p[0] + '|' + p[1] + '|' + p[2]; dp[k] = dp[k] || {}; dp[k][p[3]] = (dp[k][p[3]] || 0) + p[4]; });
    if (m < from) return;
    (x.ms || []).forEach(function (a) { addTo(sm, a); });
    (x.dest || []).forEach(function (a) { addTo(sd, a); });
  });
  var vals = function (o) { return Object.keys(o).map(function (k) { return o[k]; }); };
  var dpMs = Object.keys(dp).map(function (k) { var c = dp[k], best = Object.keys(c).sort(function (a, b) { return c[b] - c[a]; })[0]; return k.split('|').concat([best]); });
  var out = { ok: true, rows: rows, rowsMs: vals(sm), rowsDest: vals(sd), dpMs: dpMs };
  if (hb !== null) {   // weight band sums; recent months count more: month weight = 0.5 ^ ((age - 1) / half-life), age 1 = the month before the analysis month
    var mi = function (x) { return +x.slice(0, 4) * 12 + +x.slice(5, 7); }, T = mi(to) + 1, sb = {};
    Object.keys(idx.months).sort().forEach(function (m) {
      if (m < from || m > to) return;
      var f = pcCacheFile_('AGGB_' + m + '.json.gz'); if (!f) return;
      var kw = hb > 0 ? Math.pow(0.5, (T - mi(m) - 1) / hb) : 1;
      pcReadGz_(f).forEach(function (a) { var k = a[0] + '|' + a[1] + '|' + a[2] + '|' + a[3] + '|' + a[4], s = sb[k];
        if (!s) s = sb[k] = [a[0], a[1], a[2], a[3], a[4], 0, 0, 0]; s[5] += kw * a[5]; s[6] += kw * a[6]; s[7] += a[7]; });
    });
    out.rowsB = vals(sb).map(function (a) { a[5] = Math.round(a[5] * 100) / 100; a[6] = Math.round(a[6] * 100) / 100; return a; });
    out.bands = PC.BANDS;
  }
  var gz = Utilities.gzip(Utilities.newBlob(JSON.stringify(out), 'application/json'));
  return JSON.stringify({ ok: true, enc: 'gzip-b64', data: Utilities.base64Encode(gz.getBytes()) });
}

/** Weight band sums of one month (Parivahan LTL): [level 0 DP / 1 Merge Station / 2 Destination, branch, key, GR type 0 plain / 1 door / 2 pickup / 3 both, band, Σexp, Σaw, n] */
function pcBandSums_(rows, med) {
  var o = {};
  var put = function (lvl, r, key, t, b) { var k = lvl + '|' + r[C.BRANCH] + '|' + key + '|' + t + '|' + b, a = o[k];
    if (!a) a = o[k] = [lvl, r[C.BRANCH], key, t, b, 0, 0, 0]; a[5] += r[C.EXP]; a[6] += r[C.AW]; a[7]++; };
  rows.forEach(function (r) {
    if (r[C.LT] !== 'LTL' || r[C.CO] !== 'PARIVAHAN') return;
    if (!(r[C.EXP] > 0) || !(r[C.AW] >= 10)) return;
    var mk = r[C.LT] + '|' + r[C.CO] + '|' + r[C.BRANCH] + '|' + r[C.DP];
    if (med[mk]) { var x = r[C.EXP] / r[C.AW]; if (x < med[mk] / 3 || x > med[mk] * 3) return; }
    var door = r[C.DTYPE] === 'DOOR', pick = Math.abs(r[C.PCHG] || 0) > 1e-9, t = door && pick ? 3 : door ? 1 : pick ? 2 : 0;
    var b = 0; while (b < PC.BANDS.length && r[C.AW] >= PC.BANDS[b]) b++;
    put(0, r, r[C.DP], t, b);
    var ms = String(r[C.MS] || ''); if (ms && ms !== 'UNSPECIFIED') put(1, r, ms, t, b);
    put(2, r, r[C.DEST], t, b);
  });
  return Object.keys(o).map(function (k) { return o[k]; });
}

/** Page button: refresh now (runs until the time limit, then continues on its own). */
/* Page "Refresh data": starts the refresh in the background (no 5-minute wait in the browser) and answers at once. */
function pcRefreshNow() {
  var busy = !!PropertiesService.getScriptProperties().getProperty('PC_QUEUE') ||
    ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'pcContinue'; });
  if (!busy) ScriptApp.newTrigger('pcContinue').timeBased().after(1000).create();
  var m = JSON.parse(pcMeta()); m.running = true; m.started = !busy;
  return JSON.stringify(m);
}

/* ======================= setup / triggers ======================= */
function pcSetup() {
  pcCacheFolder_();
  DriveApp.getFolderById(PC.NEW_DATA_FOLDER_ID).getName();   // checks access to the "Projected cost" folder
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'pcRefresh') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('pcRefresh').timeBased().everyMinutes(PC.REFRESH_MIN).create();
  PropertiesService.getScriptProperties().setProperty('PC_TRIG', 'm' + PC.REFRESH_MIN);
  pcRefresh();
}

/** Forget every cache file and read everything again. */
function pcFullRebuild() {
  var folder = pcCacheFolder_(), it = folder.getFiles();
  while (it.hasNext()) it.next().setTrashed(true);
  PropertiesService.getScriptProperties().deleteProperty('PC_QUEUE');
  pcRefresh();
}

/* ======================= refresh (resumable) ======================= */
function pcRefresh() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  var t0 = Date.now(), props = PropertiesService.getScriptProperties();
  if (props.getProperty('PC_TRIG') !== 'm' + PC.REFRESH_MIN) {   // check the GR P&L master every PC.REFRESH_MIN minutes (was every hour)
    try { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'pcRefresh') ScriptApp.deleteTrigger(t); });
      ScriptApp.newTrigger('pcRefresh').timeBased().everyMinutes(PC.REFRESH_MIN).create(); props.setProperty('PC_TRIG', 'm' + PC.REFRESH_MIN); } catch (e) {}
  }
  try {
    var idx = pcIndex_();
    if (idx.schema !== PC.SCHEMA) {   // new cache layout: start from scratch once
      var cf = pcCacheFolder_().getFiles(); while (cf.hasNext()) cf.next().setTrashed(true);
      props.deleteProperty('PC_QUEUE');
      idx = pcIndex_(); idx.schema = PC.SCHEMA; idx.aggVer = PC.AGG_VER; idx.msVer = PC.MS_VER; pcLog_(idx, 'Cache layout v' + PC.SCHEMA + ': reading everything again');
    }
    var queue = JSON.parse(props.getProperty('PC_QUEUE') || 'null');
    if (!queue && idx.msVer !== PC.MS_VER) {   // Merge Station column added: read every source again, in place
      if (idx.engine) { idx.engine.buildId = ''; idx.engine.version = ''; }
      Object.keys(idx.archive || {}).forEach(function (k) { idx.archive[k].sig = ''; });
      Object.keys(idx.newFiles || {}).forEach(function (k) { idx.newFiles[k].sig = ''; });
      idx.msVer = PC.MS_VER; pcLog_(idx, 'Merge Station column: reading the sources again');
    }
    if (!queue && idx.aggVer !== PC.AGG_VER) {   // new benchmark rule: rebuild only the month sums (no new reading)
      queue = Object.keys(idx.months || {}).sort().map(function (m) { return { type: 'month', m: m }; });
      if (!queue.length) queue = null;
      idx.aggVer = PC.AGG_VER; pcLog_(idx, 'Benchmark rule v' + PC.AGG_VER + ': month sums rebuilt');
    }
    if (!queue) queue = pcPlan_(idx);
    while (queue.length) {
      if (Date.now() - t0 > PC.TIME_LIMIT_MS) break;
      var job = queue[0];
      try { pcRunJob_(job, idx, queue); }
      catch (e) { pcLog_(idx, 'ERROR ' + job.type + ' ' + (job.name || job.m || '') + ': ' + (e && e.message || e)); }
      queue.shift();
      pcSaveIndex_(idx);
      props.setProperty('PC_QUEUE', JSON.stringify(queue));
    }
    if (queue.length) {
      pcContinueLater_();
    } else {
      props.deleteProperty('PC_QUEUE');
      idx.refreshedAt = new Date().toISOString(); idx.lockedTo = pcLockedTo_();
      if (idx.histRebuild) { delete idx.histRebuild; pcLog_(idx, 'History rebuilt'); }
      pcSaveIndex_(idx);
      pcWarm_(idx);
    }
  } finally { lock.releaseLock(); }
}

/** After a refresh: prepare what the page asks first (latest month + its default benchmark). */
function pcWarm_(idx) {
  try {
    var ms = Object.keys(idx.months || {}).sort(); if (!ms.length) return;
    var last = ms[ms.length - 1], y = +last.slice(0, 4), mm = +last.slice(5, 7) - 1; if (!mm) { mm = 12; y--; }
    var prev = y + '-' + ('0' + mm).slice(-2);
    pcMonth(last); pcBench(PC.HISTORY_FROM, prev);
    if (ms.length > 1) { pcMonth(ms[ms.length - 2]); }
  } catch (e) { /* warm-up only */ }
}
function pcContinueLater_() {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'pcContinue'; });
  if (!has) ScriptApp.newTrigger('pcContinue').timeBased().after(60 * 1000).create();
}
function pcContinue() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'pcContinue') ScriptApp.deleteTrigger(t); });
  pcRefresh();
}

/** Decide what changed since the last run. */
function pcPlan_(idx) {
  var jobs = [];
  // 1) archive half-years (only re-read when they changed): Cloudflare R2 when its keys are set, else Drive GR_ARCHIVE
  var needHist = idx.histRebuild || !Object.keys(idx.months || {}).length;
  if (!needHist) { jobs.push({ type: 'engine' }); pcPlanFolder_(idx, jobs); return jobs; }   // history is locked: only the GR P&L master is checked
  var seen = {}, r2 = pcR2Cfg_(), af = r2 ? null : pcArchiveFolder_();
  if (r2) {
    var ix = pcR2Get_(r2, 'archive/index.json');
    if (ix.getResponseCode() !== 200) throw new Error('R2 archive/index.json: HTTP ' + ix.getResponseCode() + ' ' + ix.getContentText().slice(0, 200));
    var periods = (JSON.parse(ix.getContentText()) || {}).periods || {};
    Object.keys(periods).forEach(function (key) {
      var id = 'r2:' + key, per = periods[key], sig = String(per.hash || '') + ':' + (per.bytes || '') + ':' + (per.at || '');
      seen[id] = 1;
      var old = (idx.archive || {})[id];
      if (!old || old.sig !== sig) jobs.push({ type: 'archive', src: 'r2', id: id, key: key, name: 'R2 GR_MASTER_' + key, sig: sig });
    });
  } else if (af) {
    var it = af.getFiles();
    while (it.hasNext()) {
      var f = it.next(), n = f.getName();
      if (f.isTrashed() || !/^GR_MASTER_.*\.json\.gz$/.test(n) || n.indexOf('building') >= 0) continue;
      seen[f.getId()] = 1;
      var sig = f.getLastUpdated().getTime() + ':' + f.getSize();
      var old = (idx.archive || {})[f.getId()];
      if (!old || old.sig !== sig) jobs.push({ type: 'archive', id: f.getId(), name: n, sig: sig });
    }
  } else pcLog_(idx, 'Archive folder not found (set ARCHIVE_FOLDER_ID). Only engine months are used for history.');
  Object.keys(idx.archive || {}).forEach(function (id) { if (!seen[id]) jobs.push({ type: 'archiveGone', id: id, name: idx.archive[id].name }); });
  // 2) engine (re-read when its build/version changed)
  jobs.push({ type: 'engine' });
  pcPlanFolder_(idx, jobs);
  return jobs;
}
function pcPlanFolder_(idx, jobs) {
  // 3) new-folder files (off: USE_FOLDER_FILES false → files read before are dropped and their months rebuilt from the master)
  var seenNew = {};
  (PC.USE_FOLDER_FILES ? pcListNewFiles_() : []).forEach(function (x) {
    seenNew[x.id] = 1;
    var old = (idx.newFiles || {})[x.id];
    if (!old || old.sig !== x.sig) jobs.push({ type: 'newFile', id: x.id, name: x.name, sig: x.sig, folderCompany: x.folderCompany, mime: x.mime });
  });
  Object.keys(idx.newFiles || {}).forEach(function (id) { if (!seenNew[id]) jobs.push({ type: 'newGone', id: id, name: idx.newFiles[id].name }); });
}

function pcRunJob_(job, idx, queue) {
  var dirty = {};
  if (job.type === 'archive') {
    var bytes;
    if (job.src === 'r2') {
      var res = pcR2Get_(pcR2Cfg_(), 'archive/GR_MASTER_' + job.key + '.json.gz');
      if (res.getResponseCode() !== 200) throw new Error('R2 ' + job.key + ': HTTP ' + res.getResponseCode());
      bytes = res.getContent();
    } else bytes = DriveApp.getFileById(job.id).getBlob().getBytes();
    var data = JSON.parse(pcGunzipText_(bytes));
    var byM = pcCompactByMonth_(data.headers, data.rows, null, null);
    var months = Object.keys(byM);
    idx.archive = idx.archive || {};
    idx.archive[job.id] = { name: job.name, sig: job.sig, months: months };
    months.forEach(function (m) {
      // engine months win over archive months; archive only fills months the engine does not have
      if ((idx.engine && idx.engine.months || []).indexOf(m) >= 0) return;
      pcWriteGz_('ENG_' + m + '.json.gz', byM[m]); dirty[m] = 1;
    });
    pcLog_(idx, 'Archive ' + job.name + ': ' + months.length + ' months read');
  } else if (job.type === 'archiveGone') {
    var gone = (idx.archive[job.id] || {}).months || [];
    delete idx.archive[job.id];
    pcLog_(idx, 'Archive file removed: ' + job.name + ' (its months stay cached until a full rebuild)');
  } else if (job.type === 'engine') {
    pcEngineJob_(idx, dirty);
  } else if (job.type === 'newFile') {
    pcNewFileJob_(job, idx, dirty);
  } else if (job.type === 'newGone') {
    var f = idx.newFiles[job.id];
    (f.months || []).forEach(function (m) { dirty[m] = 1; });
    var c = pcCacheFile_('NEW_' + job.id + '.json.gz'); if (c) c.setTrashed(true);
    delete idx.newFiles[job.id];
    pcLog_(idx, (PC.USE_FOLDER_FILES ? 'File removed from folder: ' : 'Folder file no longer used (data from GR P&L master): ') + job.name);
  } else if (job.type === 'month') {
    pcRebuildMonth_(job.m, idx);
  }
  Object.keys(dirty).forEach(function (m) {
    if (!queue.some(function (q) { return q.type === 'month' && q.m === m; })) queue.push({ type: 'month', m: m });
  });
}

/* ---------- engine token API ---------- */
function pcEngineJob_(idx, dirty) {
  var p = PropertiesService.getScriptProperties(), url = p.getProperty('ENGINE_URL'), token = p.getProperty('ENGINE_TOKEN');
  if (!url || !token) return pcEngineDriveJob_(idx, dirty);   // default: read the engine's own Drive files (no token needed)
  var head = pcApi_(url, token, {});
  idx.engine = idx.engine || {};
  if (idx.engine.buildId === head.buildId && idx.engine.version === head.version) return;   // nothing new
  var reqs = [];
  for (var i = 0; i < head.parts; i++) reqs.push(pcApiReq_(url, token, { part: i, build: head.buildId }));
  var byM = {};
  for (var s = 0; s < reqs.length; s += 4) {
    UrlFetchApp.fetchAll(reqs.slice(s, s + 4)).forEach(function (res) {
      var j = pcApiParse_(res);
      var part = pcCompactByMonth_(head.headers, j.rows, null, null);
      Object.keys(part).forEach(function (m) { (byM[m] = byM[m] || []).push.apply(byM[m], part[m]); });
    });
  }
  var months = Object.keys(byM).sort();
  var lock = pcLockedTo_(), skipped = [];
  months.forEach(function (m) { if (m <= lock && !idx.histRebuild && pcCacheFile_('ENG_' + m + '.json.gz')) { skipped.push(m); return; }   // locked month: kept as saved
    pcWriteGz_('ENG_' + m + '.json.gz', byM[m]); dirty[m] = 1; });
  if (skipped.length) pcLog_(idx, 'Locked months kept as saved (not re-read): ' + skipped.join(', '));
  idx.engine = { buildId: head.buildId, version: head.version, months: months, rows: head.rowCount, at: new Date().toISOString() };
  pcLog_(idx, 'Engine build ' + String(head.buildId).slice(0, 8) + ': ' + months.length + ' months (' + (months[0] || '-') + ' → ' + (months[months.length - 1] || '-') + ')');
}
/* ---------- engine, read directly from its Drive files (same Google account, no token) ----------
   The GR PNL Engine keeps its master in Drive > GR_DASHBOARD_DATA > GR_PNL_ENGINE_CACHE:
   engine_state.json (headers, buildId, version, masterParts = file ids) + dashboard_master_part_N.json {rows}.
   Read only: nothing in the engine folder is changed. Optional script property ENGINE_STATE_FILE_ID
   (the engine project's property of the same name) skips the search. */
function pcEngineStateFile_() {
  var id = PropertiesService.getScriptProperties().getProperty('ENGINE_STATE_FILE_ID');
  if (id) { try { var f0 = DriveApp.getFileById(id); if (!f0.isTrashed()) return f0; } catch (e) { /* search below */ } }
  var best = null;
  ['engine_state.json', 'engine_state.json.gz'].forEach(function (n) {
    var it = DriveApp.getFilesByName(n);
    while (it.hasNext()) {
      var f = it.next(); if (f.isTrashed()) continue;
      if (!best || f.getLastUpdated().getTime() > best.getLastUpdated().getTime()) best = f;
    }
  });
  return best;
}
function pcEngineDriveJob_(idx, dirty) {
  var sf = pcEngineStateFile_();
  if (!sf) { pcLog_(idx, 'GR PNL Engine files not found in this Google account\'s Drive (engine_state.json): engine months skipped'); return; }
  var st = JSON.parse(pcGunzipText_(sf.getBlob().getBytes()));
  if (!st.masterParts || !st.masterParts.length) { pcLog_(idx, 'GR PNL Engine has no data yet (run its Refresh once)'); return; }
  idx.engine = idx.engine || {};
  if (idx.engine.buildId === st.buildId && idx.engine.version === st.version) return;   // nothing new
  pcLog_(idx, 'Engine Merge Station column: ' + (pcMap_(st.headers || []).ms === undefined ? 'NOT FOUND' : 'found'));
  var byM = {};
  st.masterParts.forEach(function (fid) {
    var part = JSON.parse(pcGunzipText_(DriveApp.getFileById(fid).getBlob().getBytes()));
    var got = pcCompactByMonth_(st.headers, part.rows || [], null, null);
    Object.keys(got).forEach(function (m) { (byM[m] = byM[m] || []).push.apply(byM[m], got[m]); });
  });
  var months = Object.keys(byM).sort();
  var lock = pcLockedTo_(), skipped = [];
  months.forEach(function (m) { if (m <= lock && !idx.histRebuild && pcCacheFile_('ENG_' + m + '.json.gz')) { skipped.push(m); return; }   // locked month: kept as saved
    pcWriteGz_('ENG_' + m + '.json.gz', byM[m]); dirty[m] = 1; });
  if (skipped.length) pcLog_(idx, 'Locked months kept as saved (not re-read): ' + skipped.join(', '));
  idx.engine = { buildId: st.buildId, version: st.version, months: months, rows: st.rowCount, at: new Date().toISOString(), via: 'drive' };
  pcLog_(idx, 'Engine (Drive) build ' + String(st.buildId).slice(0, 8) + ': ' + months.length + ' months (' + (months[0] || '-') + ' → ' + (months[months.length - 1] || '-') + ')');
}
function pcApiReq_(url, token, params) {
  var q = ['token=' + encodeURIComponent(token)];
  Object.keys(params).forEach(function (k) { q.push(k + '=' + encodeURIComponent(params[k])); });
  return { url: url + (url.indexOf('?') >= 0 ? '&' : '?') + q.join('&'), muteHttpExceptions: true, followRedirects: true };
}
function pcApi_(url, token, params) { return pcApiParse_(UrlFetchApp.fetchAll([pcApiReq_(url, token, params)])[0]); }
function pcApiParse_(res) {
  if (res.getResponseCode() !== 200) throw new Error('Engine HTTP ' + res.getResponseCode());
  var j = JSON.parse(res.getContentText());
  if (j && j.enc === 'gzip-b64') j = JSON.parse(pcGunzipText_(Utilities.base64Decode(j.data)));
  if (j && j.ok === false) throw new Error('Engine: ' + j.error);
  return j;
}

/* ---------- new monthly files (Parivahan / Express) ---------- */
function pcListNewFiles_() {
  var out = [];
  var walk = function (folder, company) {
    var it = folder.getFiles();
    while (it.hasNext()) {
      var f = it.next(), n = f.getName(), mime = f.getMimeType();
      if (f.isTrashed()) continue;
      var ok = mime === MimeType.GOOGLE_SHEETS || mime === MimeType.CSV || /\.(xlsx|xls|csv)$/i.test(n);
      if (!ok || /^~\$/.test(n)) continue;
      out.push({ id: f.getId(), name: n, sig: f.getLastUpdated().getTime() + ':' + f.getSize(), folderCompany: company, mime: mime });
    }
    var subs = folder.getFolders();
    while (subs.hasNext()) { var s = subs.next(); if (!s.isTrashed()) walk(s, pcCompanyOf_(s.getName()) || company); }
  };
  walk(DriveApp.getFolderById(PC.NEW_DATA_FOLDER_ID), '');
  return out;
}
function pcCompanyOf_(s) {
  var u = String(s || '').toUpperCase();
  for (var i = 0; i < PC.COMPANIES.length; i++) if (u.indexOf(PC.COMPANIES[i]) >= 0) return PC.COMPANIES[i];
  return '';
}
function pcNewFileJob_(job, idx, dirty) {
  var table = pcReadTable_(job);
  var company = pcCompanyOf_(job.name) || job.folderCompany || '';   // blank = COMPANY column
  var byM = pcCompactByMonth_(table.headers, table.rows, table.scale, company);
  var months = Object.keys(byM).sort(), all = [], cos = {};
  months.forEach(function (m) { all.push.apply(all, byM[m]); byM[m].forEach(function (r) { cos[r[C.CO]] = 1; }); });
  var old = (idx.newFiles || {})[job.id];
  if (old) (old.months || []).forEach(function (m) { dirty[m] = 1; });
  months.forEach(function (m) { dirty[m] = 1; });
  pcWriteGz_('NEW_' + job.id + '.json.gz', all);
  idx.newFiles = idx.newFiles || {};
  idx.newFiles[job.id] = { name: job.name, sig: job.sig, company: Object.keys(cos).join(', '), months: months, rows: all.length, units: table.scale.label, note: table.note };
  pcLog_(idx, 'File ' + job.name + ': ' + all.length + ' GRs, ' + Object.keys(cos).join('/') + ', ' + months.join(', ') + ' (' + table.scale.label + ')' + (table.note ? ' ⚠ ' + table.note : ''));
}
/** Excel → temporary Google Sheet (as the engine does), Google Sheet direct, CSV parsed. */
function pcReadTable_(job) {
  var values, tempId = null;
  if (job.mime === MimeType.CSV || /\.csv$/i.test(job.name)) {
    values = Utilities.parseCsv(DriveApp.getFileById(job.id).getBlob().getDataAsString());
  } else {
    var ssId = job.id;
    if (job.mime !== MimeType.GOOGLE_SHEETS) {
      var temp = Drive.Files.create({ name: 'TEMP_PC_' + job.id, mimeType: MimeType.GOOGLE_SHEETS, parents: [pcCacheFolder_().getId()] },
                                    DriveApp.getFileById(job.id).getBlob());
      ssId = tempId = temp.id;
    }
    try {
      var ss = SpreadsheetApp.openById(ssId), best = null;
      ss.getSheets().forEach(function (sh) {
        if (best) return;
        var top = sh.getRange(1, 1, Math.min(25, sh.getLastRow() || 1), Math.max(1, sh.getLastColumn())).getValues();
        for (var r = 0; r < top.length; r++) if (top[r].some(function (c) { return pcNorm_(c) === 'grno'; })) { best = { sh: sh, r: r }; break; }
      });
      if (!best) throw new Error('no "GR NO" header in the first 25 rows of any sheet');
      values = best.sh.getRange(best.r + 1, 1, best.sh.getLastRow() - best.r, best.sh.getLastColumn()).getValues();
    } finally {
      if (tempId) { try { Drive.Files.remove(tempId); } catch (e) { try { DriveApp.getFileById(tempId).setTrashed(true); } catch (e2) {} } }
    }
  }
  var hi = values.findIndex ? values.findIndex(function (r) { return r.some(function (c) { return pcNorm_(c) === 'grno'; }); }) : 0;
  var headers = values[hi].map(String), rows = values.slice(hi + 1);
  var ix = pcMap_(headers), miss = pcRequired_(ix);
  if (miss.length) throw new Error('missing columns: ' + miss.join(', '));
  var note = [];
  if (ix.pchg === undefined) note.push('no PICKUP CHARGE column (pickup ₹1/kg not applied)');
  if (ix.dtype === undefined) note.push('no DELIVERY TYPE column (door ₹1/kg not applied)');
  return { headers: headers, rows: rows, scale: pcDetectScale_(ix, rows), note: note.join('; ') };
}

/* ---------- month merge + benchmark sums ---------- */
function pcRebuildMonth_(m, idx) {
  var eng = pcCacheFile_('ENG_' + m + '.json.gz'), rows = eng ? pcReadGz_(eng) : [];
  var src = {}; rows.forEach(function (r) { src['ENGINE ' + r[C.CO]] = (src['ENGINE ' + r[C.CO]] || 0) + 1; });
  // new files for this month: they replace the engine rows of the same month + company
  var newRows = [];
  Object.keys(idx.newFiles || {}).forEach(function (id) {
    var f = idx.newFiles[id]; if ((f.months || []).indexOf(m) < 0) return;
    var c = pcCacheFile_('NEW_' + id + '.json.gz'); if (!c) return;
    pcReadGz_(c).forEach(function (r) { if (r[C.DT].slice(0, 7) === m) newRows.push(r); });
  });
  if (newRows.length) {
    var cos = {}; newRows.forEach(function (r) { cos[r[C.CO]] = 1; });
    rows = rows.filter(function (r) { return !cos[r[C.CO]]; });
    src = {}; rows.forEach(function (r) { src['ENGINE ' + r[C.CO]] = (src['ENGINE ' + r[C.CO]] || 0) + 1; });
    newRows.forEach(function (r) { src['FILE ' + r[C.CO]] = (src['FILE ' + r[C.CO]] || 0) + 1; });
    var byGr = {}; rows.concat(newRows).forEach(function (r) { byGr[r[C.GR]] = r; });   // same GR NO: the file wins
    rows = Object.keys(byGr).map(function (k) { return byGr[k]; });
  }
  idx.months = idx.months || {};
  if (!rows.length) {
    delete idx.months[m];
    ['MONTH_', 'AGG_', 'AGGX_', 'AGGB_'].forEach(function (p) { var f = pcCacheFile_(p + m + '.json.gz'); if (f) f.setTrashed(true); });
    return;
  }
  /* Outliers are left out of the benchmark sums (the GRs stay in the month view):
     Total Expense <= 0, AWeight < 10 kg, or cost per kg outside 1/3 – 3× the route median of the month (route with 4+ GRs). */
  var med = {}, lists = {};
  rows.forEach(function (r) {
    if (!(r[C.EXP] > 0) || !(r[C.AW] >= 10)) return;
    var k = r[C.LT] + '|' + r[C.CO] + '|' + r[C.BRANCH] + '|' + r[C.DP]; (lists[k] = lists[k] || []).push(r[C.EXP] / r[C.AW]);
  });
  Object.keys(lists).forEach(function (k) { var a = lists[k]; if (a.length < 4) return; a.sort(function (x, y) { return x - y; }); med[k] = a[Math.floor(a.length / 2)]; });
  var agg = {}, aggM = {}, aggD = {}, dpMs = {}, dropped = 0;
  var add = function (a, r, door, pick) {
    a[6] += r[C.EXP]; a[7] += r[C.AW]; a[8]++;
    if (!door && !pick) { a[9] += r[C.EXP]; a[10] += r[C.AW]; a[11]++; }
    if (door) a[12] += r[C.AW];
    if (pick) a[13] += r[C.AW];
    // by GR type: [14..16] door only, [17..19] pickup only, [20..22] door + pickup (Σexp, Σaw, n)
    var si = door && pick ? 20 : door ? 14 : pick ? 17 : -1;
    if (si > 0) { a[si] += r[C.EXP]; a[si + 1] += r[C.AW]; a[si + 2]++; }
  };
  rows.forEach(function (r) {
    var ms0 = String(r[C.MS] || ''); if (ms0 && ms0 !== 'UNSPECIFIED') { var pk = r[C.LT] + '|' + r[C.CO] + '|' + r[C.DP] + '|' + ms0; dpMs[pk] = (dpMs[pk] || 0) + 1; }
  });
  rows.forEach(function (r) {
    var k = r[C.LT] + '|' + r[C.CO] + '|' + r[C.BRANCH] + '|' + r[C.DP], a = agg[k];
    var bad = !(r[C.EXP] > 0) || !(r[C.AW] >= 10);
    if (!bad && med[k]) { var x = r[C.EXP] / r[C.AW]; bad = x < med[k] / 3 || x > med[k] * 3; }
    if (bad) { dropped++; return; }
    if (!a) a = agg[k] = [r[C.LT], r[C.CO], r[C.BRANCH], r[C.DP], r[C.ZONE], r[C.CIRCLE], 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var door = r[C.DTYPE] === 'DOOR', pick = Math.abs(r[C.PCHG] || 0) > 1e-9;
    a[6] += r[C.EXP]; a[7] += r[C.AW]; a[8]++;
    if (!door && !pick) { a[9] += r[C.EXP]; a[10] += r[C.AW]; a[11]++; }   // plain GRs: the benchmark base
    if (door) a[12] += r[C.AW];
    if (pick) a[13] += r[C.AW];
    // by GR type: [14..16] door only, [17..19] pickup only, [20..22] door + pickup (Σexp, Σaw, n)
    var si = door && pick ? 20 : door ? 14 : pick ? 17 : -1;
    if (si > 0) { a[si] += r[C.EXP]; a[si + 1] += r[C.AW]; a[si + 2]++; }
    // fallback levels for routes with no Branch + Delivery Point history: Branch + Merge Station, Branch + Destination
    var ms = String(r[C.MS] || '');
    if (ms && ms !== 'UNSPECIFIED') { var km = r[C.LT] + '|' + r[C.CO] + '|' + r[C.BRANCH] + '|' + ms;
      add(aggM[km] = aggM[km] || [r[C.LT], r[C.CO], r[C.BRANCH], ms, r[C.ZONE], r[C.CIRCLE], 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], r, door, pick); }
    var kd = r[C.LT] + '|' + r[C.CO] + '|' + r[C.BRANCH] + '|' + r[C.DEST];
    add(aggD[kd] = aggD[kd] || [r[C.LT], r[C.CO], r[C.BRANCH], r[C.DEST], r[C.ZONE], r[C.CIRCLE], 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], r, door, pick);
  });
  var vals = function (o) { return Object.keys(o).map(function (k) { return o[k]; }); };
  pcWriteGz_('AGGB_' + m + '.json.gz', pcBandSums_(rows, med));
  pcWriteGz_('AGGX_' + m + '.json.gz', { ms: vals(aggM), dest: vals(aggD), dpMs: Object.keys(dpMs).map(function (k) { return k.split('|').concat([dpMs[k]]); }) });
  pcWriteGz_('MONTH_' + m + '.json.gz', rows);
  idx.dataVer = Date.now();   // page answers in the script cache are renewed
  pcWriteGz_('AGG_' + m + '.json.gz', Object.keys(agg).map(function (k) { return agg[k]; }));
  idx.months[m] = { rows: rows.length, src: src, outliers: dropped, ver: String(Date.now()) };   // ver: the page keeps a month's data until its ver changes
}

/* ---------- column mapping (same header synonyms as the GR P&L dashboard) ---------- */
var PC_SYN = {
  gr: ['grno'], dt: ['grdt', 'grdate', 'date'], lt: ['loadtype'], co: ['company'],
  zone: ['bookingzone', 'originzone'], circle: ['bookingcircle', 'origincircle'], branch: ['bookingbranch', 'originbranch', 'origin', 'branch'],
  dest: ['destination', 'destname'], dp: ['deliverypoint'], cngr: ['consignor', 'cngr'], dtype: ['deliverytype'],
  aw: ['aweight', 'actualweight'], cw: ['cweight', 'chargedweight'], rev: ['totalfreight', 'totalrevenue', 'tamount'],
  exp: ['totalexpense', 'totalexpenses'], pick: ['pickupexpense'], pchg: ['pickupcharge', 'pickupcharges'],
  ms: ['mergestation', 'mergestn', 'mergingstation', 'mergestationname']
};
function pcNorm_(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9%]/g, ''); }
function pcMap_(headers) {
  var h = headers.map(pcNorm_), ix = {};
  Object.keys(PC_SYN).forEach(function (k) { for (var i = 0; i < PC_SYN[k].length; i++) { var p = h.indexOf(PC_SYN[k][i]); if (p >= 0) { ix[k] = p; break; } } });
  return ix;
}
function pcRequired_(ix) { return ['gr', 'dt', 'branch', 'dp', 'aw', 'rev', 'exp'].filter(function (k) { return ix[k] === undefined; }); }
function pcNum_(v) { if (typeof v === 'number') return isFinite(v) ? v : 0; var n = parseFloat(String(v || '').replace(/,/g, '')); return isFinite(n) ? n : 0; }
function pcTxt_(v) { var s = String(v == null ? '' : v).trim(); return s || 'UNSPECIFIED'; }
function pcIso_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, 'Asia/Kolkata', 'yyyy-MM-dd');
  if (typeof v === 'number' && v > 20000 && v < 80000) return Utilities.formatDate(new Date(Math.round((v - 25569) * 864e5)), 'UTC', 'yyyy-MM-dd');
  var s = String(v == null ? '' : v).trim(), m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/);
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  m = s.match(/^(\d{1,2})[-\/ ]([A-Za-z]{3})[-\/ ](\d{2,4})/);
  if (m) { var mm = 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC'.indexOf(m[2].toUpperCase()) / 3 + 1; if (mm > 0) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + ('0' + mm).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
  return '';
}
/** Engine feed is kg / ₹. DASHBOARD_MASTER exports are Tons / ₹ Lacs: revenue per kg < 1 means Tons & Lacs. */
function pcDetectScale_(ix, rows) {
  var r = 0, w = 0, wi = ix.cw !== undefined ? ix.cw : ix.aw;
  for (var i = 0; i < Math.min(rows.length, 5000); i++) { r += pcNum_(rows[i][ix.rev]); w += pcNum_(rows[i][wi]); }
  return (w && r / w < 1) ? { w: 1000, m: 1e5, label: 'Tons & ₹ Lacs' } : { w: 1, m: 1, label: 'kg & ₹' };
}
function pcCompactByMonth_(headers, rows, scale, company) {
  var ix = pcMap_(headers), miss = pcRequired_(ix);
  if (miss.length) throw new Error('missing columns: ' + miss.join(', '));
  scale = scale || { w: 1, m: 1 };
  var out = {}, g = function (r, k) { return ix[k] === undefined ? '' : r[ix[k]]; };
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i], dt = pcIso_(g(r, 'dt')), gr = String(g(r, 'gr') == null ? '' : g(r, 'gr')).trim().replace(/\.0+$/, '');
    if (!dt || !gr) continue;
    var m = dt.slice(0, 7); if (m < PC.HISTORY_FROM) continue;
    var lt = String(g(r, 'lt') || '').trim().toUpperCase(); lt = lt === 'FTL' ? 'FTL' : 'LTL';   // SML and blank → LTL
    var co = company || pcCompanyOf_(g(r, 'co')) || pcTxt_(g(r, 'co')).toUpperCase();
    (out[m] = out[m] || []).push([gr, dt, lt, co, pcTxt_(g(r, 'zone')).replace(/\s+RO$/i, ''), pcTxt_(g(r, 'circle')), pcTxt_(g(r, 'branch')),
      pcTxt_(g(r, 'dest')), pcTxt_(g(r, 'dp')), pcTxt_(g(r, 'cngr')), String(g(r, 'dtype') || '').trim().toUpperCase(),
      pcNum_(g(r, 'aw')) * scale.w, pcNum_(g(r, 'rev')) * scale.m, pcNum_(g(r, 'exp')) * scale.m, pcNum_(g(r, 'pick')) * scale.m, pcNum_(g(r, 'pchg')) * scale.m, ix.ms === undefined ? '' : pcTxt_(g(r, 'ms'))]);
  }
  return out;
}

/* ---------- Cloudflare R2 (read only): same bucket + keys as the GR PNL Engine (R2.gs) ----------
   Script properties R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY (copy them from the engine project).
   Reads archive/index.json and archive/GR_MASTER_<half-year>.json.gz with a signed S3 GET (AWS Signature V4, region "auto"). */
function pcR2Cfg_() {
  var p = PropertiesService.getScriptProperties();
  var c = { account: p.getProperty('R2_ACCOUNT_ID'), bucket: p.getProperty('R2_BUCKET'), id: p.getProperty('R2_ACCESS_KEY_ID'), secret: p.getProperty('R2_SECRET_ACCESS_KEY') };
  if (!c.account || !c.bucket || !c.id || !c.secret) return null;
  c.account = String(c.account).replace(/^https?:\/\//, '').replace(/\.r2\.cloudflarestorage\.com.*$/, '');
  return c;
}
function pcR2Get_(c, key) {
  var enc = function (x) { return encodeURIComponent(x).replace(/[!'()*]/g, function (ch) { return '%' + ch.charCodeAt(0).toString(16).toUpperCase(); }); };
  var bytes = function (x) { return Utilities.newBlob(String(x)).getBytes(); };
  var hmac = function (k, t) { return Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_256, bytes(t), k); };
  var hex = function (b) { return b.map(function (x) { return ('0' + (x & 0xff).toString(16)).slice(-2); }).join(''); };
  var host = c.account + '.r2.cloudflarestorage.com';
  var path = '/' + encodeURIComponent(c.bucket) + '/' + String(key).split('/').map(enc).join('/');
  var amz = Utilities.formatDate(new Date(), 'UTC', "yyyyMMdd'T'HHmmss'Z'"), day = amz.slice(0, 8), ph = 'UNSIGNED-PAYLOAD';
  var signed = 'host;x-amz-content-sha256;x-amz-date';
  var canon = ['GET', path, '', 'host:' + host + '\nx-amz-content-sha256:' + ph + '\nx-amz-date:' + amz + '\n', signed, ph].join('\n');
  var scope = day + '/auto/s3/aws4_request';
  var toSign = ['AWS4-HMAC-SHA256', amz, scope, hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, canon, Utilities.Charset.UTF_8))].join('\n');
  var k = hmac(bytes('AWS4' + c.secret), day); k = hmac(k, 'auto'); k = hmac(k, 's3'); k = hmac(k, 'aws4_request');
  return UrlFetchApp.fetch('https://' + host + path, { method: 'get', muteHttpExceptions: true, followRedirects: false,
    headers: { 'x-amz-date': amz, 'x-amz-content-sha256': ph,
               Authorization: 'AWS4-HMAC-SHA256 Credential=' + c.id + '/' + scope + ', SignedHeaders=' + signed + ', Signature=' + hex(hmac(k, toSign)) } });
}

/* ---------- Drive cache helpers ---------- */
function pcCacheFolder_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('PC_CACHE_FOLDER_ID');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var it = DriveApp.getFoldersByName(PC.CACHE_FOLDER_NAME), folder = it.hasNext() ? it.next() : DriveApp.createFolder(PC.CACHE_FOLDER_NAME);
  p.setProperty('PC_CACHE_FOLDER_ID', folder.getId());
  return folder;
}
function pcArchiveFolder_() {
  var id = PropertiesService.getScriptProperties().getProperty('ARCHIVE_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { return null; } }
  var it = DriveApp.getFoldersByName(PC.ARCHIVE_FOLDER_NAME);
  while (it.hasNext()) { var f = it.next(); if (!f.isTrashed()) return f; }
  return null;
}
function pcCacheFile_(name) {
  var it = pcCacheFolder_().getFilesByName(name);
  while (it.hasNext()) { var f = it.next(); if (!f.isTrashed()) return f; }
  return null;
}
function pcWriteGz_(name, obj) {
  var gz = Utilities.gzip(Utilities.newBlob(JSON.stringify(obj), 'application/json'), name);
  var f = pcCacheFile_(name);
  if (f) Drive.Files.update({}, f.getId(), gz); else pcCacheFolder_().createFile(gz);
}
function pcGunzipText_(bytes) { return Utilities.ungzip(Utilities.newBlob(bytes, 'application/x-gzip')).getDataAsString('UTF-8'); }
function pcReadGz_(file) { return JSON.parse(pcGunzipText_(file.getBlob().getBytes())); }
function pcIndex_() {
  // INDEX.json can be read while a background refresh is rewriting it (empty / half file): retry, then use INDEX_BAK.json
  var idx = null;
  for (var t = 0; t < 4 && idx === null; t++) {
    var f = pcCacheFile_('INDEX.json');
    if (!f) { idx = {}; break; }
    try { idx = JSON.parse(f.getBlob().getDataAsString('UTF-8')); } catch (e) { idx = null; Utilities.sleep(1500); }
  }
  if (idx === null) {
    var b = pcCacheFile_('INDEX_BAK.json');
    try { idx = b ? JSON.parse(b.getBlob().getDataAsString('UTF-8')) : {}; } catch (e) { idx = {}; }
  }
  idx.months = idx.months || {}; idx.archive = idx.archive || {}; idx.newFiles = idx.newFiles || {}; idx.log = idx.log || [];
  return idx;
}
function pcSaveIndex_(idx) {
  var body = JSON.stringify(idx);
  try { if (idx.dataVer) PropertiesService.getScriptProperties().setProperty('PC_DATAVER', String(idx.dataVer)); } catch (e) {}
  ['INDEX_BAK.json', 'INDEX.json'].forEach(function (n) {   // backup first, so one good copy always exists
    var f = pcCacheFile_(n);
    if (f) f.setContent(body); else pcCacheFolder_().createFile(n, body, 'application/json');
  });
}
function pcLog_(idx, msg) {
  idx.log = (idx.log || []).concat([Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MM-yyyy HH:mm') + '  ' + msg]).slice(-60);
}
