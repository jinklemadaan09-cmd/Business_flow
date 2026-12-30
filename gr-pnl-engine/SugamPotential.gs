/**
 * SUGAMPOTENTIAL.GS
 * -----------------
 * Fills two Google Sheets with the same structure (SP_KINDS_): "Zone wise SCOT" by consignor and "Consignee Based - Zone Wise SCOT"
 * by consignee. One tab per zone with its top parties and their Sugam Potential Business. In the consignee sheet columns D, E and F
 * are Consignee, Consignor and the consignee's number; zone, circle and branch are the BOOKING ones there too.
 *
 *   Sugam Potential Business = the lanes marked Yes in the tab Rules (Nepal FTL, Nepal PTL, Bangladesh FTL, North East PTL,
 *   Bhutan FTL, Bhutan PTL). Nepal / Bhutan / Bangladesh = destination country of the GR; when it is empty, the destination
 *   town (WT_DEST_COUNTRY_). GR PNL books Bhutan and Bangladesh towns under EAST ZONE, so the destination zone is no use there.
 *   North East = destination zone.
 *
 *   Zone tabs: row 1 title, row 2 dropdowns (SP_.CONTROLS: top N, sort, months; they change the tab Rules, so every zone tab follows), row 3 totals of the rows shown, rows 4-5 headings, then
 *   A:J   Zone, Circle, Branch, Consignor, Consignee, Contact Number (latest one booked), FTL/PTL, FTL Lane, PTL Lane, Payment Mode
 *   K:M   Total Business, Avg Business, Orders per month (GRs / months)     N:S  the six lanes     T:U  Sugam Potential Business and Average
 *   V:W   business of the two picked months     X on typed by people, moves with zone + circle + branch + consignor; typed
 *         cells of a consignor that leaves the list wait in the hidden tab SP_.STORE
 *
 * Values on the zone tabs are Rs Lacs, the FTL / PTL limits in Rules are Rs. Tab Rules holds all controls. Average = business / number of months from - to, a month without business counts as 0.
 * Consignor names are as booked, NO Name Groups / PAN merging. Rs = TOTAL FREIGHT, Head Office left out, SML = PTL.
 *
 * The first run replaces the older version of the sheet that worked on pasted GR rows: its helper tabs are hidden, not deleted.
 * Refresh: like Jan Plan (hourly when something changed, after an edit in Rules, Update now, Concised Analysis menu).
 * The engine's account needs Editor access to the sheet. Uses helpers of JanPlan.gs (JP_), WeeklyTrackers.gs (WT_), DailyPlanActual.gs (DPA_).
 */

var SP_ = {
  RULES: 'Rules', STORE: 'Saved targets',
  HEAD: 5, FIRST: 6, TYPED: 24, LAYOUT: 3,
  RUNNING: 'A refresh is already running.',
  ZONES: ['North', 'South', 'East', 'West', 'Gujarat West', 'North East', 'Nepal'],   // tab "<name> Zone"; a new zone in the data gets its own tab
  OLD_RULES: 'Old Rules',
  LANES: [['Nepal FTL', 'Yes'], ['Nepal PTL', 'Yes'], ['Bangladesh FTL', 'Yes'], ['North East PTL', 'Yes'], ['Bhutan FTL', 'Yes'], ['Bhutan PTL', 'Yes']],
  LACS: '#,##0.00', ORDERS: '#,##0.0', SIGN: 'You type (Rs Lacs)',   // SIGN: heading that marks a finished layout
  CONTROLS: [['B2', 'top'], ['D2', 'sort'], ['K2', 'from'], ['L2', 'to'], ['V2', 'm1'], ['W2', 'm2']],   // on every zone tab: cell, rule
  SORTS: ['Avg Business', 'Sugam Potential Average'],
  TOPS: ['Top 10', 'Top 20', 'Top 30', 'Top 50', 'Top 100', 'All'],
  RULE1: 5,
  // [key, name, start value, what it does]; {one} {many} {Others} = the words of the sheet
  RULE_ROWS: [
    ['top', 'How many {many}', 'Top 20', 'Also in B2 of every zone tab. Each zone shows its own top {many}. Another number can be typed, e.g. Top 25.'],
    ['sort', 'Rank and sort by', 'Avg Business', 'Highest first. Can be changed to Sugam Potential Average.'],
    ['from', 'Average: from month', 'Apr-26', 'First month of Total and Avg Business and of the lanes.'],
    ['to', 'Average: to month', 'Nov-26', 'Last month. Business is divided by all months from first to last; a month without business counts as 0.'],
    ['m1', 'First business month', 'Nov-26', 'First monthly business column.'],
    ['m2', 'Second business month', 'Dec-26', 'Second monthly business column.'],
    ['tm', 'Target month', 'Jan-27', 'Month named in the header of the target column.'],
    ['ftl', 'FTL limit (Rs per month)', 0, 'A {one} is listed when its average FTL business is this much or more. 0 = no limit.'],
    ['ltl', 'PTL limit (Rs per month)', 0, 'Or when its average PTL business is this much or more. 0 = no limit.'],
    ['names', 'Names shown per cell', 3, '{Others} and lanes shown in a cell, biggest first. All names are in the note of the cell.'],
    ['now', 'Update now', false, 'Tick to update at once. The tick goes away when it is done.']
  ],
  COLORS: { lane: '#1E6B39', month: '#741B46', pot: '#E8F4EA' }
};

