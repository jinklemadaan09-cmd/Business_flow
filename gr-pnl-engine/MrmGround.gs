/**
 * MRMGROUND.GS
 * ------------
 * "MRM ground analysis" Google Sheet, from the same master data the dashboard reads (engine JSON).
 * The same four lists as the ground-level MRM slides, plus Consignee leads (sheet only):
 *
 *   Lost customers     dashboard rule: business before, no GR in the NBD gap (6) months before the planning month;
 *                      CAME BACK = such a customer who booked in the planning month.
 *   Share loss         booked in 4+ of the 6 months, avg >= Rs 1 L, report month still booking but below 70% of avg,
 *                      with the destinations that stopped.
 *   New not repeating  first booking ever in the 3 months before the report month, nothing in the report month,
 *                      at least Rs 1 L booked.
 *   Branch health      booking branch: Rs vs 6-month average, active consignors vs average, new and lost accounts.
 *   Consignee leads    consignees who received >= Rs 1 L from us in the last 4 months and never booked as consignor.
 *
 * Month filter = PLANNING month (the month you plan for, e.g. Dec-26). Report month = the month before it
 * (Nov-26); the 6-month history = the 6 months before the report month (May-26 to Oct-26).
 * Each tab: Planning month dropdown in B2, a total row, then the list (QUERY over a hidden data tab), so a
 * change of month updates the tab at once.
 *
 * Amounts in Rs Lakh. Consignor = name with PVT / LTD / brackets removed (same as the MRM deck).
 * Head Office GRs are left out (WT_isHo_). Refresh: with the GR Reports (daily 9 AM, inside WT_run_), or from
 * "GR Reports > Refresh MRM ground analysis".
 */

var MG_ = {
  id: '1j7QHi_Xm5bu7u4NT0oBlkmJzZfXTr7eiKlsmdYZuBQ0',
  title: 'MRM ground analysis',
  PLAN_MONTHS: 6,      // planning months offered in the dropdown
  LEAD_TOP: 300,       // consignee leads kept per month
  TABS: {
    lost:  { tab: 'Lost customers',    data: 'd_lost' },
    share: { tab: 'Share loss',        data: 'd_share' },
    nw:    { tab: 'New not repeating', data: 'd_new' },
    br:    { tab: 'Branch health',     data: 'd_branch' },
    lead:  { tab: 'Consignee leads',   data: 'd_leads' }
  }
};

/** Menu: refresh only this sheet. */
function mrmGroundUpdate() {
  var msg = MG_run_();
  WT_toast_(msg);
  return msg;
}

function MG_run_() {
  var props = PropertiesService.getScriptProperties(), busy = Number(props.getProperty('MG_RUNNING') || 0);
  if (busy && Date.now() - busy < 6 * 60 * 1000) return MG_.title + ': a refresh is already running.';
  props.setProperty('MG_RUNNING', String(Date.now()));
  try {
    var state = loadState_();
    if (!hasMaster_(state)) return 'No master data yet.';
    var parts = (state.masterParts || []).slice();
    var model = MG_build_(state.headers, function (each) {
      parts.forEach(function (id) { readJsonFile_(id).rows.forEach(each); });
    }, WT_extraHistory_(state));
    if (!model.plans.length) return MG_.title + ': not enough history yet (needs 7 months).';
    MG_render_(model);
    return MG_.title + ': updated (planning months ' + model.plans[model.plans.length - 1].label + ' to ' + model.plans[0].label + ').';
  } catch (err) {
    return MG_.title + ': FAILED (' + err.message + ')';
  } finally {
    props.deleteProperty('MG_RUNNING');
  }
}


/* ================================ numbers ================================ */

function MG_key_(s) {
  return String(s || '').toUpperCase().replace(/\(.*?\)/g, ' ').replace(/\b(M\/S|PVT|PRIVATE|LTD|LIMITED|LLP|CO|COMPANY|THE)\b/g, ' ').replace(/[^A-Z0-9]/g, '');
}
function MG_lab_(mi) { return WT_MON_[mi % 12] + '-' + String(Math.floor(mi / 12)).slice(2); }
function MG_r2_(v) { return Math.round(v * 100) / 100; }
function MG_top_(o) { var b = '', bv = -Infinity; for (var k in o) if (o[k] > bv) { bv = o[k]; b = k; } return b; }
function MG_zone_(z) { return WT_txt_(z).replace(/\s+RO$/i, '').replace(/\s+ZONE$/i, '').trim() || 'UNSPECIFIED'; }

