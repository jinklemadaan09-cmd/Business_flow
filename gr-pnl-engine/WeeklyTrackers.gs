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
 *   4. Upscaling and Downscaling     zone-wise, weekly and monthly: upscale / downscale / new / lost
 *                                    customers and Rs Lacs (see the section at the end of this file)
 *   5. Cross-sell Business (ASMP)    zone-wise, week by week: Rs Lacs of business that existing customers
 *                                    (PAN, active in the last 6 months) gave to a NEW destination zone,
 *                                    NEW destination circle or NEW product (FTL / LTL)
 *
 * Each sheet has ONE visible tab ("Tracker"): Month, Week, Date from / Date to (and Company on LTL Yield)
 * at the top, then the tables. The FTL sheet has three tables: zone-wise, country-wise and zone x country.
 * The tables are formulas over a hidden "data" tab, so changing a filter updates them at once.
 * Only the ongoing month and the last month are kept in the sheets (they stay light).
 *
 * Weeks: W1 = 1-7, W2 = 8-14, W3 = 15-21, W4 = 22-28, W5 = 29 to month end (same as the dashboard).
 * Zone = BOOKING ZONE. Load type SML is LTL. Head Office GRs are left out with the dashboard's rule (see WT_isHo_).
 * GP = TOTAL FREIGHT - NET COSTING (TOTAL EXPENSE when NET COSTING is not in the data), as the dashboard.
 * FTL GP thresholds by destination country: Domestic 10%, Nepal 18%, Bangladesh 24%, Bhutan 28%.
 * NBD = the dashboard's rule: a consignor with no GR in the previous 6 months (Pan India).
 *   Reactivated = an NBD consignor who did give business before those 6 months (a lost customer
 *   who came back). Lost customers = consignors with business before, but none in the last 6 months,
 *   at the start of the month. Reactivated % = reactivated / lost customers.
 *
 * Refresh: every day at 9 AM (menu GR PNL Engine > GR Reports > Turn on daily 9 AM refresh), and any
 * time from the menu "GR Reports > Refresh now". Nothing about the refresh is written on the sheets.
 * The account that owns the engine needs Editor access to the five sheets.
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
    nbd: { id: '1mg16dVjEC6sfy67n-Owj2XBfZup5owBzEXe5X1bs1tA', title: 'NBD Revenue Tracker' },
    ud:  { id: '1oCiRyP6Vit1v7GPJG6Lh0FAM_Cinz1Q6TnApfvAlEj8', title: 'Upscaling and Downscaling' },
    xs:  { id: '18lwTDq553PjEBVBuHEyfqdAZOdOZ_eE_jwaS9w5ohzU', title: 'Cross-sell Business (ASMP)' }
  },
  HAS_COMPANY: { ltl: 1, ud: 1, xs: 1 },   // sheets with the Company filter (J2)
  UD_FLAT_RS: 500, UD_FLAT_PCT: 0.05,      // up / down: smaller changes are "flat" (dashboard rule)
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
    .addItem('Turn off daily refresh', 'weeklyTrackersOff')
    .addSeparator()
    .addItem('Refresh Lost customers reactivated', 'lostReactivatedUpdate')
    .addItem('Lost customers: set history file', 'lostReactivatedSetHistory')
    .addItem('Refresh MRM ground analysis', 'mrmGroundUpdate')
    .addItem('Refresh Cross Sell Summary', 'crossSellSummaryUpdate');
}

/** Installs the daily 9 AM refresh, then refreshes the sheets. */
function weeklyTrackersOn() {
  removeTriggers_('weeklyTrackersScheduled');
  removeTriggers_('weeklyTrackersOnEdit');   // older version had a tick box on the sheets
  WT_ensureUdTrigger_();
  ScriptApp.newTrigger('weeklyTrackersScheduled').timeBased().atHour(WT_.HOUR).nearMinute(0).everyDays(1)
    .inTimezone(WT_.TZ).create();
  removeTriggers_('lostReactivatedScheduled');   // Lost customers reactivated now refreshes inside WT_run_
  return weeklyTrackersUpdate();
}

function weeklyTrackersOff() {
  removeTriggers_('weeklyTrackersScheduled');
  removeTriggers_('lostReactivatedScheduled');
  removeTriggers_('weeklyTrackersOnEdit');
  WT_toast_('GR Reports: daily refresh is off.');
}

function weeklyTrackersScheduled() { return WT_run_(); }

/** Menu: refresh all the sheets now. */
function weeklyTrackersUpdate() {
  var msg = WT_run_();
  WT_toast_(msg);
  return msg;
}

/** Kept only so an onEdit trigger installed by the older version does nothing (removed by Turn on / off). */
function weeklyTrackersOnEdit(e) { /* no-op */ }

function WT_toast_(msg) {
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'GR Reports', 8); } catch (e) { /* no UI */ }
}

function WT_run_() {
  // one run at a time (not the engine's lock, so an engine refresh never blocks this or the other way round)
  var props = PropertiesService.getScriptProperties(), busy = Number(props.getProperty('WT_RUNNING') || 0);
  if (busy && Date.now() - busy < 6 * 60 * 1000) return 'A refresh is already running.';
  props.setProperty('WT_RUNNING', String(Date.now()));
  try {
    var state = loadState_();
    if (!hasMaster_(state)) return 'No master data yet.';
    var parts = (state.masterParts || []).slice();
    try { WT_ensureUdTrigger_(); } catch (e) { /* filters on Upscaling and Downscaling then need Refresh now */ }
    try { XS_ensureTriggers_(); } catch (e) { /* Cross Sell Summary (CrossSellSummary.gs) then needs its own Refresh once */ }
    // read the master once; the weekly trackers and Lost customers reactivated both use it
    var all = [];
    parts.forEach(function (id) { readJsonFile_(id).rows.forEach(function (r) { all.push(r); }); });
    var eachAll = function (each) { all.forEach(each); };
    var extra = WT_extraHistory_(state);
    var model = WT_build_(state.headers, eachAll, extra);
    if (!model.cur) return 'No dated rows in the master data.';
    var notes = [];
    Object.keys(WT_.SHEETS).forEach(function (k) {
      try { WT_render_(k, model); notes.push(WT_.SHEETS[k].title + ': updated'); }
      catch (err) { notes.push(WT_.SHEETS[k].title + ': FAILED (' + err.message + ')'); }
    });
    try {   // Lost customers reactivated (LostReactivated.gs)
      var lr = LR_build_(state.headers, eachAll, extra, LR_historyRows_());
      if (lr.months.length) { LR_render_(lr); notes.push(LR_.title + ': updated'); }
      else notes.push(LR_.title + ': not enough history yet');
    } catch (err) { notes.push(LR_.title + ': FAILED (' + err.message + ')'); }
    try {   // MRM ground analysis (MrmGround.gs)
      var mg = MG_build_(state.headers, eachAll, extra);
      if (mg.plans.length) { MG_render_(mg); notes.push(MG_.title + ': updated'); }
      else notes.push(MG_.title + ': not enough history yet');
    } catch (err) { notes.push(MG_.title + ': FAILED (' + err.message + ')'); }
    return 'Data up to ' + WT_dmy_(model.lastDay) + '. ' + notes.join(' · ');
  } finally {
    props.deleteProperty('WT_RUNNING');
  }
}