var SP_KINDS_ = {
  consignor: { id: '1v-lgeqqc1ITr-qmaCQ3oLdQqD21IndhtabquPt-TGZs', name: 'Sugam Potential', prop: 'SP_KEY', busy: 'SP_RUNNING',
    one: 'consignor', many: 'consignors', Party: 'Consignor', Other: 'Consignee', party: ['CONSIGNOR', 'CNGR'], other: ['CONSIGNEE', 'CNGE'],
    tel: ['CONSIGNOR CNO', 'CNGRTELNO', 'CONSIGNOR TEL NO', 'CONSIGNOR CONTACT NO', 'CONSIGNOR MOBILE NO'],
    oldTabs: ['GR Data', 'Clean', 'Names', 'Customers', 'Targets'] },   // tabs of the older version: hidden, not deleted
  consignee: { id: '1bXJAotZoYJO11AL5QNLVH31H-dCs3RokXZHTU5G6FM8', name: 'Sugam Potential (consignee)', prop: 'SP_KEY_CNGE', busy: 'SP_RUNNING_CNGE',
    one: 'consignee', many: 'consignees', Party: 'Consignee', Other: 'Consignor', party: ['CONSIGNEE', 'CNGE'], other: ['CONSIGNOR', 'CNGR'],
    tel: ['CONSIGNEE CNO', 'CONSGINEE CNO', 'CNGETELNO', 'CONSIGNEE TEL NO', 'CONSIGNEE CONTACT NO', 'CONSIGNEE MOBILE NO'],   // CONSGINEE: spelled so in the data
    oldTabs: ['Sheet1'] }
};

function SP_words_(K, text) { return typeof text === 'string' ? text.replace('{one}', K.one).replace('{many}', K.many).replace('{Others}', K.Other + 's') : text; }


/* ================================ run ================================ */

/** Menu: refresh now. */
function sugamPotentialUpdate() { return SP_menuRun_(SP_KINDS_.consignor); }
function sugamPotentialConsigneeUpdate() { return SP_menuRun_(SP_KINDS_.consignee); }
function SP_menuRun_(K) {
  var msg = SP_run_(K, true);
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, K.name, 8); } catch (e) { /* no UI */ }
  return msg;
}

/** One-off, queued by SP_check_ or after an edit in Rules: both sheets, one without a change is skipped at once. */
function sugamPotentialRefresh() {
  removeTriggers_('sugamPotentialRefresh');
  return Object.keys(SP_KINDS_).map(function (k) {
    try { return SP_run_(SP_KINDS_[k], false); } catch (e) { console.warn(SP_KINDS_[k].name + ': ' + e.message); return e.message; }
  }).join(' | ');
}

/** Edit trigger of the sheet: the tab Rules and the dropdowns in row 2 of the zone tabs. */
function sugamPotentialEdit(e) {
  if (!e || !e.range) return;
  var rg = e.range, sh = rg.getSheet(), K = SP_kindOf_(sh.getParent().getId());
  if (!K) return;
  var c1 = rg.getColumn(), c2 = rg.getLastColumn();
  if (sh.getName() !== SP_.RULES) { if (rg.getRow() <= 2 && rg.getLastRow() >= 2) SP_zoneEdit_(K, sh, c1, c2); return; }
  if (rg.getLastRow() < SP_.RULE1 || !((c1 <= 2 && c2 >= 2) || (c1 <= 6 && c2 >= 6)) || !SP_isTable_(sh)) return;
  var tick = SP_ruleCell_(sh, 'now'), now = tick.getValue() === true;
  if (!now && c1 === 2 && rg.getNumRows() === 1 && rg.getRow() === tick.getRow()) return;   // the tick was taken away
  SP_status_(sh, now ? 'Updating now, about 1 minute' : 'Rule changed. Updating in about 2 minutes, or tick Update now');
  if (!now) { SP_queue_(20); return; }
  removeTriggers_('sugamPotentialRefresh');
  if (SP_run_(K, true) === SP_.RUNNING) SP_queue_(60);
}

function SP_kindOf_(id) {
  var k = Object.keys(SP_KINDS_).filter(function (x) { return SP_KINDS_[x].id === id; })[0];
  return k ? SP_KINDS_[k] : null;
}

/** A dropdown of a zone tab was changed: it goes into Rules and all zone tabs are refreshed at once. */
function SP_zoneEdit_(K, sh, c1, c2) {
  if (!SP_painted_(sh)) return;
  var rules = sh.getParent().getSheetByName(SP_.RULES), changed = false;
  if (!SP_isTable_(rules)) return;
  SP_.CONTROLS.forEach(function (x) {
    var c = sh.getRange(x[0]), v = c.getColumn() >= c1 && c.getColumn() <= c2 ? WT_txt_(c.getDisplayValue()) : '';
    if (v) { SP_ruleCell_(rules, x[1]).setValue(v); changed = true; }
  });
  if (!changed) return;
  sh.getRange('E1').setValue('Updating all zone tabs, about 1 minute');
  removeTriggers_('sugamPotentialRefresh');
  var msg;
  try { msg = SP_run_(K, true); } catch (e) { msg = e.message; }
  if (msg === SP_.RUNNING) SP_queue_(60);
  else if (msg.indexOf('Updated') !== 0) sh.getRange('E1').setValue('NOT UPDATED, last good numbers kept: ' + msg);
}

/** Hourly: installs the edit triggers once and queues a refresh when something changed. */
function SP_check_() {
  var state = loadState_(), props = PropertiesService.getScriptProperties(), due = false;
  if (!hasMaster_(state)) return;
  Object.keys(SP_KINDS_).forEach(function (k) {
    var K = SP_KINDS_[k];
    try {   // a sheet that cannot be opened must not stop the other one
      if (props.getProperty(K.prop) !== SP_key_(state, SP_rulesIn_(SpreadsheetApp.openById(K.id)))) due = true;
      SP_listen_(K);
    } catch (e) { console.warn(K.name + ': ' + e.message); }
  });
  if (due) SP_queue_(120);   // after Jan Plan
}

