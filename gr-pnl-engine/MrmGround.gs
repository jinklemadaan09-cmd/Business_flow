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
 *   Gap consignors     the consignors behind the Branch health gap: per branch, report month at least Rs 0.25 L below
 *                      their 6M avg there, split FTL / PTL / Nepal, with the consignees that dropped; Branch filter in B3.
 *   Lost regular       the customers behind Branch health "Lost regular", all branches: booked in 3+ of the 6 months,
 *                      avg >= Rs 1 L/month, nothing in the report month (same rule as the MRM slide).
 *   Consignee leads    consignees who received >= Rs 1 L from us in the last 4 months and never booked as consignor.
 *
 * Month filter = PLANNING month (the month you plan for, e.g. Dec-26). Report month = the month before it
 * (Nov-26); the 6-month history = the 6 months before the report month (May-26 to Oct-26).
 * Each tab: Report month dropdown in B2 (Nov-26 = Nov vs the May-Oct average), a total row, then the list (QUERY over a hidden data tab), so a
 * change of month updates the tab at once.
 *
 * Amounts in Rs Lakh. Consignor = name with PVT / LTD / brackets removed (same as the MRM deck).
 * Head Office GRs are left out (WT_isHo_). Archived half-years count in every 6-month history (branch totals too). Refresh: with the GR Reports (daily 9 AM, inside WT_run_), or from
 * "GR Reports > Refresh MRM ground analysis".
 */

