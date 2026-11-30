/**
 * WEEKLYTRACKERS.GS
 * -----------------
 * Three simple weekly trackers, written into three Google Sheets from the same master data the
 * dashboard reads (engine JSON):
 *
 *   1. FTL bookings below GP level   zone-wise, week by week: below-GP FTL GRs / all FTL GRs
 *   2. LTL Yield                     zone-wise, week by week: Basic and Total yield (Rs/kg),
 *                                    Company dropdown: Parivahan / Express / Both
 *   3. NBD Revenue Tracker           zone-wise, week by week: NBD revenue (Rs Lacs), NBD parties,
 *                                    lost customers, reactivated customers and reactivated %
 *
 * Each sheet has ONE visible tab ("Tracker"): Month and Week dropdowns at the top, one zone-wise
 * table. The table is formulas over a hidden "data" tab, so changing a dropdown updates it at once.
 * Only the ongoing month and the last month are kept in the sheets (they stay light).
 *
 * Weeks: W1 = 1-7, W2 = 8-14, W3 = 15-21, W4 = 22-28, W5 = 29 to month end (same as the dashboard).
 * Zone = BOOKING ZONE. Load type SML is LTL.
 * GP = TOTAL FREIGHT - NET COSTING (TOTAL EXPENSE when NET COSTING is not in the data), as the dashboard.
 * FTL GP thresholds by destination country: Domestic 10%, Nepal 18%, Bangladesh 24%, Bhutan 28%.
 * NBD = the dashboard's rule: a consignor with no GR in the previous 6 months (Pan India).
 *   Reactivated = an NBD consignor who did give business before those 6 months (a lost customer
 *   who came back). Lost customers = consignors with business before, but none in the last 6 months,
 *   at the start of the month. Reactivated % = reactivated / lost customers.
 *
 * Refresh: every day at 9 AM (menu GR PNL Engine > GR Reports > Turn on daily 9 AM refresh), and any
 * time from the menu "GR Reports > Refresh now" or by ticking the "Refresh now" box on a tracker sheet.
 * The account that owns the engine needs Editor access to the three sheets.
 */

var WT_ = {
  TZ: 'Asia/Kolkata',
  HOUR: 9,
  NBD_GAP: 6,                  // months without business = lost / NBD (dashboard default)
  THRESHOLDS: { INDIA: 10, NEPAL: 18, BANGLADESH: 24, BHUTAN: 28 },
  TAB: 'Tracker',
  DATA: 'data',
  SHEETS: {
    ftl: { id: '1dXpOPOyqDtRmBfC27Lnkm34wLGNgw054EQbDACmbgSo', title: 'FTL bookings below GP level' },
    ltl: { id: '1mVCvOhuwcx2L8N9SFnYRXjwnMbImOTGstAXcGm7DNdw', title: 'LTL Yield' },
    nbd: { id: '1mg16dVjEC6sfy67n-Owj2XBfZup5owBzEXe5X1bs1tA', title: 'NBD Revenue Tracker' }
  },
  COLORS: { head: '#0B2545', head2: '#123A68', headText: '#FFFFFF', total: '#E8EEF6', line: '#D9DEE7',
            sub: '#6B7280', good: '#1A7F42', bad: '#C0392B', ctl: '#EAF3FC' }
};
var WT_WEEKS_ = ['W1', 'W2', 'W3', 'W4', 'W5'];
var WT_MON_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var WT_DEST_COUNTRY_ = {
  NEPAL: ["ABHUKHAIRENI", "ADARSH NAGAR", "AMLEKHGANJ", "BAGLUNG", "BAGMATI ZONE", "BALAJU", "BALUWATAR", "BANDIPUR", "BANEPA", "BANKA", "BANKEY", "BANSGADHI", "BARA", "BARAHATHAWA", "BARDGHAT", "BARDHIAH", "BARDIVASH", "BARDIYA", "BARGACHHI", "BASANTAPUR", "BHAIRAHAWA", "BHAIRAWA-CUSTOM", "BHAKTAPUR", "BHARATPUR (NP)", "BHATBHATENI", "BIRATNAGAR", "BIRATNAGAR TO", "BIRENDRA NAGAR", "BIRGUNJ", "BIRGUNJ TO", "BIRPUR NEPAL", "BIRTAMODE", "BUTWAL", "CHABAHIL", "CHANDRAUTA", "CHHATAPIPRA", "CHITWAN", "CHITWOR-NP", "CHORNI", "DAMAK", "DAMAULI", "DAMKAULI", "DANG", "DANG (BARHNI)", "DHADING (NP)", "DHALKEBAR", "DHALKEWARE", "DHANGADHI", "DHANGURHI-BHANSAR", "DHANGURI", "DHANUSHA", "DHARAN", "DUHABI", "DUMKIBAS", "GAINDAKOT", "GAIRIDHARA", "GALESHWAR", "GANDAKI", "GARUDA", "GAURADAHA", "GAUSHALA", "GHANTAGHAR", "GHORAHI", "GORKHA", "GULARIYA", "GULMI", "HARIYON", "HATIYA", "HETAUDA", "HETAUDA TO", "ITAHARA", "ITAHARI", "JALESHWAR", "JALESHWAR (NP)", "JANAKPUR", "JANAKPUR DHAM", "JANAKPURDHAM", "JEETPUR", "JHAPA", "KAILALI", "KAKARBHITTA", "KAKARBHITTA WRONG", "KALANKI", "KAMALADI", "KANCHANPUR", "KAPILVASTU", "KAPILVASTU (BARHNI)", "KASKI", "KATHMANDU", "KATHMANDU TO", "KAVRE", "KHANAR", "KHANDBARI", "KOHALPUR", "KOTESHWOR", "KOTHIWAHA", "KRISHANA NAGAR", "KURINTAR", "LAHAN", "LALBANDI", "LALITPUR", "LIPANIMAL", "LUMBINI", "MADI", "MAHENDRANAGAR", "MAHOTTARI", "MAKWANPUR", "MALANGWA", "MECHI", "MECHI NAGAR", "MIRCHAIYA", "MORANG", "MUKUNDAPUR", "MUSTANG (N)", "NARAINGHAT", "NARAINGHAT TO", "NARAYAN GARH", "NARAYANI", "NAWALPARASI", "NAWALPUR", "NAXAL", "NEPALGANJ", "NUWAKOT", "PADSARI", "PALPA", "PANAUTI", "PANCHKHAL", "PARASI", "PARSA", "PARVANI PUR", "PARWANIPUR", "PATHARI", "POKHARIA", "POKHRA", "POKHRA TO", "RAHUGHAT", "RAMGADHWA", "RAMNAGAR-NEPAL", "RAMPUR-TOKNI", "RAUTAHAT", "ROLPA (NEPAL)", "RUPANDEHI", "SAMAKHUSI", "SAPTARI", "SARLAHI", "SHIVNAGAR", "SHREEPUR", "SIDDHARTHA NAGAR (NEPAL)", "SIMARA", "SIMRA", "SINDHUPAL CHOWK", "SIRAHA MIRCHAYA", "SIRHA", "SOLUKHUMBU", "SUNSARI", "SUNWAL (NP)", "SURKHET", "SYANGJA", "TANAHUN", "THAPATHALI-NP", "TILOTTAMA", "TRIPURESHWAR", "UDAYAPUR (NEPAL)"],
  BHUTAN: ["BAJO", "BHUMTHANG", "CHANGZAMTOG", "CHUKHA", "DAMSIBU", "DHAMDARA", "GELPHU", "GOMTU", "JIGMELING", "MONGAR", "NANGLAM", "NGANGLAM", "PARO", "PASAKHA", "PHODRANG", "PHUNTSHOLLING", "PUNAKHA", "PUNATSANGCHHU", "SAMDRUP JONGKHAR", "SAMTSE", "SARPANG", "THIMPU", "TRASHIGANG", "TRASHIYANGTSE", "TSIRANG", "WANGDUE"],
  BANGLADESH: ["BENAPOLE", "DHAKA", "GAZIPUR (BANGLADESH)", "HABIGANJ", "NARAYANGANJ", "SONAMOSJID"]
};