/** The edit trigger makes the dropdowns work. Installed once per sheet, also by a run from the menu. */
function SP_listen_(K) {
  var on = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'sugamPotentialEdit' && t.getTriggerSourceId() === K.id; });
  if (!on) ScriptApp.newTrigger('sugamPotentialEdit').forSpreadsheet(K.id).onEdit().create();
}

function SP_queue_(seconds) {
  removeTriggers_('sugamPotentialRefresh');
  ScriptApp.newTrigger('sugamPotentialRefresh').timeBased().after(seconds * 1000).create();
}

function SP_key_(state, raw) {
  return XS_hash_(JSON.stringify([state.buildId, state.version, Object.keys(state.frozenHalves || {}), raw, SP_.LAYOUT]));
}

/** The status line exists only in the new Rules tab. */
function SP_status_(sh, text) { if (sh && SP_isTable_(sh)) sh.getRange('A2').setValue(text); }

function SP_run_(K, force) {
  var props = PropertiesService.getScriptProperties(), busy = Number(props.getProperty(K.busy) || 0);
  if (busy && Date.now() - busy < 6 * 60 * 1000) {
    if (!force) SP_queue_(60);
    return SP_.RUNNING;
  }
  props.setProperty(K.busy, String(Date.now()));
  var ss = null;
  try {
    var state = loadState_();
    if (!hasMaster_(state)) return 'No master data yet.';
    ss = SpreadsheetApp.openById(K.id);
    SP_rulesUpgrade_(K, ss.getSheetByName(SP_.RULES));
    var raw = SP_rulesIn_(ss), key = SP_key_(state, raw), ruleSh = ss.getSheetByName(SP_.RULES);
    if (!force && props.getProperty(K.prop) === key) { SP_status_(ruleSh, 'Up to date, checked ' + JP_stamp_()); return 'Nothing changed.'; }

    var problems = [], extra = WT_extraHistory_(state, problems), idx = SP_new_(K);
    (state.masterParts || []).forEach(function (id) { SP_add_(idx, state.headers, readJsonFile_(id).rows); });
    if (extra) extra(function (h, rows) { SP_add_(idx, h, rows); });
    if (!idx.last) return 'No dated rows in the master data.';

    var last = WT_mi_(idx.last), rules = SP_rules_(raw, last), why = rules.error;
    if (!why) {   // never overwrite with less when a month is missing or an archive file cannot be read
      var frozen = state.frozenHalves || {}, miss = rules.need.filter(function (m) {
        return m <= last && (!idx.have[m] || (problems.length && Object.keys(frozen).some(function (k) {
          return m >= WT_mi_(frozen[k].start) && m <= WT_mi_(frozen[k].end);
        })));
      }).sort(function (a, b) { return a - b; });
      if (miss.length) why = miss.map(WT_mlab_).join(', ') + ' could not be read. Tried again every hour' + (problems.length ? '. Reason: ' + problems[0].slice(0, 200) : '');
    }
    if (why) {
      SP_status_(ruleSh, 'NOT UPDATED, last good numbers kept: ' + why);
      props.deleteProperty(K.prop);
      console.warn(K.name + ': ' + why);
      return why;
    }
    ruleSh = SP_rulesLayout_(K, ss);
    var lists = SP_ruleLists_(ruleSh, idx), zones = SP_build_(idx, rules), count = SP_writeAll_(K, ss, zones, rules, idx.last, lists);
    SP_status_(ruleSh, 'Updated ' + JP_stamp_() + ' | GR PNL data up to ' + WT_dmy_(idx.last) + ' | ' + count.rows + ' ' + K.many + ' on ' + count.tabs + ' zone tabs' +
      (count.left ? ' | ' + count.left + ' typed target(s) belong to ' + K.many + ' that are not in the list now; they come back with the ' + K.one : ''));
    props.setProperty(K.prop, key);
    try { SP_listen_(K); } catch (e) { console.warn(K.name + ' edit trigger: ' + e.message); }
    if (JSON.stringify(SP_rulesIn_(ss)) !== JSON.stringify(raw)) SP_queue_(60);   // rules edited meanwhile
    return 'Updated: ' + count.rows + ' ' + K.many + ' on ' + count.tabs + ' zone tabs, data up to ' + WT_dmy_(idx.last) + '.';
  } catch (e) {
    try { SP_status_(ss.getSheetByName(SP_.RULES), 'NOT UPDATED: ' + e.message); } catch (x) { /* no access */ }
    throw e;
  } finally {
    try { var t = SP_ruleCell_(ss.getSheetByName(SP_.RULES), 'now'); if (t && t.getValue() === true) t.setValue(false); } catch (x) { /* no access */ }
    props.deleteProperty(K.busy);
  }
}


/* ================================ numbers (pure, testable in Node) ================================ */

function SP_new_(K) { return { K: K, last: '', have: {}, seen: {}, by: {}, dest: WT_destMap_() }; }

function SP_contact_(v) {
  var s = typeof v === 'number' && isFinite(v) ? String(Math.round(v)) : WT_txt_(v).replace(/\.0+$/, '');
  if (/^(\d)\1{5,}$/.test(s)) return '';   // 9999999999 is no number
  return /^(0|-+|\.|na|n\.?\/?a\.?|null|nil|none|unspecified|not available)$/i.test(s) ? '' : s;
}