var MG_ = {
  id: '1j7QHi_Xm5bu7u4NT0oBlkmJzZfXTr7eiKlsmdYZuBQ0',
  title: 'MRM ground analysis',
  PLAN_MONTHS: 6,      // report months offered in the dropdown (latest complete month first)
  LEAD_TOP: 300,       // consignee leads kept per month
  GAP_MIN: 0.25,       // Gap consignors: drop of at least Rs 0.25 L/month vs the 6M avg
  OTHERS: 'ALL OTHER CONSIGNORS (new / grew / small drops)',   // last row per branch on Gap consignors
  OTHERS_STATUS: 'Others (net)',
  TABS: {
    lost:  { tab: 'Lost customers',    data: 'd_lost' },
    share: { tab: 'Share loss',        data: 'd_share' },
    nw:    { tab: 'New not repeating', data: 'd_new' },
    br:    { tab: 'Branch health',     data: 'd_branch' },
    gap:   { tab: 'Gap consignors',    data: 'd_gap', branchPick: true },
    lr:    { tab: 'Lost regular',      data: 'd_lostreg' },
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
    return MG_.title + ': updated (report months ' + model.plans[model.plans.length - 1].label + ' to ' + model.plans[0].label + ').';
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
  var cust = function (k, name) { var c = C[k]; if (!c) c = C[k] = { name: name, m: {}, g: {}, z: {}, b: {}, pr: {}, dm: {}, bx: {} }; return c; };
  var ingest = function (r, x, full) {
    var d = String(r[x.d] || ''); if (d.length < 7) return;
    if (x.br >= 0 && WT_isHo_(r[x.br])) return;
    var mi = WT_mi_(d), name = WT_txt_(r[x.p]); if (!name || name === 'UNSPECIFIED') return;
    var k = MG_key_(name); if (!k) return;
    var v = WT_n_(r[x.tf]) / 1e5, c = cust(k, name);
    if (FIRST[k] == null || mi < FIRST[k]) FIRST[k] = mi;
    c.m[mi] = (c.m[mi] || 0) + v; c.g[mi] = (c.g[mi] || 0) + 1;
    var z = MG_zone_(x.z >= 0 ? r[x.z] : ''), br = WT_txt_(x.br >= 0 ? r[x.br] : '') || 'UNSPECIFIED';
    var co = WT_up_(r, x.co), lt = WT_lt_(x.lt >= 0 ? r[x.lt] : ''), pr = /EXP/.test(co) ? 'EXP' : lt === 'FTL' ? 'FTL' : 'PTL';
    var ds = WT_txt_(x.ds >= 0 ? r[x.ds] : '').toUpperCase() || '-';
    var zz = c.z[mi] || (c.z[mi] = {}); zz[z] = (zz[z] || 0) + v;
    var bb = c.b[mi] || (c.b[mi] = {}); bb[br] = (bb[br] || 0) + v;
    c.pr[pr] = (c.pr[pr] || 0) + v;
    var dm = c.dm[mi] || (c.dm[mi] = {}); dm[ds] = (dm[ds] || 0) + v;
    // branch totals and the consignor's split at that branch (FTL / Nepal / consignee), archived months included
    var b = B[br] || (B[br] = { z: {}, m: {}, f: {}, n: {}, act: {} }); b.z[z] = (b.z[z] || 0) + v; b.m[mi] = (b.m[mi] || 0) + v;
    if (lt === 'FTL') b.f[mi] = (b.f[mi] || 0) + v; if (dmap[ds] === 'NEPAL') b.n[mi] = (b.n[mi] || 0) + v;
    var a = b.act[mi] || (b.act[mi] = {}); a[k] = 1;
    var bxm = c.bx[mi] || (c.bx[mi] = {}), bx = bxm[br] || (bxm[br] = { v: 0, f: 0, n: 0, ce: {} });
    bx.v += v; if (lt === 'FTL') bx.f += v; if (dmap[ds] === 'NEPAL') bx.n += v;
    var cen = x.ce >= 0 ? WT_txt_(r[x.ce]) : '';
    if (cen && cen !== 'UNSPECIFIED') bx.ce[cen] = (bx.ce[cen] || 0) + v;
    if (!full) return;   // archived rows: history only (no data date, no consignee leads)
    have[mi] = 1; if (mi > lastMi) lastMi = mi; if (d > last) last = d;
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
  var out = { plans: [], lost: [], share: [], nw: [], br: [], gap: [], lr: [], lead: [], lastDay: last };
  if (lastMi < 0) return out;
  var sum = function (a, f) { var t = 0; for (var i = 0; i < a.length; i++) t += f(a[i]); return t; };
  var merge = function (objs) { var o = {}; objs.forEach(function (x) { if (x) for (var k in x) o[k] = (o[k] || 0) + x[k]; }); return o; };

  for (var P = lastMi; P >= lastMi - MG_.PLAN_MONTHS + 1; P--) {
    var R = P - 1, H6 = [R - 6, R - 5, R - 4, R - 3, R - 2, R - 1], H3 = [R - 3, R - 2, R - 1];
    if (H6[0] < firstMi) break;
    // rows are keyed by the REPORT month (the month the MRM reviews); PLN = the planning month after it
    var PL = MG_lab_(R), PLN = MG_lab_(P), labs = { plan: PLN, rep: PL, h: H6.map(MG_lab_) };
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
      // LOST REGULAR (MRM slide rule, Branch health): booked in 3+ of the 6 months, avg >= Rs 1 L, nothing in the report month
      if (act >= 3 && avg >= 1 && rm < 0.01) {
        var lb = -1; H6.forEach(function (m) { if ((c.m[m] || 0) > 0.005) lb = m; });
        var lbl = lb >= 0 ? MG_lab_(lb) : '-';
        out.lr.push([PL, zone, br, c.name, pr, act, MG_r2_(avg), gr6, lbl, lb >= 0 ? MG_r2_(c.m[lb]) : 0, MG_r2_(pm),
          'Regular customer lost - last business ' + lbl + ', nil in ' + MG_lab_(R) + ' (planning ' + PLN + ')', '', '']);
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
    // Lost regular = the Lost regular tab (same rule as the MRM slide); Rs = their 6-month average
    var lostBy = {}, brZone = {};
    out.lr.forEach(function (x) { if (x[0] === PL) { var b = lostBy[x[2]] || (lostBy[x[2]] = { n: 0, v: 0 }); b.n++; b.v += x[6]; } });
    var newBy = {}; Object.keys(C).forEach(function (k) { if (FIRST[k] === R) { var b = MG_top_(C[k].b[R] || {}); if (b) newBy[b] = (newBy[b] || 0) + 1; } });
    Object.keys(B).forEach(function (bn) {
      var b = B[bn], vH = sum(H6, function (m) { return b.m[m] || 0; }) / 6; if (vH < 5) return;
      var aH = sum(H6, function (m) { return Object.keys(b.act[m] || {}).length; }) / 6, aR = Object.keys(b.act[R] || {}).length, v = b.m[R] || 0;
      var ls = lostBy[bn] || { n: 0, v: 0 };
      var rd = ls.n >= 2 ? ls.n + ' regular accounts lost: retention issue' : aR < aH * 0.85 ? 'Fewer customers booking: field visits needed' : v < vH ? 'Same customers, smaller loads: share loss' : 'Growing';
      out.br.push([PL, MG_zone_(MG_top_(b.z)), bn, MG_r2_(vH), MG_r2_(v), MG_r2_(v - vH), MG_r2_(aH), aR, newBy[bn] || 0, ls.n, MG_r2_(ls.v), rd]);
      brZone[bn] = MG_zone_(MG_top_(b.z));
    });
    // GAP CONSIGNORS: per Branch health branch, consignors whose report-month Rs at that branch is below their 6M avg there
    var listed = {};   // per branch: sum of the listed rows, so an "Others (net)" row can close the list to the branch gap
    Object.keys(C).forEach(function (k) {
      var c = C[k], at = {};
      H6.concat([R]).forEach(function (m) { var bm = c.bx[m]; if (bm) for (var bn in bm) if (brZone[bn]) at[bn] = 1; });
      Object.keys(at).forEach(function (bn) {
        var h = { v: 0, f: 0, n: 0, ce: {} }, act = 0, get = function (m) { return (c.bx[m] || {})[bn]; };
        H6.forEach(function (m) { var x = get(m); if (!x) return; if (x.v > 0.05) act++; h.v += x.v; h.f += x.f; h.n += x.n; for (var q in x.ce) h.ce[q] = (h.ce[q] || 0) + x.ce[q]; });
        var r0 = get(R) || { v: 0, f: 0, n: 0, ce: {} }, avg = h.v / 6, gap = r0.v - avg;
        if (gap > -MG_.GAP_MIN) return;
        var ftl = r0.f - h.f / 6, ptl = (r0.v - r0.f) - (h.v - h.f) / 6, nep = r0.n - h.n / 6, cd = [];
        Object.keys(h.ce).forEach(function (q) { var dv = (r0.ce[q] || 0) - h.ce[q] / 6; if (dv <= -0.1) cd.push([q, dv]); });
        cd.sort(function (a, b) { return a[1] - b[1]; });
        var ls = listed[bn] || (listed[bn] = { a: 0, r: 0, f: 0, p: 0, n: 0 });
        ls.a += avg; ls.r += r0.v; ls.f += ftl; ls.p += ptl; ls.n += nep;
        out.gap.push([PL, brZone[bn], bn, c.name, r0.v < 0.01 ? 'Stopped' : 'Downtrade', act, MG_r2_(avg), MG_r2_(r0.v), MG_r2_(gap),
          MG_r2_(ftl), MG_r2_(ptl), MG_r2_(nep), cd.slice(0, 3).map(function (x) { return x[0] + ' ' + x[1].toFixed(2); }).join(', ') || '-', 1]);
      });
    });
    // OTHERS (NET): everyone else at the branch (new, grew, dropped by less than GAP_MIN), so the list adds up to the Branch health gap
    Object.keys(brZone).forEach(function (bn) {
      var b = B[bn], ls = listed[bn] || { a: 0, r: 0, f: 0, p: 0, n: 0 };
      var vH = sum(H6, function (m) { return b.m[m] || 0; }) / 6, v = b.m[R] || 0;
      var fH = sum(H6, function (m) { return b.f[m] || 0; }) / 6, f = b.f[R] || 0;
      var nH = sum(H6, function (m) { return b.n[m] || 0; }) / 6, n = b.n[R] || 0;
      // from the rounded listed rows, so listed rows + this row = the Branch health figures exactly as shown (2 decimals)
      var sA = 0, sR = 0, sG = 0;
      out.gap.forEach(function (x) { if (x[0] === PL && x[2] === bn && x[13] === 1) { sA += x[6]; sR += x[7]; sG += x[8]; } });
      out.gap.push([PL, brZone[bn], bn, MG_.OTHERS, MG_.OTHERS_STATUS, '', MG_r2_(MG_r2_(vH) - sA), MG_r2_(MG_r2_(v) - sR), MG_r2_(MG_r2_(v - vH) - sG),
        MG_r2_((f - fH) - ls.f), MG_r2_(((v - f) - (vH - fH)) - ls.p), MG_r2_((n - nH) - ls.n), '-', 2]);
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
    cols: ['Report month', 'Status', 'Zone', 'Branch', 'Consignor', 'Product', 'Last booked', 'Rs that month (L)', 'Avg Rs / month when active (L)', 'Months active', 'Planning month so far (Rs L)', 'Reason (after call)', 'Owner'],
    num: [8, 9, 10, 11], note: 'Lost = business before, but no GR in the ' + ((typeof WT_ !== 'undefined' && WT_.NBD_GAP) || 6) + ' months before the planning month (dashboard NBD gap). CAME BACK = lost at the start of the planning month and booked in it. Avg = average of the months with business before.' },
  share: { title: 'Share loss: customers still booking but less', sort: 'G desc',
    cols: ['Report month', 'Zone', 'Branch', 'Consignor', '6M avg (Rs L)', 'Report month (Rs L)', 'Gap (Rs L)', '6M avg GRs', 'Report month GRs', 'Stopped lanes (Rs L/month)', 'Lanes stopped (Rs L/month before)'],
    num: [5, 6, 7, 8, 9, 10], note: 'Booked in 4+ of the 6 months, avg >= Rs 1 L/month, report month still booking but below 70% of the average. Lanes stopped = destinations worth Rs 0.25 L/month or more before, nil in the report month.' },
  nw: { title: 'New customers not repeating', sort: 'H desc',
    cols: ['Report month', 'Zone', 'Branch', 'Consignor', 'First booked', 'Months booked', 'GRs', 'Rs booked (L)', 'Rs per GR (L)', 'Planning month so far (Rs L)', 'Reason (after call)', 'Owner'],
    num: [6, 7, 8, 10], note: 'First booking ever in the 3 months before the report month, nothing in the report month, at least Rs 1 L booked.' },
  br: { title: 'Branch health: customer base', sort: 'F asc',
    cols: ['Report month', 'Zone', 'Branch', '6M avg (Rs L)', 'Report month (Rs L)', 'Gap (Rs L)', 'Active customers avg', 'Active report month', 'New', 'Lost regular', 'Lost (Rs L/month)', 'Reading'],
    num: [4, 5, 6, 7, 8, 9, 10, 11], note: 'Booking branches with avg >= Rs 5 L/month, weakest first. Fewer active customers = coverage; same customers but lower Rs = share loss; lost accounts = retention. Lost regular: see the Lost regular tab.' },
  gap: { title: 'Gap consignors: who is behind the branch gap', sort: 'N asc, I asc', hidden: 1,
    cols: ['Report month', 'Zone', 'Branch', 'Consignor', 'Status', 'Months active (of 6)', '6M avg (Rs L)', 'Report month (Rs L)', 'Gap (Rs L)', 'FTL gap (Rs L)', 'PTL gap (Rs L)', 'Nepal gap (Rs L)', 'Consignees down (Rs L)', 'Order'],
    num: [6, 7, 8, 9, 10, 11, 12], note: 'Branches on Branch health. Consignors whose report-month Rs at that branch is Rs ' + MG_.GAP_MIN + ' L or more below their 6-month average there. Stopped = nil in the report month; Downtrade = still booking, but less. Biggest gap first. The last row of each branch, ' + MG_.OTHERS_STATUS + ', is everyone else at the branch, so with no filter the rows add up to the Branch health gap.' },
  lr: { title: 'Lost regular customers (all branches)', sort: 'G desc',
    cols: ['Report month', 'Zone', 'Branch', 'Consignor', 'Product', 'Months active (of 6)', '6M avg (Rs L)', '6M GRs', 'Last business', 'Rs that month (L)', 'Planning month so far (Rs L)', 'Remark', 'Reason (after call)', 'Owner'],
    num: [6, 7, 8, 10, 11], note: 'Regular customer lost = booked in 3+ of the 6 history months, 6-month avg >= Rs 1 L/month, nothing in the report month. Branch / zone = where it booked most in the 6 months. Same rule and count as Lost regular on Branch health and the MRM slide.' },
  lead: { title: 'Consignee leads: receive our loads but never book', sort: 'E desc',
    cols: ['Report month', 'Consignee (receiver)', 'City', 'Country', 'Rs received, 4 months (L)', 'GRs', 'Top consignor (sender)', 'No. of senders', 'What to offer', 'Owner'],
    num: [5, 6, 8], note: 'Consignees who received Rs 1 L or more from us in the report month and the 3 months before, and never booked as a consignor. Top ' + MG_.LEAD_TOP + ' per month.' }
};

/* "About the data" tab (hidden): what each tab shows, its rule and every column, in plain words. */
var MG_ABOUT_ = {
  general: [
    ['Report month', 'The month the MRM reviews (dropdown in B2 of every tab, latest complete month first). Example: Nov-26 = November compared with the May-Oct average. "Lost", "nil" and "report month" numbers look at this month.'],
    ['Branch (B3)', 'Gap consignors only: pick one branch or All. The total row follows it. C3 checks the list against the Branch health gap.'],
    ['Planning month', 'The month after the report month (Dec-26 for Nov-26), the month you plan for. Shown in C2. Lost customers and the "Planning month so far" columns use it.'],
    ['6-month history', 'The 6 months before the report month (May-26 to Oct-26 for Nov-26). Shown in C2 of every tab as Month -6 to Month -1.'],
    ['Rs L', 'Rupees in lakh, from Total Freight of the GR. 1.00 = Rs 1,00,000.'],
    ['Active month', 'A month in which the customer booked Rs 5,000 (0.05 L) or more.'],
    ['Customer', 'Consignor name with PVT / LTD / LIMITED / brackets removed, so one company is one row.'],
    ['Zone / Branch', 'Booking zone and booking branch where the customer booked the most Rs in the 6-month history.'],
    ['Product', 'EXP = Express company, FTL = Parivahan FTL, PTL = Parivahan LTL; the one with the most Rs.'],
    ['Left out', 'Head Office GRs and rows with no consignor.'],
    ['Total row (row 4)', 'Sum of the rows you can see: it follows the report month, the branch (B3) and any filter on the list. Averages, counts of months and GR averages are not summed.'],
    ['Planning month so far', 'What the customer booked in the planning month up to the data date (C2).'],
    ['Reason / Owner', 'Blank for the branch to fill after calling the customer.'],
    ['Refresh', 'Every day at 9 AM with the GR Reports, or GR Reports > Refresh MRM ground analysis. Source: the same master data as the dashboard.']
  ],
  lost: { what: 'Customers who stopped completely: gave business before, then nothing for 6 months. Same rule as the dashboard (NBD gap) and the Lost Customer slide.',
    cols: { 'Status': 'LOST = still nothing in the planning month. CAME BACK = lost at the start of the planning month but booked in it.',
      'Zone': 'Zone where it booked the most before it was lost.', 'Branch': 'Branch where it booked the most before it was lost.',
      'Last booked': 'Last month with business before the 6-month gap.', 'Rs that month (L)': 'Rs booked in that last month.',
      'Avg Rs / month when active (L)': 'Total Rs before the gap / number of months with business.', 'Months active': 'Number of months with business before the gap (full history, archives included).' } },
  share: { what: 'Regular customers still booking with us, but much less than normal: the share went to someone else.',
    cols: { '6M avg (Rs L)': 'Total Rs in the 6-month history / 6.', 'Report month (Rs L)': 'Rs booked in the report month.', 'Gap (Rs L)': '6M avg - report month.',
      '6M avg GRs': 'GRs in the 6-month history / 6.', 'Report month GRs': 'GRs in the report month.',
      'Stopped lanes (Rs L/month)': 'Sum of the 6M monthly average of every destination that had Rs 0.25 L/month or more before and nothing in the report month. 0 = same lanes, less volume.',
      'Lanes stopped (Rs L/month before)': 'Top 5 of those destinations with their monthly average before.' } },
  nw: { what: 'New customers who tried us and did not come back.',
    cols: { 'First booked': 'First month ever with a GR (checked over all loaded data).', 'Months booked': 'Active months in the 6-month history.',
      'GRs': 'GRs in the 6-month history.', 'Rs booked (L)': 'Rs booked in the 6-month history.', 'Rs per GR (L)': 'Rs booked / GRs.' } },
  br: { what: 'One row per booking branch: is the branch losing customers (coverage), getting smaller loads (share), or losing accounts (retention)?',
    cols: { 'Zone': 'Zone with the most Rs for the branch.', '6M avg (Rs L)': 'Branch Rs in the 6-month history / 6.', 'Report month (Rs L)': 'Branch Rs in the report month.',
      'Gap (Rs L)': 'Report month - 6M avg. Negative = below normal.', 'Active customers avg': 'Average number of customers booking per month in the 6-month history.',
      'Active report month': 'Customers who booked in the report month.', 'New': 'Customers whose first ever booking was in the report month.',
      'Lost regular': 'Count of rows of the Lost regular tab for this branch.', 'Lost (Rs L/month)': 'Sum of their 6M avg: business per month that stopped.',
      'Reading': '2+ lost regular = retention issue; else active customers below 85% of average = field visits needed; else Rs below average = share loss; else Growing.' } },
  gap: { what: 'The consignors behind the Gap on Branch health: for each branch, who booked less there in the report month than their 6-month average, and where the drop is (FTL / PTL / Nepal / which consignees). Pick a branch in B3 or All.',
    cols: { 'Zone': 'Zone of the branch (as on Branch health).', 'Branch': 'Booking branch on Branch health. A consignor booking at two branches has a row for each.',
      'Status': 'Stopped = nil at this branch in the report month. Downtrade = still booking there, but less than the 6M avg. ' + MG_.OTHERS_STATUS + ' = last row of each branch: every other consignor there (new, grew, or dropped by less than Rs ' + MG_.GAP_MIN + ' L) netted together, so the branch rows add up to its Branch health gap.',
      'Months active (of 6)': 'Months in the 6-month history with Rs 0.05 L or more at this branch.',
      '6M avg (Rs L)': 'Consignor Rs at this branch in the 6-month history / 6.', 'Report month (Rs L)': 'Consignor Rs at this branch in the report month.',
      'Gap (Rs L)': 'Report month - 6M avg (negative = below normal). Only gaps of Rs ' + MG_.GAP_MIN + ' L or more are listed one by one; the rest are in the ' + MG_.OTHERS_STATUS + ' row.',
      'FTL gap (Rs L)': 'Same gap for Load Type FTL only (report month - 6M avg).', 'PTL gap (Rs L)': 'Same gap for everything that is not FTL (LTL and Express).',
      'Nepal gap (Rs L)': 'Same gap for loads to Nepal destinations only. FTL + PTL = Gap; Nepal is part of it.',
      'Consignees down (Rs L)': 'Top 3 consignees (receivers) of this consignor with the biggest drop: report month - their 6M avg (Rs 0.10 L or more).' } },
  lr: { what: 'The regular customers behind "Lost regular" on Branch health and the MRM slide, all branches.',
    cols: { 'Months active (of 6)': 'Active months in the 6-month history (3 or more to be regular).', '6M avg (Rs L)': 'Total Rs in the 6-month history / 6 (Rs 1 L or more to be regular).',
      '6M GRs': 'GRs in the 6-month history.', 'Last business': 'Last month with business, before the nil report month.', 'Rs that month (L)': 'Rs booked in that last month.',
      'Remark': 'Regular customer lost - last business <month>, nil in <report month> (planning <month>).' } },
  lead: { what: 'Receivers of our loads who never booked with us as consignor: warm leads for their own outbound loads.',
    cols: { 'Consignee (receiver)': 'Consignee name on our GRs.', 'City': 'Destination where it received the most Rs.', 'Country': 'India, or the foreign destination country.',
      'Rs received, 4 months (L)': 'Rs of GRs delivered to it in the report month and the 3 months before.', 'GRs': 'GRs delivered to it in those 4 months.',
      'Top consignor (sender)': 'Our customer who sent it the most.', 'No. of senders': 'How many of our customers sent to it.', 'What to offer': 'Pitch suggested from the country.' } }
};

function MG_about_(ss) {
  var C = WT_.COLORS, rows = [], fmt = [];
  var add = function (a, b, kind) { rows.push([a, b]); fmt.push(kind || ''); };
  add('About the data: MRM ground analysis', '', 'title');
  add('Unhide: View > Hidden sheets. Every tab and column is explained below.', '', 'sub');
  add('', '');
  add('COMMON TERMS', '', 'head');
  MG_ABOUT_.general.forEach(function (r) { add(r[0], r[1]); });
  ['lost', 'share', 'nw', 'br', 'gap', 'lr', 'lead'].forEach(function (k) {
    var S = MG_SPEC_[k], A = MG_ABOUT_[k];
    add('', '');
    add(MG_.TABS[k].tab.toUpperCase(), S.title, 'head');
    add('What it shows', A.what);
    add('Rule', S.note);
    var so = S.sort.split(',').pop().trim();   // the last sort key is the one a reader sees (gap: hidden Order first)
    add('Sorted by', S.cols[so.charCodeAt(0) - 65] + (/desc/.test(so) ? ', biggest first' : ', smallest first'));
    S.cols.slice(1, S.cols.length - (S.hidden || 0)).forEach(function (c) {
      var g = MG_ABOUT_.general.filter(function (r) { return r[0] === c || (r[0] === 'Planning month so far' && /^Planning month so far/.test(c)) || (r[0] === 'Reason / Owner' && /^Reason|^Owner$/.test(c)) || (r[0] === 'Zone / Branch' && (c === 'Zone' || c === 'Branch')); })[0];
      add('   ' + c, A.cols[c] || (g ? g[1] : c === 'Consignor' ? 'Customer (see Common terms).' : c === 'Product' ? MG_ABOUT_.general.filter(function (r) { return r[0] === 'Product'; })[0][1] : ''), 'col');
    });
  });
  var sh = ss.getSheetByName('About the data') || ss.insertSheet('About the data');
  sh.clear(); WT_fit_(sh, rows.length + 2, 2);
  sh.getRange(1, 1, rows.length, 2).setValues(rows).setWrap(true).setVerticalAlignment('top');
  sh.setColumnWidth(1, 260); sh.setColumnWidth(2, 820); sh.setHiddenGridlines(true);
  fmt.forEach(function (f, i) {
    var r = sh.getRange(i + 1, 1, 1, 2);
    if (f === 'title') r.setFontSize(14).setFontWeight('bold').setFontColor(C.head);
    else if (f === 'sub') r.setFontColor(C.sub);
    else if (f === 'head') r.setBackground(C.head).setFontColor(C.headText).setFontWeight('bold');
    else if (f === 'col') sh.getRange(i + 1, 1).setFontColor(C.sub);
    else if (rows[i][0]) sh.getRange(i + 1, 1).setFontWeight('bold');
  });
  if (!sh.isSheetHidden()) sh.hideSheet();
}

function MG_render_(model) {
  var ss = SpreadsheetApp.openById(MG_.id), C = WT_.COLORS;
  var months = model.plans.map(function (p) { return p.label; });
  // meta: month labels for the notes
  var meta = ss.getSheetByName('d_meta') || ss.insertSheet('d_meta');
  var mv = [['Report month', 'Planning month', 'Month -6', 'Month -5', 'Month -4', 'Month -3', 'Month -2', 'Month -1']]
    .concat(model.plans.map(function (p) { return [p.label, p.labs.plan].concat(p.labs.h); }));
  meta.clear(); WT_fit_(meta, mv.length + 1, 8);
  meta.getRange(1, 1, mv.length, 8).setNumberFormat('@').setValues(mv);
  if (!meta.isSheetHidden()) meta.hideSheet();

  var order = ['lost', 'share', 'nw', 'br', 'gap', 'lr', 'lead'], first = null;
  order.forEach(function (key, ti) {
    var T = MG_.TABS[key], S = MG_SPEC_[key], rows = model[key], nc = S.cols.length, nv = nc - 1 - (S.hidden || 0);   // nv: columns shown on the tab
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
    var pick = months[0], bPick = 'All', brs = [];
    if (T.branchPick) { var bs = {}; rows.forEach(function (r) { bs[r[2]] = 1; }); brs = ['All'].concat(Object.keys(bs).sort()); }
    if (sh.getLastRow() >= 2) { var old = sh.getRange('A2:B2').getDisplayValues()[0]; 
      if (old[0] === 'Report month' && months.indexOf(old[1]) >= 0) pick = old[1];   // an old "Planning month" pick falls back to the latest report month
    }
    if (T.branchPick && sh.getLastRow() >= 3) { var ob = sh.getRange('A3:B3').getDisplayValues()[0]; if (ob[0] === 'Branch' && brs.indexOf(ob[1]) >= 0) bPick = ob[1]; }
    var perM = {}; rows.forEach(function (r) { perM[r[0]] = (perM[r[0]] || 0) + 1; });
    var maxList = Math.max.apply(null, [10].concat(Object.keys(perM).map(function (k) { return perM[k]; })));
    sh.clear(); sh.clearConditionalFormatRules();
    sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations();
    sh.setHiddenGridlines(true);
    WT_fit_(sh, maxList + 10, nc);
    sh.getRange('A1').setValue(S.title).setFontSize(14).setFontWeight('bold').setFontColor(C.head);
    sh.getRange('A2:B2').setNumberFormat('@').setValues([['Report month', pick]]);
    sh.getRange('A2').setFontColor(C.sub).setHorizontalAlignment('right');
    sh.getRange('B2').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(months, true).setAllowInvalid(false).build())
      .setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('center')
      .setBorder(true, true, true, true, false, false, '#9AA0A6', SpreadsheetApp.BorderStyle.SOLID);
    sh.getRange('C2').setFormula('=$B$2&" vs the average of "&IFERROR(VLOOKUP($B$2,d_meta!$A:$H,3,0),"-")&" to "&IFERROR(VLOOKUP($B$2,d_meta!$A:$H,8,0),"-")&" (Month -6 … Month -1) · planning month "&IFERROR(VLOOKUP($B$2,d_meta!$A:$H,2,0),"-")&" · data up to ' + WT_dmy_(model.lastDay) + '"')
      .setFontColor(C.sub);
    if (T.branchPick) {   // Branch filter in B3 (All or one branch); list and total follow it
      sh.setRowHeight(3, 21);
      sh.getRange('A3:B3').setNumberFormat('@').setValues([['Branch', bPick]]);
      sh.getRange('A3').setFontColor(C.sub).setHorizontalAlignment('right');
      sh.getRange('B3').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(brs, true).setAllowInvalid(false).build())
        .setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('center')
        .setBorder(true, true, true, true, false, false, '#9AA0A6', SpreadsheetApp.BorderStyle.SOLID);
      if (key === 'gap') {   // check: listed rows + Others (net) = Branch health gap
        var bc = 'IF($B$3="All","*",$B$3)', gs = function (st) { return 'SUMIFS(' + T.data + '!$I:$I,' + T.data + '!$A:$A,$B$2,' + T.data + '!$C:$C,' + bc + ',' + T.data + '!$E:$E,"' + st + '")'; };
        sh.getRange('C3').setFormula('="Branch health gap "&TEXT(SUMIFS(' + MG_.TABS.br.data + '!$F:$F,' + MG_.TABS.br.data + '!$A:$A,$B$2,' + MG_.TABS.br.data + '!$C:$C,' + bc + '),"0.00")&'
          + '" = consignors listed "&TEXT(' + gs('<>' + MG_.OTHERS_STATUS) + ',"0.00")&" + ' + MG_.OTHERS_STATUS.toLowerCase() + ' "&TEXT(' + gs(MG_.OTHERS_STATUS) + ',"+0.00;-0.00;0.00")').setFontColor(C.sub);
      }
    } else sh.setRowHeight(3, 6);   // rules and column meanings live in the hidden "About the data" tab
    var bWhere = T.branchPick ? '"&IF($B$3="All",""," and C = \'"&$B$3&"\'")&"' : '';
    // row 4: total of the visible list rows (follows month, branch and any filter on the list)
    var L = function (j) { return String.fromCharCode(64 + j); };
    var tot = S.cols.slice(1, nv + 1).map(function (c, j0) {
      var vc = L(j0 + 1), j = j0 + 2;   // visible column (list starts at column A = data column B)
      if (j0 === 0) return '="TOTAL · "&SUBTOTAL(103,' + vc + '6:' + vc + ')&" rows"';
      if (S.num.indexOf(j) >= 0 && !/avg GRs|Active customers avg|Rs per GR|Months booked|Months active/.test(c)) return '=SUBTOTAL(109,' + vc + '6:' + vc + ')';
      return '';
    });
    sh.getRange(4, 1, 1, nv).setFormulas([tot]).setBackground(C.total).setFontWeight('bold');
    if (nv > 1) sh.getRange(4, 2, 1, nv - 1).setNumberFormat('#,##0.00');
    // rows 5+: header + list
    var sel = S.cols.map(function (c, j0) { return L(j0 + 1); }).slice(1, nv + 1).join(', ');
    var q = '"select ' + sel + ' where A = \'"&$B$2&"\'' + bWhere + ' order by ' + S.sort + '"';
    sh.getRange(5, 1).setFormula('=IFERROR(QUERY(' + T.data + '!$A$1:$' + L(nc) + ',' + q + ',1),"No rows for this month")');
    sh.getRange(5, 1, 1, nv).setBackground(C.head).setFontColor(C.headText).setFontWeight('bold').setWrap(true)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
    sh.setRowHeight(5, 40);
    sh.getRange(6, 1, maxList, nv).setBorder(true, true, true, true, true, true, C.line, SpreadsheetApp.BorderStyle.SOLID);
    S.num.forEach(function (j) { sh.getRange(6, j - 1, maxList, 1).setNumberFormat('#,##0.00').setHorizontalAlignment('right'); });
    sh.setColumnWidths(1, nv, 120);
    sh.setFrozenRows(5);
    if (!first) first = sh;
  });
  MG_about_(ss);
  if (first) ss.setActiveSheet(first);
  SpreadsheetApp.flush();
}
