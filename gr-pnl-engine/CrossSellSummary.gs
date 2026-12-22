/**
 * CROSSSELLSUMMARY.GS
 * -------------------
 * "Cross Sell Summary" Google Sheet: the customers each SCOT follows, base month against comparison month
 * and week on week, from the same master data the dashboard reads (engine JSON).
 *
 * Tabs this file owns (the other tabs of the sheet are never touched):
 *   Summary        filters in row 3, then: combined summary, combined week on week, month comparison by
 *                  customer, week on week by customer. Written by the script; only row 3 is for the reader.
 *   Customer List  SCOT | Customer | Match as. The only place to type: a new line appears in every table.
 *                  The 4th column is filled by the script (how many names the dashboard has for it).
 *   xs_data        hidden: one row per GR of the listed customers, so a filter change needs no master read.
 *
 * Filters: SCOT, Week table (same week of base month / previous week), Base month, Comparison month,
 *   From day, Till day. The days apply to both months. Till day "Auto" = the last data day when one of the
 *   two months is still running, else the full month.
 *
 * Numbers
 *   Revenue = TOTAL FREIGHT in Rs Lacs. Head Office GRs are left out (WT_hoRow_), SML = LTL.
 *   Customer names follow the dashboard's Name Groups: APPROVED spellings count as their group, and consignor
 *   spellings with the same PAN are clubbed unless a decision says otherwise. Nothing is merged here.
 *   Avg business / month = from April of the base month's financial year to the base month (completed months).
 *   Cross sell = the dashboard's rule: the customer had business in the 6 months before, and the GR uses a
 *   destination zone, circle or branch, a load type (FTL / LTL) or a destination country not used in those
 *   months. For consignees a new booking branch counts too (XS_.BOOKING_BRANCH): their destination hardly moves.
 *   Upsell = growth that is not cross sell: comparison - base - cross sell of the comparison month, never below 0.
 *   A GR can be in two lists (consignor of one SCOT, consignee of the other). Totals count it once; the row
 *   "Less: same GRs in both lists" shows the difference.
 *   Weeks: W1 = 1-7, W2 = 8-14, W3 = 15-21, W4 = 22-28, W5 = 29 to month end (same as the dashboard).
 *
 * Refresh: every 2 hours when the dashboard data, Name Groups or the list changed; about a minute after a
 * change in Customer List; and from the menu GR Reports > Refresh Cross Sell Summary.
 * The account that owns the engine needs Editor access to the sheet.
 */

var XS_ = {
  id: '15gL0PUGnIh5glQv3b8t8DhvX2PpbtLNXr66EK5a_E_A',
  title: 'Cross Sell Summary',
  TAB: 'Summary', LIST: 'Customer List', DATA: 'xs_data',
  GAP: 6,                  // months looked back for cross sell (dashboard default)
  MONTHS: 12,              // months offered in the filters
  BOOKING_BRANCH: true,    // consignees: a new booking branch is cross sell too
  ALL: 'All', AUTO: 'Auto',
  SAME: 'Same week of base month', PREV: 'Previous week',
  TOP: 5                   // first row below the filters
};
var XS_LIST_HEAD_ = ['SCOT', 'Customer', 'Match as', 'Names in dashboard (auto)'];


/* ================================ menu + triggers ================================ */

/** Menu: refresh now (also turns on the automatic refresh). */
function crossSellSummaryUpdate() {
  var msg = XS_run_(true);
  WT_toast_(msg);
  return msg;
}

/** Every 2 hours: works only when something changed. */
function crossSellSummaryScheduled() { return XS_run_(false); }

/** One-off, about a minute after a change in Customer List. */
function crossSellSummaryListChanged() {
  removeTriggers_('crossSellSummaryListChanged');
  return XS_run_(false);
}

/** Edit trigger on the sheet: a filter changed (tables only) or the customer list changed (full refresh). */
function crossSellSummaryEdit(e) {
  var rg = e && e.range;
  if (!rg) return;
  var sh = rg.getSheet(), ss = sh.getParent();
  if (ss.getId() !== XS_.id) return;
  if (sh.getName() === XS_.LIST) {
    if (rg.getLastRow() < 2 || rg.getColumn() > 3) return;
    var a = Math.max(2, rg.getRow()), n = rg.getLastRow() - a + 1;
    var v = sh.getRange(a, 1, n, 2).getDisplayValues();
    sh.getRange(a, 4, n, 1).setValues(v.map(function (x) {
      return [x[0].trim() && x[1].trim() ? 'Updating, about 2 minutes' : x[1].trim() ? 'Write the SCOT name' : ''];
    }));
    // the master is read from a time trigger, where the engine's own spreadsheet is the active one
    removeTriggers_('crossSellSummaryListChanged');
    ScriptApp.newTrigger('crossSellSummaryListChanged').timeBased().after(20 * 1000).create();
    return;
  }
  if (sh.getName() !== XS_.TAB || rg.getRow() > 3 || rg.getLastRow() < 3 || rg.getColumn() > 6) return;
  var lock = LockService.getUserLock();   // quick changes one after the other: the last one wins
  lock.waitLock(60000);
  try {
    var got = XS_readData_(ss);
    if (got) XS_paint_(sh, got.meta, got.rows);
  } finally {
    lock.releaseLock();
  }
}

/** Installs the two triggers once. */
function XS_ensureTriggers_() {
  var have = {};
  ScriptApp.getProjectTriggers().forEach(function (t) { have[t.getHandlerFunction()] = 1; });
  if (!have.crossSellSummaryScheduled) ScriptApp.newTrigger('crossSellSummaryScheduled').timeBased().everyHours(2).create();
  if (!have.crossSellSummaryEdit) ScriptApp.newTrigger('crossSellSummaryEdit').forSpreadsheet(XS_.id).onEdit().create();
}