/** Destination group of a GR: Nepal, Bhutan, Bangladesh, North East or ''. */
function SP_place_(country, town, zone, dest) {
  var c = country || dest[town] || '';
  if (c === 'NEPAL') return 'Nepal';
  if (c === 'BHUTAN') return 'Bhutan';
  if (c === 'BANGLADESH') return 'Bangladesh';
  return WT_zone_(zone) === 'North East' ? 'North East' : '';
}

/** idx.by[key] = { id, tel, telDay, m: { month index: [[FTL / PTL, lane name, other party, destination, gr type, Rs]] } }. */
function SP_add_(idx, h, rows) {
  var ix = {
    gr: WT_colIn_(h, ['GR NO', 'GRNO']), d: WT_colIn_(h, ['GR DT', 'GR DATE']), z: WT_colIn_(h, ['BOOKING ZONE', 'ORIGIN ZONE']),
    ci: WT_colIn_(h, ['BOOKING CIRCLE', 'ORIGIN CIRCLE']), b: WT_colIn_(h, ['BOOKING BRANCH', 'ORIGIN BRANCH']),
    p: WT_colIn_(h, idx.K.party), c: WT_colIn_(h, idx.K.other), to: WT_colIn_(h, ['DESTINATION', 'DEST BRANCH']),
    dz: WT_colIn_(h, ['DESTINATION ZONE', 'DEST ZONE']), dc: WT_colIn_(h, ['DESTINATION COUNTRY', 'DEST COUNTRY', 'DESTCOUNTRY']),
    lt: WT_colIn_(h, ['LOAD TYPE', 'LOADTYPE']), pay: WT_colIn_(h, ['GR TYPE', 'GRTYPE']), tf: WT_colIn_(h, ['TOTAL FREIGHT']),
    tel: WT_colIn_(h, idx.K.tel)
  };
  if (ix.d < 0 || ix.p < 0 || ix.tf < 0 || ix.z < 0) return;
  var ho = WT_hoCols_(h);
  rows.forEach(function (r) {
    var d = r[ix.d];
    if (typeof d !== 'string' || d.length < 10 || WT_hoRow_(r, ho)) return;
    var gr = ix.gr >= 0 ? WT_txt_(r[ix.gr]).replace(/\.0$/, '') : '';
    if (gr) { if (idx.seen[gr]) return; idx.seen[gr] = 1; }   // a half-year both in the master and in the archive
    var day = d.slice(0, 10), m = WT_mi_(d), p = WT_up_(r, ix.p);
    if (day > idx.last) idx.last = day;
    idx.have[m] = 1;
    if (!p) return;
    var id = [WT_up_(r, ix.z), WT_up_(r, ix.ci), WT_up_(r, ix.b), p], k = JP_id_(id);
    var o = idx.by[k] || (idx.by[k] = { id: id, tel: '', telDay: '', m: {} });
    var tel = ix.tel >= 0 ? SP_contact_(r[ix.tel]) : '';
    if (tel && day >= o.telDay) { o.tel = tel; o.telDay = day; }
    var t = WT_lt_(ix.lt >= 0 ? r[ix.lt] : '') === 'FTL' ? 'FTL' : 'PTL', to = WT_up_(r, ix.to);
    var place = SP_place_(WT_up_(r, ix.dc), to, WT_up_(r, ix.dz), idx.dest);
    (o.m[m] || (o.m[m] = [])).push([t, place ? place + ' ' + t : '', WT_up_(r, ix.c), to, WT_up_(r, ix.pay), WT_n_(r[ix.tf])]);
  });
}

/** raw: SP_rulesIn_(). last: month index of the newest data. */
function SP_rules_(raw, last) {
  var num = function (v) { var s = String(v).replace(/[,\s]/g, ''); return s && isFinite(s) ? Number(s) : NaN; };
  var top = /^all$/i.test(raw.top) ? Infinity : num(String(raw.top).replace(/^top/i, ''));
  var R = { top: top, sort: SP_.SORTS.indexOf(raw.sort), ftl: num(raw.ftl), ltl: num(raw.ltl), names: Math.max(1, Math.floor(num(raw.names)) || 3), lanes: {} };
  SP_.LANES.forEach(function (x) { if (/^yes$/i.test(raw.lanes[x[0]])) R.lanes[x[0]] = 1; });
  R.to = JP_month_(raw.to, last);
  R.from = JP_month_(raw.from, R.to);
  R.m = [JP_month_(raw.m1, last), JP_month_(raw.m2, last)];
  R.tm = JP_month_(raw.tm, last + 12);
  if (!(R.top >= 1)) R.error = '"How many" is not clear, choose for example Top 20';
  else if (R.sort < 0) R.error = '"Rank and sort by" is not clear';
  else if (isNaN(R.ftl) || isNaN(R.ltl)) R.error = 'the FTL or PTL limit is not a number';
  else if (R.to < 0 || R.from < 0 || R.from > R.to) R.error = 'the from / to months of the average are not clear';
  else if (R.m[0] < 0 || R.m[1] < 0 || R.tm < 0) R.error = 'a business month or the target month is not clear';
  if (R.error) return R;
  R.need = R.m.slice();
  for (var m = R.from; m <= R.to; m++) if (R.need.indexOf(m) < 0) R.need.push(m);
  return R;
}