/**
 * Consignor history from half-years that were moved out of the engine (frozen, in the archive JSON),
 * so NBD / lost customers still see 6 months back. Returns a function(each) or null.
 * problems (optional array) collects why something could not be read.
 */
function WT_extraHistory_(state, problems) {
  var fail = function (text) { console.warn(text); if (problems) problems.push(text); };
  var frozen = state.frozenHalves || {};
  var keys = Object.keys(frozen);
  if (!keys.length || typeof GRA_registry_ !== 'function' || typeof GRA_engineSs_ !== 'function') return null;
  var reg = [];
  try { reg = GRA_registry_(GRA_engineSs_()); } catch (e) { fail('Archive list: ' + e.message); return null; }
  var ids = reg.filter(function (x) { return x.part === 'JSON' && x.status === 'CURRENT' && keys.indexOf(x.key) >= 0; })
               .map(function (x) { return x.id; });
  if (!ids.length) { fail('Archive list: no current file for ' + keys.join(', ')); return null; }
  return function (each) {
    ids.forEach(function (id) {
      try {
        var j = JSON.parse(Utilities.ungzip(DriveApp.getFileById(id).getBlob().setContentType('application/x-gzip')).getDataAsString());
        each(j.headers, j.rows);
      } catch (e) { fail('Archive file ' + id + ': ' + e.message); /* history is shorter, nothing else changes */ }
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
    nc: col(['NET COSTING']), te: col(['TOTAL EXPENSE', 'TOTAL EXPENSES']),
    ci: col(['BOOKING CIRCLE', 'ORIGIN CIRCLE']), br: col(['BOOKING BRANCH', 'ORIGIN']),
    pan: col(['CONSIGNOR UNIQUE ID', 'CONSIGNOR PAN', 'PAN']),
    dz: col(['DESTINATION ZONE', 'DEST ZONE']), dci: col(['DESTINATION CIRCLE', 'DEST CIRCLE'])
  };
  if (ix.d < 0) throw new Error('GR DT column not found');
  var cost = ix.nc >= 0 ? ix.nc : ix.te;
  var hoCols = WT_hoCols_(headers);

  // pass 1: last data day + consignor months (history)
  var last = '', hist = {}, first = null;
  // hist[consignor][month index] = its latest GR of that month { d, z, co } (zone / company of lost customers)
  var addHist = function (p, m, d, z, co) {
    var h = hist[p]; if (!h) h = hist[p] = {};
    var x = h[m];
    if (!x || d > x.d) h[m] = { d: d, z: z, co: co };
    if (first == null || m < first) first = m;
  };
  // cross-sell history: xh[customer] = { m: {month: 1}, dz: {dest zone: {month: 1}}, dc: {...}, lt: {...} }
  var xh = {}, panOf = {};
  // some rows have no CONSIGNOR UNIQUE ID: use the PAN the same consignor name has on other rows
  var learnPan = function (r, a, p) {
    var v = a >= 0 ? WT_txt_(r[a]).toUpperCase() : '';
    if (v) panOf[WT_party_(r[p]).toUpperCase()] = v;
  };
  var cust = function (r, a, p) {
    var v = a >= 0 ? WT_txt_(r[a]).toUpperCase() : '', n = WT_party_(r[p]).toUpperCase();
    return v || panOf[n] || n;
  };
  var addX = function (cid, m, dz, dc, lt) {
    var h = xh[cid]; if (!h) h = xh[cid] = { m: {}, dz: {}, dc: {}, lt: {} };
    h.m[m] = 1;
    if (dz) (h.dz[dz] = h.dz[dz] || {})[m] = 1;
    if (dc) (h.dc[dc] = h.dc[dc] || {})[m] = 1;
    if (lt) (h.lt[lt] = h.lt[lt] || {})[m] = 1;
  };
  var rows = [];
  eachRow(function (r) {
    var d = r[ix.d];
    if (typeof d !== 'string' || d.length < 10) return;
    if (WT_hoRow_(r, hoCols)) return;   // Head Office is left out
    d = d.slice(0, 10);
    if (d > last) last = d;
    addHist(WT_party_(r[ix.p]), WT_mi_(d), d, r[ix.z], r[ix.co]);
    learnPan(r, ix.pan, ix.p);
    rows.push(r);
  });
  rows.forEach(function (r) {
    addX(cust(r, ix.pan, ix.p), WT_mi_(r[ix.d].slice(0, 10)), WT_up_(r, ix.dz), WT_up_(r, ix.dci), WT_lt_(r[ix.lt]));
  });
  if (extra) extra(function (h2, rows2) {
    var di = WT_colIn_(h2, ['GR DT', 'GR DATE']), pi = WT_colIn_(h2, ['CONSIGNOR', 'CNGR']);
    var zi = WT_colIn_(h2, ['BOOKING ZONE', 'ORIGIN ZONE']), ci = WT_colIn_(h2, ['COMPANY']);
    var ho2 = WT_hoCols_(h2), ai = WT_colIn_(h2, ['CONSIGNOR UNIQUE ID', 'CONSIGNOR PAN', 'PAN']);
    var dzi = WT_colIn_(h2, ['DESTINATION ZONE', 'DEST ZONE']), dci = WT_colIn_(h2, ['DESTINATION CIRCLE', 'DEST CIRCLE']);
    var li = WT_colIn_(h2, ['LOAD TYPE']);
    if (di < 0 || pi < 0) return;
    rows2.forEach(function (r) { learnPan(r, ai, pi); });
    rows2.forEach(function (r) {
      var d = r[di];
      if (WT_hoRow_(r, ho2)) return;
      if (typeof d === 'string' && d.length >= 10) {
        d = d.slice(0, 10);
        addHist(WT_party_(r[pi]), WT_mi_(d), d, zi >= 0 ? r[zi] : '', ci >= 0 ? r[ci] : '');
        addX(cust(r, ai, pi), WT_mi_(d), WT_up_(r, dzi), WT_up_(r, dci), li >= 0 ? WT_lt_(r[li]) : '');
      }
    });
  });
  if (!last) return { cur: null };

  var curI = WT_mi_(last), prevI = curI - 1, cutDay = +last.slice(8, 10);
  var M = {}; M[curI] = WT_mlab_(curI); M[prevI] = WT_mlab_(prevI);
  var G = WT_.NBD_GAP;
  var thr = WT_.THRESHOLDS, destMap = WT_destMap_();
  var agg = { ftl: {}, ltl: {}, nbd: {}, xs: {} }, zones = {}, seenParty = {}, ud = {};
  var inWin = function (months, a, b) {  // any of these months in [a, b]
    if (!months) return false;
    for (var m = a; m <= b; m++) if (months[m]) return true;
    return false;
  };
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
    // up / down: Total Freight per consignor, booking zone, company and day for the last 4 months
    if (m >= curI - 3) {
      var uk = [WT_party_(r[ix.p]), WT_zone_(r[ix.z]), WT_txt_(r[ix.co]).toUpperCase() || 'UNSPECIFIED', d].join('\u0001');
      ud[uk] = (ud[uk] || 0) + WT_n_(r[ix.tf]);
    }
    if (m !== curI && m !== prevI) return;
    var day = +d.slice(8, 10);
    var wk = WT_WEEKS_[Math.min(4, Math.floor((day - 1) / 7))];
    var co = WT_txt_(r[ix.co]).toUpperCase();
    var z = WT_zone_(r[ix.z]);
    var cmp = (m === curI || day <= cutDay) ? 'Y' : 'N';
    var key = [M[m], wk, co, z, cmp, d, ''].join('\u0001');
    var lt = WT_lt_(r[ix.lt]);
    var tf = WT_n_(r[ix.tf]), cw = WT_n_(r[ix.cw]), fr = WT_n_(r[ix.fr]), ex = WT_n_(cost >= 0 ? r[cost] : 0);
    zones[z] = (zones[z] || 0) + (m === curI ? tf : 0);

    if (lt === 'FTL') {
      var c = WT_txt_(ix.dc >= 0 ? r[ix.dc] : '').toUpperCase();
      if (!thr.hasOwnProperty(c)) c = destMap[WT_txt_(r[ix.dest]).toUpperCase()] || 'INDIA';
      var t = thr[c];
      if (t != null) {
        var gp = tf - ex, gpp = Math.abs(tf) > 1e-9 ? gp / tf * 100 : 0;
        var below = Math.round(gpp * 1e6) / 1e6 < t;
        bump('ftl', key.replace(/\u0001$/, '\u0001' + c), [1, below ? 1 : 0, below ? Math.max(0, t / 100 * tf - gp) : 0, tf]);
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

    // cross-sell (ASMP): a customer (PAN) with business in the previous G months books to a destination
    // zone, destination circle or product (FTL / LTL) it did not use in those months
    var cid = cust(r, ix.pan, ix.p), x = xh[cid];
    bump('xs', key, [0, 0, 0, 0, tf]);
    if (x && inWin(x.m, m - G, m - 1)) {
      var dz = WT_up_(r, ix.dz), dc = WT_up_(r, ix.dci);
      var nz = !!dz && !inWin(x.dz[dz], m - G, m - 1);
      var nc = !!dc && !inWin(x.dc[dc], m - G, m - 1);
      var np = !!lt && !inWin(x.lt[lt], m - G, m - 1);
      if (nz || nc || np) bump('xs', key.replace(/\u0001$/, '\u0001' + cid), [tf, nz ? tf : 0, nc ? tf : 0, np ? tf : 0, 0]);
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
      bump('nbd', [M[m], '-', WT_txt_(x.co).toUpperCase(), z, 'Y', '', ''].join('\u0001'), [0, 0, 0, 1]);
    });
  });

  var zoneList = Object.keys(zones).sort(function (a, b) { return zones[b] - zones[a] || (a < b ? -1 : 1); });
  return {
    cur: M[curI], prev: M[prevI], lastDay: last, cutDay: cutDay, zones: zoneList,
    curDays: WT_daysIn_(curI), prevDays: WT_daysIn_(prevI),
    historyFrom: first == null ? '' : WT_mlab_(first), agg: agg, curI: curI,
    ud: Object.keys(ud).map(function (k) { var p = k.split('\u0001'); return [p[0], p[1], p[2], p[3], ud[k]]; }),
    companies: ['PARIVAHAN', 'EXPRESS']
  };
}

/**
 * Head Office rule, same as the dashboard: a GR is left out when its origin / destination zone, circle,
 * branch, destination or delivery point has "HEAD OFFICE", "HO" or "H.O" as a whole word
 * (upper-cased, punctuation turned into spaces), so "HOSUR" is not matched.
 */
var WT_HO_COLS_ = [
  ['BOOKING ZONE', 'ORIGIN ZONE'], ['DESTINATION ZONE', 'DEST ZONE'],
  ['BOOKING CIRCLE', 'ORIGIN CIRCLE'], ['DESTINATION CIRCLE', 'DEST CIRCLE'],
  ['BOOKING BRANCH', 'ORIGIN BRANCH'], ['ORIGIN'], ['DESTINATION BRANCH', 'DEST BRANCH'],
  ['DESTINATION'], ['DELIVERY POINT', 'DELIVERY BRANCH']
];
function WT_hoCols_(h) {
  var out = [];
  WT_HO_COLS_.forEach(function (names) { var k = WT_colIn_(h, names); if (k >= 0 && out.indexOf(k) < 0) out.push(k); });
  return out;
}
function WT_hoRow_(r, cols) {
  for (var i = 0; i < cols.length; i++) if (WT_isHo_(r[cols[i]])) return true;
  return false;
}
function WT_isHo_(v) {
  var s = ' ' + String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]+/g, ' ') + ' ';
  return / HEAD OFFICE /.test(s) || / HO /.test(s) || / H O /.test(s);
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
function WT_up_(r, i) { return i >= 0 ? WT_txt_(r[i]).toUpperCase() : ''; }
function WT_lt_(v) { var s = WT_txt_(v).toUpperCase(); return s === 'SML' ? 'LTL' : s; }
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

