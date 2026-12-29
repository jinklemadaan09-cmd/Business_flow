/**
 * JANPLAN.GS
 * ----------
 * Fills the Google Sheet "North Zone Plan", tab "Jan Plan": one row per zone, circle, branch and consignor whose average
 * business passes the limits in the tab "Rules". The January target is typed by the sales team.
 *
 *   Row 1      title and "data up to"
 *   Row 2      slicers Zone, Circle, Branch (they hide rows, nothing is recalculated or moved)
 *   Row 3      totals of the rows that are shown
 *   Row 4-5    headings
 *   A:I        Zone, Circle, Branch, Consignor, Consignee, FTL/PTL, FTL Lane, PTL Lane, Payment Mode
 *   J:L        average business per month: total, FTL, PTL
 *   M:O, P:R   business of the two picked months: total, FTL, PTL
 *   S on       typed by people: target, and any column they add to the right of it. Kept with zone + circle + branch +
 *              consignor. When a consignor leaves the list its typed cells wait in the hidden tab JP_.STORE.
 *
 * Tab Rules is the only place to control the plan (blue cells, column B): zone, FTL limit, PTL limit, from / to month of the
 * average, first and second business month, names shown per cell, and a tick box "Update now". Row 2 says when it was
 * updated last, or what is wrong. The first run turns the older free-form rules into this table (JP_rulesLayout_).
 *
 * Average = total of the from - to months / number of those months; a month without business counts as 0, it is not skipped.
 * Listed = FTL average passes the FTL limit OR LTL average passes the LTL limit. Business = TOTAL FREIGHT in Rs, Head Office
 * left out, SML = LTL (shown as PTL). Consignor names are as booked: NO Name Groups / PAN merging here.
 *
 * Refresh: hourly when the data or the rules changed (JP_check_, from concisedAnalysisScheduled), about a minute after an
 * edit in Rules, and Concised Analysis > Refresh Jan Plan. When archived months cannot be read the last numbers stay.
 * The engine's account needs Editor access to the sheet.
 */

var JP_ = {
  SPREADSHEET_ID: '1Dtn1GQ3i2SRSiZqoGuApeSZ8NZjt9rZk9h48hGjVkYA',
  TAB: 'Jan Plan', RULES: 'Rules', STORE: 'Jan Plan saved',
  HEAD: 5, FIRST: 6, TYPED: 19, LAYOUT: 2,
  PROP: 'JP_KEY', BUSY: 'JP_RUNNING', RUNNING: 'A refresh is already running.',
  PAY: { TOPAY: 'To Pay', CREDIT: 'TBB', CASH: 'Cash' },   // GR TYPE -> name used by the sales team
  DEFAULTS: { zone: 'NORTH ZONE RO', ftl: 30000, ltl: 5000, from: 'Jun-26', to: 'Nov-26', m1: 'Nov-26', m2: 'Dec-26', names: 4 },
  ALL: 'All zones',
  // [key in JP_rulesIn_, name in column A, what it does (column C)]: the table of the tab Rules, from row JP_.RULE1
  RULE1: 4,
  RULE_ROWS: [
    ['zone', 'Zone', 'Only this zone is listed. "All zones" lists every zone.'],
    ['ftl', 'FTL limit (Rs per month)', 'A consignor is listed when its average FTL business is this much or more.'],
    ['ltl', 'PTL limit (Rs per month)', 'Or when its average PTL (LTL) business is this much or more.'],
    ['from', 'Average: from month', 'First month of the average. A month without business counts as 0.'],
    ['to', 'Average: to month', 'Last month of the average.'],
    ['m1', 'First business month', 'Month shown in columns M to O.'],
    ['m2', 'Second business month', 'Month shown in columns P to R.'],
    ['names', 'Names shown per cell', 'Consignees / lanes shown in a cell, biggest first. All names are in the note of the cell.'],
    ['now', 'Update now', 'Tick to update at once. The tick goes away when it is done.']
  ]
};


/* ================================ run ================================ */

/** Menu: refresh now. */
function janPlanUpdate() {
  var msg = JP_run_(true);
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, JP_.TAB, 8); } catch (e) { /* no UI */ }
  return msg;
}

/** One-off, queued by JP_check_ or after an edit in Rules. */
function janPlanRefresh() {
  removeTriggers_('janPlanRefresh');
  return JP_run_(false);
}