/** { zone name: [{ key, row: values of A:W, notes: [consignee, FTL lane, PTL lane] }] }, ranked and cut to the top N. */
function SP_build_(idx, R) {
  var n = R.to - R.from + 1, zones = {}, lacs = function (v) { return Math.round(v) / 100000; };
  Object.keys(idx.by).forEach(function (key) {
    var o = idx.by[key], z = WT_zone_(o.id[0]);
    if (z === 'UNSPECIFIED') return;
    var sum = { FTL: 0, PTL: 0 }, lane = {}, mon = [0, 0], orders = 0, type = {}, any = false;
    R.need.forEach(function (m) {
      (o.m[m] || []).forEach(function (g) {
        any = true;
        for (var i = 0; i < 2; i++) if (m === R.m[i]) mon[i] += g[5];
        if (m < R.from || m > R.to) return;
        sum[g[0]] += g[5]; type[g[0]] = 1; orders++;
        if (g[1]) lane[g[1]] = (lane[g[1]] || 0) + g[5];
      });
    });
    if (!any) return;
    var total = sum.FTL + sum.PTL, pot = 0;
    if ((R.ftl > 0 || R.ltl > 0) && !(type.FTL && sum.FTL / n >= R.ftl) && !(type.PTL && sum.PTL / n >= R.ltl)) return;
    Object.keys(R.lanes).forEach(function (l) { pot += lane[l] || 0; });
    (zones[z] || (zones[z] = [])).push({ key: key, o: o, total: total, pot: pot, lane: lane, mon: mon, orders: orders });
  });
  Object.keys(zones).forEach(function (z) {
    var by = R.sort === 1 ? 'pot' : 'total', other = R.sort === 1 ? 'total' : 'pot';
    zones[z] = zones[z].sort(function (a, b) { return b[by] - a[by] || b[other] - a[other] || (a.key < b.key ? -1 : 1); })
      .slice(0, R.top === Infinity ? undefined : R.top).map(function (x) {
        var t = SP_texts_(x.o, R);
        return { key: x.key, notes: t.notes, row: x.o.id.concat([t.cells[0], x.o.tel, t.type, t.cells[1], t.cells[2], t.pay, lacs(x.total), lacs(x.total / n), Math.round(x.orders / n * 10) / 10],
          SP_.LANES.map(function (l) { return lacs(x.lane[l[0]] || 0); }), [lacs(x.pot), lacs(x.pot / n), lacs(x.mon[0]), lacs(x.mon[1])]) };
      });
  });
  return zones;
}

/** Consignees, lanes, load types and payment modes of one consignor over the months of the sheet, biggest first. */
function SP_texts_(o, R) {
  var cons = {}, lane = { FTL: {}, PTL: {} }, pay = {}, type = {};
  var add = function (x, k, v) { if (k) x[k] = (x[k] || 0) + v; };
  R.need.forEach(function (m) {
    (o.m[m] || []).forEach(function (g) { type[g[0]] = 1; add(cons, g[2], g[5]); add(lane[g[0]], g[3], g[5]); add(pay, g[4], g[5]); });
  });
  var big = function (x) { return Object.keys(x).sort(function (a, b) { return x[b] - x[a] || (a < b ? -1 : 1); }); };
  var lanes = function (t) { return big(lane[t]).map(function (d) { return o.id[2] + ' - ' + d; }); };
  var lists = [big(cons), lanes('FTL'), lanes('PTL')], paid = big(pay);
  if (paid.some(function (x) { return pay[x] > 0; })) paid = paid.filter(function (x) { return pay[x] > 0; });
  return {
    cells: lists.map(function (l) { return l.slice(0, R.names).join('\n') + (l.length > R.names ? '\n+' + (l.length - R.names) + ' more' : ''); }),
    notes: lists.map(function (l) { return l.length > R.names ? l.join('\n') : ''; }),
    type: Object.keys(type).sort().join(' + '), pay: paid.map(function (x) { return JP_.PAY[x] || x; }).join(' + ')
  };
}


/* ================================ tab Rules ================================ */

function SP_isTable_(sh) {
  if (!sh || sh.getMaxColumns() < 6) return false;
  var v = sh.getRange(SP_.RULE1 - 1, 1, 1, 6).getDisplayValues()[0];
  return v[0] === 'Rule' && v[1] === 'Choose here' && v[4] === 'Lane';
}

/** The value cell of a rule, null when it is not there. */
function SP_ruleCell_(sh, key) {
  if (!SP_isTable_(sh)) return null;
  for (var i = 0; i < SP_.RULE_ROWS.length; i++) if (SP_.RULE_ROWS[i][0] === key) return sh.getRange(SP_.RULE1 + i, 2);
  return null;
}

/** The rules as chosen; the start values while the sheet is not laid out yet. */
function SP_rulesIn_(ss) {
  var sh = ss.getSheetByName(SP_.RULES), raw = { lanes: {} }, table = SP_isTable_(sh), tz = ss.getSpreadsheetTimeZone();
  var v = table ? sh.getRange(SP_.RULE1, 1, SP_.RULE_ROWS.length, 6).getValues() : [];
  SP_.RULE_ROWS.forEach(function (x, i) {
    if (x[0] === 'now') return;
    var c = table ? v[i][1] : x[2];
    raw[x[0]] = c instanceof Date ? Utilities.formatDate(c, tz, 'yyyy-MM-dd') : WT_txt_(c);
  });
  SP_.LANES.forEach(function (x, i) { raw.lanes[x[0]] = table ? WT_txt_(v[i][5]) : x[1]; });
  return raw;
}