/** data-tab columns: A month · B week · C company · D zone · E same-days flag · F date · G day · H country · I.. sums */
var WT_DATA_COLS_ = {
  ftl: ['FTL GRs', 'Below GP GRs', 'GP gap (Rs)', 'Total Freight (Rs)'],
  ltl: ['Basic Freight (Rs)', 'Total Freight (Rs)', 'CWeight (kg)', 'GRs'],
  nbd: ['NBD Revenue (Rs)', 'NBD consignors', 'Reactivated consignors', 'Lost consignors (start of month)'],
  xs: ['Cross-sell (Rs)', 'New dest zone (Rs)', 'New dest circle (Rs)', 'New product (Rs)', 'Total Freight (Rs)']
};
var WT_COUNTRIES_ = [['NEPAL', 'Nepal'], ['BHUTAN', 'Bhutan'], ['BANGLADESH', 'Bangladesh'], ['INDIA', 'Domestic']];

function WT_render_(kind, model) {
  var cfg = WT_.SHEETS[kind];
  var ss = SpreadsheetApp.openById(cfg.id);
  var sh = ss.getSheetByName(WT_.TAB);
  if (!sh) {
    var s0 = ss.getSheets()[0];
    if (ss.getSheets().length === 1 && s0.getLastRow() === 0 && s0.getName() !== WT_.DATA) { sh = s0; sh.setName(WT_.TAB); }
    else sh = ss.insertSheet(WT_.TAB, 0);
  }
  var hasCo = !!WT_.HAS_COMPANY[kind];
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

  if (kind === 'ud') WT_writeUdData_(ss, model); else WT_writeData_(ss, kind, model);

  sh.clear();
  sh.clearConditionalFormatRules();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations();
  sh.setHiddenGridlines(true);

  var tables = kind === 'ud' ? WT_udTables_(model.ud, WT_udMeta_(model), WT_udPick_(pick, ss)) : WT_layout_(kind, model);
  var nCols = Math.max.apply(null, tables.map(function (t) { return t.cols.length; }));
  var need = 4 + tables.reduce(function (a, t) { return a + t.rows.length + 4; }, 0);
  WT_fit_(sh, need, Math.max(nCols, 12));
  var C = WT_.COLORS;

  // rows 1-3: title, filters, data date
  sh.getRange('A1').setValue(cfg.title).setFontSize(14).setFontWeight('bold').setFontColor(C.head);
  var r2 = ['Month', pick.m, 'Week', pick.w, 'Date from', pick.from, 'Date to', pick.to];
  if (hasCo) r2.push('Company', pick.c);
  sh.getRange(2, 1, 1, r2.length).setNumberFormat('@');   // text, so "Nov-26" never turns into a date
  sh.getRange('F2').setNumberFormat('dd-mm-yyyy');
  sh.getRange('H2').setNumberFormat('dd-mm-yyyy');
  sh.getRange(2, 1, 1, r2.length).setValues([r2]);
  var box = function (rg) {
    return rg.setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('center')
      .setBorder(true, true, true, true, false, false, '#9AA0A6', SpreadsheetApp.BorderStyle.SOLID);
  };
  var dd = function (a1, list) {
    box(sh.getRange(a1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build()));
  };
  dd('B2', months);
  dd('D2', ['All'].concat(WT_WEEKS_));
  if (hasCo) dd('J2', ['Both', 'Parivahan', 'Express']);
  ['F2', 'H2'].forEach(function (a) {
    box(sh.getRange(a).setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).build()));
  });
  ['A2', 'C2', 'E2', 'G2', 'I2'].forEach(function (a) { sh.getRange(a).setFontColor(C.sub).setHorizontalAlignment('right'); });
  sh.getRange('A3').setValue('Data up to').setFontColor(C.sub).setHorizontalAlignment('right');
  sh.getRange('B3').setValue(WT_dmy_(model.lastDay)).setFontColor(C.sub);
  WT_paint_(sh, tables);
  ss.setActiveSheet(sh);
  SpreadsheetApp.flush();
}