/** Edit trigger of the plan sheet. */
function janPlanEdit(e) {
  if (!e || !e.range || e.range.getSheet().getName() !== JP_.RULES || e.range.getColumn() > 2 || e.range.getLastColumn() < 2) return;
  var sh = e.range.getSheet(), tick = JP_ruleCell_(sh, 'now');
  if (!tick) { JP_queue_(20); return; }
  var now = tick.getValue() === true;
  if (!now && e.range.getNumRows() === 1 && e.range.getRow() === tick.getRow()) return;   // the tick was taken away
  JP_status_(sh, now ? 'Updating now, about 1 minute' : 'Rule changed. Updating in about 2 minutes, or tick Update now');
  if (!now) { JP_queue_(20); return; }
  removeTriggers_('janPlanRefresh');   // this run takes the changed rules along
  if (JP_run_(true) === JP_.RUNNING) JP_queue_(60);
}

function JP_status_(sh, text) { sh.getRange('A2').setValue(text); }

/** Hourly: installs the edit trigger once and queues a refresh when something changed. */
function JP_check_() {
  var ss = SpreadsheetApp.openById(JP_.SPREADSHEET_ID);
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'janPlanEdit'; });
  if (!has) ScriptApp.newTrigger('janPlanEdit').forSpreadsheet(JP_.SPREADSHEET_ID).onEdit().create();
  var state = loadState_();
  if (!hasMaster_(state)) return;
  if (PropertiesService.getScriptProperties().getProperty(JP_.PROP) !== JP_key_(state, JP_rulesIn_(ss))) JP_queue_(40);
}

function JP_queue_(seconds) {
  removeTriggers_('janPlanRefresh');
  ScriptApp.newTrigger('janPlanRefresh').timeBased().after(seconds * 1000).create();
}

function JP_key_(state, raw) {
  return XS_hash_(JSON.stringify([state.buildId, state.version, Object.keys(state.frozenHalves || {}), raw, JP_.LAYOUT]));
}

function JP_run_(force) {
  var props = PropertiesService.getScriptProperties(), busy = Number(props.getProperty(JP_.BUSY) || 0);
  if (busy && Date.now() - busy < 6 * 60 * 1000) {
    if (!force) JP_queue_(60);
    return JP_.RUNNING;
  }
  props.setProperty(JP_.BUSY, String(Date.now()));
  var tick = null;
  try {
    var state = loadState_();
    if (!hasMaster_(state)) return 'No master data yet.';
    var ss = SpreadsheetApp.openById(JP_.SPREADSHEET_ID), sh = ss.getSheetByName(JP_.TAB);
    if (!sh || !ss.getSheetByName(JP_.RULES)) return 'Tab "' + JP_.TAB + '" or "' + JP_.RULES + '" not found.';
    var ruleSh = ss.getSheetByName(JP_.RULES), fresh = JP_rulesLayout_(ss, ruleSh);
    tick = JP_ruleCell_(ruleSh, 'now');
    var raw = JP_rulesIn_(ss), key = JP_key_(state, raw);
    if (!force && props.getProperty(JP_.PROP) === key) { JP_status_(ruleSh, 'Up to date, checked ' + JP_stamp_()); return 'Nothing changed.'; }

    var problems = [], extra = WT_extraHistory_(state, problems), idx = JP_new_();
    (state.masterParts || []).forEach(function (id) { JP_add_(idx, state.headers, readJsonFile_(id).rows); });
    if (extra) extra(function (h, rows) { JP_add_(idx, h, rows); });
    if (!idx.last) return 'No dated rows in the master data.';

    var rules = JP_rules_(raw, WT_mi_(idx.last), idx.zones), why = rules.error;
    if (!why) {
      // a month that is not there, or archived months of the list whose file gave an error: never overwrite with less
      var frozen = state.frozenHalves || {}, miss = rules.need.filter(function (m) {
        return m <= WT_mi_(idx.last) && (!idx.have[m] || (problems.length && Object.keys(frozen).some(function (k) {
          return m >= WT_mi_(frozen[k].start) && m <= WT_mi_(frozen[k].end);
        })));
      }).sort(function (a, b) { return a - b; });
      if (miss.length) why = miss.map(WT_mlab_).join(', ') + ' could not be read. Tried again every hour' + (problems.length ? '. Reason: ' + problems[0].slice(0, 200) : '');
    }
    JP_layout_(ss, sh);
    if (why) {
      sh.getRange('E1').setValue('Last good numbers kept: ' + why);
      JP_status_(ruleSh, 'NOT UPDATED: ' + why);
      props.deleteProperty(JP_.PROP);
      console.warn('Jan Plan: ' + why);
      return why;
    }
    JP_ruleLists_(ss, idx);
    var list = JP_build_(idx, rules), left = JP_write_(ss, sh, list, rules);
    if (fresh) JP_slicerPlaces_(sh);
    sh.getRange('A1').setValue('January Business Plan: ' + (rules.zone ? rules.zone.toUpperCase() + ' ZONE' : 'all zones'));
    sh.getRange('E1').setValue('Data up to ' + WT_dmy_(idx.last) + ' | ' + list.length + ' consignors pass the rules | Rs, Head Office left out' +
      (left ? ' | ' + left + ' typed target(s) belong to consignors that do not pass the rules now; they come back with the consignor' : ''));
    JP_status_(ruleSh, 'Updated ' + JP_stamp_() + ' | ' + list.length + ' consignors | data up to ' + WT_dmy_(idx.last));
    props.setProperty(JP_.PROP, key);
    if (JSON.stringify(JP_rulesIn_(ss)) !== JSON.stringify(raw)) JP_queue_(60);   // rules edited meanwhile
    return 'Updated: ' + list.length + ' consignors, data up to ' + WT_dmy_(idx.last) + '.';
  } catch (e) {
    try { JP_status_(SpreadsheetApp.openById(JP_.SPREADSHEET_ID).getSheetByName(JP_.RULES), 'NOT UPDATED: ' + e.message); } catch (x) { /* no access */ }
    throw e;
  } finally {
    try { if (tick && tick.getValue() === true) tick.setValue(false); } catch (x) { /* no access */ }
    props.deleteProperty(JP_.BUSY);
  }
}