/**
 * Pure (no Apps Script calls apart from the WT_ helpers), so it can be tested outside Apps Script.
 * eachRow(fn): master rows (arrays in `headers` order, ISO dates, raw Rs). extra: WT_extraHistory_ result or null
 * (older archived rows: consignor month totals only).
 */
function MG_build_(headers, eachRow, extra) {
  var ixOf = function (h) {
    return {
      d: WT_colIn_(h, ['GR DT', 'GR DATE']), z: WT_colIn_(h, ['BOOKING ZONE', 'ORIGIN ZONE']), br: WT_colIn_(h, ['BOOKING BRANCH', 'ORIGIN']),
      co: WT_colIn_(h, ['COMPANY']), p: WT_colIn_(h, ['CONSIGNOR', 'CNGR']), ce: WT_colIn_(h, ['CONSIGNEE', 'CNGE']),
      tf: WT_colIn_(h, ['TOTAL FREIGHT']), lt: WT_colIn_(h, ['LOAD TYPE']), ds: WT_colIn_(h, ['DESTINATION', 'DESTNAME'])
    };
  };
  var ix = ixOf(headers);
  if (ix.d < 0 || ix.p < 0 || ix.tf < 0) throw new Error('GR DT / CONSIGNOR / TOTAL FREIGHT column not found');
  var dmap = WT_destMap_();
  var C = {}, B = {}, CE = {}, FIRST = {}, have = {}, last = '', lastMi = -1;
  var cust = function (k, name) { var c = C[k]; if (!c) c = C[k] = { name: name, m: {}, g: {}, z: {}, b: {}, pr: {}, dm: {} }; return c; };
  var ingest = function (r, x, full) {
    var d = String(r[x.d] || ''); if (d.length < 7) return;
    if (x.br >= 0 && WT_isHo_(r[x.br])) return;
    var mi = WT_mi_(d), name = WT_txt_(r[x.p]); if (!name || name === 'UNSPECIFIED') return;
    var k = MG_key_(name); if (!k) return;
    var v = WT_n_(r[x.tf]) / 1e5, c = cust(k, name);
    if (FIRST[k] == null || mi < FIRST[k]) FIRST[k] = mi;
    c.m[mi] = (c.m[mi] || 0) + v; c.g[mi] = (c.g[mi] || 0) + 1;
    if (!full) {   // archived rows: zone / branch / product only, for the lost list
      var az = MG_zone_(x.z >= 0 ? r[x.z] : ''), ab = WT_txt_(x.br >= 0 ? r[x.br] : '') || 'UNSPECIFIED';
      var azz = c.z[mi] || (c.z[mi] = {}); azz[az] = (azz[az] || 0) + v;
      var abb = c.b[mi] || (c.b[mi] = {}); abb[ab] = (abb[ab] || 0) + v;
      var aco = WT_up_(r, x.co), alt = WT_lt_(x.lt >= 0 ? r[x.lt] : ''), apr = /EXP/.test(aco) ? 'EXP' : alt === 'FTL' ? 'FTL' : 'PTL';
      c.pr[apr] = (c.pr[apr] || 0) + v;
      return;
    }
    have[mi] = 1; if (mi > lastMi) lastMi = mi; if (d > last) last = d;
    var z = MG_zone_(x.z >= 0 ? r[x.z] : ''), br = WT_txt_(x.br >= 0 ? r[x.br] : '') || 'UNSPECIFIED';
    var co = WT_up_(r, x.co), lt = WT_lt_(x.lt >= 0 ? r[x.lt] : ''), pr = /EXP/.test(co) ? 'EXP' : lt === 'FTL' ? 'FTL' : 'PTL';
    var zz = c.z[mi] || (c.z[mi] = {}); zz[z] = (zz[z] || 0) + v;
    var bb = c.b[mi] || (c.b[mi] = {}); bb[br] = (bb[br] || 0) + v;
    c.pr[pr] = (c.pr[pr] || 0) + v;
    var ds = WT_txt_(x.ds >= 0 ? r[x.ds] : '').toUpperCase() || '-';
    var dm = c.dm[mi] || (c.dm[mi] = {}); dm[ds] = (dm[ds] || 0) + v;
    var b = B[br] || (B[br] = { z: {}, m: {}, act: {} }); b.z[z] = (b.z[z] || 0) + v; b.m[mi] = (b.m[mi] || 0) + v;
    var a = b.act[mi] || (b.act[mi] = {}); a[k] = 1;
    if (x.ce >= 0) {
      var cn = WT_txt_(r[x.ce]);
      if (cn && cn !== 'UNSPECIFIED') {
        var ck = MG_key_(cn), e = CE[ck] || (CE[ck] = { name: cn, m: {}, g: {}, by: {}, ds: {}, ct: {} });
        e.m[mi] = (e.m[mi] || 0) + v; e.g[mi] = (e.g[mi] || 0) + 1;
        var by = e.by[mi] || (e.by[mi] = {}); by[name] = (by[name] || 0) + v;
        e.ds[ds] = (e.ds[ds] || 0) + v; var ct = dmap[ds] || 'INDIA'; e.ct[ct] = (e.ct[ct] || 0) + 1;
      }
    }
  };
  eachRow(function (r) { ingest(r, ix, true); });
  if (extra) extra(function (h, rows) { var x = ixOf(h); if (x.d < 0 || x.p < 0 || x.tf < 0) return; rows.forEach(function (r) { ingest(r, x, false); }); });

  var firstMi = Infinity; Object.keys(C).forEach(function (k) { Object.keys(C[k].m).forEach(function (m) { if (+m < firstMi) firstMi = +m; }); });
  var out = { plans: [], lost: [], share: [], nw: [], br: [], lead: [], lastDay: last };
  if (lastMi < 0) return out;
  var sum = function (a, f) { var t = 0; for (var i = 0; i < a.length; i++) t += f(a[i]); return t; };
  var merge = function (objs) { var o = {}; objs.forEach(function (x) { if (x) for (var k in x) o[k] = (o[k] || 0) + x[k]; }); return o; };

  for (var P = lastMi; P >= lastMi - MG_.PLAN_MONTHS + 1; P--) {
    var R = P - 1, H6 = [R - 6, R - 5, R - 4, R - 3, R - 2, R - 1], H3 = [R - 3, R - 2, R - 1];
    if (H6[0] < firstMi) break;
    var PL = MG_lab_(P), labs = { plan: PL, rep: MG_lab_(R), h: H6.map(MG_lab_) };
    out.plans.push({ label: PL, labs: labs });
    Object.keys(C).forEach(function (k) {
      var c = C[k], act = 0, tot = 0, gr6 = 0;
      H6.forEach(function (m) { var v = c.m[m] || 0; if (v > 0.05) act++; tot += v; gr6 += c.g[m] || 0; });
      var avg = tot / 6, rm = c.m[R] || 0, pm = c.m[P] || 0;
      var zone = MG_top_(merge(H6.map(function (m) { return c.z[m]; }))) || MG_top_(c.z[R] || {}) || '-';
      var br = MG_top_(merge(H6.map(function (m) { return c.b[m]; }))) || MG_top_(c.b[R] || {}) || '-';
      var pr = MG_top_(c.pr) || '';
      // LOST (dashboard rule): business before, no GR in the GAP months before the planning month.
      // "Before" includes archived half-years (complete list); zone / branch come from those rows too.
      var GAP = WT_.NBD_GAP || 6, W0 = P - GAP, bef = [], inWin = false;
      Object.keys(c.m).forEach(function (m) { m = +m; if (c.m[m] > 0.005) { if (m < W0) bef.push(m); else if (m < P) inWin = true; } });
      if (bef.length && !inWin) {
        bef.sort(function (x, y) { return x - y; });
        var lm = bef[bef.length - 1], aAvg = sum(bef, function (m) { return c.m[m]; }) / bef.length;
        var lz = MG_top_(merge(bef.map(function (m) { return c.z[m]; }))) || '-', lbr = MG_top_(merge(bef.map(function (m) { return c.b[m]; }))) || '-';
        out.lost.push([PL, pm > 0.005 ? 'CAME BACK' : 'LOST', lz, lbr, c.name, pr, MG_lab_(lm), MG_r2_(c.m[lm]), MG_r2_(aAvg), bef.length, MG_r2_(pm), '', '']);
      }
      // SHARE LOSS
      if (act >= 4 && avg >= 1 && rm >= 0.01 && rm < avg * 0.7) {
        var hd = merge(H6.map(function (m) { return c.dm[m]; })), rd = c.dm[R] || {}, stop = [], stopV = 0;
        Object.keys(hd).forEach(function (dn) { var v = hd[dn] / 6; if (v >= 0.25 && !(rd[dn] > 0)) { stop.push([dn, v]); stopV += v; } });
        stop.sort(function (a, b) { return b[1] - a[1]; });
        out.share.push([PL, zone, br, c.name, MG_r2_(avg), MG_r2_(rm), MG_r2_(avg - rm), MG_r2_(gr6 / 6), c.g[R] || 0, MG_r2_(stopV),
          stop.slice(0, 5).map(function (s) { return s[0] + ' ' + s[1].toFixed(2); }).join(', ') || 'Same lanes, less volume']);
      }
      // NEW NOT REPEATING
      if (H3.indexOf(FIRST[k]) >= 0 && rm < 0.01 && tot >= 1) {
        out.nw.push([PL, zone, br, c.name, MG_lab_(FIRST[k]), act, gr6, MG_r2_(tot), gr6 ? MG_r2_(tot / gr6) : 0, MG_r2_(pm), '', '']);
      }
    });
    // BRANCH HEALTH
    var lostBy = {};
    out.lost.forEach(function (x) { if (x[0] === PL && x[1] === 'LOST' && x[9] >= 3 && x[8] >= 1) { var b = lostBy[x[3]] || (lostBy[x[3]] = { n: 0, v: 0 }); b.n++; b.v += x[8]; } });
    var newBy = {}; Object.keys(C).forEach(function (k) { if (FIRST[k] === R) { var b = MG_top_(C[k].b[R] || {}); if (b) newBy[b] = (newBy[b] || 0) + 1; } });
    Object.keys(B).forEach(function (bn) {
      var b = B[bn], vH = sum(H6, function (m) { return b.m[m] || 0; }) / 6; if (vH < 5) return;
      var aH = sum(H6, function (m) { return Object.keys(b.act[m] || {}).length; }) / 6, aR = Object.keys(b.act[R] || {}).length, v = b.m[R] || 0;
      var ls = lostBy[bn] || { n: 0, v: 0 };
      var rd = ls.n >= 2 ? ls.n + ' regular accounts lost: retention issue' : aR < aH * 0.85 ? 'Fewer customers booking: field visits needed' : v < vH ? 'Same customers, smaller loads: share loss' : 'Growing';
      out.br.push([PL, MG_zone_(MG_top_(b.z)), bn, MG_r2_(vH), MG_r2_(v), MG_r2_(v - vH), MG_r2_(aH), aR, newBy[bn] || 0, ls.n, MG_r2_(ls.v), rd]);
    });
    // CONSIGNEE LEADS (4 months up to the report month)
    var M4 = [R - 3, R - 2, R - 1, R], L = [];
    Object.keys(CE).forEach(function (ck) {
      if (C[ck]) return;   // already a consignor with us
      var e = CE[ck], v = sum(M4, function (m) { return e.m[m] || 0; }); if (v < 1) return;
      var by = merge(M4.map(function (m) { return e.by[m]; })), ct = MG_top_(e.ct);
      L.push([PL, e.name, MG_top_(e.ds) || '-', ct === 'INDIA' ? 'India' : ct.charAt(0) + ct.slice(1).toLowerCase(), MG_r2_(v), sum(M4, function (m) { return e.g[m] || 0; }),
        MG_top_(by), Object.keys(by).length, ct === 'INDIA' ? 'Their outbound + return loads' : 'Return loads from ' + ct.charAt(0) + ct.slice(1).toLowerCase(), '']);
    });
    L.sort(function (a, b) { return b[4] - a[4]; });
    out.lead = out.lead.concat(L.slice(0, MG_.LEAD_TOP));
  }
  return out;
}