/** Writes the tables from row 5 down. A table has formulas (cols[].f) or plain values (t.data). */
function WT_paint_(sh, tables) {
  var C = WT_.COLORS;
  var nCols = Math.max.apply(null, tables.map(function (t) { return t.cols.length; }));
  var r = 5, rules = [], firstTop = 0;
  tables.forEach(function (t, ti) {
    if (tables.length > 1) { sh.getRange(r, 1).setValue(t.title).setFontWeight('bold').setFontColor(C.head); r++; }
    var top = r, first = r + 1, n = t.rows.length, nc = t.cols.length;
    if (!firstTop) firstTop = top;
    if (t.data) {
      sh.getRange(top, 1, 1, nc).setValues([t.cols.map(function (c) { return c.h; })]);
      sh.getRange(first, 1, n, nc).setValues(t.rows.map(function (x, i) { return [x.label].concat(t.data[i]); }));
    } else {
      sh.getRange(top, 1, 1, nc).setFormulas([t.cols.map(function (c) { return c.h; })]);
      sh.getRange(first, 1, n, 1).setValues(t.rows.map(function (x) { return [x.label]; }));
      sh.getRange(first, 2, n, nc - 1).setFormulas(t.rows.map(function (x, i) {
        var zc = x.z || ('$A' + (first + i)), gc = x.g || '"*"';
        return t.cols.slice(1).map(function (c) { return '=' + c.f(zc, gc); });
      }));
    }
    sh.getRange(top, 1, 1, nc).setBackground(C.head).setFontColor(C.headText).setFontWeight('bold').setWrap(true)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
    if (t.monthFrom) sh.getRange(top, t.monthFrom, 1, nc - t.monthFrom + 1).setBackground(C.head2);
    sh.setRowHeight(top, 48);
    sh.getRange(first, 1, n, nc).setBorder(true, true, true, true, true, true, C.line, SpreadsheetApp.BorderStyle.SOLID);
    sh.getRange(first, 2, n, nc - 1).setHorizontalAlignment('right');
    sh.getRange(first + n - 1, 1, 1, nc).setBackground(C.total).setFontWeight('bold');
    t.cols.forEach(function (c, j) {
      if (c.fmt) sh.getRange(first, j + 1, n, 1).setNumberFormat(c.fmt);
      if (!c.signed) return;
      var rg = sh.getRange(first, j + 1, n, 1), pos = c.signed === 'up' ? C.good : C.bad, neg = c.signed === 'up' ? C.bad : C.good;
      rules.push(SpreadsheetApp.newConditionalFormatRule().whenNumberGreaterThan(0).setFontColor(pos).setRanges([rg]).build());
      rules.push(SpreadsheetApp.newConditionalFormatRule().whenNumberLessThan(0).setFontColor(neg).setRanges([rg]).build());
    });
    r = first + n + 1;
  });
  sh.setColumnWidth(1, 150);
  for (var j = 2; j <= nCols; j++) sh.setColumnWidth(j, tables[0].width || 92);
  sh.setFrozenRows(tables.length > 1 ? 3 : firstTop);
  sh.setFrozenColumns(1);
  sh.setConditionalFormatRules(rules);
}