function JP_stamp_() { return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yy HH:mm'); }


/* ================================ numbers (pure, testable in Node) ================================ */

function JP_new_() { return { last: '', have: {}, zones: {}, seen: {}, by: {} }; }

/** Adds rows to idx.by[key] = { id: [zone, circle, branch, consignor], m: { month index: [[load type, consignee, destination, gr type, Rs]] } }. */
function JP_add_(idx, h, rows) {
  var ix = {
    gr: WT_colIn_(h, ['GR NO', 'GRNO']), d: WT_colIn_(h, ['GR DT', 'GR DATE']), z: WT_colIn_(h, ['BOOKING ZONE', 'ORIGIN ZONE']),
    ci: WT_colIn_(h, ['BOOKING CIRCLE', 'ORIGIN CIRCLE']), b: WT_colIn_(h, ['BOOKING BRANCH', 'ORIGIN BRANCH']),
    p: WT_colIn_(h, ['CONSIGNOR', 'CNGR']), c: WT_colIn_(h, ['CONSIGNEE', 'CNGE']), to: WT_colIn_(h, ['DESTINATION', 'DEST BRANCH']),
    lt: WT_colIn_(h, ['LOAD TYPE', 'LOADTYPE']), pay: WT_colIn_(h, ['GR TYPE', 'GRTYPE']), tf: WT_colIn_(h, ['TOTAL FREIGHT'])
  };
  if (ix.d < 0 || ix.p < 0 || ix.tf < 0) return;
  var ho = WT_hoCols_(h);
  rows.forEach(function (r) {
    var d = r[ix.d];
    if (typeof d !== 'string' || d.length < 10 || WT_hoRow_(r, ho)) return;
    var gr = ix.gr >= 0 ? WT_txt_(r[ix.gr]).replace(/\.0$/, '') : '';
    if (gr) { if (idx.seen[gr]) return; idx.seen[gr] = 1; }   // a half-year both in the master and in the archive
    if (d.slice(0, 10) > idx.last) idx.last = d.slice(0, 10);
    var m = WT_mi_(d), p = WT_up_(r, ix.p);
    idx.have[m] = 1;
    if (!p) return;
    var id = [WT_up_(r, ix.z), WT_up_(r, ix.ci), WT_up_(r, ix.b), p], k = JP_id_(id);
    idx.zones[id[0]] = 1;
    var o = idx.by[k] || (idx.by[k] = { id: id, m: {} });
    (o.m[m] || (o.m[m] = [])).push([WT_lt_(ix.lt >= 0 ? r[ix.lt] : '') === 'FTL' ? 'FTL' : 'PTL', WT_up_(r, ix.c), WT_up_(r, ix.to), WT_up_(r, ix.pay), WT_n_(r[ix.tf])]);
  });
}

function JP_id_(a) { return a.slice(0, 4).map(function (v) { return WT_txt_(v).toUpperCase(); }).join('|'); }

/** "Nov", "Nov-26", "November 2026" or an ISO date (what Sheets makes of a typed Nov-26) -> month index, -1 when unclear. No year = latest one up to max. */
function JP_month_(v, max) {
  var s = WT_txt_(v), iso = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s);
  if (iso) return (+iso[3] >= 24 ? 2000 + (+iso[3]) : +iso[1]) * 12 + (+iso[2]) - 1;   // "Nov-26" typed = 26 November of this year
  var x = /^([a-z]{3})[a-z]*[\s\-'’.]*(\d{4}|\d\d)?$/i.exec(s);
  var mo = x ? WT_MON_.map(function (n) { return n.toLowerCase(); }).indexOf(x[1].toLowerCase()) : -1;
  if (mo < 0) return -1;
  if (x[2]) return (+x[2] < 100 ? 2000 + (+x[2]) : +x[2]) * 12 + mo;
  return max - ((max - mo) % 12 + 12) % 12;
}

/** raw: JP_rulesIn_(). last: month index of the newest data. */
function JP_rules_(raw, last, zones) {
  var num = function (v) { var s = String(v).replace(/[,\s]/g, ''); return s && isFinite(s) ? Number(s) : NaN; };
  var R = { ftl: num(raw.ftl), ltl: num(raw.ltl), names: Math.max(1, Math.floor(num(raw.names)) || JP_.DEFAULTS.names) };
  var z = WT_txt_(raw.zone).toUpperCase();
  R.zone = z === 'ALL' || z === JP_.ALL.toUpperCase() ? '' : WT_zone_(z);   // '' = every zone, else "North"
  R.to = JP_month_(raw.to, last);
  R.from = JP_month_(raw.from, R.to);
  R.m = [JP_month_(raw.m1, last), JP_month_(raw.m2, last)];
  if (R.zone && !Object.keys(zones).some(function (x) { return WT_zone_(x) === R.zone; })) R.error = 'the zone "' + raw.zone + '" in the tab Rules is not in the dashboard';
  else if (isNaN(R.ftl) || isNaN(R.ltl)) R.error = 'the FTL or PTL limit in the tab Rules is not a number';
  else if (R.to < 0 || R.from < 0 || R.from > R.to) R.error = 'the from / to months of the average in the tab Rules are not clear';
  else if (R.m[0] < 0 || R.m[1] < 0) R.error = 'the first or second business month in the tab Rules is not clear';
  if (R.error) return R;
  R.need = R.m.slice();
  for (var m = R.from; m <= R.to; m++) if (R.need.indexOf(m) < 0) R.need.push(m);
  return R;
}

/** Listed consignors: [{ key, row: 18 values of A:R, notes: [consignee, FTL lane, PTL lane] }]. */
function JP_build_(idx, R) {
  var n = R.to - R.from + 1, out = [], round = function (v) { return Math.round(v * 100) / 100; };
  Object.keys(idx.by).forEach(function (key) {
    if (R.zone && WT_zone_(idx.by[key].id[0]) !== R.zone) return;
    var o = idx.by[key], avg = { FTL: 0, PTL: 0 }, mon = [{ FTL: 0, PTL: 0 }, { FTL: 0, PTL: 0 }];
    var type = {}, cons = {}, lane = { FTL: {}, PTL: {} }, pay = {};
    R.need.forEach(function (m) {
      (o.m[m] || []).forEach(function (g) {
        var t = g[0], v = g[4];
        if (m >= R.from && m <= R.to) avg[t] += v;
        for (var i = 0; i < 2; i++) if (m === R.m[i]) mon[i][t] += v;
        type[t] = 1;
        if (g[1]) cons[g[1]] = (cons[g[1]] || 0) + v;
        if (g[2]) lane[t][g[2]] = (lane[t][g[2]] || 0) + v;
        if (g[3]) pay[g[3]] = (pay[g[3]] || 0) + v;
      });
    });
    avg.FTL /= n; avg.PTL /= n;
    if (!(type.FTL && avg.FTL >= R.ftl) && !(type.PTL && avg.PTL >= R.ltl)) return;
    var big = function (x) { return Object.keys(x).sort(function (a, b) { return x[b] - x[a] || (a < b ? -1 : 1); }); };
    var cell = function (list) { return list.slice(0, R.names).join('\n') + (list.length > R.names ? '\n+' + (list.length - R.names) + ' more' : ''); };
    var note = function (list) { return list.length > R.names ? list.join('\n') : ''; };
    var lanes = function (t) { return big(lane[t]).map(function (d) { return o.id[2] + ' - ' + d; }); };
    var c = big(cons), f = lanes('FTL'), p = lanes('PTL'), paid = big(pay);
    if (paid.some(function (x) { return pay[x] > 0; })) paid = paid.filter(function (x) { return pay[x] > 0; });
    var three = function (x) { return [round(x.FTL + x.PTL), round(x.FTL), round(x.PTL)]; };
    out.push({
      key: key, notes: [note(c), note(f), note(p)],
      row: o.id.concat([cell(c), Object.keys(type).sort().join(' + '), cell(f), cell(p),
        paid.map(function (x) { return JP_.PAY[x] || x; }).join(' + ')], three(avg), three(mon[0]), three(mon[1]))
    });
  });
  return out.sort(function (a, b) {
    for (var i = 0; i < 3; i++) if (a.row[i] !== b.row[i]) return a.row[i] < b.row[i] ? -1 : 1;
    return b.row[9] - a.row[9] || (a.key < b.key ? -1 : 1);
  });
}


/* ================================ tab Rules ================================ */

function JP_isTable_(sh) { return sh.getRange(JP_.RULE1 - 1, 1).getDisplayValue() === 'Rule'; }

/** The value cell of a rule in the table, null when it is not there. */
function JP_ruleCell_(sh, key) {
  if (!JP_isTable_(sh)) return null;
  var name = JP_.RULE_ROWS.filter(function (x) { return x[0] === key; })[0][1];
  var n = sh.getLastRow(), v = sh.getRange(1, 1, n, 1).getDisplayValues();
  for (var i = JP_.RULE1 - 1; i < n; i++) if (WT_txt_(v[i][0]) === name) return sh.getRange(i + 1, 2);
  return null;
}

/** The rules as typed. Dates come back as ISO text. */
function JP_rulesIn_(ss) {
  var sh = ss.getSheetByName(JP_.RULES), tz = ss.getSpreadsheetTimeZone(), raw = {};
  JP_.RULE_ROWS.forEach(function (x) {
    if (x[0] === 'now') return;
    var c = JP_ruleCell_(sh, x[0]), v = c ? c.getValue() : '';
    raw[x[0]] = v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : WT_txt_(v);
  });
  return raw;
}

/** The free-form rules of the first version: name in column A, values to the right. others: rows that are no rule. */
function JP_oldRules_(rows) {
  var raw = {}, others = [];
  rows.forEach(function (r) {
    var v = r.map(WT_txt_), a = v[0].toUpperCase(), rest = v.slice(1).filter(Boolean);
    var number = rest.map(function (x) { return x.replace(/[>=,\s]/g, ''); }).filter(function (x) { return x && isFinite(x); })[0];
    if (/^FTL\b/.test(a)) raw.ftl = number;
    else if (/^(LTL|PTL)\b/.test(a)) raw.ltl = number;
    else if (/^AVG\b/.test(a)) { raw.from = rest[0]; raw.to = rest[1]; }
    else if (/^FIRST BUSINESS MONTH/.test(a)) raw.m1 = rest[0];
    else if (/^SECOND BUSINESS MONTH/.test(a)) raw.m2 = rest[0];
    else if (/^NAMES SHOWN/.test(a)) raw.names = number;
    else if (v.join('')) others.push(r);
  });
  return { raw: raw, others: others };
}

/** Lays the tab Rules out once as a table and takes the old values along. Returns true when it did. */
function JP_rulesLayout_(ss, sh) {
  if (JP_isTable_(sh)) return false;
  var C = DPA_.COLORS, last = sh.getLastRow(), w = Math.max(sh.getLastColumn(), 3), max = WT_mi_(Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'));
  var old = JP_oldRules_(last ? sh.getRange(1, 1, last, w).getDisplayValues() : []), D = JP_.DEFAULTS, n = JP_.RULE_ROWS.length;
  var to = JP_month_(old.raw.to || D.to, max), from = JP_month_(old.raw.from || D.from, to);
  var val = { zone: D.zone, ftl: Number(old.raw.ftl) || D.ftl, ltl: Number(old.raw.ltl) || D.ltl, names: Number(old.raw.names) || D.names, now: false,
    from: from < 0 ? D.from : WT_mlab_(from), to: to < 0 ? D.to : WT_mlab_(to), m1: old.raw.m1 || D.m1, m2: old.raw.m2 || D.m2 };
  if (last) sh.getRange(1, 1, last, w).clearContent().setBackground(null).setHorizontalAlignment(null);
  sh.getRange('A1').setValue('Rules of the Jan Plan: change only the blue cells').setFontSize(14).setFontWeight('bold').setFontColor(C.head);
  sh.getRange('A2').setFontColor(C.sub);
  sh.getRange(JP_.RULE1 - 1, 1, 1, 3).setValues([['Rule', 'Value', 'What it does']]);
  DPA_head_(sh.getRange(JP_.RULE1 - 1, 1, 1, 3));
  ['from', 'to', 'm1', 'm2'].forEach(function (k) {   // text, or Sheets turns Nov-26 into a date
    JP_.RULE_ROWS.forEach(function (x, i) { if (x[0] === k) sh.getRange(JP_.RULE1 + i, 2).setNumberFormat('@'); });
  });
  sh.getRange(JP_.RULE1, 1, n, 3).setValues(JP_.RULE_ROWS.map(function (x) { return [x[1], val[x[0]], x[2]]; }))
    .setBorder(true, true, true, true, true, true, C.line, SpreadsheetApp.BorderStyle.SOLID).setVerticalAlignment('middle');
  sh.getRange(JP_.RULE1, 1, n, 1).setFontWeight('bold');
  sh.getRange(JP_.RULE1, 2, n, 1).setBackground(C.input).setFontWeight('bold').setHorizontalAlignment('center');
  sh.getRange(JP_.RULE1, 3, n, 1).setFontColor(C.sub).setWrap(true);
  JP_ruleCell_(sh, 'ftl').setNumberFormat('##,##0'); JP_ruleCell_(sh, 'ltl').setNumberFormat('##,##0');
  JP_ruleCell_(sh, 'now').insertCheckboxes();
  if (old.others.length) sh.getRange(JP_.RULE1 + n + 1, 1, old.others.length, w).setValues(old.others);
  sh.setColumnWidth(1, 230); sh.setColumnWidth(2, 170); sh.setColumnWidth(3, 520);
  return true;
}

/** Dropdowns: zones and months that are in the data. */
function JP_ruleLists_(ss, idx) {
  var sh = ss.getSheetByName(JP_.RULES);
  var months = Object.keys(idx.have).map(Number).sort(function (a, b) { return b - a; }).slice(0, 24).map(WT_mlab_);
  var put = function (key, list) {
    var c = JP_ruleCell_(sh, key);
    if (c) c.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build());
  };
  put('zone', Object.keys(idx.zones).filter(Boolean).sort().concat(JP_.ALL));
  ['from', 'to', 'm1', 'm2'].forEach(function (k) { put(k, months); });
}


/* ================================ tab Jan Plan ================================ */

function JP_painted_(sh) {
  var v = sh.getRange(JP_.HEAD, 1, 1, 4).getDisplayValues()[0];
  return v[0] === 'Zone' && v[3] === 'Consignor';
}

/** Lays the tab out once. Rows already typed under the first header (row 1) are kept in the hidden tab. */
function JP_layout_(ss, sh) {
  if (JP_painted_(sh)) return;
  var C = DPA_.COLORS, head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0].map(function (x) { return WT_txt_(x).toUpperCase(); });
  var t = head.indexOf('JAN BUSINESS TARGET') + 1, last = sh.getLastRow();
  if (last > 1) {
    if (head[0] !== 'ZONE' || !t) throw new Error('The tab "' + JP_.TAB + '" does not have the expected header, nothing was changed.');
    var keep = {};
    JP_typedRows_(sh, 2, t, keep);
    JP_storeWrite_(ss, keep);
    sh.getRange(1, 1, last, sh.getMaxColumns()).clearContent();
  }
  DPA_fit_(sh, JP_.FIRST + 1, JP_.TYPED);
  sh.getRange(1, 1, 1, sh.getMaxColumns()).clearContent();
  sh.getRange('A1').setValue('January Business Plan: consignor wise').setFontSize(14).setFontWeight('bold').setFontColor(C.head);
  sh.getRange('E1').setFontColor(C.sub);
  sh.getRange(JP_.HEAD, 1, 1, JP_.TYPED).setValues([['Zone', 'Circle', 'Branch', 'Consignor', 'Consignee', 'FTL/PTL', 'FTL Lane', 'PTL Lane', 'Payment Mode',
    'Total', 'FTL', 'PTL', 'Total', 'FTL', 'PTL', 'Total', 'FTL', 'PTL', 'Jan Business Target']]);
  DPA_head_(sh.getRange(JP_.HEAD - 1, 1, 2, JP_.TYPED));
  ['J4:L4', 'M4:O4', 'P4:R4'].forEach(function (a) { sh.getRange(a).merge(); });
  sh.getRange('S4').setValue('You type');
  sh.getRange('A3').setFormula('="Total of the rows shown ("&SUBTOTAL(103,D' + JP_.FIRST + ':D)&" consignors)"');
  sh.getRange('J3:S3').setFormulas(['JKLMNOPQRS'.split('').map(function (c) { return '=SUBTOTAL(109,' + c + JP_.FIRST + ':' + c + ')'; })]);
  sh.getRange('A3:S3').setBackground(C.total).setFontWeight('bold');
  sh.getRange('J3:S3').setNumberFormat(JP_FMT_);
  [150, 140, 150, 240, 270, 85, 210, 210, 110, 95, 95, 95, 95, 95, 95, 95, 95, 95, 130].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  sh.setRowHeight(2, 46);
  sh.setFrozenRows(JP_.HEAD);
}