/* ================================ menu + triggers ================================ */

function WT_menu_(ui) {
  return ui.createMenu('GR Reports')
    .addItem('Refresh now', 'weeklyTrackersUpdate')
    .addItem('Turn on daily 9 AM refresh', 'weeklyTrackersOn')
    .addItem('Turn off daily refresh', 'weeklyTrackersOff');
}

/** Installs the daily 9 AM refresh and the "Refresh now" tick box on each tracker sheet, then refreshes. */
function weeklyTrackersOn() {
  removeTriggers_('weeklyTrackersScheduled');
  removeTriggers_('weeklyTrackersOnEdit');
  ScriptApp.newTrigger('weeklyTrackersScheduled').timeBased().atHour(WT_.HOUR).nearMinute(0).everyDays(1)
    .inTimezone(WT_.TZ).create();
  Object.keys(WT_.SHEETS).forEach(function (k) {
    ScriptApp.newTrigger('weeklyTrackersOnEdit').forSpreadsheet(WT_.SHEETS[k].id).onEdit().create();
  });
  return weeklyTrackersUpdate();
}

function weeklyTrackersOff() {
  removeTriggers_('weeklyTrackersScheduled');
  removeTriggers_('weeklyTrackersOnEdit');
  WT_toast_('GR Reports: daily refresh is off.');
}

function weeklyTrackersScheduled() { return WT_run_('auto'); }

/** Menu: refresh all three sheets now. */
function weeklyTrackersUpdate() {
  var msg = WT_run_('manual');
  WT_toast_(msg);
  return msg;
}

/** Tick box "Refresh now" (cell B3) on any tracker sheet. */
function weeklyTrackersOnEdit(e) {
  try {
    var r = e && e.range;
    if (!r || r.getSheet().getName() !== WT_.TAB || r.getA1Notation() !== 'B3' || r.getValue() !== true) return;
    r.getSheet().getRange('C3').setValue('Refreshing… (about 1 minute)');
    SpreadsheetApp.flush();
    WT_run_('manual');
  } catch (err) {
    try { e.range.getSheet().getRange('C3').setValue('Refresh failed: ' + err.message); } catch (x) { /* ignore */ }
  }
}