/** The first version of the table listed two more lanes (Bangladesh PTL, North East FTL) and started in Jun-26. */
function SP_rulesUpgrade_(K, sh) {
  var r = SP_.RULE1 + SP_.LANES.length;
  if (!SP_isTable_(sh) || sh.getRange(r, 5).getDisplayValue() !== 'Bangladesh PTL') return;
  sh.getRange(r, 5, 2, 2).clear().clearDataValidations();
  sh.getRange(SP_.RULE1, 3, SP_.RULE_ROWS.length, 1).setValues(SP_.RULE_ROWS.map(function (x) { return [SP_words_(K, x[3])]; }));
  if (SP_ruleCell_(sh, 'from').getDisplayValue() === 'Jun-26') SP_ruleCell_(sh, 'from').setValue('Apr-26');
}

/** Makes the tab Rules once. The tabs of the older version (pasted GR rows) are hidden, nothing of them is deleted. */
function SP_rulesLayout_(K, ss) {
  var old = ss.getSheetByName(SP_.RULES), C = DPA_.COLORS, n = SP_.RULE_ROWS.length, k = SP_.LANES.length, r1 = SP_.RULE1;
  if (SP_isTable_(old)) return old;
  if (old) old.setName(ss.getSheetByName(SP_.OLD_RULES) ? SP_.OLD_RULES + ' ' + Date.now() : SP_.OLD_RULES);
  var sh = ss.insertSheet(SP_.RULES, 0);
  sh.setHiddenGridlines(true);
  sh.getRange('A1').setValue('Rules: control all zone tabs here, change only the coloured cells').setFontSize(14).setFontWeight('bold').setFontColor(C.head);
  sh.getRange('A2').setFontColor(C.sub);
  sh.getRange(r1, 2, 7, 1).setNumberFormat('@');   // text, or Sheets turns Nov-26 into a date
  sh.getRange(r1, 1, n, 3).setValues(SP_.RULE_ROWS.map(function (x) { return [SP_words_(K, x[1]), x[2], SP_words_(K, x[3])]; }));
  sh.getRange(r1, 5, k, 2).setValues(SP_.LANES);
  DPA_grid_(sh.getRange(r1, 1, n, 3)).setVerticalAlignment('middle');
  DPA_grid_(sh.getRange(r1, 5, k, 2)).setVerticalAlignment('middle');
  sh.getRange(r1, 1, n, 1).setFontWeight('bold');
  sh.getRange(r1, 5, k, 1).setFontWeight('bold');
  sh.getRange(r1, 3, n, 1).setFontColor(C.sub).setWrap(true);
  sh.getRange(r1, 2, n, 1).setBackground(C.input).setFontWeight('bold').setHorizontalAlignment('center');
  sh.getRange(r1, 6, k, 1).setBackground(C.input).setFontWeight('bold').setHorizontalAlignment('center');
  sh.getRange(r1, 2, 2, 1).setBackground('#FFE08A');
  sh.getRange(r1 + 7, 2, 2, 1).setNumberFormat('##,##0');
  sh.getRange(r1 + n - 1, 2).insertCheckboxes();
  [230, 190, 520, 30, 170, 200].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  // the headings last: they are the sign that the table is complete
  DPA_head_(sh.getRange(r1 - 1, 1, 1, 3)).setValues([['Rule', 'Choose here', 'What it does']]);
  DPA_head_(sh.getRange(r1 - 1, 5, 1, 2)).setValues([['Lane', 'Count in Sugam Potential']]);
  return sh;
}

/** Puts the dropdowns in Rules and returns them for the zone tabs. */
function SP_ruleLists_(sh, idx) {
  var months = Object.keys(idx.have).map(Number).sort(function (a, b) { return b - a; }), next = [3, 2, 1].map(function (i) { return months[0] + i; });
  var rule = function (list, free) { return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(!!free).build(); };
  var recent = rule(months.slice(0, 24).map(WT_mlab_)), lists = { top: rule(SP_.TOPS, true), sort: rule(SP_.SORTS), from: recent, to: recent, m1: recent, m2: recent,
    tm: rule(next.concat(months.slice(0, 12)).map(WT_mlab_)) };
  Object.keys(lists).forEach(function (k) { SP_ruleCell_(sh, k).setDataValidation(lists[k]); });
  sh.getRange(SP_.RULE1, 6, SP_.LANES.length, 1).setDataValidation(rule(['Yes', 'No']));
  return lists;
}


/* ================================ zone tabs ================================ */

function SP_painted_(sh) {
  return sh.getMaxColumns() >= SP_.TYPED && sh.getMaxRows() >= SP_.HEAD && sh.getRange(SP_.HEAD - 1, SP_.TYPED).getDisplayValue() === SP_.SIGN;
}

/** Typed cells of a tab in the first layout (Rs, column W) are taken along; its numbers become Lacs. */
function SP_oldTyped_(sh, typed) {
  if (SP_painted_(sh) || sh.getMaxRows() < SP_.HEAD) return;
  var col = sh.getRange(SP_.HEAD - 1, 1, 1, sh.getMaxColumns()).getDisplayValues()[0].indexOf('You type') + 1, own = {};
  if (!col) return;
  JP_typedRows_(sh, SP_.FIRST, col, own);
  Object.keys(own).forEach(function (k) { if (typeof own[k][0] === 'number') own[k][0] /= 100000; typed[k] = own[k]; });
}