/** Indian grouping: 12,34,567. */
var JP_FMT_ = '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0';

/** Typed cells (target column and everything right of it) by key. A formula is kept as { f: R1C1 formula }. */
function JP_typedRows_(sh, first, col, into) {
  var n = sh.getLastRow() - first + 1, w = Math.max(sh.getLastColumn() - col + 1, 1), keys = [];
  if (n < 1) return { keys: keys, width: w };
  var id = sh.getRange(first, 1, n, 4).getDisplayValues(), rg = sh.getRange(first, col, n, w), v = rg.getValues(), f = rg.getFormulasR1C1();
  id.forEach(function (r, i) {
    var k = JP_id_(r);
    keys.push(k);
    if (k === '|||') return;
    var cells = v[i].map(function (x, j) { return f[i][j] ? { f: f[i][j] } : x instanceof Date ? { d: x.getTime() } : x; });
    if (cells.some(function (x) { return x !== ''; })) into[k] = cells; else delete into[k];
  });
  return { keys: keys, width: w };
}

function JP_storeRead_(ss) {
  var sh = ss.getSheetByName(JP_.STORE), out = {};
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues().forEach(function (r) { if (r[0]) out[r[0]] = JSON.parse(r[1]); });
  return out;
}
function JP_storeWrite_(ss, map) {
  var sh = DPA_sheet_(ss, JP_.STORE), rows = [['Key (typed cells of consignors not in the list now)', 'Cells']].concat(Object.keys(map).sort().map(function (k) { return [k, JSON.stringify(map[k])]; }));
  DPA_fit_(sh, rows.length, 2);
  sh.getRange('A:B').setNumberFormat('@');
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
  if (sh.getLastRow() > rows.length) sh.getRange(rows.length + 1, 1, sh.getLastRow() - rows.length, 2).clearContent();
  if (!sh.isSheetHidden()) sh.hideSheet();
}

