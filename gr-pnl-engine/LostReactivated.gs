/**
 * LOSTREACTIVATED.GS
 * ------------------
 * "Lost customers reactivated" Google Sheet, from the same master data the dashboard reads.
 *
 *   Lost customer (for a month M)  = a consignor with business before, but no GR in the 6 months before M
 *                                    (for Nov-26: no GR from May-26 to Oct-26, some business before May-26).
 *   Reactivated (in month M)       = a lost customer who books again in M (Date from / Date to narrow it).
 *   Reactivated %                  = reactivated / lost customers, zone-wise.
 *
 * One visible tab ("Tracker"): Month, Date from, Date to and Company at the top, then a zone summary and the
 * complete list of reactivated consignors (Zone, Branch, Consignor, last business date and amount before they
 * were lost, revival date, revival business). Everything is formulas over a hidden "data" tab, so a filter
 * change updates the tables at once.
 *
 * Consignor = consignor name inside its booking zone (two firms with the same name in two zones are two
 * customers). Zone = BOOKING ZONE, Branch = booking branch of the first revival GR. Amounts = TOTAL FREIGHT (Rs).
 * Head Office GRs are left out with the dashboard's rule (WT_isHo_).
 *
 * History: the engine master starts in Apr-26. Older months come from
 *   1. the engine's frozen half-year archives (WT_extraHistory_), and
 *   2. an optional history CSV in Drive (script property LR_HISTORY_FILE_ID, menu "Lost customers: set
 *      history file"), one row per consignor, zone and month:
 *      Consignor, Booking zone, Branch, Company, Month (yyyy-mm), Last date (yyyy-mm-dd), Total freight Rs.
 *   A history month is used only when the master / archive has no rows for that month.
 *
 * Refresh: with the other GR Reports (daily 9 AM trigger and "GR Reports > Refresh now", inside WT_run_),
 * or on its own from "GR Reports > Refresh Lost customers reactivated".
 */

var LR_ = {
  id: '1yY2h_kJhm3GivizZvFLGP5xmo9nptBA9QoFApjA7Ee8',
  title: 'Lost customers reactivated',
  GAP: 6,          // months without business = lost
  MONTHS: 6,       // months offered in the Month dropdown
  HOUR: 9,
  TAB: 'Tracker',
  DATA: 'data',
  PROP: 'LR_HISTORY_FILE_ID'
};


/* ================================ menu + triggers ================================ */

/** Menu: refresh only this sheet. */
function lostReactivatedUpdate() {
  var msg = LR_run_();
  WT_toast_(msg);
  return msg;
}

function lostReactivatedScheduled() { return LR_run_(); }