function WT_toast_(msg) {
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'GR Reports', 8); } catch (e) { /* no UI */ }
}

function WT_run_(how) {
  // one run at a time (not the engine's lock, so an engine refresh never blocks this or the other way round)
  var props = PropertiesService.getScriptProperties(), busy = Number(props.getProperty('WT_RUNNING') || 0);
  if (busy && Date.now() - busy < 6 * 60 * 1000) return 'A refresh is already running.';
  props.setProperty('WT_RUNNING', String(Date.now()));
  try {
    var state = loadState_();
    if (!hasMaster_(state)) return 'No master data yet.';
    var parts = (state.masterParts || []).slice();
    var model = WT_build_(state.headers, function (each) {
      parts.forEach(function (id) { readJsonFile_(id).rows.forEach(each); });
    }, WT_extraHistory_(state));
    if (!model.cur) return 'No dated rows in the master data.';
    var stamp = Utilities.formatDate(new Date(), WT_.TZ, 'dd-MM-yyyy HH:mm');
    var notes = [];
    Object.keys(WT_.SHEETS).forEach(function (k) {
      try { WT_render_(k, model, stamp, how); notes.push(WT_.SHEETS[k].title + ': updated'); }
      catch (err) { notes.push(WT_.SHEETS[k].title + ': FAILED (' + err.message + ')'); }
    });
    return 'Data up to ' + WT_dmy_(model.lastDay) + '. ' + notes.join(' · ');
  } finally {
    props.deleteProperty('WT_RUNNING');
  }
}

/**
 * Consignor history from half-years that were moved out of the engine (frozen, in the archive JSON),
 * so NBD / lost customers still see 6 months back. Returns a function(each) or null.
 */
function WT_extraHistory_(state) {
  var frozen = state.frozenHalves || {};
  var keys = Object.keys(frozen);
  if (!keys.length || typeof GRA_registry_ !== 'function' || typeof GRA_engineSs_ !== 'function') return null;
  var reg = [];
  try { reg = GRA_registry_(GRA_engineSs_()); } catch (e) { return null; }
  var ids = reg.filter(function (x) { return x.part === 'JSON' && x.status === 'CURRENT' && keys.indexOf(x.key) >= 0; })
               .map(function (x) { return x.id; });
  if (!ids.length) return null;
  return function (each) {
    ids.forEach(function (id) {
      try {
        var j = JSON.parse(Utilities.ungzip(DriveApp.getFileById(id).getBlob().setContentType('application/x-gzip')).getDataAsString());
        each(j.headers, j.rows);
      } catch (e) { /* archive unreadable: history is shorter, nothing else changes */ }
    });
  };
}


/* ================================ numbers ================================ */

/**
 * eachRow(fn) calls fn(row) for every master row (arrays in `headers` order, ISO dates, raw Rs and kg).
 * extra (optional) calls fn(headers, rows) for older archived rows (consignor history only).
 */