function WT_writeData_(ss, kind, model) {
  var d = ss.getSheetByName(WT_.DATA) || ss.insertSheet(WT_.DATA);
  var vals = [['Month', 'Week', 'Company', 'Zone', 'Same days', 'Date', 'Day', kind === 'xs' ? 'Customer' : 'Country'].concat(WT_DATA_COLS_[kind])];
  var agg = model.agg[kind];
  Object.keys(agg).sort().forEach(function (k) {
    var p = k.split('\u0001'), iso = p[5] || '';
    var dt = iso ? new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) : '';
    vals.push([p[0], p[1], p[2] || 'UNSPECIFIED', p[3], p[4], dt, iso ? +iso.slice(8, 10) : '', p[6] || '-'].concat(agg[k]));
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
 * One SUMIFS over the data tab. col = sum column as named in WT_layout_ (F..I = the 4 sums, stored in I..L).
 * o.wk / o.z / o.co / o.g (country) / o.mon / o.cmp = criteria. Dates: the Date from / Date to cells (F2 / H2)
 * filter the ongoing period by date and the last-month comparison by day of month. o.nodate: no date filter.
 */
var WT_SUMCOL_ = { F: 'I', G: 'J', H: 'K', I: 'L', J: 'M' };
function WT_s_(col, o) {
  var D = WT_.DATA, c = WT_SUMCOL_[col];
  return 'SUMIFS(' + D + '!$' + c + ':$' + c + ',' + WT_crit_(o) + ')';
}
/** Distinct customers (data column H) with a value in the first sum column, same criteria as WT_s_. */
function WT_cu_(o) {
  var D = WT_.DATA;
  return 'COUNTUNIQUEIFS(' + D + '!$H:$H,' + WT_crit_(o) + ',' + D + '!$I:$I,">0")';
}
function WT_crit_(o) {
  var D = WT_.DATA;
  var s = D + '!$A:$A,' + (o.mon || '$B$2') + ',' +
    D + '!$B:$B,' + o.wk + ',' +
    D + '!$C:$C,' + (o.co || '"*"') + ',' +
    D + '!$D:$D,' + o.z + ',' +
    D + '!$E:$E,' + (o.cmp || '"*"');
  if (o.g && o.g !== '"*"') s += ',' + D + '!$H:$H,' + o.g;
  if (!o.nodate) {
    if (o.mon) s += ',' + D + '!$G:$G,">="&IF(ISNUMBER($F$2),DAY($F$2),1),' + D + '!$G:$G,"<="&IF(ISNUMBER($H$2),DAY($H$2),31)';
    else s += ',' + D + '!$F:$F,">="&IF(ISNUMBER($F$2),$F$2,DATE(2000,1,1)),' + D + '!$F:$F,"<="&IF(ISNUMBER($H$2),$H$2,DATE(2100,1,1))';
  }
  return s;
}

/** Tables of one tracker: [{ title, cols: [{ h, f(zoneCrit, countryCrit), fmt, signed }], rows: [{ label, z?, g? }], monthFrom, width }] */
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
  var zoneRows = model.zones.map(function (z) { return { label: z }; }).concat([{ label: 'Total', z: '"*"' }]);
  var cols = [{ h: '="Zone"' }];

  if (kind === 'ftl') {
    var ratio = function (o) {   // "below / FTL GRs" text, – when there are no FTL GRs
      var n = WT_s_('F', o), b = WT_s_('G', o);
      return 'IF(' + n + '=0,"–",' + b + '&" / "&' + n + ')';
    };
    WT_WEEKS_.forEach(function (w, i) {
      cols.push({ h: wkHead(i, 'below / FTL GRs'), f: function (z, g) { return ratio({ wk: '"' + w + '"', z: z, g: g }); } });
    });
    var monthFrom = cols.length + 1;
    cols.push({ h: '=' + per + '&CHAR(10)&"below GP GRs"', fmt: '#,##0', f: function (z, g) { return WT_s_('G', { wk: WK, z: z, g: g }); } });
    cols.push({ h: '=' + per + '&CHAR(10)&"FTL GRs"', fmt: '#,##0', f: function (z, g) { return WT_s_('F', { wk: WK, z: z, g: g }); } });
    cols.push({ h: '="% below"', fmt: '0.0%', f: function (z, g) {
      return 'IFERROR(' + WT_s_('G', { wk: WK, z: z, g: g }) + '/' + WT_s_('F', { wk: WK, z: z, g: g }) + ',0)'; } });
    cols.push({ h: '="GP gap"&CHAR(10)&"(Rs Lacs)"', fmt: '#,##0.00', f: function (z, g) { return WT_s_('H', { wk: WK, z: z, g: g }) + '/100000'; } });
    var t1 = { title: 'Zone-wise', cols: cols, rows: zoneRows, monthFrom: monthFrom, width: 100 };

    var cCols = [{ h: '="Destination country"&CHAR(10)&"(GP threshold)"' }].concat(cols.slice(1));
    var cRows = WT_COUNTRIES_.map(function (c) {
      return { label: c[1] + ' (< ' + WT_.THRESHOLDS[c[0]] + '%)', z: '"*"', g: '"' + c[0] + '"' };
    }).concat([{ label: 'Total', z: '"*"', g: '"*"' }]);
    var t2 = { title: 'Country-wise', cols: cCols, rows: cRows, monthFrom: monthFrom, width: 100 };

    var xCols = [{ h: '="Zone"' }];
    WT_COUNTRIES_.forEach(function (c) {
      xCols.push({ h: '="' + c[1] + '"&CHAR(10)&"(< ' + WT_.THRESHOLDS[c[0]] + '%) below / FTL"', f: function (z) { return ratio({ wk: WK, z: z, g: '"' + c[0] + '"' }); } });
    });
    xCols.push({ h: '="Total"&CHAR(10)&"below / FTL"', f: function (z) { return ratio({ wk: WK, z: z }); } });
    xCols.push({ h: '="% below"', fmt: '0.0%', f: function (z) {
      return 'IFERROR(' + WT_s_('G', { wk: WK, z: z }) + '/' + WT_s_('F', { wk: WK, z: z }) + ',0)'; } });
    var t3 = { title: 'Zone × Country', cols: xCols, rows: zoneRows, monthFrom: 0, width: 100 };
    return [t1, t2, t3];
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
    return [{ title: 'Zone-wise', cols: cols, rows: zoneRows, monthFrom: mf, width: 80 }];
  }

  if (kind === 'xs') {
    var XC = 'IF($J$2="Both","*",UPPER($J$2))';
    WT_WEEKS_.forEach(function (w, i) {
      cols.push({ h: wkHead(i, 'Cross-sell Rs L'), fmt: '#,##0.00', f: function (z) {
        return 'IF(AND($B$2=' + CUR + ',' + (i * 7 + 1) + '>' + WT_.DATA + '!$Z$3),"",' + WT_s_('F', { wk: '"' + w + '"', z: z, co: XC }) + '/100000)'; } });
    });
    var xf = cols.length + 1;
    var xo = function (z) { return { wk: WK, z: z, co: XC }; };
    cols.push({ h: '=' + per + '&CHAR(10)&"Cross-sell Rs L"', fmt: '#,##0.00', f: function (z) { return WT_s_('F', xo(z)) + '/100000'; } });
    cols.push({ h: '="Customers"', fmt: '#,##0', f: function (z) { return WT_cu_(xo(z)); } });
    cols.push({ h: '="New dest zone"&CHAR(10)&"Rs L"', fmt: '#,##0.00', f: function (z) { return WT_s_('G', xo(z)) + '/100000'; } });
    cols.push({ h: '="New dest circle"&CHAR(10)&"Rs L"', fmt: '#,##0.00', f: function (z) { return WT_s_('H', xo(z)) + '/100000'; } });
    cols.push({ h: '="New product"&CHAR(10)&"(FTL/LTL) Rs L"', fmt: '#,##0.00', f: function (z) { return WT_s_('I', xo(z)) + '/100000'; } });
    cols.push({ h: '="% of Total"&CHAR(10)&"Freight"', fmt: '0.0%', f: function (z) {
      return 'IFERROR(' + WT_s_('F', xo(z)) + '/' + WT_s_('J', xo(z)) + ',0)'; } });
    return [{ title: 'Week on week, zone-wise', cols: cols, rows: zoneRows, monthFrom: xf, width: 96 }];
  }

  // nbd
  WT_WEEKS_.forEach(function (w, i) {
    // a week that has not started yet in the ongoing month stays blank (not 0)
    cols.push({ h: wkHead(i, 'NBD Revenue Rs L'), fmt: '#,##0.00', f: function (z) {
      return 'IF(AND($B$2=' + CUR + ',' + (i * 7 + 1) + '>' + WT_.DATA + '!$Z$3),"",' + WT_s_('F', { wk: '"' + w + '"', z: z }) + '/100000)'; } });
  });
  var nf = cols.length + 1;
  cols.push({ h: '=' + per + '&CHAR(10)&"NBD Revenue Rs L"', fmt: '#,##0.00', f: function (z) { return WT_s_('F', { wk: WK, z: z }) + '/100000'; } });
  cols.push({ h: '=' + per + '&CHAR(10)&"NBD customers"', fmt: '#,##0', f: function (z) { return WT_s_('G', { wk: WK, z: z }); } });
  cols.push({ h: '="Lost customers"&CHAR(10)&"(start of "&$B$2&")"', fmt: '#,##0', f: function (z) { return WT_s_('I', { wk: '"-"', z: z, nodate: 1 }); } });
  cols.push({ h: '=' + per + '&CHAR(10)&"Reactivated"', fmt: '#,##0', f: function (z) { return WT_s_('H', { wk: WK, z: z }); } });
  cols.push({ h: '="Lost customers"&CHAR(10)&"reactivated %"', fmt: '0.0%', f: function (z) {
    return 'IFERROR(' + WT_s_('H', { wk: WK, z: z }) + '/' + WT_s_('I', { wk: '"-"', z: z, nodate: 1 }) + ',0)'; } });
  cols.push({ h: '="NBD Revenue"&CHAR(10)&"vs "&' + PREV, fmt: '+0.0%;-0.0%;0.0%', signed: 'up', f: function (z) {
    return 'IF($B$2<>' + CUR + ',"–",IFERROR(' + WT_s_('F', { wk: WK, z: z }) + '/' + WT_s_('F', { wk: WK, z: z, mon: PREV, cmp: CMP }) + '-1,"–"))'; } });
  return [{ title: 'Zone-wise', cols: cols, rows: zoneRows, monthFrom: nf, width: 96 }];
}

function WT_fit_(sh, rows, cols) {
  if (sh.getMaxRows() < rows) sh.insertRowsAfter(sh.getMaxRows(), rows - sh.getMaxRows());
  if (sh.getMaxColumns() < cols) sh.insertColumnsAfter(sh.getMaxColumns(), cols - sh.getMaxColumns());
}


/* ================================ upscaling and downscaling ================================ */
/*
 * Up / down needs one comparison per customer, so the sheet cannot do it with formulas. The engine
 * keeps Total Freight per consignor, booking zone, company and day for the last 4 months in the hidden
 * "data" tab, and the tables are written as values. When the reader changes Month, Week, Date or
 * Company, an edit trigger on that sheet (installed by Refresh now / Turn on) works the tables out again.
 *
 *   Weekly:  the picked week vs the week before, same number of days (W1 is compared with W4 of the
 *            last month). Week "All" = the latest complete week of the month.
 *   Monthly: the month vs the last month, same days (the ongoing month runs to the last data day).
 *   Dates:   Date from / Date to replace the week: the Weekly table compares those days with the same
 *            number of days just before, the Monthly table with the same dates one month earlier.
 * Customer = consignor in a booking zone. Upscale / Downscale = Total Freight up / down; a change under
 * Rs 500 or 0.05% is flat. New = nothing in the earlier period. Lost = nothing in this period.
 */
function WT_writeUdData_(ss, model) {
  var d = ss.getSheetByName(WT_.DATA) || ss.insertSheet(WT_.DATA);
  var vals = [['Consignor', 'Zone', 'Company', 'Date', 'Total Freight (Rs)']].concat(model.ud);
  d.clear();
  WT_fit_(d, vals.length + 1, 26);
  d.getRange(1, 1, vals.length, 4).setNumberFormat('@');
  d.getRange(1, 1, vals.length, 5).setValues(vals);
  d.getRange('Y1:Y8').setValues([['Ongoing month'], ['Last month'], ['Last data day (ongoing month)'], ['Days in ongoing month'],
    ['Days in last month'], ['Data up to'], ['Zones'], ['Month number']]);
  d.getRange('Z1:Z8').setNumberFormat('@').setValues([[model.cur], [model.prev], [String(model.cutDay)], [String(model.curDays)],
    [String(model.prevDays)], [model.lastDay], [model.zones.join('|')], [String(model.curI)]]);
  if (!d.isSheetHidden()) d.hideSheet();
}

function WT_udMeta_(model) {
  return { cur: model.cur, prev: model.prev, curI: model.curI, cutDay: model.cutDay, lastDay: model.lastDay, zones: model.zones };
}

/** Month / Week / Company / dates as picked on the sheet; dates as yyyy-mm-dd. */
function WT_udPick_(pick, ss) {
  var iso = function (v) {
    if (!(v instanceof Date)) return '';
    if (typeof Utilities !== 'undefined') return Utilities.formatDate(v, ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd');
    return v.getFullYear() + '-' + ('0' + (v.getMonth() + 1)).slice(-2) + '-' + ('0' + v.getDate()).slice(-2);
  };
  return { m: pick.m, w: pick.w, c: pick.c, from: iso(pick.from), to: iso(pick.to) };
}

/** Edit trigger on the Upscaling and Downscaling sheet: a filter changed, work the tables out again. */
function weeklyTrackersUdEdit(e) {
  var rg = e && e.range;
  if (!rg || rg.getRow() > 2 || rg.getLastRow() < 2) return;
  var sh = rg.getSheet();
  if (sh.getName() !== WT_.TAB) return;
  var ss = sh.getParent();
  if (ss.getId() !== WT_.SHEETS.ud.id) return;
  var d = ss.getSheetByName(WT_.DATA);
  if (!d || d.getLastRow() < 2) return;
  var z = d.getRange('Z1:Z8').getDisplayValues().map(function (x) { return x[0]; });
  var meta = { cur: z[0], prev: z[1], cutDay: +z[2], lastDay: z[5], zones: z[6] ? z[6].split('|') : [], curI: +z[7] };
  var rows = d.getRange(2, 1, d.getLastRow() - 1, 5).getValues();
  var top = sh.getRange('A2:J2'), disp = top.getDisplayValues()[0], raw = top.getValues()[0];
  var pick = {
    m: disp[1] === meta.prev ? meta.prev : meta.cur,
    w: /^(All|W[1-5])$/.test(disp[3]) ? disp[3] : 'All',
    c: /^(Parivahan|Express|Both)$/.test(disp[9]) ? disp[9] : 'Both',
    from: raw[5] instanceof Date ? raw[5] : '', to: raw[7] instanceof Date ? raw[7] : ''
  };
  var tables = WT_udTables_(rows, meta, WT_udPick_(pick, ss));
  sh.getRange(4, 1, sh.getMaxRows() - 3, sh.getMaxColumns()).clear();
  WT_paint_(sh, tables);
  SpreadsheetApp.flush();
}

/** The edit trigger for the Upscaling and Downscaling sheet, once. */
function WT_ensureUdTrigger_() {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'weeklyTrackersUdEdit'; });
  if (!has) ScriptApp.newTrigger('weeklyTrackersUdEdit').forSpreadsheet(WT_.SHEETS.ud.id).onEdit().create();
}