/** Menu: paste the Drive file ID (or link) of the history CSV. Blank = no history file. */
function lostReactivatedSetHistory() {
  var ui = SpreadsheetApp.getUi(), props = PropertiesService.getScriptProperties();
  var cur = props.getProperty(LR_.PROP) || '';
  var r = ui.prompt('Lost customers: history file',
    'Drive file ID or link of the history CSV (older months before the engine data).\n' +
    'Current: ' + (cur || 'none') + '\nLeave blank to remove it.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var v = String(r.getResponseText() || '').trim(), m = v.match(/[-\w]{25,}/);
  if (!v) { props.deleteProperty(LR_.PROP); ui.alert('History file removed.'); return; }
  if (!m) { ui.alert('That does not look like a Drive file ID or link.'); return; }
  try { DriveApp.getFileById(m[0]).getName(); } catch (e) { ui.alert('Cannot open that file: ' + e.message); return; }
  props.setProperty(LR_.PROP, m[0]);
  ui.alert('History file saved. Run "Refresh Lost customers reactivated" to use it.');
}

function LR_run_() {
  var props = PropertiesService.getScriptProperties(), busy = Number(props.getProperty('LR_RUNNING') || 0);
  if (busy && Date.now() - busy < 6 * 60 * 1000) return LR_.title + ': a refresh is already running.';
  props.setProperty('LR_RUNNING', String(Date.now()));
  try {
    var state = loadState_();
    if (!hasMaster_(state)) return 'No master data yet.';
    var parts = (state.masterParts || []).slice();
    var model = LR_build_(state.headers, function (each) {
      parts.forEach(function (id) { readJsonFile_(id).rows.forEach(each); });
    }, WT_extraHistory_(state), LR_historyRows_());
    if (!model.months.length) return LR_.title + ': not enough history for a lost-customer month yet.';
    LR_render_(model);
    return LR_.title + ': updated (data up to ' + WT_dmy_(model.lastDay) + ', history from ' + model.historyFrom + ').';
  } catch (err) {
    return LR_.title + ': FAILED (' + err.message + ')';
  } finally {
    props.deleteProperty('LR_RUNNING');
  }
}

/** Rows of the history CSV (header first), or null. */
function LR_historyRows_() {
  var id = PropertiesService.getScriptProperties().getProperty(LR_.PROP);
  if (!id) return null;
  try { return Utilities.parseCsv(DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8')); }
  catch (e) { return null; }   // unreadable: history is shorter, nothing else changes
}


/* ================================ numbers ================================ */

/**
 * Pure (no Apps Script calls), so it can be tested outside Apps Script.
 * eachRow(fn): master rows (arrays in `headers` order, ISO dates, raw Rs). extra: WT_extraHistory_ result or null.
 * hist: CSV rows (header first) or null.
 */
function LR_build_(headers, eachRow, extra, hist) {
  var ix = {
    d: WT_colIn_(headers, ['GR DT', 'GR DATE']), z: WT_colIn_(headers, ['BOOKING ZONE', 'ORIGIN ZONE']),
    br: WT_colIn_(headers, ['BOOKING BRANCH', 'ORIGIN']), co: WT_colIn_(headers, ['COMPANY']),
    p: WT_colIn_(headers, ['CONSIGNOR', 'CNGR']), tf: WT_colIn_(headers, ['TOTAL FREIGHT'])
  };
  if (ix.d < 0 || ix.p < 0) throw new Error('GR DT / CONSIGNOR column not found');
  var H = {}, meta = {}, gr = [], have = {}, last = '', first = null;
  var co_ = function (v) { return WT_txt_(v).toUpperCase() || 'UNSPECIFIED'; };
  var add = function (k, mi, d, rs, br, co) {
    var h = H[k]; if (!h) h = H[k] = {};
    var x = h[mi]; if (!x) x = h[mi] = { rs: 0, d: '', br: '', co: '' };
    x.rs += rs;
    if (d >= x.d) { x.d = d; x.br = br; x.co = co; }
    if (first == null || mi < first) first = mi;
  };
  var keyOf = function (p, zRaw) {
    var name = WT_txt_(p).toUpperCase(), z = WT_zone_(zRaw);
    if (!name) return null;
    var k = name + '\u0001' + z;
    if (!meta[k]) meta[k] = { p: name, z: z };
    return k;
  };
  var hoCols = WT_hoCols_(headers);
  eachRow(function (r) {
    var d = r[ix.d];
    if (typeof d !== 'string' || d.length < 10) return;
    if (WT_hoRow_(r, hoCols)) return;
    var k = keyOf(r[ix.p], ix.z >= 0 ? r[ix.z] : '');
    if (!k) return;
    d = d.slice(0, 10);
    var mi = WT_mi_(d), rs = WT_n_(ix.tf >= 0 ? r[ix.tf] : 0), br = WT_txt_(ix.br >= 0 ? r[ix.br] : ''), co = co_(r[ix.co]);
    if (d > last) last = d;
    have[mi] = 1;
    add(k, mi, d, rs, br, co);
    gr.push([mi, k, d, br, co, rs]);
  });
  if (!last) return { months: [] };
  var curI = WT_mi_(last);

  // frozen archive halves (months the engine no longer reads)
  var arch = {};
  if (extra) extra(function (h2, rows2) {
    var di = WT_colIn_(h2, ['GR DT', 'GR DATE']), pi = WT_colIn_(h2, ['CONSIGNOR', 'CNGR']);
    var zi = WT_colIn_(h2, ['BOOKING ZONE', 'ORIGIN ZONE']), bi = WT_colIn_(h2, ['BOOKING BRANCH', 'ORIGIN']);
    var ci = WT_colIn_(h2, ['COMPANY']), ti = WT_colIn_(h2, ['TOTAL FREIGHT']), ho2 = WT_hoCols_(h2);
    if (di < 0 || pi < 0) return;
    rows2.forEach(function (r) {
      var d = r[di];
      if (typeof d !== 'string' || d.length < 10 || WT_hoRow_(r, ho2)) return;
      d = d.slice(0, 10);
      var mi = WT_mi_(d);
      if (have[mi]) return;
      var k = keyOf(r[pi], zi >= 0 ? r[zi] : '');
      if (!k) return;
      arch[mi] = 1;
      add(k, mi, d, WT_n_(ti >= 0 ? r[ti] : 0), WT_txt_(bi >= 0 ? r[bi] : ''), co_(ci >= 0 ? r[ci] : ''));
    });
  });
  Object.keys(arch).forEach(function (m) { have[m] = 1; });

  // history CSV: Consignor, Booking zone, Branch, Company, Month, Last date, Total freight Rs
  if (hist && hist.length > 1) {
    var hh = hist[0];
    var c = {
      p: WT_colIn_(hh, ['Consignor']), z: WT_colIn_(hh, ['Booking zone']), br: WT_colIn_(hh, ['Branch']),
      co: WT_colIn_(hh, ['Company']), m: WT_colIn_(hh, ['Month']), d: WT_colIn_(hh, ['Last date']),
      rs: WT_colIn_(hh, ['Total freight Rs'])
    };
    if (c.p >= 0 && c.m >= 0 && c.d >= 0) {
      for (var i = 1; i < hist.length; i++) {
        var r = hist[i], d = String(r[c.d] || '').slice(0, 10);
        if (d.length < 10) continue;
        var mi = WT_mi_(d);
        if (have[mi]) continue;
        var z = c.z >= 0 ? r[c.z] : '';
        if (WT_isHo_(z) || (c.br >= 0 && WT_isHo_(r[c.br]))) continue;
        var k = keyOf(r[c.p], z);
        if (!k) continue;
        add(k, mi, d, WT_n_(c.rs >= 0 ? r[c.rs] : 0), WT_txt_(c.br >= 0 ? r[c.br] : ''), co_(c.co >= 0 ? r[c.co] : ''));
      }
    }
  }

  var G = LR_.GAP, months = [];
  for (var m = curI; m > curI - LR_.MONTHS; m--) if (m - G > first) months.push(m);   // needs data before the gap

  // revival GRs per month and consignor, in date order
  var byM = {};
  gr.forEach(function (g) {
    if (months.indexOf(g[0]) < 0) return;
    var o = byM[g[0]] || (byM[g[0]] = {});
    (o[g[1]] || (o[g[1]] = [])).push(g);
  });

  var lost = {}, rev = [], zones = {};
  months.forEach(function (m) {
    var lab = WT_mlab_(m), revM = byM[m] || {};
    Object.keys(H).forEach(function (k) {
      var h = H[k], lm = -1, gapHit = false;
      for (var key in h) {
        var mm = +key;
        if (mm >= m - G && mm < m) { gapHit = true; break; }
        if (mm < m - G && mm > lm) lm = mm;
      }
      if (gapHit || lm < 0) return;
      var x = h[lm], z = meta[k].z;
      zones[z] = (zones[z] || 0) + 1;
      var lk = lab + '\u0001' + z + '\u0001' + x.co;
      lost[lk] = (lost[lk] || 0) + 1;
      var list = revM[k];
      if (!list) return;
      list.sort(function (a, b) { return a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0; });
      var br0 = list[0][3];
      list.forEach(function (g) { rev.push([lab, z, g[4], meta[k].p, br0, g[2], g[5], x.d, x.rs]); });
    });
  });

  return {
    months: months.map(WT_mlab_), lastDay: last, historyFrom: first == null ? '' : WT_mlab_(first),
    zones: Object.keys(zones).sort(function (a, b) { return zones[b] - zones[a] || (a < b ? -1 : 1); }),
    lost: Object.keys(lost).map(function (k) { var p = k.split('\u0001'); return [p[0], p[1], p[2], lost[k]]; }),
    rev: rev
  };
}


/* ================================ sheet ================================ */

var LR_INR_ = '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0';

function LR_render_(model) {
  var ss = SpreadsheetApp.openById(LR_.id), C = WT_.COLORS, D = LR_.DATA;
  var sh = ss.getSheetByName(LR_.TAB);
  if (!sh) {
    var s0 = ss.getSheets()[0];
    if (ss.getSheets().length === 1 && s0.getLastRow() === 0 && s0.getName() !== D) { sh = s0; sh.setName(LR_.TAB); }
    else sh = ss.insertSheet(LR_.TAB, 0);
  }
  // keep what the reader picked, when it is still valid
  var pick = { m: model.months[0], c: 'Both', from: '', to: '' };
  if (sh.getLastRow() >= 2) {
    var old = sh.getRange('A2:H2').getDisplayValues()[0], oldV = sh.getRange('A2:H2').getValues()[0];
    if (old[0] === 'Month' && model.months.indexOf(old[1]) >= 0) pick.m = old[1];
    if (old[2] === 'Date from' && oldV[3] instanceof Date) pick.from = oldV[3];
    if (old[4] === 'Date to' && oldV[5] instanceof Date) pick.to = oldV[5];
    if (old[6] === 'Company' && /^(Parivahan|Express|Both)$/.test(old[7])) pick.c = old[7];
  }

  // hidden data tab: A Month · B Type · C Zone · D Company · E Consignor · F Branch · G Date · H Rs ·
  //                  I Last business date · J Last business amount · K Lost customers (LOST rows)
  var d = ss.getSheetByName(D) || ss.insertSheet(D);
  var iso = function (s) { return s ? new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) : ''; };
  var vals = [['Month', 'Type', 'Zone', 'Company', 'Consignor', 'Branch', 'Date', 'Revival Rs', 'Last business date', 'Last business Rs', 'Lost customers']];
  model.lost.forEach(function (x) { vals.push([x[0], 'LOST', x[1], x[2], '', '', '', '', '', '', x[3]]); });
  model.rev.forEach(function (x) { vals.push([x[0], 'REV', x[1], x[2], x[3], x[4], iso(x[5]), x[6], iso(x[7]), x[8], '']); });
  d.clear();
  WT_fit_(d, vals.length + 1, 11);
  d.getRange(1, 1, vals.length, 6).setNumberFormat('@');   // text, so "Nov-26" never turns into a date
  d.getRange(1, 7, vals.length, 1).setNumberFormat('dd-mm-yyyy');
  d.getRange(1, 9, vals.length, 1).setNumberFormat('dd-mm-yyyy');
  d.getRange(1, 1, vals.length, vals[0].length).setValues(vals);
  if (!d.isSheetHidden()) d.hideSheet();

  // most reactivated consignors in one month = rows the list can need
  var per = {};
  model.rev.forEach(function (x) { per[x[0] + '\u0001' + x[1] + '\u0001' + x[3]] = x[0]; });
  var cnt = {}; Object.keys(per).forEach(function (k) { cnt[per[k]] = (cnt[per[k]] || 0) + 1; });
  var maxList = Math.max.apply(null, [10].concat(Object.keys(cnt).map(function (k) { return cnt[k]; })));

  var zones = model.zones, z0 = 6, zN = zones.length, totR = z0 + zN, listTitle = totR + 3, listTop = listTitle + 1;
  sh.clear();
  sh.clearConditionalFormatRules();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations();
  sh.setHiddenGridlines(true);
  WT_fit_(sh, listTop + maxList + 5, 10);

  // rows 1-3: title, filters, notes
  sh.getRange('A1').setValue(LR_.title).setFontSize(14).setFontWeight('bold').setFontColor(C.head);
  sh.getRange('A2:H2').setNumberFormat('@');
  sh.getRange('D2').setNumberFormat('dd-mm-yyyy');
  sh.getRange('F2').setNumberFormat('dd-mm-yyyy');
  sh.getRange('A2:H2').setValues([['Month', pick.m, 'Date from', pick.from, 'Date to', pick.to, 'Company', pick.c]]);
  var box = function (rg) {
    return rg.setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('center')
      .setBorder(true, true, true, true, false, false, '#9AA0A6', SpreadsheetApp.BorderStyle.SOLID);
  };
  box(sh.getRange('B2').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(model.months, true).setAllowInvalid(false).build()));
  box(sh.getRange('H2').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Both', 'Parivahan', 'Express'], true).setAllowInvalid(false).build()));
  ['D2', 'F2'].forEach(function (a) {
    box(sh.getRange(a).setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).build()));
  });
  ['A2', 'C2', 'E2', 'G2'].forEach(function (a) { sh.getRange(a).setFontColor(C.sub).setHorizontalAlignment('right'); });
  sh.getRange('A3').setValue('Data up to').setFontColor(C.sub).setHorizontalAlignment('right');
  sh.getRange('B3').setValue(WT_dmy_(model.lastDay)).setFontColor(C.sub);
  sh.getRange('C3').setValue('Lost = consignor with business before, but no GR in the ' + LR_.GAP + ' months before the selected month. ' +
    'Reactivated = lost consignor who booked in the month (Date from / Date to narrow it; blank = whole month). ' +
    'Consignor = name within its booking zone. Head Office excluded. History from ' + model.historyFrom + '.')
    .setFontColor(C.sub).setFontSize(9);

  // zone summary
  var co = 'IF($H$2="Both","*",UPPER($H$2))';
  var crit = function (zc) { return D + '!$A:$A,$B$2,' + D + '!$D:$D,' + co + ',' + D + '!$C:$C,' + zc; };
  var dates = D + '!$G:$G,">="&N($D$2),' + D + '!$G:$G,"<="&IF($F$2="",2958465,$F$2)';
  sh.getRange('A4').setValue('Zone summary').setFontWeight('bold').setFontColor(C.head);
  sh.getRange(5, 1, 1, 5).setValues([['Zone', 'Lost customers\n(start of month)', 'Reactivated', 'Reactivated %', 'Revival business\n(Rs Lacs)']]);
  if (zN) {
    sh.getRange(z0, 1, zN, 1).setValues(zones.map(function (z) { return [z]; }));
    sh.getRange(z0, 2, zN, 4).setFormulas(zones.map(function (z, i) {
      var zc = '$A' + (z0 + i);
      return [
        '=SUMIFS(' + D + '!$K:$K,' + D + '!$B:$B,"LOST",' + crit(zc) + ')',
        '=COUNTUNIQUEIFS(' + D + '!$E:$E,' + D + '!$B:$B,"REV",' + crit(zc) + ',' + dates + ')',
        '=IFERROR(C' + (z0 + i) + '/B' + (z0 + i) + ',0)',
        '=SUMIFS(' + D + '!$H:$H,' + D + '!$B:$B,"REV",' + crit(zc) + ',' + dates + ')/100000'
      ];
    }));
  }
  var last = totR - 1;
  sh.getRange(totR, 1, 1, 5).setFormulas([['Total', '=SUM(B' + z0 + ':B' + last + ')', '=SUM(C' + z0 + ':C' + last + ')',
    '=IFERROR(C' + totR + '/B' + totR + ',0)', '=SUM(E' + z0 + ':E' + last + ')']]);
  sh.getRange(totR, 1).setValue('Total');
  sh.getRange(5, 1, 1, 5).setBackground(C.head).setFontColor(C.headText).setFontWeight('bold').setWrap(true)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.setRowHeight(5, 40);
  sh.getRange(z0, 1, zN + 1, 5).setBorder(true, true, true, true, true, true, C.line, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(z0, 2, zN + 1, 4).setHorizontalAlignment('right');
  sh.getRange(z0, 2, zN + 1, 2).setNumberFormat('#,##0');
  sh.getRange(z0, 4, zN + 1, 1).setNumberFormat('0.0%').setFontWeight('bold');
  sh.getRange(z0, 5, zN + 1, 1).setNumberFormat('#,##0.00');
  sh.getRange(totR, 1, 1, 5).setBackground(C.total).setFontWeight('bold');

  // complete list (QUERY over the data tab, one row per consignor)
  sh.getRange(listTitle, 1).setFormula('="Reactivated consignors (complete list): "&TEXT(C' + totR + ',"#,##0")&" in "&$B$2');
  sh.getRange(listTitle, 1).setFontWeight('bold').setFontColor(C.head);
  var q = '"select C, F, E, I, J, min(G), sum(H), count(G) where A = \'"&$B$2&"\' and B = \'REV\'"' +
    '&IF($H$2="Both",""," and D = \'"&UPPER($H$2)&"\'")' +
    '&IF($D$2="",""," and G >= date \'"&TEXT($D$2,"yyyy-mm-dd")&"\'")' +
    '&IF($F$2="",""," and G <= date \'"&TEXT($F$2,"yyyy-mm-dd")&"\'")' +
    '&" group by C, F, E, I, J order by C, sum(H) desc' +
    ' label C \'Zone\', F \'Branch\', E \'Consignor\', I \'Last business date (before lost)\',' +
    ' J \'Last business Rs (that month)\', min(G) \'Revival date\', sum(H) \'Revival business Rs\', count(G) \'Revival GRs\'"';
  sh.getRange(listTop, 1).setFormula('=IFERROR(QUERY(' + D + '!$A$2:$K,' + q + ',0),"No reactivated consignors for these filters")');
  sh.getRange(listTop, 1, 1, 8).setBackground(C.head).setFontColor(C.headText).setFontWeight('bold').setWrap(true)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.setRowHeight(listTop, 40);
  var body = sh.getRange(listTop + 1, 1, maxList, 8);
  body.setBorder(true, true, true, true, true, true, C.line, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(listTop + 1, 4, maxList, 1).setNumberFormat('dd-mm-yyyy').setHorizontalAlignment('center');
  sh.getRange(listTop + 1, 5, maxList, 1).setNumberFormat(LR_INR_);
  sh.getRange(listTop + 1, 6, maxList, 1).setNumberFormat('dd-mm-yyyy').setHorizontalAlignment('center');
  sh.getRange(listTop + 1, 7, maxList, 1).setNumberFormat(LR_INR_).setFontWeight('bold');
  sh.getRange(listTop + 1, 8, maxList, 1).setNumberFormat('#,##0');

  sh.setColumnWidth(1, 120); sh.setColumnWidth(2, 150); sh.setColumnWidth(3, 300);
  [4, 5, 6, 7, 8].forEach(function (j) { sh.setColumnWidth(j, 120); });
  sh.setFrozenRows(3);
  ss.setActiveSheet(sh);
  SpreadsheetApp.flush();
}