function XS_run_(force) {
  var props = PropertiesService.getScriptProperties(), busy = Number(props.getProperty('XS_RUNNING') || 0);
  if (busy && Date.now() - busy < 6 * 60 * 1000) {
    if (!force) XS_again_();
    return XS_.title + ': a refresh is already running.';
  }
  props.setProperty('XS_RUNNING', String(Date.now()));
  try {
    XS_ensureTriggers_();
    var state = loadState_();
    if (!hasMaster_(state)) return 'No master data yet.';
    var ss = SpreadsheetApp.openById(XS_.id);
    var listSh = XS_listTab_(ss), list = XS_readList_(listSh);
    var dec = XS_decisions_();
    var key = XS_hash_(JSON.stringify([state.buildId, state.version, Object.keys(state.frozenHalves || {}), dec, list]));
    if (!force && props.getProperty('XS_KEY') === key && ss.getSheetByName(XS_.DATA)) return XS_.title + ': nothing changed.';

    var extra = WT_extraHistory_(state), parts = (state.masterParts || []).slice();
    var model = XS_build_(function (each) {
      parts.forEach(function (id) { each(state.headers, readJsonFile_(id).rows); });
      if (extra) extra(each);
    }, list, dec);
    if (!model.meta) return 'No dated rows in the master data.';

    var lock = LockService.getUserLock();
    lock.waitLock(60000);
    try {
      XS_writeData_(ss, model);
      var sh = ss.getSheetByName(XS_.TAB) || ss.insertSheet(XS_.TAB, 0);
      XS_paint_(sh, model.meta, model.rows);
    } finally {
      lock.releaseLock();
    }
    var now = XS_readList_(listSh);
    XS_writeStatus_(listSh, now, model.status);
    props.setProperty('XS_KEY', key);
    if (JSON.stringify(now) !== JSON.stringify(list)) XS_again_();   // the list was edited meanwhile
    return XS_.title + ': updated (data up to ' + WT_dmy_(model.meta.lastDay) + ', ' + model.meta.list.length + ' customers).';
  } catch (err) {
    return XS_.title + ': FAILED (' + err.message + ')';
  } finally {
    props.deleteProperty('XS_RUNNING');
  }
}

function XS_again_() {
  removeTriggers_('crossSellSummaryListChanged');
  ScriptApp.newTrigger('crossSellSummaryListChanged').timeBased().after(60 * 1000).create();
}

function XS_hash_(s) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8));
}


/* ================================ customer list + name groups ================================ */

/** The Customer List tab. First time: filled from the sheet's own SCOT tabs (A1 "SCOT", B1 "Consignor" / "Consignee"). */
function XS_listTab_(ss) {
  var sh = ss.getSheetByName(XS_.LIST);
  if (sh) return sh;
  var rows = [];
  ss.getSheets().forEach(function (s) {
    if (s.getLastRow() < 2 || s.getLastColumn() < 2) return;
    var v = s.getRange(1, 1, s.getLastRow(), 2).getDisplayValues(), t = WT_txt_(v[0][1]);
    if (WT_txt_(v[0][0]).toUpperCase() !== 'SCOT' || !/^consign(or|ee)$/i.test(t)) return;
    v.slice(1).forEach(function (r) {
      if (WT_txt_(r[0]) && WT_txt_(r[1])) rows.push([WT_txt_(r[0]), WT_txt_(r[1]), XS_type_(t), '']);
    });
  });
  sh = ss.insertSheet(XS_.LIST, 0);
  var C = WT_.COLORS;
  sh.getRange(1, 1, 1, 4).setValues([XS_LIST_HEAD_]).setBackground(C.head).setFontColor(C.headText).setFontWeight('bold');
  if (rows.length) sh.getRange(2, 1, rows.length, 4).setValues(rows);
  sh.getRange(2, 3, sh.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Consignor', 'Consignee'], true).setAllowInvalid(false).build());
  sh.getRange(2, 4, sh.getMaxRows() - 1, 1).setFontColor(C.sub);
  sh.setColumnWidth(1, 120); sh.setColumnWidth(2, 360); sh.setColumnWidth(3, 120); sh.setColumnWidth(4, 420);
  sh.setFrozenRows(1);
  return sh;
}

function XS_type_(v) { return /^consignee$/i.test(WT_txt_(v)) ? 'Consignee' : /^consignor$/i.test(WT_txt_(v)) ? 'Consignor' : ''; }

/** [[SCOT, customer, type]] of the filled lines. A blank "Match as" takes the type of the SCOT's other lines. */
function XS_readList_(sh) {
  if (sh.getLastRow() < 2) return [];
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getDisplayValues(), of = {};
  v.forEach(function (r) { var s = WT_txt_(r[0]).toUpperCase(), t = XS_type_(r[2]); if (s && t && !of[s]) of[s] = t; });
  return v.map(function (r) { return [WT_txt_(r[0]), WT_txt_(r[1]), XS_type_(r[2]) || of[WT_txt_(r[0]).toUpperCase()] || 'Consignor']; })
    .filter(function (r) { return r[0] && r[1]; });
}

function XS_lineKey_(r) { return r.join('\u0001').toUpperCase(); }

function XS_writeStatus_(sh, list, status) {
  if (sh.getLastRow() < 2) return;
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues(), i = 0;
  sh.getRange(2, 4, v.length, 1).setValues(v.map(function (r) {
    var s = WT_txt_(r[0]), n = WT_txt_(r[1]);
    if (!s || !n) return [n ? 'Write the SCOT name' : ''];
    return [status[XS_lineKey_(list[i++])] || 'Updating, about 2 minutes'];
  }));
}

/** Decisions of the dashboard's NAME_GROUPS tab, read only: [[type, spelling, group, status]]. */
function XS_decisions_() {
  var sh = GRA_engineSs_().getSheetByName(NG_SHEET_);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 5).getDisplayValues().filter(function (r) {
    return r[1] && WT_txt_(r[4]) !== 'Top 150 review';   // the old automatic seed is not a decision (dashboard rule)
  }).map(function (r) { return [ngType_(r[0]), WT_txt_(r[1]).toUpperCase(), WT_txt_(r[2]).toUpperCase(), WT_txt_(r[3]).toUpperCase()]; });
}