/** Lays a zone tab out once. A tab of the older version holds only formulas, so it is cleared first. */
function SP_layout_(K, sh) {
  if (SP_painted_(sh)) return;
  var C = DPA_.COLORS, T = SP_.TYPED, F = SP_.FIRST, all;
  if (sh.getFilter()) sh.getFilter().remove();
  DPA_fit_(sh, F + 1, T);
  all = sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns());
  all.breakApart();
  all.clearDataValidations();
  sh.clearConditionalFormatRules();
  sh.clear();
  sh.clearNotes();
  sh.setHiddenGridlines(true);
  sh.getRange('A1').setFontSize(14).setFontWeight('bold').setFontColor(C.head);
  sh.getRange('E1').setFontColor(C.sub);
  sh.getRange('A3').setFormula('="Total of the rows shown ("&SUBTOTAL(103,D' + F + ':D)&" ' + K.many + ')"');
  SP_.CONTROLS.forEach(function (x) { DPA_grid_(sh.getRange(x[0])).setNumberFormat('@').setBackground(x[1] === 'top' ? '#FFE08A' : C.input).setFontWeight('bold').setHorizontalAlignment('center'); });
  [['A2', 'How many ' + K.many + ':'], ['C2', 'Sort by:'], ['J2', 'From / to month:'], ['U2', 'Choose the month:']].forEach(function (x) {
    sh.getRange(x[0]).setValue(x[1]).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('right');
  });
  sh.getRange(2, 1, 1, T).setVerticalAlignment('middle');
  sh.setRowHeight(2, 32);
  sh.getRange(3, 11, 1, 14).setFormulas(['KLMNOPQRSTUVWX'.split('').map(function (c) { return '=SUBTOTAL(109,' + c + F + ':' + c + ')'; })]).setNumberFormat(SP_.LACS).setHorizontalAlignment('right');
  sh.getRange(3, 13).setNumberFormat(SP_.ORDERS);
  sh.getRange(3, 1, 1, T).setBackground(C.total).setFontWeight('bold');
  DPA_head_(sh.getRange(SP_.HEAD - 1, 1, 2, T));
  sh.getRange(SP_.HEAD - 1, 14, 2, 8).setBackground(SP_.COLORS.lane);
  sh.getRange(SP_.HEAD - 1, 22, 2, 2).setBackground(SP_.COLORS.month);
  ['A4:J4', 'K4:M4', 'N4:S4', 'T4:U4', 'V4:W4'].forEach(function (a) { sh.getRange(a).merge(); });
  [150, 140, 150, 240, 250, 115, 85, 210, 210, 125, 125, 125, 105, 100, 100, 100, 100, 100, 100, 130, 130, 105, 105, 130].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  sh.setFrozenRows(SP_.HEAD);
}

/** Headings and dropdowns that follow the rules. SP_.SIGN (a finished layout) comes with them. */
function SP_heads_(K, sh, name, R, last, lists, now) {
  var n = R.to - R.from + 1, span = WT_mlab_(R.from) + ' to ' + WT_mlab_(R.to), avg = '\n' + span + ' / ' + n + (n > 1 ? ' months' : ' month');
  sh.getRange('A1').setValue('Sugam Potential Business: ' + name.toUpperCase());
  sh.getRange('E1').setValue('Values in Rs Lacs | ' + (R.top === Infinity ? 'All ' + K.many : 'Top ' + R.top) + ' by ' + SP_.SORTS[R.sort] + ', highest first | GR PNL data up to ' + WT_dmy_(last) + ' | Head Office left out');
  SP_.CONTROLS.forEach(function (x) { sh.getRange(x[0]).setDataValidation(lists[x[1]]).setValue(now[x[1]]); });
  sh.getRange('A4').setValue('Customer details');
  sh.getRange('K4').setValue('All business (Rs Lacs)');
  sh.getRange('N4').setValue('Sugam lanes, ' + span + ' (Rs Lacs)');
  sh.getRange('T4').setValue('Sugam Potential (Rs Lacs)');
  sh.getRange('V4').setValue('Monthly business (Rs Lacs)');
  sh.getRange(SP_.HEAD, 1, 1, SP_.TYPED).setNumberFormat('@').setValues([['Zone', 'Circle', 'Branch', K.Party, K.Other, K.Party + ' Contact Number', 'FTL/PTL', 'FTL Lane', 'PTL Lane', 'Payment Mode',
    'Total Business\n' + span, 'Avg Business' + avg, 'Orders per month'].concat(SP_.LANES.map(function (l) { return l[0] + (R.lanes[l[0]] ? '' : ' (not counted)'); }),
    ['Sugam Potential Business\n' + span, 'Sugam Potential Average' + avg, 'Business ' + WT_mlab_(R.m[0]), 'Business ' + WT_mlab_(R.m[1]), WT_mlab_(R.tm).slice(0, 3) + ' Business Target'])]);
  sh.getRange(SP_.HEAD - 1, SP_.TYPED).setValue(SP_.SIGN);
}

function SP_storeRead_(ss) {
  var sh = ss.getSheetByName(SP_.STORE), out = {};
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) { if (r[0]) out[r[0]] = JSON.parse(r[1]); });
  return out;
}
function SP_storeWrite_(ss, map) {
  var sh = ss.getSheetByName(SP_.STORE) || ss.insertSheet(SP_.STORE, ss.getSheets().length);
  var rows = [['Key (typed cells of consignors not in the list now)', 'Cells']].concat(Object.keys(map).sort().map(function (k) { return [k, JSON.stringify(map[k])]; }));
  DPA_fit_(sh, rows.length, 2);
  sh.getRange('A:B').setNumberFormat('@');
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
  if (sh.getLastRow() > rows.length) sh.getRange(rows.length + 1, 1, sh.getLastRow() - rows.length, 2).clearContent();
  if (!sh.isSheetHidden()) sh.hideSheet();
}