function WT_build_(headers, eachRow, extra) {
  var col = function (names) {
    var hn = headers.map(WT_norm_);
    for (var i = 0; i < names.length; i++) { var k = hn.indexOf(WT_norm_(names[i])); if (k >= 0) return k; }
    return -1;
  };
  var ix = {
    d: col(['GR DT', 'GR DATE']), z: col(['BOOKING ZONE', 'ORIGIN ZONE']), lt: col(['LOAD TYPE']),
    co: col(['COMPANY']), dest: col(['DESTINATION', 'DESTNAME']),
    dc: col(['DESTCOUNTRY', 'DEST COUNTRY', 'DESTINATION COUNTRY']),
    p: col(['CONSIGNOR', 'CNGR']), cw: col(['CWEIGHT', 'CHARGED WEIGHT']),
    fr: col(['BASIC FREIGHT', 'FREIGHT']), tf: col(['TOTAL FREIGHT']),
    nc: col(['NET COSTING']), te: col(['TOTAL EXPENSE', 'TOTAL EXPENSES'])
  };
  if (ix.d < 0) throw new Error('GR DT column not found');
  var cost = ix.nc >= 0 ? ix.nc : ix.te;

  // pass 1: last data day + consignor months (history)
  var last = '', hist = {}, first = null;
  // hist[consignor][month index] = its latest GR of that month { d, z, co } (zone / company of lost customers)
  var addHist = function (p, m, d, z, co) {
    var h = hist[p]; if (!h) h = hist[p] = {};
    var x = h[m];
    if (!x || d > x.d) h[m] = { d: d, z: z, co: co };
    if (first == null || m < first) first = m;
  };
  var rows = [];
  eachRow(function (r) {
    var d = r[ix.d];
    if (typeof d !== 'string' || d.length < 10) return;
    d = d.slice(0, 10);
    if (d > last) last = d;
    addHist(WT_party_(r[ix.p]), WT_mi_(d), d, r[ix.z], r[ix.co]);
    rows.push(r);
  });
  if (extra) extra(function (h2, rows2) {
    var di = WT_colIn_(h2, ['GR DT', 'GR DATE']), pi = WT_colIn_(h2, ['CONSIGNOR', 'CNGR']);
    var zi = WT_colIn_(h2, ['BOOKING ZONE', 'ORIGIN ZONE']), ci = WT_colIn_(h2, ['COMPANY']);
    if (di < 0 || pi < 0) return;
    rows2.forEach(function (r) {
      var d = r[di];
      if (typeof d === 'string' && d.length >= 10) { d = d.slice(0, 10); addHist(WT_party_(r[pi]), WT_mi_(d), d, zi >= 0 ? r[zi] : '', ci >= 0 ? r[ci] : ''); }
    });
  });
  if (!last) return { cur: null };

  var curI = WT_mi_(last), prevI = curI - 1, cutDay = +last.slice(8, 10);
  var M = {}; M[curI] = WT_mlab_(curI); M[prevI] = WT_mlab_(prevI);
  var G = WT_.NBD_GAP;
  var thr = WT_.THRESHOLDS, destMap = WT_destMap_();
  var agg = { ftl: {}, ltl: {}, nbd: {} }, zones = {}, seenParty = {};
  var bump = function (tab, key, vals) {
    var o = agg[tab][key];
    if (!o) o = agg[tab][key] = vals.map(function () { return 0; });
    for (var i = 0; i < vals.length; i++) o[i] += vals[i];
  };
  var hasBefore = function (h, upTo) {   // any month < upTo
    for (var k in h) if (+k < upTo) return true;
    return false;
  };
  var activeIn = function (h, a, b) {    // any month in [a, b]
    for (var m = a; m <= b; m++) if (h[m]) return true;
    return false;
  };

  // pass 2: report months only
  rows.forEach(function (r) {
    var d = r[ix.d].slice(0, 10), m = WT_mi_(d);
    if (m !== curI && m !== prevI) return;
    var day = +d.slice(8, 10);
    var wk = WT_WEEKS_[Math.min(4, Math.floor((day - 1) / 7))];
    var co = WT_txt_(r[ix.co]).toUpperCase();
    var z = WT_zone_(r[ix.z]);
    var cmp = (m === curI || day <= cutDay) ? 'Y' : 'N';
    var key = [M[m], wk, co, z, cmp, d].join('\u0001');
    var lt = WT_txt_(r[ix.lt]).toUpperCase(); if (lt === 'SML') lt = 'LTL';
    var tf = WT_n_(r[ix.tf]), cw = WT_n_(r[ix.cw]), fr = WT_n_(r[ix.fr]), ex = WT_n_(cost >= 0 ? r[cost] : 0);
    zones[z] = (zones[z] || 0) + (m === curI ? tf : 0);

    if (lt === 'FTL') {
      var c = WT_txt_(ix.dc >= 0 ? r[ix.dc] : '').toUpperCase();
      if (!thr.hasOwnProperty(c)) c = destMap[WT_txt_(r[ix.dest]).toUpperCase()] || 'INDIA';
      var t = thr[c];
      if (t != null) {
        var gp = tf - ex, gpp = Math.abs(tf) > 1e-9 ? gp / tf * 100 : 0;
        var below = Math.round(gpp * 1e6) / 1e6 < t;
        bump('ftl', key, [1, below ? 1 : 0, below ? Math.max(0, t / 100 * tf - gp) : 0, tf]);
      }
    }
    if (lt === 'LTL') bump('ltl', key, [fr, tf, cw, 1]);

    // NBD: the consignor had no business in the previous G months (the first loaded month is the base: RBD)
    var p = WT_party_(r[ix.p]), h = hist[p];
    var nbd = m !== first && !activeIn(h, m - G, m - 1);
    if (nbd) {
      var pk = p + '\u0001' + m, isNew = !seenParty[pk];
      seenParty[pk] = 1;
      var react = isNew && hasBefore(h, m - G);
      bump('nbd', key, [tf, isNew ? 1 : 0, react ? 1 : 0, 0]);
    }
  });

  // lost customers at the start of each report month: business before (m - G), none in [m - G, m - 1].
  // Zone / company = those of the consignor's latest GR.
  [prevI, curI].forEach(function (m) {
    Object.keys(hist).forEach(function (p) {
      var h = hist[p];
      if (!hasBefore(h, m - G) || activeIn(h, m - G, m - 1)) return;
      var lm = -1;
      for (var k in h) if (+k < m - G && +k > lm) lm = +k;
      var x = h[lm], z = WT_zone_(x.z);
      zones[z] = zones[z] || 0;
      bump('nbd', [M[m], '-', WT_txt_(x.co).toUpperCase(), z, 'Y', ''].join('\u0001'), [0, 0, 0, 1]);
    });
  });

  var zoneList = Object.keys(zones).sort(function (a, b) { return zones[b] - zones[a] || (a < b ? -1 : 1); });
  return {
    cur: M[curI], prev: M[prevI], lastDay: last, cutDay: cutDay, zones: zoneList,
    curDays: WT_daysIn_(curI), prevDays: WT_daysIn_(prevI),
    historyFrom: first == null ? '' : WT_mlab_(first), agg: agg,
    companies: ['PARIVAHAN', 'EXPRESS']
  };
}