/**
 * The dashboard's name rule (nameGroupsJs: computePan + groupOf). Names are upper case with single spaces.
 * pan[consignor] = { PAN: GR count }, fr[consignor] = freight. Returns canon(type, name).
 */
function XS_canon_(dec, pan, fr) {
  var D = {}, hold = {};
  dec.forEach(function (d) {
    var k = d[0] + '|' + d[1];
    if (d[3] === 'REVOKED') { if (d[2] && d[2] !== d[1]) hold[k] = 1; return; }
    D[k] = { ok: d[3] === 'APPROVED', group: d[2] || d[1] };
  });
  var members = {}, auto = {};
  Object.keys(pan).forEach(function (n) {
    var best = '', bv = 0;
    Object.keys(pan[n]).forEach(function (p) { if (pan[n][p] > bv) { bv = pan[n][p]; best = p; } });
    (members[best] || (members[best] = [])).push(n);
  });
  Object.keys(members).forEach(function (p) {
    var list = members[p], free = list.filter(function (n) { return !D['Consignor|' + n] && !hold['Consignor|' + n]; });
    var appr = list.filter(function (n) { var d = D['Consignor|' + n]; return d && d.ok; });
    if (!free.length || free.length + appr.length < 2) return;
    var by = {};
    (appr.length ? appr : free).forEach(function (n) {
      var g = appr.length ? D['Consignor|' + n].group : n;
      by[g] = (by[g] || 0) + (fr[n] || 0);
    });
    var name = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; })[0];
    free.forEach(function (n) { auto[n] = name; });
  });
  return function (type, n) {
    var d = D[type + '|' + n];
    if (d) return d.ok ? d.group : n;
    return type === 'Consignor' && auto[n] ? auto[n] : n;
  };
}


/* ================================ numbers ================================ */

/**
 * Pure (no Apps Script calls apart from the WT_ helpers), so it can be tested outside Apps Script.
 * eachFile(fn) calls fn(headers, rows) for the master parts first, then for the archived half-years.
 * Returns { meta, rows, status }; rows = [list index, date, Rs, GR NO, reason codes, destination, booking branch].
 */