/* ================================ sheet ================================ */

var MG_SPEC_ = {
  lost: { title: 'Lost customer retention', sort: 'I desc',
    cols: ['Planning month', 'Status', 'Zone', 'Branch', 'Consignor', 'Product', 'Last booked', 'Rs that month (L)', 'Avg Rs / month when active (L)', 'Months active', 'Planning month so far (Rs L)', 'Reason (after call)', 'Owner'],
    num: [8, 9, 10, 11], note: 'Lost = business before, but no GR in the ' + ((typeof WT_ !== 'undefined' && WT_.NBD_GAP) || 6) + ' months before the planning month (dashboard NBD gap). CAME BACK = lost at the start of the planning month and booked in it. Avg = average of the months with business before.' },
  share: { title: 'Share loss: customers still booking but less', sort: 'G desc',
    cols: ['Planning month', 'Zone', 'Branch', 'Consignor', '6M avg (Rs L)', 'Report month (Rs L)', 'Gap (Rs L)', '6M avg GRs', 'Report month GRs', 'Stopped lanes (Rs L/month)', 'Lanes stopped (Rs L/month before)'],
    num: [5, 6, 7, 8, 9, 10], note: 'Booked in 4+ of the 6 months, avg >= Rs 1 L/month, report month still booking but below 70% of the average. Lanes stopped = destinations worth Rs 0.25 L/month or more before, nil in the report month.' },
  nw: { title: 'New customers not repeating', sort: 'H desc',
    cols: ['Planning month', 'Zone', 'Branch', 'Consignor', 'First booked', 'Months booked', 'GRs', 'Rs booked (L)', 'Rs per GR (L)', 'Planning month so far (Rs L)', 'Reason (after call)', 'Owner'],
    num: [6, 7, 8, 10], note: 'First booking ever in the 3 months before the report month, nothing in the report month, at least Rs 1 L booked.' },
  br: { title: 'Branch health: customer base', sort: 'F asc',
    cols: ['Planning month', 'Zone', 'Branch', '6M avg (Rs L)', 'Report month (Rs L)', 'Gap (Rs L)', 'Active customers avg', 'Active report month', 'New', 'Lost regular', 'Lost (Rs L/month)', 'Reading'],
    num: [4, 5, 6, 7, 8, 9, 10, 11], note: 'Booking branches with avg >= Rs 5 L/month, weakest first. Fewer active customers = coverage; same customers but lower Rs = share loss; lost accounts = retention.' },
  lead: { title: 'Consignee leads: receive our loads but never book', sort: 'E desc',
    cols: ['Planning month', 'Consignee (receiver)', 'City', 'Country', 'Rs received, 4 months (L)', 'GRs', 'Top consignor (sender)', 'No. of senders', 'What to offer', 'Owner'],
    num: [5, 6, 8], note: 'Consignees who received Rs 1 L or more from us in the report month and the 3 months before, and never booked as a consignor. Top ' + MG_.LEAD_TOP + ' per month.' }
};