function WT_destMap_() {
  var m = {};
  Object.keys(WT_DEST_COUNTRY_).forEach(function (c) { WT_DEST_COUNTRY_[c].forEach(function (n) { m[n] = c; }); });
  return m;
}
function WT_colIn_(h, names) {
  var hn = h.map(WT_norm_);
  for (var i = 0; i < names.length; i++) { var k = hn.indexOf(WT_norm_(names[i])); if (k >= 0) return k; }
  return -1;
}
function WT_norm_(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); }
function WT_txt_(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
function WT_party_(v) { return WT_txt_(v) || 'UNSPECIFIED'; }
function WT_n_(v) { v = Number(v); return isFinite(v) ? v : 0; }
function WT_mi_(iso) { return (+iso.slice(0, 4)) * 12 + (+iso.slice(5, 7) - 1); }
function WT_daysIn_(i) { return new Date(Date.UTC(Math.floor(i / 12), i % 12 + 1, 0)).getUTCDate(); }
function WT_mlab_(i) { return WT_MON_[i % 12] + '-' + String(Math.floor(i / 12)).slice(2); }
function WT_dmy_(iso) { return iso ? iso.slice(8, 10) + '-' + iso.slice(5, 7) + '-' + iso.slice(0, 4) : '-'; }
/** "NORTH ZONE RO" -> "North", "GUJARAT WEST ZONE RO" -> "Gujarat West". */
function WT_zone_(v) {
  var s = WT_txt_(v).toUpperCase();
  if (!s) return 'UNSPECIFIED';
  var t = s.replace(/\s+RO$/, '').replace(/\s+ZONE$/, '').trim();
  if (!t || s === 'UNSPECIFIED') return 'UNSPECIFIED';
  return t.toLowerCase().replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); });
}


/* ================================ sheets ================================ */

/** data-tab columns per tracker: A month · B week · C company · D zone · E same-days flag · F date · G day · H.. sums */
var WT_DATA_COLS_ = {
  ftl: ['FTL GRs', 'Below GP GRs', 'GP gap (Rs)', 'Total Freight (Rs)'],
  ltl: ['Basic Freight (Rs)', 'Total Freight (Rs)', 'CWeight (kg)', 'GRs'],
  nbd: ['NBD Revenue (Rs)', 'NBD consignors', 'Reactivated consignors', 'Lost consignors (start of month)']
};