function XS_build_(eachFile, list, dec) {
  var groupsOf = {};
  var up = function (s) { return WT_txt_(s).toUpperCase(); };
  dec.forEach(function (d) { if (d[3] === 'APPROVED') groupsOf[d[0] + '|' + d[1]] = d[2] || d[1]; });
  // consignees have no PAN, so the wanted spellings are known before reading; consignor GRs are kept per name
  var consignees = {}, cores = {};
  list.forEach(function (l) {
    if (l[2] !== 'Consignee') return;
    consignees[groupsOf['Consignee|' + up(l[1])] || up(l[1])] = 1;
    cores[XS_core_(up(l[1]))] = 1;
  });

  var cg = {}, ce = {}, seenCe = {}, pan = {}, fr = {}, have = {}, last = '', first = null, seenGr = {};
  eachFile(function (h, rows) {
    var ix = {
      gr: WT_colIn_(h, ['GR NO', 'GRNO']), d: WT_colIn_(h, ['GR DT', 'GR DATE']),
      p: WT_colIn_(h, ['CONSIGNOR', 'CNGR']), c: WT_colIn_(h, ['CONSIGNEE', 'CNGE']),
      pan: WT_colIn_(h, ['CONSIGNOR UNIQUE ID', 'CONSIGNOR PAN', 'PAN']), tf: WT_colIn_(h, ['TOTAL FREIGHT']),
      dz: WT_colIn_(h, ['DESTINATION ZONE', 'DEST ZONE']), dci: WT_colIn_(h, ['DESTINATION CIRCLE', 'DEST CIRCLE']),
      db: WT_colIn_(h, ['DESTINATION', 'DESTNAME']), lt: WT_colIn_(h, ['LOAD TYPE']),
      dc: WT_colIn_(h, ['DESTCOUNTRY', 'DEST COUNTRY', 'DESTINATION COUNTRY']), bb: WT_colIn_(h, ['BOOKING BRANCH', 'ORIGIN'])
    };
    if (ix.d < 0 || ix.p < 0 || ix.c < 0 || ix.tf < 0) return;
    var ho = WT_hoCols_(h);
    rows.forEach(function (r) {
      var d = r[ix.d];
      if (typeof d !== 'string' || d.length < 10 || WT_hoRow_(r, ho)) return;
      var gr = ix.gr >= 0 ? WT_txt_(r[ix.gr]).replace(/\.0$/, '') : '';
      if (gr) { if (seenGr[gr]) return; seenGr[gr] = 1; }   // a half-year both in the master and in the archive
      d = d.slice(0, 10);
      var m = WT_mi_(d), v = WT_n_(r[ix.tf]), p = up(r[ix.p]), c = up(r[ix.c]);
      if (d > last) last = d;
      if (first == null || m < first) first = m;
      have[m] = 1;
      var x = null, rec = function () {
        return x || (x = [d, v, gr, WT_up_(r, ix.dz), WT_up_(r, ix.dci), WT_up_(r, ix.db), ix.lt >= 0 ? WT_lt_(r[ix.lt]) : '',
          WT_up_(r, ix.dc), WT_up_(r, ix.bb)]);
      };
      if (p) {
        (cg[p] || (cg[p] = [])).push(rec());
        fr[p] = (fr[p] || 0) + v;
        var id = WT_up_(r, ix.pan);
        if (id) { var o = pan[p] || (pan[p] = {}); o[id] = (o[id] || 0) + 1; }
      }
      if (c) {
        if (seenCe[c] === undefined) seenCe[c] = !!(consignees[groupsOf['Consignee|' + c] || c] || cores[XS_core_(c)]);
        if (seenCe[c]) (ce[c] || (ce[c] = [])).push(rec());
      }
    });
  });
  if (!last) return { meta: null };

  var canon = XS_canon_(dec, pan, fr), curI = WT_mi_(last);
  var spell = { Consignor: {}, Consignee: {} };
  Object.keys(cg).forEach(function (n) { var g = canon('Consignor', n); (spell.Consignor[g] || (spell.Consignor[g] = [])).push(n); });
  Object.keys(seenCe).forEach(function (n) { var g = canon('Consignee', n); (spell.Consignee[g] || (spell.Consignee[g] = [])).push(n); });

  // groups by name without PVT / LTD / dots: finds a name typed without them, and same-looking names not merged yet
  var byCore = { Consignor: {}, Consignee: {} };
  ['Consignor', 'Consignee'].forEach(function (t) {
    Object.keys(spell[t]).forEach(function (g) { var k = XS_core_(g); if (k) (byCore[t][k] || (byCore[t][k] = [])).push(g); });
  });

  var out = [], status = {}, meta = { list: [], lastDay: last, curI: curI, cutDay: +last.slice(8, 10) }, done = {};
  list.forEach(function (l) {
    var key = XS_lineKey_(l), t = l[2], g = canon(t, up(l[1])), like = byCore[t][XS_core_(up(l[1]))] || [];
    if (!spell[t][g] && like.length === 1) g = like[0];   // typed without PVT. LTD. and only one such customer
    var names = spell[t][g] || [];
    like = like.filter(function (x) { return x !== g; });
    var dk = l[0].toUpperCase() + '\u0001' + t + '\u0001' + g;
    if (done[dk]) { if (!status[key]) status[key] = 'Already in the list (same customer as "' + done[dk] + '")'; return; }
    done[dk] = l[1];
    var other = t === 'Consignor' ? 'Consignee' : 'Consignor', note = '';
    if (names.length) status[key] = names.length > 1 ? names.length + ' names merged: ' + names.join(' | ') : names[0] === up(l[1]) ? '1 name' : '1 name: ' + names[0];
    else {
      note = 'No GR as ' + t.toLowerCase();
      status[key] = note + ' in the dashboard' + ((spell[other][canon(other, up(l[1]))] || []).length ? '; the name is there as ' + other.toLowerCase() : '; check the spelling');
    }
    if (like.length) status[key] += '. Same-looking, not merged: ' + like.slice(0, 5).join(' | ');
    var i = meta.list.length;
    meta.list.push([l[0], l[1], t, note]);
    var src = [];
    names.forEach(function (n) { src = src.concat((t === 'Consignor' ? cg : ce)[n] || []); });
    XS_tag_(src, t, first).forEach(function (w, j) {
      var r = src[j];
      if (WT_mi_(r[0]) > curI - 2 * XS_.MONTHS) out.push([i, r[0], r[1], r[2], w, r[5], r[8]]);
    });
  });
  meta.months = [];
  for (var m = curI; m > curI - XS_.MONTHS; m--) if (have[m]) meta.months.push(m);
  meta.have = Object.keys(have).map(Number).filter(function (x) { return x > curI - 2 * XS_.MONTHS; });
  return { meta: meta, rows: out, status: status };
}

/** Name without company words, dots and spaces: "RELIANCE SPINNING MILLS (P) LTD." = "RELIANCESPINNINGMILLS". */
function XS_core_(n) {
  return n.replace(/[^A-Z0-9 ]+/g, ' ').replace(/\b(M S|P|PVT|PRIVATE|LTD|LIMITED|LLP)\b/g, ' ').replace(/\s+/g, '');
}

/**
 * Cross-sell reason codes of each GR of one customer ('' = none), the dashboard's tagOf():
 * dz / dci / db new destination zone / circle / branch, ltF LTL to FTL, ltL FTL to LTL, dc new country, bb new booking branch.
 */