function WT_iso_(y, m0, d) {
  var t = new Date(Date.UTC(y, m0, d));
  return t.toISOString().slice(0, 10);
}
function WT_addD_(iso, n) { return WT_iso_(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n); }
function WT_days_(a, b) { return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 864e5) + 1; }
function WT_mdate_(mi, day) { return WT_iso_(Math.floor(mi / 12), mi % 12, Math.min(day, WT_daysIn_(mi))); }
/** Same date one month earlier (31 Oct -> 30 Sep). */
function WT_backMonth_(iso) { return WT_mdate_(WT_mi_(iso) - 1, +iso.slice(8, 10)); }
/** "22-28 Oct" or "30 Oct-02 Nov". */
function WT_span_(a, b) {
  var mo = function (iso) { return WT_MON_[+iso.slice(5, 7) - 1]; };
  if (a === b) return +a.slice(8, 10) + ' ' + mo(a);
  if (a.slice(0, 7) === b.slice(0, 7)) return +a.slice(8, 10) + '-' + +b.slice(8, 10) + ' ' + mo(a);
  return +a.slice(8, 10) + ' ' + mo(a) + '-' + +b.slice(8, 10) + ' ' + mo(b);
}

/** rows: [consignor, zone, company, yyyy-mm-dd, Total Freight Rs]. Returns the Weekly and Monthly tables. */
function WT_udTables_(rows, meta, pick) {
  var curI = meta.curI, mi = pick.m === meta.prev ? curI - 1 : curI;
  var D = mi === curI ? meta.cutDay : WT_daysIn_(mi);
  var co = pick.c && pick.c !== 'Both' ? pick.c.toUpperCase() : '';
  var wkTitle, wk, mo;

  if (pick.from || pick.to) {
    var a = pick.from || WT_mdate_(mi, 1), b = pick.to || WT_mdate_(mi, D);
    if (a > b) { var t = a; a = b; b = t; }
    if (b > meta.lastDay) b = meta.lastDay;
    var n = WT_days_(a, b);
    var pa = WT_addD_(a, -n), pb = WT_addD_(a, -1);
    wk = { a: a, b: b, pa: pa, pb: pb };
    wkTitle = 'Dates · ' + WT_span_(a, b) + ' vs ' + WT_span_(pa, pb) + ' (same number of days before)';
    mo = { a: a, b: b, pa: WT_backMonth_(a), pb: WT_backMonth_(b) };
    mo.title = 'Monthly · ' + WT_span_(a, b) + ' vs ' + WT_span_(mo.pa, mo.pb) + ' (same dates last month)';
  } else {
    var wi = pick.w === 'All' ? WT_udLastWeek_(mi, D) : WT_WEEKS_.indexOf(pick.w);
    var s = wi * 7 + 1, e = wi < 4 ? s + 6 : WT_daysIn_(mi);
    var label = WT_WEEKS_[wi] + ' (' + s + '-' + Math.min(e, WT_daysIn_(mi)) + ' ' + WT_MON_[mi % 12] + ')';
    if (s > D) {
      wk = null;
      wkTitle = 'Weekly · ' + label + ' has not started yet';
    } else {
      var wa = WT_mdate_(mi, s), wb = WT_mdate_(mi, Math.min(e, D)), len = WT_days_(wa, wb);
      var ps = wi > 0 ? WT_mdate_(mi, s - 7) : WT_mdate_(mi - 1, 22);
      var pw = wi > 0 ? WT_WEEKS_[wi - 1] : WT_WEEKS_[3];
      wk = { a: wa, b: wb, pa: ps, pb: WT_addD_(ps, len - 1) };
      wkTitle = 'Weekly · ' + WT_span_(wa, wb) + ' (' + WT_WEEKS_[wi] + ') vs ' + WT_span_(wk.pa, wk.pb) + ' (' + pw + ')';
    }
    mo = { a: WT_mdate_(mi, 1), b: WT_mdate_(mi, D), pa: WT_mdate_(mi - 1, 1), pb: WT_mdate_(mi - 1, Math.min(D, WT_daysIn_(mi - 1))) };
    mo.title = 'Monthly · ' + WT_mlab_(mi) + ' (' + WT_span_(mo.a, mo.b) + ') vs ' + WT_mlab_(mi - 1) + ' (' + WT_span_(mo.pa, mo.pb) + ')';
  }
  return [WT_udTable_(rows, meta, co, wk, wkTitle), WT_udTable_(rows, meta, co, mo, mo.title)];
}