function WT_render_(kind, model, stamp, how) {
  var cfg = WT_.SHEETS[kind];
  var ss = SpreadsheetApp.openById(cfg.id);
  var sh = ss.getSheetByName(WT_.TAB);
  if (!sh) {
    var s0 = ss.getSheets()[0];
    if (ss.getSheets().length === 1 && s0.getLastRow() === 0 && s0.getName() !== WT_.DATA) { sh = s0; sh.setName(WT_.TAB); }
    else sh = ss.insertSheet(WT_.TAB, 0);
  }
  var hasCo = kind === 'ltl';
  // keep what the reader picked, when it is still valid
  var months = [model.cur, model.prev];
  var pick = { m: model.cur, w: 'All', c: 'Both', from: '', to: '' };
  if (sh.getLastRow() >= 2) {
    var old = sh.getRange('A2:J2').getDisplayValues()[0], oldV = sh.getRange('A2:J2').getValues()[0];
    if (old[0] === 'Month' && months.indexOf(old[1]) >= 0) pick.m = old[1];
    if (old[2] === 'Week' && /^(All|W[1-5])$/.test(old[3])) pick.w = old[3];
    if (old[4] === 'Date from' && oldV[5] instanceof Date) pick.from = oldV[5];
    if (old[6] === 'Date to' && oldV[7] instanceof Date) pick.to = oldV[7];
    if (hasCo && old[8] === 'Company' && /^(Parivahan|Express|Both)$/.test(old[9])) pick.c = old[9];
  }

  WT_writeData_(ss, kind, model);

  sh.clear();
  sh.clearConditionalFormatRules();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations();
  sh.setHiddenGridlines(true);

  var L = WT_layout_(kind, model);
  var nCols = L.cols.length, nZ = model.zones.length;
  WT_fit_(sh, nZ + 8, Math.max(nCols, 12));
  var C = WT_.COLORS;

  // rows 1-3: title, dropdowns, refresh
  sh.getRange('A1').setValue(cfg.title).setFontSize(14).setFontWeight('bold').setFontColor(C.head);
  var r2 = ['Month', pick.m, 'Week', pick.w, 'Date from', pick.from, 'Date to', pick.to];
  if (hasCo) r2.push('Company', pick.c);
  sh.getRange(2, 1, 1, r2.length).setNumberFormat('@');   // text, so "Nov-26" never turns into a date
  sh.getRange('F2').setNumberFormat('dd-mm-yyyy');
  sh.getRange('H2').setNumberFormat('dd-mm-yyyy');
  sh.getRange(2, 1, 1, r2.length).setValues([r2]);
  var dd = function (a1, list) {
    sh.getRange(a1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build())
      .setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('center')
      .setBorder(true, true, true, true, false, false, '#9AA0A6', SpreadsheetApp.BorderStyle.SOLID);
  };
  dd('B2', months);
  dd('D2', ['All'].concat(WT_WEEKS_));
  if (hasCo) dd('J2', ['Both', 'Parivahan', 'Express']);
  ['F2', 'H2'].forEach(function (a) {
    sh.getRange(a).setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false)
      .setHelpText('Pick a date (dd-mm-yyyy) or leave blank for the whole month').build())
      .setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('center')
      .setBorder(true, true, true, true, false, false, '#9AA0A6', SpreadsheetApp.BorderStyle.SOLID);
  });
  ['A2', 'C2', 'E2', 'G2', 'I2'].forEach(function (a) { sh.getRange(a).setFontColor(C.sub).setHorizontalAlignment('right'); });
  if (L.note) sh.getRange(2, hasCo ? 11 : 9).setValue(L.note).setFontColor(C.sub).setFontStyle('italic');
  sh.getRange('A3').setValue('Refresh now').setFontColor(C.sub).setHorizontalAlignment('right');
  sh.getRange('B3').insertCheckboxes().setValue(false);
  sh.getRange('C3').setValue('⟳ Auto refresh every day 9:00 AM · last refreshed ' + stamp + (how === 'auto' ? ' (auto)' : ' (manual)') +
    ' · data up to ' + WT_dmy_(model.lastDay) + ' · this sheet keeps ' + model.cur + ' and ' + model.prev + ' only')
    .setFontColor(C.good);

  // row 4 headers, rows 5.. zones, last row total
  var top = 4, first = top + 1, tot = first + nZ;
  sh.getRange(top, 1, 1, nCols).setFormulas([L.cols.map(function (c) { return c.h; })]);
  if (nZ) sh.getRange(first, 1, nZ, 1).setValues(model.zones.map(function (z) { return [z]; }));
  sh.getRange(tot, 1).setValue('Total');
  var f = [];
  for (var i = 0; i <= nZ; i++) {
    var row = first + i, zc = i === nZ ? '"*"' : '$A' + row;
    f.push(L.cols.slice(1).map(function (c) { return '=' + c.f(zc); }));
  }
  sh.getRange(first, 2, nZ + 1, nCols - 1).setFormulas(f);

  // formats
  var head = sh.getRange(top, 1, 1, nCols);
  head.setBackground(C.head).setFontColor(C.headText).setFontWeight('bold').setWrap(true)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.getRange(top, L.monthFrom, 1, nCols - L.monthFrom + 1).setBackground(C.head2);
  sh.setRowHeight(top, 48);
  var body = sh.getRange(first, 1, nZ + 1, nCols);
  body.setBorder(true, true, true, true, true, true, C.line, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(first, 2, nZ + 1, nCols - 1).setHorizontalAlignment('right');
  sh.getRange(tot, 1, 1, nCols).setBackground(C.total).setFontWeight('bold');
  L.cols.forEach(function (c, j) { if (c.fmt) sh.getRange(first, j + 1, nZ + 1, 1).setNumberFormat(c.fmt); });
  sh.setColumnWidth(1, 120);
  for (var j = 2; j <= nCols; j++) sh.setColumnWidth(j, L.width || 92);
  sh.setFrozenRows(top);
  sh.setFrozenColumns(1);
  var rules = [];
  L.cols.forEach(function (c, j) {
    if (!c.signed) return;
    var rg = sh.getRange(first, j + 1, nZ + 1, 1);
    var good = c.signed === 'up', 
        pos = good ? C.good : C.bad, neg = good ? C.bad : C.good;
    rules.push(SpreadsheetApp.newConditionalFormatRule().whenNumberGreaterThan(0).setFontColor(pos).setRanges([rg]).build());
    rules.push(SpreadsheetApp.newConditionalFormatRule().whenNumberLessThan(0).setFontColor(neg).setRanges([rg]).build());
  });
  sh.setConditionalFormatRules(rules);
  if (L.foot) sh.getRange(tot + 2, 1).setValue(L.foot).setFontColor(C.sub).setFontStyle('italic');
  sh.getRange(tot + 3, 1).setValue('Weeks are days of the month: W1 = 1-7, W2 = 8-14, W3 = 15-21, W4 = 22-28, W5 = 29 to month end. ' +
    'Date from / Date to (optional) narrow every number to those dates; leave them blank for the whole month. Week = All shows the whole month.')
    .setFontColor(C.sub).setFontStyle('italic');
  ss.setActiveSheet(sh);
  SpreadsheetApp.flush();
}

function WT_writeData_(ss, kind, model) {
  var d = ss.getSheetByName(WT_.DATA) || ss.insertSheet(WT_.DATA);
  var vals = [['Month', 'Week', 'Company', 'Zone', 'Same days', 'Date', 'Day'].concat(WT_DATA_COLS_[kind])];
  var agg = model.agg[kind];
  Object.keys(agg).sort().forEach(function (k) {
    var p = k.split('\u0001'), iso = p[5] || '';
    var dt = iso ? new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) : '';
    vals.push([p[0], p[1], p[2] || 'UNSPECIFIED', p[3], p[4], dt, iso ? +iso.slice(8, 10) : ''].concat(agg[k]));
  });
  d.clear();
  WT_fit_(d, vals.length + 1, 26);
  d.getRange(1, 1, vals.length, 5).setNumberFormat('@');   // text, so "Nov-26" never turns into a date
  d.getRange(1, 6, vals.length, 1).setNumberFormat('dd-mm-yyyy');
  d.getRange(1, 1, vals.length, vals[0].length).setValues(vals);
  d.getRange('Y1:Z2').setNumberFormat('@').setValues([['Ongoing month', model.cur], ['Last month', model.prev]]);
  d.getRange('Y3:Z5').setValues([['Last data day (ongoing month)', model.cutDay],
    ['Days in ongoing month', model.curDays], ['Days in last month', model.prevDays]]);
  if (!d.isSheetHidden()) d.hideSheet();
}