/** Writes every zone tab. Returns { tabs, rows, left: typed rows whose consignor is not in a list }. */
function SP_writeAll_(K, ss, zones, R, last, lists) {
  var names = SP_.ZONES.concat(Object.keys(zones).filter(function (z) { return SP_.ZONES.indexOf(z) < 0; }).sort());
  var typed = SP_storeRead_(ss), had = JSON.stringify(typed), out = { tabs: names.length, rows: 0, left: 0 };
  names.forEach(function (z, i) {
    var name = z + ' Zone', sh = ss.getSheetByName(name) || ss.insertSheet(name, i + 1);
    SP_oldTyped_(sh, typed);
    if (JSON.stringify(typed) !== had) { SP_storeWrite_(ss, typed); had = JSON.stringify(typed); }   // before the layout clears the tab
    SP_layout_(K, sh);
    var list = zones[z] || [], before = JP_typedRows_(sh, SP_.FIRST, SP_.TYPED, typed);
    if (JSON.stringify(typed) !== had) { SP_storeWrite_(ss, typed); had = JSON.stringify(typed); }   // a run that stops half way must not lose a target
    SP_heads_(K, sh, name, R, last, lists, SP_rulesIn_(ss));   // the rules of this moment: one may have been changed meanwhile
    SP_write_(sh, list, typed, before);
    out.rows += list.length;
  });
  var shown = {};
  Object.keys(zones).forEach(function (z) { zones[z].forEach(function (x) { shown[x.key] = 1; }); });
  Object.keys(typed).forEach(function (k) { if (shown[k]) delete typed[k]; });
  if (JSON.stringify(typed) !== had) SP_storeWrite_(ss, typed);
  out.left = Object.keys(typed).length;
  K.oldTabs.concat(SP_.OLD_RULES).forEach(function (n) { var sh = ss.getSheetByName(n); if (sh && !sh.isSheetHidden()) sh.hideSheet(); });
  return out;
}

/** The rows and their typed cells go in with one call, so a target can never end up next to another consignor. */
function SP_write_(sh, list, typed, before) {
  var F = SP_.FIRST, T = SP_.TYPED, n = list.length, w = before.width, old = Math.max(before.keys.length, 0), C = DPA_.COLORS, formulas = [];
  list.forEach(function (x) { if (typed[x.key]) w = Math.max(w, typed[x.key].length); });
  DPA_fit_(sh, F + Math.max(n, 1), T + w - 1);
  if (n) {
    var vals = list.map(function (x, i) {
      var c = typed[x.key] || [], row = x.row.slice();
      for (var j = 0; j < w; j++) {
        var y = c[j] === undefined ? '' : c[j];
        if (y && y.f) { formulas.push([i, j, y.f]); y = ''; } else if (y && y.d) y = new Date(y.d);
        row.push(y);
      }
      return row;
    });
    sh.getRange(F, 1, n, 10).setNumberFormat('@');   // names and phone numbers stay text
    sh.getRange(F, 1, n, T + w - 1).setValues(vals);
    formulas.forEach(function (x) { sh.getRange(F + x[0], T + x[1]).setFormulaR1C1(x[2]); });
    sh.getRange(F, 5, n, 1).setNotes(list.map(function (x) { return [x.notes[0]]; }));
    sh.getRange(F, 8, n, 2).setNotes(list.map(function (x) { return x.notes.slice(1); }));
  } else sh.getRange(F, 1, 1, T + w - 1).clearContent().clearNote();
  var keep = F + Math.max(n, 1) - 1;
  if (old > Math.max(n, 1)) sh.getRange(keep + 1, 1, old - Math.max(n, 1), T + w - 1).clearContent().clearNote();
  if (sh.getMaxRows() > keep + 1) sh.deleteRows(keep + 2, sh.getMaxRows() - keep - 1);   // one empty row stays under the list
  if (sh.getMaxRows() > keep) sh.getRange(keep + 1, 1, 1, sh.getMaxColumns()).setBackground(null).setBorder(false, false, false, false, false, false);
  var rows = Math.max(n, 1);
  DPA_grid_(sh.getRange(F, 1, rows, T)).setVerticalAlignment('top').setBackground(null);
  sh.getRange(F, 1, rows, 10).setWrap(true);
  sh.getRange(F, 4, rows, 1).setFontWeight('bold');
  sh.getRange(F, 11, rows, 14).setNumberFormat(SP_.LACS).setHorizontalAlignment('right');
  sh.getRange(F, 13, rows, 1).setNumberFormat(SP_.ORDERS);
  sh.getRange(F, 20, rows, 2).setBackground(SP_.COLORS.pot).setFontWeight('bold');
  sh.getRange(F, T, rows, 1).setBackground(C.input);
  SP_filter_(sh, rows);
}

/** Filter arrows on the headings; what a reader has picked stays. */
function SP_filter_(sh, rows) {
  try {
    var f = sh.getFilter(), keep = [];
    if (f) {
      for (var c = 1; c <= SP_.TYPED; c++) { var x = f.getColumnFilterCriteria(c); if (x) keep.push([c, x.copy().build()]); }
      if (!keep.length && f.getRange().getNumRows() === rows + 1) return;
      f.remove();   // made again, so the hidden rows follow the new list
    }
    f = sh.getRange(SP_.HEAD, 1, rows + 1, SP_.TYPED).createFilter();
    keep.forEach(function (k) { f.setColumnFilterCriteria(k[0], k[1]); });
  } catch (e) { console.warn('Sugam Potential filter: ' + e.message); }
}