function XS_tag_(rows, type, first) {
  var dims = [['dz', 3], ['dci', 4], ['db', 5], ['lt', 6], ['dc', 7]], G = XS_.GAP;
  if (type === 'Consignee' && XS_.BOOKING_BRANCH) dims.push(['bb', 8]);
  var ms = {}, H = {}, cache = {};
  dims.forEach(function (d) { H[d[0]] = {}; });
  var val = function (r, d) { var v = r[d[1]]; return v && v !== 'UNSPECIFIED' ? v : ''; };
  rows.forEach(function (r) {
    var m = WT_mi_(r[0]); ms[m] = 1;
    dims.forEach(function (d) { var v = val(r, d); if (v) (H[d[0]][v] || (H[d[0]][v] = {}))[m] = 1; });
  });
  var before = function (set, m) { for (var i = m - G; i < m; i++) if (set[i]) return true; return false; };
  return rows.map(function (r) {
    var m = WT_mi_(r[0]);
    if (m - G < first || !before(ms, m)) return '';   // not enough history, or NBD (not an existing customer)
    return dims.filter(function (d) {
      var v = val(r, d);
      if (!v || before(H[d[0]][v], m)) return false;
      var ck = d[0] + m;   // judge only what the customer has data for in those months
      if (cache[ck] === undefined) cache[ck] = Object.keys(H[d[0]]).some(function (k) { return before(H[d[0]][k], m); });
      return cache[ck];
    }).map(function (d) { return d[0] !== 'lt' ? d[0] : r[6] === 'FTL' ? 'ltF' : 'ltL'; }).join('|');
  });
}