/**
 * One SUMIFS over the data tab. col = sum column as named in WT_layout_ (F..I = the 4 sums, stored in H..K).
 * o.wk / o.z / o.co / o.mon / o.cmp = criteria; dates: the Date from / Date to cells (F2 / H2) filter the ongoing
 * period by date and the last-month comparison by day of month. o.nodate: no date filter (lost customers).
 */
var WT_SUMCOL_ = { F: 'H', G: 'I', H: 'J', I: 'K' };
function WT_s_(col, o) {
  var D = WT_.DATA, c = WT_SUMCOL_[col];
  var s = 'SUMIFS(' + D + '!$' + c + ':$' + c + ',' +
    D + '!$A:$A,' + (o.mon || '$B$2') + ',' +
    D + '!$B:$B,' + o.wk + ',' +
    D + '!$C:$C,' + (o.co || '"*"') + ',' +
    D + '!$D:$D,' + o.z + ',' +
    D + '!$E:$E,' + (o.cmp || '"*"');
  if (!o.nodate) {
    if (o.mon) s += ',' + D + '!$G:$G,">="&IF(ISNUMBER($F$2),DAY($F$2),1),' + D + '!$G:$G,"<="&IF(ISNUMBER($H$2),DAY($H$2),31)';
    else s += ',' + D + '!$F:$F,">="&IF(ISNUMBER($F$2),$F$2,DATE(2000,1,1)),' + D + '!$F:$F,"<="&IF(ISNUMBER($H$2),$H$2,DATE(2100,1,1))';
  }
  return s + ')';
}