function MG_render_(model) {
  var ss = SpreadsheetApp.openById(MG_.id), C = WT_.COLORS;
  var months = model.plans.map(function (p) { return p.label; });
  // meta: month labels for the notes
  var meta = ss.getSheetByName('d_meta') || ss.insertSheet('d_meta');
  var mv = [['Planning month', 'Report month', 'Month -6', 'Month -5', 'Month -4', 'Month -3', 'Month -2', 'Month -1']]
    .concat(model.plans.map(function (p) { return [p.label, p.labs.rep].concat(p.labs.h); }));
  meta.clear(); WT_fit_(meta, mv.length + 1, 8);
  meta.getRange(1, 1, mv.length, 8).setNumberFormat('@').setValues(mv);
  if (!meta.isSheetHidden()) meta.hideSheet();

  var order = ['lost', 'share', 'nw', 'br', 'lead'], first = null;
  order.forEach(function (key, ti) {
    var T = MG_.TABS[key], S = MG_SPEC_[key], rows = model[key], nc = S.cols.length;
    // hidden data tab
    var d = ss.getSheetByName(T.data) || ss.insertSheet(T.data);
    var vals = [S.cols].concat(rows);
    d.clear(); WT_fit_(d, vals.length + 1, nc);
    d.getRange(1, 1, vals.length, 1).setNumberFormat('@');
    // text columns (month labels like Feb-26) stay text, or Sheets reads them as dates
    for (var j = 2; j <= nc; j++) {
      if (rows.length && rows.every(function (r) { return typeof r[j - 1] === 'string'; })) d.getRange(1, j, vals.length, 1).setNumberFormat('@');
    }
    d.getRange(1, 1, vals.length, nc).setValues(vals);
    if (!d.isSheetHidden()) d.hideSheet();
    // visible tab
    var sh = ss.getSheetByName(T.tab);
    if (!sh) {
      var s0 = ss.getSheets()[0];
      if (ti === 0 && s0.getLastRow() === 0 && !/^d_/.test(s0.getName())) { sh = s0; sh.setName(T.tab); }
      else sh = ss.insertSheet(T.tab, ti);
    }
    var pick = months[0];
    if (sh.getLastRow() >= 2) { var old = sh.getRange('A2:B2').getDisplayValues()[0]; if (old[0] === 'Planning month' && months.indexOf(old[1]) >= 0) pick = old[1]; }
    var perM = {}; rows.forEach(function (r) { perM[r[0]] = (perM[r[0]] || 0) + 1; });
    var maxList = Math.max.apply(null, [10].concat(Object.keys(perM).map(function (k) { return perM[k]; })));
    sh.clear(); sh.clearConditionalFormatRules();
    sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations();
    sh.setHiddenGridlines(true);
    WT_fit_(sh, maxList + 10, nc);
    sh.getRange('A1').setValue(S.title).setFontSize(14).setFontWeight('bold').setFontColor(C.head);
    sh.getRange('A2:B2').setNumberFormat('@').setValues([['Planning month', pick]]);
    sh.getRange('A2').setFontColor(C.sub).setHorizontalAlignment('right');
    sh.getRange('B2').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(months, true).setAllowInvalid(false).build())
      .setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('center')
      .setBorder(true, true, true, true, false, false, '#9AA0A6', SpreadsheetApp.BorderStyle.SOLID);
    sh.getRange('C2').setFormula('="Report month "&IFERROR(VLOOKUP($B$2,d_meta!$A:$H,2,0),"-")&" · history "&IFERROR(VLOOKUP($B$2,d_meta!$A:$H,3,0),"-")&" to "&IFERROR(VLOOKUP($B$2,d_meta!$A:$H,8,0),"-")&" (Month -6 … Month -1) · data up to ' + WT_dmy_(model.lastDay) + '"')
      .setFontColor(C.sub);
    sh.getRange('A3').setValue(S.note).setFontColor(C.sub).setFontSize(9);
    // row 4: total (all rows of the month)
    var L = function (j) { return String.fromCharCode(64 + j); };
    var tot = S.cols.map(function (c, j0) {
      var j = j0 + 1;
      if (j === 1) return '="TOTAL · "&COUNTIF(' + T.data + '!$A:$A,$B$2)&" rows"';
      if (S.num.indexOf(j) >= 0 && !/avg GRs|Active customers avg|Rs per GR|Months booked/.test(c)) return '=SUMIFS(' + T.data + '!$' + L(j) + ':$' + L(j) + ',' + T.data + '!$A:$A,$B$2)';
      return '';
    });
    sh.getRange(4, 1, 1, nc).setFormulas([tot]).setBackground(C.total).setFontWeight('bold');
    sh.getRange(4, 2, 1, nc - 1).setNumberFormat('#,##0.00');
    // rows 5+: header + list
    var sel = S.cols.map(function (c, j0) { return L(j0 + 1); }).slice(1).join(', ');
    var q = '"select ' + sel + ' where A = \'"&$B$2&"\' order by ' + S.sort + '"';
    sh.getRange(5, 1).setFormula('=IFERROR(QUERY(' + T.data + '!$A$1:$' + L(nc) + ',' + q + ',1),"No rows for this month")');
    sh.getRange(5, 1, 1, nc - 1).setBackground(C.head).setFontColor(C.headText).setFontWeight('bold').setWrap(true)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
    sh.setRowHeight(5, 40);
    sh.getRange(6, 1, maxList, nc - 1).setBorder(true, true, true, true, true, true, C.line, SpreadsheetApp.BorderStyle.SOLID);
    S.num.forEach(function (j) { sh.getRange(6, j - 1, maxList, 1).setNumberFormat('#,##0.00').setHorizontalAlignment('right'); });
    // the total row sits over the list columns (list starts at column A = data column B)
    var totShift = S.cols.slice(1).map(function (c, j0) { return tot[j0 + 1]; }); totShift[0] = tot[0];
    sh.getRange(4, 1, 1, nc).clearContent();
    sh.getRange(4, 1, 1, nc - 1).setFormulas([totShift]);
    sh.setColumnWidths(1, nc - 1, 120);
    sh.setFrozenRows(5);
    if (!first) first = sh;
  });
  if (first) ss.setActiveSheet(first);
  SpreadsheetApp.flush();
}