/** "New branch: Bhaktapur, Bara; LTL to FTL: Biratnagar", biggest first. o = { label: { place: Rs } } */
function XS_reason_(o) {
  var tc = function (s) { return s.toLowerCase().replace(/(^|[^a-z'])([a-z])/g, function (x, a, b) { return a + b.toUpperCase(); }); };
  var sum = function (k) { return Object.keys(o[k]).reduce(function (s, p) { return s + o[k][p]; }, 0); };
  return Object.keys(o).sort(function (a, b) { return sum(b) - sum(a); }).map(function (k) {
    var ps = Object.keys(o[k]).sort(function (a, b) { return o[k][b] - o[k][a]; });
    return k + ': ' + ps.slice(0, 4).map(tc).join(', ') + (ps.length > 4 ? ' +' + (ps.length - 4) + ' more' : '');
  }).join('; ');
}
function XS_labels_(codes, dest, bb) {
  var c = codes.split('|'), has = function (x) { return c.indexOf(x) >= 0; }, out = [];
  var lv = [['dz', 'zone'], ['dci', 'circle'], ['db', 'branch']].filter(function (x) { return has(x[0]); }).map(function (x) { return x[1]; });
  if (lv.length) out.push(['New ' + lv.join(' + '), dest]);
  if (has('dc')) out.push(['New country', dest]);
  if (has('ltF')) out.push(['LTL to FTL', dest]);
  if (has('ltL')) out.push(['FTL to LTL', dest]);
  if (has('bb')) out.push(['New booking branch', bb]);
  return out;
}

/** The picked filters made valid. */
function XS_pick_(meta, p) {
  p = p || {};
  var scots = [], labs = meta.months.map(WT_mlab_);
  meta.list.forEach(function (l) { if (scots.indexOf(l[0]) < 0) scots.push(l[0]); });
  var mo = function (v, d) { var i = labs.indexOf(v); return i >= 0 ? meta.months[i] : d; };
  var o = {
    scots: scots, scot: scots.indexOf(p.scot) >= 0 ? p.scot : XS_.ALL, mode: p.mode === XS_.PREV ? XS_.PREV : XS_.SAME,
    c: mo(p.comp, meta.months[0]), from: Math.min(31, Math.max(1, parseInt(p.from, 10) || 1)), auto: !(parseInt(p.till, 10) >= 1)
  };
  o.b = mo(p.base, meta.months[1] == null ? meta.months[0] : meta.months[1]);
  o.till = o.auto ? ((o.b === meta.curI || o.c === meta.curI) ? meta.cutDay : 31) : Math.min(31, parseInt(p.till, 10));
  if (o.from > o.till) o.from = 1;
  return o;
}

/** Everything the Summary shows for one set of filters. Amounts in Rs. */
function XS_compute_(meta, rows, pick) {
  var P = XS_pick_(meta, pick), B = P.b, K = P.c;
  var shown = meta.list.map(function (l, i) { return P.scot === XS_.ALL || l[0] === P.scot ? i : -1; }).filter(function (i) { return i >= 0; });
  var span = function (m, a, b) { var n = WT_daysIn_(m); return a > n ? null : [WT_mdate_(m, a), WT_mdate_(m, b)]; };

  // average: April of the base month's financial year to the base month; a running month is left out
  var fy = B - ((B % 12) + 9) % 12, end = B === meta.curI && meta.cutDay < WT_daysIn_(B) && B > fy ? B - 1 : B, avgM = {}, nAvg = 0;
  for (var m = fy; m <= end; m++) if (meta.have.indexOf(m) >= 0) { avgM[m] = 1; nAvg++; }

  // week groups: [title, label 1, period 1, label 2, period 2]
  var groups = [], full = [span(B, P.from, P.till), span(K, P.from, P.till)];
  var lb = WT_mlab_(B), lk = WT_mlab_(K), dd = function (s) { return s ? WT_span_(s[0], s[1]) : '-'; };
  for (var w = 0; w < 5; w++) {
    var s = Math.max(P.from, w * 7 + 1), e = Math.min(P.till, w < 4 ? w * 7 + 7 : 31);
    if (s > e) continue;
    var t = 'Week ' + (w + 1) + ' (' + s + '-' + e + ')';
    if (P.mode === XS_.SAME) groups.push([t, lb, span(B, s, e), lk, span(K, s, e)]);
    else {
      var cur = span(K, s, e);
      if (!cur) continue;
      var a = w ? WT_addD_(cur[0], -7) : WT_mdate_(K - 1, 21 + s), prev = [a, WT_addD_(a, WT_days_(cur[0], cur[1]) - 1)];
      groups.push([t + ' vs previous week', dd(prev), prev, dd(cur), cur]);
    }
  }
  if (P.mode === XS_.SAME) groups.push(['Till date (' + P.from + '-' + Math.min(P.till, Math.max(WT_daysIn_(B), WT_daysIn_(K))) + ')', lb, full[0], lk, full[1]]);

  var zero = function () { return { avg: 0, b: 0, c: 0, csb: 0, csc: 0, g: groups.map(function () { return [0, 0]; }), rb: {}, rc: {} }; };
  var all = {}, net = {}, own = {}, isCs = {};   // net: a GR already counted for an earlier customer is skipped
  shown.forEach(function (i) { all[i] = zero(); net[i] = zero(); });
  var inn = function (d, p) { return !!p && d >= p[0] && d <= p[1]; };
  rows.forEach(function (r) {
    var i = +r[0];
    if (!all[i]) return;
    var d = String(r[1]), v = Number(r[2]) || 0, gr = String(r[3]), dup = false;
    if (gr) { if (own[gr] === undefined) own[gr] = i; else dup = own[gr] !== i; }
    if (r[4] && gr && !isCs[gr]) {        // cross sell in the second list only: still cross sell in the total
      isCs[gr] = 1;
      if (dup) { if (inn(d, full[0])) net[own[gr]].csb += v; if (inn(d, full[1])) net[own[gr]].csc += v; }
    }
    (dup ? [all[i]] : [all[i], net[i]]).forEach(function (o) {
      if (avgM[WT_mi_(d)]) o.avg += v / nAvg;
      groups.forEach(function (g, j) { if (inn(d, g[2])) o.g[j][0] += v; if (inn(d, g[4])) o.g[j][1] += v; });
      [['b', full[0]], ['c', full[1]]].forEach(function (x) {
        if (!inn(d, x[1])) return;
        o[x[0]] += v;
        if (!r[4]) return;
        o['cs' + x[0]] += v;
        XS_labels_(String(r[4]), String(r[5]), String(r[6])).forEach(function (l) {
          var q = o['r' + x[0]][l[0]] || (o['r' + x[0]][l[0]] = {});
          q[l[1]] = (q[l[1]] || 0) + v;
        });
      });
    });
  });
  var fin = function (o) { o.up = Math.max(0, o.c - o.b - o.csc); return o; };
  var add = function (list) {
    var t = zero(); t.up = 0; t.n = list.length; t.ab = 0; t.ac = 0;
    list.forEach(function (o) {
      ['avg', 'b', 'c', 'csb', 'csc', 'up'].forEach(function (k) { t[k] += o[k]; });
      o.g.forEach(function (g, j) { t.g[j][0] += g[0]; t.g[j][1] += g[1]; });
      if (o.b) t.ab++;
      if (o.c) t.ac++;
    });
    return t;
  };
  shown.forEach(function (i) { fin(all[i]); fin(net[i]); });
  var scots = P.scots.filter(function (s) { return P.scot === XS_.ALL || s === P.scot; }).map(function (s) {
    var ids = shown.filter(function (i) { return meta.list[i][0] === s; });
    var types = ids.map(function (i) { return meta.list[i][2]; }).filter(function (t, i, a) { return a.indexOf(t) === i; });
    return {
      name: s, head: types.length === 1 ? types[0] : 'Customer', tot: add(ids.map(function (i) { return all[i]; })),
      cust: ids.map(function (i) {
        return { name: meta.list[i][1], note: meta.list[i][3], o: all[i], rb: XS_reason_(all[i].rb), rc: XS_reason_(all[i].rc) };
      })
    };
  });
  var sum = add(shown.map(function (i) { return all[i]; })), tot = add(shown.map(function (i) { return net[i]; })), less = zero();
  tot.ab = sum.ab; tot.ac = sum.ac;
  ['avg', 'b', 'c', 'csb', 'csc', 'up'].forEach(function (k) { less[k] = tot[k] - sum[k]; });
  less.g = tot.g.map(function (g, j) { return [g[0] - sum.g[j][0], g[1] - sum.g[j][1]]; });
  var common = [less.avg, less.b, less.c].concat(less.g.map(function (g) { return g[0]; }), less.g.map(function (g) { return g[1]; }))
    .some(function (v) { return Math.abs(v) >= 0.5; });
  return {
    P: P, groups: groups, scots: scots, tot: tot, less: common ? less : null, lb: lb, lk: lk,
    avgLab: nAvg ? WT_MON_[fy % 12] + ' - ' + WT_MON_[end % 12] : '-', spanB: dd(full[0]), spanK: dd(full[1])
  };
}


/* ================================ sheet ================================ */

function XS_writeData_(ss, model) {
  var d = ss.getSheetByName(XS_.DATA) || ss.insertSheet(XS_.DATA, ss.getSheets().length);
  var vals = [['Customer no.', 'Date', 'Total Freight (Rs)', 'GR NO', 'Cross sell', 'Destination', 'Booking branch', JSON.stringify(model.meta)]]
    .concat(model.rows.map(function (r) { return r.concat(['']); }));
  d.clear();
  WT_fit_(d, vals.length + 1, 8);
  d.getRange(1, 2, vals.length, 1).setNumberFormat('@');
  d.getRange(1, 4, vals.length, 5).setNumberFormat('@');
  d.getRange(1, 1, vals.length, 8).setValues(vals);
  if (!d.isSheetHidden()) d.hideSheet();
}

function XS_readData_(ss) {
  var d = ss.getSheetByName(XS_.DATA);
  if (!d || d.getLastRow() < 1) return null;
  var v = d.getRange(1, 1, d.getLastRow(), 8).getValues();
  return { meta: JSON.parse(v[0][7]), rows: v.slice(1) };
}

/** Draws the Summary tab: keeps the picked filters when they are still valid. */
function XS_paint_(sh, meta, rows) {
  var C = WT_.COLORS, old = sh.getLastRow() >= 3 ? sh.getRange('A3:F3').getDisplayValues()[0] : [];
  var X = XS_compute_(meta, rows, { scot: old[0], mode: old[1], base: old[2], comp: old[3], from: old[4], till: old[5] });
  var P = X.P, nG = X.groups.length, NC = Math.max(17, 2 + 3 * nG);
  var L = function (v) { var x = Math.round(v / 1000) / 100; return x === 0 ? 0 : x; };
  var MONEY = '#,##0.00;-#,##0.00;"-"', DELTA = '[Color10]+#,##0.00;[Red]-#,##0.00;"-"', PCT = '[Color10]+0.0%;[Red]-0.0%;"-"';
  var month = function (o) { return [L(o.avg), L(o.b), L(o.c), L(o.c - o.b), L(o.up)]; };
  var weeks = function (o) { var a = []; o.g.forEach(function (g) { a.push(L(g[0]), L(g[1]), L(g[1] - g[0])); }); return a; };
  var pad = function (a) { a = a.slice(); while (a.length < NC) a.push(''); return a; };
  var hB = X.lb + ' Revenue\n(' + X.spanB + ')', hK = X.lk + ' Revenue\n(' + X.spanK + ')', hA = 'Avg Business / month\n(' + X.avgLab + ')';

  // all rows first (one write), then the looks
  var grid = [], look = [], row = function (kind, a, w) { grid.push(pad(a)); look.push([kind, w || a.length]); return XS_.TOP + grid.length - 1; };
  var S = [];
  var weekHead = function (c1, c2) {
    var a = [c1, c2], b = ['', ''];
    X.groups.forEach(function (g) { a.push(g[0], '', ''); b.push(g[1], g[3], 'Add on Biz'); });
    var r = row('head', a), n = row('head2', b);
    S.push(['weekhead', r]);
    return n;
  };
  var multi = X.scots.length > 1, one = multi ? 'COMBINED TOTAL' : 'TOTAL';

  row('title', [multi ? 'Combined summary: ' + X.scots.map(function (s) { return s.name; }).join(' + ') : 'Summary: ' + (X.scots[0] ? X.scots[0].name : '')]);
  row('head', ['SCOT', 'Customers', hA, hB, hK, 'Change', 'Upsell', 'Cross Sell\n' + X.lb, 'Cross Sell\n' + X.lk, 'Change %', 'Active\n' + X.lb, 'Active\n' + X.lk]);
  var pct = function (o) { return o.b > 0 ? (o.c - o.b) / o.b : ''; };
  var sumRow = function (kind, name, o) { return row(kind, [name, o.n].concat(month(o), [L(o.csb), L(o.csc), pct(o), o.ab, o.ac])); };
  var a = grid.length + XS_.TOP;
  X.scots.forEach(function (s) { sumRow('row', s.name, s.tot); });
  var lessRow = function (cells) { row('less', ['Less: same GRs in both lists', ''].concat(cells)); };
  if (X.less) lessRow(month(X.less).concat([L(X.less.csb), L(X.less.csc), '', '', '']));
  S.push(['sum', a, sumRow('total', one, X.tot)]);
  row('gap', []);

  row('title', ['Week on week' + (P.mode === XS_.PREV ? ': ' + X.lk + ', each week against the week before' : ': same week of both months')]);
  a = weekHead('SCOT', '') + 1;
  X.scots.forEach(function (s) { row('row', [s.name, ''].concat(weeks(s.tot))); });
  if (X.less) lessRow(weeks(X.less));
  S.push(['week', a, row('total', [one, ''].concat(weeks(X.tot)))]);
  row('gap', []);

  row('title', ['Month comparison by customer']);
  var hr = row('head', ['SCOT', 'Customer', hA, hB, hK, 'Change', 'Upsell', 'Cross Sell\n' + X.lb, 'Reason ' + X.lb, '', '', '', 'Cross Sell\n' + X.lk, 'Reason ' + X.lk, '', '', '']);
  a = hr + 1;
  X.scots.forEach(function (s) {
    s.cust.forEach(function (c) {
      row(c.note ? 'warn' : 'row', [s.name, c.name].concat(month(c.o), [L(c.o.csb), c.rb, '', '', '', L(c.o.csc), c.note || c.rc, '', '', '']));
    });
    var t = row('total', [s.name, 'TOTAL'].concat(month(s.tot), [L(s.tot.csb), '', '', '', '', L(s.tot.csc), '', '', '', '']));
    S.push(['cust', a, t]);
    a = t + 1;
  });
  S.push(['reason', hr, a - 1]);
  row('note', ['Cross sell, as in the dashboard: an existing customer uses a new destination zone, circle or branch, changes FTL / LTL or goes to a new country, not used in the ' +
    XS_.GAP + ' months before' + (XS_.BOOKING_BRANCH ? '. For consignees a new booking branch counts too.' : '.')]);
  row('gap', []);

  row('title', ['Week on week by customer']);
  a = weekHead('SCOT', 'Customer') + 1;
  X.scots.forEach(function (s) {
    s.cust.forEach(function (c) { row('row', [s.name, c.name].concat(weeks(c.o))); });
    var t = row('total', [s.name, 'TOTAL'].concat(weeks(s.tot)));
    S.push(['week', a, t]);
    a = t + 1;
  });

  // rows 1-3 (title, labels, filters) and the note
  var n = grid.length, top = XS_.TOP;
  WT_fit_(sh, top + n + 5, NC);
  sh.setFrozenRows(0); sh.setFrozenColumns(0);
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).breakApart().clear();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations();
  sh.setHiddenGridlines(true);
  sh.getRange(1, 1).setValue(XS_.title).setFontSize(14).setFontWeight('bold').setFontColor(C.head);
  sh.getRange(2, 1, 1, 6).setValues([['SCOT', 'Week table: compare with', 'Base month', 'Comparison month', 'From day', 'Till day']])
    .setFontColor(C.sub).setFontSize(9).setHorizontalAlignment('center');
  sh.getRange(3, 1, 1, 6).setNumberFormat('@')
    .setValues([[P.scot, P.mode, X.lb, X.lk, String(P.from), P.auto ? XS_.AUTO : String(P.till)]])
    .setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('center')
    .setBorder(true, true, true, true, true, true, '#9AA0A6', SpreadsheetApp.BorderStyle.SOLID);
  var d31 = [], labs = meta.months.map(WT_mlab_);
  for (var i = 1; i <= 31; i++) d31.push(String(i));
  [[XS_.ALL].concat(P.scots), [XS_.SAME, XS_.PREV], labs, labs, d31, [XS_.AUTO].concat(d31)].forEach(function (opt, j) {
    sh.getRange(3, j + 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(opt, true).setAllowInvalid(false).build());
  });
  sh.getRange(4, 1).setValue('Rs Lacs, Total Freight. ' + X.spanB + ' (' + X.lb + ') against ' + X.spanK + ' (' + X.lk + '). Data up to ' + WT_dmy_(meta.lastDay) +
    '. Add or remove customers in the tab "' + XS_.LIST + '".').setFontColor(C.sub).setFontSize(9);

  sh.getRange(top, 1, n, NC).setValues(grid).setVerticalAlignment('middle');
  sh.setRowHeights(top, n, 21);
  look.forEach(function (k, j) {
    var long = k[1] === 17 ? Math.max(String(grid[j][8]).length, String(grid[j][13]).length) : 0;
    if (long > 55 && k[0] !== 'head') sh.setRowHeight(top + j, 6 + 15 * Math.ceil(long / 52));   // merged cells do not grow by themselves
    if (k[0] === 'gap' || k[0] === 'row') return;
    var rg = sh.getRange(top + j, 1, 1, k[0] === 'title' || k[0] === 'note' ? 1 : k[1]);
    if (k[0] === 'title') rg.setFontWeight('bold').setFontSize(12).setFontColor(C.head);
    else if (k[0] === 'note') rg.setFontColor(C.sub).setFontSize(9);
    else if (k[0] === 'total') rg.setBackground(C.total).setFontWeight('bold');
    else if (k[0] === 'less') rg.setFontColor(C.sub).setFontStyle('italic');
    else if (k[0] === 'warn') rg.setFontColor('#A9700A');
    else {
      rg.setBackground(k[0] === 'head' ? C.head : C.head2).setFontColor(C.headText).setFontWeight('bold').setWrap(true).setHorizontalAlignment('center');
      if (k[0] === 'head') sh.setRowHeight(top + j, k[1] > 2 && String(grid[j][2]).indexOf("\n") >= 0 ? 64 : 24);
    }
  });
  var line = function (r1, r2, w) { sh.getRange(r1, 1, r2 - r1 + 1, w).setBorder(true, true, true, true, true, true, C.line, SpreadsheetApp.BorderStyle.SOLID); };
  var fmt = function (r1, r2, c, f, w) { sh.getRange(r1, c, r2 - r1 + 1, w || 1).setNumberFormat(f).setHorizontalAlignment('right'); };
  S.forEach(function (s) {
    var r1 = s[1], r2 = s[2];
    if (s[0] === 'weekhead') {
      for (var g = 0; g < nG; g++) sh.getRange(r1, 3 + 3 * g, 1, 3).merge();
      sh.getRange(r1, 1, 2, 1).mergeVertically(); sh.getRange(r1, 2, 2, 1).mergeVertically();
    } else if (s[0] === 'week') {
      line(r1, r2, 2 + 3 * nG);
      for (var q = 0; q < nG; q++) { fmt(r1, r2, 3 + 3 * q, MONEY, 2); fmt(r1, r2, 5 + 3 * q, DELTA); }
    } else if (s[0] === 'reason') {
      sh.getRange(r1, 9, r2 - r1 + 1, 4).mergeAcross(); sh.getRange(r1, 14, r2 - r1 + 1, 4).mergeAcross();
      sh.getRange(r1 + 1, 9, r2 - r1, 4).setWrap(true).setHorizontalAlignment('left'); sh.getRange(r1 + 1, 14, r2 - r1, 4).setWrap(true).setHorizontalAlignment('left');
    } else {
      line(r1, r2, s[0] === 'sum' ? 12 : 17);
      fmt(r1, r2, 3, MONEY, 3); fmt(r1, r2, 6, DELTA); fmt(r1, r2, 7, MONEY, 2);
      if (s[0] === 'sum') {
        fmt(r1, r2, 9, MONEY); fmt(r1, r2, 10, PCT); fmt(r1, r2, 11, '0', 2);
        sh.getRange(r1, 2, r2 - r1 + 1, 1).setNumberFormat('0').setHorizontalAlignment('center');
      } else fmt(r1, r2, 13, MONEY);
    }
  });
  sh.setColumnWidth(1, 190); sh.setColumnWidth(2, 350); sh.setColumnWidths(3, NC - 2, 100);
  sh.setFrozenRows(3); sh.setFrozenColumns(2);
  SpreadsheetApp.flush();
}