/** Writes the list. Returns how many typed rows belong to consignors that are not in it. */
function JP_write_(ss, sh, list, R) {
  var F = JP_.FIRST, T = JP_.TYPED, n = list.length, C = DPA_.COLORS;
  DPA_fit_(sh, F + Math.max(n, 1), T);
  sh.getRange('J4').setValue('Avg Business per month, ' + WT_mlab_(R.from) + ' to ' + WT_mlab_(R.to));
  sh.getRange('M4').setValue('Business ' + WT_mlab_(R.m[0]));
  sh.getRange('P4').setValue('Business ' + WT_mlab_(R.m[1]));

  // typed cells: read right before they are written, and only moved when the rows moved
  var typed = JP_storeRead_(ss), before = JP_typedRows_(sh, F, T, typed), old = before.keys.length, inList = {}, left = {}, w = before.width;
  list.forEach(function (x) { inList[x.key] = 1; });
  Object.keys(typed).forEach(function (k) { if (!inList[k]) left[k] = typed[k]; else w = Math.max(w, typed[k].length); });
  JP_storeWrite_(ss, left);   // first the store: a run that stops half way must not lose a target
  var moved = old < n || list.some(function (x, i) { return before.keys[i] !== x.key; }) || before.keys.slice(n).some(function (k) { return k !== '|||'; });
  if (moved) {
    var all = {};
    list.forEach(function (x) { if (typed[x.key]) all[x.key] = typed[x.key]; });
    Object.keys(left).forEach(function (k) { all[k] = left[k]; });
    JP_storeWrite_(ss, all);
    DPA_fit_(sh, F, T + w - 1);
  }

  if (n) {
    sh.getRange(F, 1, n, T - 1).setValues(list.map(function (x) { return x.row; }));
    sh.getRange(F, 5, n, 1).setNotes(list.map(function (x) { return [x.notes[0]]; }));
    sh.getRange(F, 7, n, 2).setNotes(list.map(function (x) { return x.notes.slice(1); }));
  }
  if (moved) {
    if (n) {
      var formulas = [], vals = list.map(function (x, i) {
        var c = typed[x.key] || [], row = [];
        for (var j = 0; j < w; j++) {
          var y = c[j] === undefined ? '' : c[j];
          if (y && y.f) { formulas.push([i, j, y.f]); y = ''; } else if (y && y.d) y = new Date(y.d);
          row.push(y);
        }
        return row;
      });
      sh.getRange(F, T, n, w).setValues(vals);
      formulas.forEach(function (x) { sh.getRange(F + x[0], T + x[1]).setFormulaR1C1(x[2]); });
    }
    if (old > n) sh.deleteRows(F + Math.max(n, 1), old - Math.max(n, 1));   // rows of the old, longer list: their typed cells are moved or stored
    if (!n) sh.getRange(F, 1, 1, T + w - 1).clearContent().clearNote();
    JP_storeWrite_(ss, left);
  }

  if (n) {
    sh.getRange(F, 1, n, T).setVerticalAlignment('top').setBorder(true, true, true, true, true, true, C.line, SpreadsheetApp.BorderStyle.SOLID);
    sh.getRange(F, 1, n, 9).setWrap(true);
    sh.getRange(F, 10, n, 10).setNumberFormat(JP_FMT_).setHorizontalAlignment('right');
    sh.getRange(F, T, n, 1).setBackground(C.input);
    try { JP_slicers_(sh, n); } catch (e) { console.warn('Jan Plan slicers: ' + e.message); }
  }
  return Object.keys(left).length;
}

/** Zone, Circle, Branch slicers over the list. Made once; later only their range follows the list. */
function JP_slicers_(sh, n) {
  var rg = sh.getRange(JP_.HEAD, 1, n + 1, JP_.TYPED), have = sh.getSlicers();
  if (have.length) { have.forEach(function (s) { s.setRange(rg); }); return; }
  ['Zone', 'Circle', 'Branch'].forEach(function (t, i) {
    sh.insertSlicer(rg, 2, 1, 4 + i * 306, 4).setTitle(t).setColumnFilterCriteria(i + 1, SpreadsheetApp.newFilterCriteria().setHiddenValues([]).build());
  });
}

/** The boxes are 300 wide: next to each other, not on top of each other. */
function JP_slicerPlaces_(sh) {
  try { sh.getSlicers().forEach(function (s, i) { s.setPosition(2, 1, 4 + i * 306, 4); }); } catch (e) { console.warn('Jan Plan slicers: ' + e.message); }
}