/* ===================== Way Forward drill (sent by the dashboard) ===================== */
/*
 * When the MRM PPT is downloaded, the dashboard sends the drill Excel's Way Forward sheets here
 * (they need the target file and push list, which live in the dashboard). Each goes to its own tab
 * of the MRM ground analysis sheet, with the same "Planning month" filter. A new download for the
 * same planning month replaces that month's rows; other months stay.
 */
var MG_WF_ = {
  'Zone gap':       { tab: 'WF Zone gap',       data: 'd_wf_zone',   note: 'Zone pace vs the planning month target, as on the MRM Way Forward slides.' },
  'Circle gap':     { tab: 'WF Circle gap',     data: 'd_wf_circle', note: 'Circle pace vs target, biggest shortfall first.' },
  'Business drill': { tab: 'WF Business drill', data: 'd_wf_biz',    note: 'Parivahan FTL / LTL and Express: zone and circle behind pace, and what is needed per day.' },
  'Nil customers':  { tab: 'WF Nil customers',  data: 'd_wf_nil',    note: 'Regular / planned customers with nothing booked yet in the planning month.' },
  'Below ask':      { tab: 'WF Below ask',      data: 'd_wf_below',  note: 'Booking, but below 60% of what is due by today.' },
  'Carrying':       { tab: 'WF Carrying',       data: 'd_wf_carry',  note: 'Ahead of what is due by today (Rs 0.5 L or more).' }
};