/** Week "All": the latest week that is complete in the data, else the week that is running. */
function WT_udLastWeek_(mi, D) {
  for (var i = 4; i >= 0; i--) {
    var end = i < 4 ? i * 7 + 7 : WT_daysIn_(mi);
    if (end <= D) return i;
  }
  return Math.min(4, Math.floor((D - 1) / 7));
}

var WT_UD_HEADS_ = ['Zone', 'Upscale\ncustomers', 'Upscale\nRs L (+)', 'Downscale\ncustomers', 'Downscale\nRs L (-)',
  'New\ncustomers', 'New\nRs L', 'Lost\ncustomers', 'Lost\nRs L (-)', 'Revenue\nthis period Rs L', 'Revenue\nearlier period Rs L', 'Net change\nRs L'];

function WT_udTable_(rows, meta, co, p, title) {
  var cur = {}, prev = {};
  if (p) rows.forEach(function (r) {
    if (co && String(r[2]).toUpperCase() !== co) return;
    var d = String(r[3]), k = r[0] + '\u0001' + r[1], v = Number(r[4]) || 0;
    if (d >= p.a && d <= p.b) cur[k] = (cur[k] || 0) + v;
    if (d >= p.pa && d <= p.pb) prev[k] = (prev[k] || 0) + v;
  });
  var zs = meta.zones.slice(), by = {};
  var get = function (z) {
    if (!by[z]) { by[z] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; if (zs.indexOf(z) < 0) zs.push(z); }
    return by[z];
  };
  zs.forEach(get);
  var seen = {};
  Object.keys(cur).concat(Object.keys(prev)).forEach(function (k) {
    if (seen[k]) return; seen[k] = 1;
    var c = cur[k] || 0, b = prev[k] || 0, o = get(k.split('\u0001')[1]);
    if (Math.abs(b) < 1e-9 && Math.abs(c) < 1e-9) return;
    var dlt = c - b;
    if (Math.abs(b) < 1e-9) { o[4]++; o[5] += c; }
    else if (Math.abs(c) < 1e-9) { o[6]++; o[7] -= b; }
    else if (Math.abs(dlt) < WT_.UD_FLAT_RS || Math.abs(dlt) / Math.abs(b) * 100 < WT_.UD_FLAT_PCT) { /* flat */ }
    else if (dlt > 0) { o[0]++; o[1] += dlt; }
    else { o[2]++; o[3] += dlt; }
    o[8] += c; o[9] += b;
  });
  var tot = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  zs.forEach(function (z) { by[z][10] = by[z][8] - by[z][9]; by[z].forEach(function (v, i) { tot[i] += v; }); });
  var L = function (o) { return o.map(function (v, i) { return i % 2 === 0 && i < 8 ? v : Math.round(v / 1000) / 100; }); };
  var fm = ['#,##0', '#,##0.00', '#,##0', '#,##0.00', '#,##0', '#,##0.00', '#,##0', '#,##0.00', '#,##0.00', '#,##0.00', '#,##0.00'];
  var sg = [0, 'up', 0, 'up', 0, 0, 0, 'up', 0, 0, 'up'];
  return {
    title: title,
    cols: WT_UD_HEADS_.map(function (h, i) { return { h: h, fmt: i ? fm[i - 1] : null, signed: i ? sg[i - 1] || null : null }; }),
    rows: zs.map(function (z) { return { label: z }; }).concat([{ label: 'Total' }]),
    data: zs.map(function (z) { return L(by[z]); }).concat([L(tot)]),
    monthFrom: 10, width: 96
  };
}