function WT_layout_(kind, model) {
  var WK = 'IF($D$2="All","*",$D$2)';
  var CUR = WT_.DATA + '!$Z$1', PREV = WT_.DATA + '!$Z$2';
  var CMP = 'IF($D$2="All","Y","*")';         // last month: same days when the whole month is shown
  var per = '$B$2&IF($D$2="All",""," "&$D$2)&IF(OR(ISNUMBER($F$2),ISNUMBER($H$2))," · "&IF(ISNUMBER($F$2),TEXT($F$2,"dd-mmm"),"start")&" to "&IF(ISNUMBER($H$2),TEXT($H$2,"dd-mmm"),"end"),"")';
  // "W1 (1-7 Nov)" … "W5 (29-30 Nov)": the days of the month each week covers
  var wkHead = function (i, what) {
    var end = i < 4 ? '"' + (i * 7 + 7) + '"' : 'IF($B$2=' + CUR + ',' + WT_.DATA + '!$Z$4,' + WT_.DATA + '!$Z$5)';
    return '="' + WT_WEEKS_[i] + ' (' + (i * 7 + 1) + '-"&' + end + '&" "&LEFT($B$2,3)&")"&CHAR(10)&"' + what + '"';
  };
  var cols = [{ h: '="Zone"' }];
  if (kind === 'ftl') {
    WT_WEEKS_.forEach(function (w, i) {
      cols.push({ h: wkHead(i, 'below / FTL GRs'), f: function (z) {
        var n = WT_s_('F', { wk: '"' + w + '"', z: z }), b = WT_s_('G', { wk: '"' + w + '"', z: z });
        return 'IF(' + n + '=0,"–",' + b + '&" / "&' + n + ')'; } });
    });
    var monthFrom = cols.length + 1;
    cols.push({ h: '=' + per + '&CHAR(10)&"below GP GRs"', fmt: '#,##0', f: function (z) { return WT_s_('G', { wk: WK, z: z }); } });
    cols.push({ h: '=' + per + '&CHAR(10)&"FTL GRs"', fmt: '#,##0', f: function (z) { return WT_s_('F', { wk: WK, z: z }); } });
    cols.push({ h: '="% below"', fmt: '0.0%', f: function (z) {
      return 'IFERROR(' + WT_s_('G', { wk: WK, z: z }) + '/' + WT_s_('F', { wk: WK, z: z }) + ',0)'; } });
    cols.push({ h: '="GP gap"&CHAR(10)&"(Rs Lacs)"', fmt: '#,##0.00', f: function (z) { return WT_s_('H', { wk: WK, z: z }) + '/100000'; } });
    return { cols: cols, monthFrom: monthFrom, width: 96,
      note: 'GP% thresholds by destination country: Domestic 10% · Nepal 18% · Bangladesh 24% · Bhutan 28%',
      foot: 'FTL GRs only. A GR is below GP level when (Total Freight − Net Costing) ÷ Total Freight is under its destination country threshold. GP gap = what the below GRs needed to reach their threshold.' };
  }
  if (kind === 'ltl') {
    var CO = 'IF($J$2="Both","*",UPPER($J$2))';
    var by = function (wk, z, mon, cmp, fc) {
      return 'IFERROR(' + WT_s_(fc, { wk: wk, z: z, co: CO, mon: mon, cmp: cmp }) + '/' + WT_s_('H', { wk: wk, z: z, co: CO, mon: mon, cmp: cmp }) + ',"")';
    };
    WT_WEEKS_.forEach(function (w, i) {
      cols.push({ h: wkHead(i, 'Basic Rs/kg'), fmt: '0.00', f: function (z) { return by('"' + w + '"', z, null, null, 'F'); } });
      cols.push({ h: wkHead(i, 'Total Rs/kg'), fmt: '0.00', f: function (z) { return by('"' + w + '"', z, null, null, 'G'); } });
    });
    var mf = cols.length + 1;
    cols.push({ h: '=' + per + '&CHAR(10)&"CWeight MT"', fmt: '#,##0.0', f: function (z) { return WT_s_('H', { wk: WK, z: z, co: CO }) + '/1000'; } });
    cols.push({ h: '=' + per + '&CHAR(10)&"Basic Yield Rs/kg"', fmt: '0.00', f: function (z) { return by(WK, z, null, null, 'F'); } });
    cols.push({ h: '=' + per + '&CHAR(10)&"Total Yield Rs/kg"', fmt: '0.00', f: function (z) { return by(WK, z, null, null, 'G'); } });
    cols.push({ h: '="vs "&' + PREV + '&CHAR(10)&"Basic Rs/kg"', fmt: '+0.00;-0.00;0.00', signed: 'up', f: function (z) {
      return 'IF($B$2<>' + CUR + ',"–",IFERROR(' + by(WK, z, null, null, 'F') + '-' + by(WK, z, PREV, CMP, 'F') + ',"–"))'; } });
    return { cols: cols, monthFrom: mf, width: 78,
      note: 'Company: Parivahan, Express or Both',
      foot: 'LTL GRs only (SML counted as LTL). Basic Yield = Basic Freight ÷ CWeight; Total Yield = Total Freight ÷ CWeight. "vs last month" compares the same days of last month (the same week when one week is picked).' };
  }
  // nbd
  WT_WEEKS_.forEach(function (w, i) {
    // a week that has not started yet in the ongoing month stays blank (not 0)
    cols.push({ h: wkHead(i, 'NBD Revenue Rs L'), fmt: '#,##0.00', f: function (z) {
      return 'IF(AND($B$2=' + CUR + ',' + (i * 7 + 1) + '>' + WT_.DATA + '!$Z$3),"",' + WT_s_('F', { wk: '"' + w + '"', z: z }) + '/100000)'; } });
  });
  var nf = cols.length + 1;
  cols.push({ h: '=' + per + '&CHAR(10)&"NBD Revenue Rs L"', fmt: '#,##0.00', f: function (z) { return WT_s_('F', { wk: WK, z: z }) + '/100000'; } });
  cols.push({ h: '=' + per + '&CHAR(10)&"NBD consignors"', fmt: '#,##0', f: function (z) { return WT_s_('G', { wk: WK, z: z }); } });
  cols.push({ h: '="Lost customers"&CHAR(10)&"(start of "&$B$2&")"', fmt: '#,##0', f: function (z) { return WT_s_('I', { wk: '"-"', z: z, nodate: 1 }); } });
  cols.push({ h: '=' + per + '&CHAR(10)&"Reactivated"', fmt: '#,##0', f: function (z) { return WT_s_('H', { wk: WK, z: z }); } });
  cols.push({ h: '="Lost customers"&CHAR(10)&"reactivated %"', fmt: '0.0%', f: function (z) {
    return 'IFERROR(' + WT_s_('H', { wk: WK, z: z }) + '/' + WT_s_('I', { wk: '"-"', z: z, nodate: 1 }) + ',0)'; } });
  cols.push({ h: '="NBD Revenue"&CHAR(10)&"vs "&' + PREV, fmt: '+0.0%;-0.0%;0.0%', signed: 'up', f: function (z) {
    return 'IF($B$2<>' + CUR + ',"–",IFERROR(' + WT_s_('F', { wk: WK, z: z }) + '/' + WT_s_('F', { wk: WK, z: z, mon: PREV, cmp: CMP }) + '-1,"–"))'; } });
  return { cols: cols, monthFrom: nf, width: 96,
    note: 'NBD = consignor with no GR in the previous ' + WT_.NBD_GAP + ' months',
    foot: 'NBD Revenue = Total Freight of NBD consignors in their NBD month (FTL + LTL, Parivahan + Express). Lost customers = consignors who gave business before but none in the last ' +
      WT_.NBD_GAP + ' months, at the start of the month. Reactivated = lost customers who booked again. History from ' + model.historyFrom + '.' };
}

function WT_fit_(sh, rows, cols) {
  if (sh.getMaxRows() < rows) sh.insertRowsAfter(sh.getMaxRows(), rows - sh.getMaxRows());
  if (sh.getMaxColumns() < cols) sh.insertColumnsAfter(sh.getMaxColumns(), cols - sh.getMaxColumns());
}