/** Dashboard call: payload = { plan: 'Dec-26', sheets: [[name, headers, rows], ...] }. */
function mrmDrillSave(session, payload) {
  try {
    if (SETTINGS.REQUIRE_LOGIN && !checkSession_(session)) return { ok: false, error: 'LOGIN_REQUIRED' };
    payload = payload || {};
    var plan = String(payload.plan || '');
    if (!/^[A-Z][a-z]{2}-\d\d$/.test(plan)) return { ok: false, error: 'Bad planning month' };
    var lock = LockService.getScriptLock(); lock.waitLock(30000);
    try {
      var ss = SpreadsheetApp.openById(MG_.id), n = 0;
      (payload.sheets || []).forEach(function (s) {
        var W = MG_WF_[s && s[0]]; if (!W) return;
        var heads = (s[1] || []).map(String), rows = (s[2] || []).filter(Array.isArray);
        if (!heads.length) return;
        MG_wfWrite_(ss, W, plan, heads, rows); n++;
      });
      SpreadsheetApp.flush();
      return { ok: true, tabs: n };
    } finally { lock.releaseLock(); }
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
}

function MG_wfWrite_(ss, W, plan, heads, rows) {
  var C = WT_.COLORS, cols = ['Planning month'].concat(heads), nc = cols.length;
  var d = ss.getSheetByName(W.data) || ss.insertSheet(W.data);
  var old = d.getLastRow() > 1 ? d.getRange(1, 1, d.getLastRow(), d.getLastColumn()).getValues() : [];
  var keep = [];
  if (old.length && old[0].map(String).join('|') === cols.join('|')) {
    keep = old.slice(1).filter(function (r) { return String(r[0]) !== plan && String(r[0]) !== ''; });
  }
  var vals = [cols].concat(keep).concat(rows.map(function (r) {
    var x = [plan].concat(r.slice(0, heads.length)); while (x.length < nc) x.push('');
    return x.map(function (v) { return v == null ? '' : v; });
  }));
  d.clear(); WT_fit_(d, vals.length + 1, nc);
  for (var j = 1; j <= nc; j++) {
    if (j === 1 || vals.slice(1).every(function (r) { return typeof r[j - 1] === 'string'; })) d.getRange(1, j, vals.length, 1).setNumberFormat('@');
  }
  d.getRange(1, 1, vals.length, nc).setValues(vals);
  if (!d.isSheetHidden()) d.hideSheet();

  var months = []; vals.slice(1).forEach(function (r) { if (months.indexOf(String(r[0])) < 0) months.push(String(r[0])); });
  var mi = function (lab) { return WT_MON_.indexOf(lab.slice(0, 3)) + 12 * (+lab.slice(4)); };
  months.sort(function (a, b) { return mi(b) - mi(a); });
  var perM = {}; vals.slice(1).forEach(function (r) { perM[r[0]] = (perM[r[0]] || 0) + 1; });
  var maxList = Math.max.apply(null, [10].concat(Object.keys(perM).map(function (k) { return perM[k]; })));
  var num = []; for (var k = 2; k <= nc; k++) if (vals.length > 1 && vals.slice(1).every(function (r) { return r[k - 1] === '' || typeof r[k - 1] === 'number'; })) num.push(k);

  var sh = ss.getSheetByName(W.tab) || ss.insertSheet(W.tab);
  sh.clear(); sh.clearConditionalFormatRules();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations();
  sh.setHiddenGridlines(true);
  WT_fit_(sh, maxList + 10, nc);
  var L = function (j) { return String.fromCharCode(64 + j); };
  sh.getRange('A1').setValue('Way Forward · ' + W.tab.replace(/^WF /, '')).setFontSize(14).setFontWeight('bold').setFontColor(C.head);
  sh.getRange('A2:B2').setNumberFormat('@').setValues([['Planning month', plan]]);
  sh.getRange('A2').setFontColor(C.sub).setHorizontalAlignment('right');
  sh.getRange('B2').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(months, true).setAllowInvalid(false).build())
    .setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('center')
    .setBorder(true, true, true, true, false, false, '#9AA0A6', SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange('C2').setValue('Saved from the MRM PPT download · ' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MM-yyyy HH:mm')).setFontColor(C.sub);
  sh.getRange('A3').setValue(W.note + ' Amounts in Rs Lakh. Updated each time the MRM PPT is downloaded for that planning month.').setFontColor(C.sub).setFontSize(9);
  var tot = cols.slice(1).map(function (c, j0) {
    var j = j0 + 2;
    if (j0 === 0) return '="TOTAL · "&COUNTIF(' + W.data + '!$A:$A,$B$2)&" rows"';
    if (num.indexOf(j) >= 0 && !/%|per day|L\/day|units/i.test(c)) return '=SUMIFS(' + W.data + '!$' + L(j) + ':$' + L(j) + ',' + W.data + '!$A:$A,$B$2)';
    return '';
  });
  sh.getRange(4, 1, 1, nc - 1).setFormulas([tot]).setBackground(C.total).setFontWeight('bold');
  sh.getRange(4, 2, 1, Math.max(1, nc - 2)).setNumberFormat('#,##0.00');
  var sel = cols.map(function (c, j0) { return L(j0 + 1); }).slice(1).join(', ');
  var q = '"select ' + sel + ' where A = \'"&$B$2&"\'"';
  sh.getRange(5, 1).setFormula('=IFERROR(QUERY(' + W.data + '!$A$1:$' + L(nc) + ',' + q + ',1),"No rows for this month")');
  sh.getRange(5, 1, 1, nc - 1).setBackground(C.head).setFontColor(C.headText).setFontWeight('bold').setWrap(true)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.setRowHeight(5, 40);
  sh.getRange(6, 1, maxList, nc - 1).setBorder(true, true, true, true, true, true, C.line, SpreadsheetApp.BorderStyle.SOLID);
  num.forEach(function (j) { sh.getRange(6, j - 1, maxList, 1).setNumberFormat('#,##0.00').setHorizontalAlignment('right'); });
  sh.setColumnWidths(1, nc - 1, 120);
  sh.setFrozenRows(5);
}
