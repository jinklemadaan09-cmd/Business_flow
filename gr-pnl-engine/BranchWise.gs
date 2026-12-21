/**
 * BRANCHWISE.GS
 * -------------
 * Branch wise Target vs Achievement, written into the "Sales Tracker" Google Sheet with the Daily Plan vs Actual
 * tabs (same run: every hour, and Concised Analysis > Update now).
 *
 *   Tab "Branch Targets"        typed / pasted by hand, one block of 4 columns per month, side by side:
 *                                  row 1: the month (Dec-26, Jan-27 ...) above the block's first column
 *                                  row 2: Zone | Circle | Branch | Target
 *                                  row 3 on: the rows copied from the company target file (ORIGIN ZONE, ORIGIN CIRCLE,
 *                                  ORIGIN, Target of the month). Circle "Total" rows and text like "Target missing"
 *                                  are skipped, "₹ 12.30" is read as 12.30. A new month = a new block to the right.
 *   Tab "Branch wise"           Month and Date filters, then three tables in the same format:
 *                                  Zone wise, Circle wise, Branch wise (each circle's branches, Circle total,
 *                                  Zone total, Grand total).
 *                                  Columns: Target, Target till date, Revenue MTD, Variance, Achv % (till date),
 *                                  Achv % (month), Daily asking rate.
 *   Tab "Branch data"           hidden: revenue by date and branch (two months) and the branch targets, one row
 *                                  per month and branch, read from the Branch Targets tab on every run.
 *
 * Circle and zone targets are the sum of their branches' targets. A branch sits under the zone and circle it
 * books under in the GR data (latest month); a branch with a target and no bookings uses the zone and circle
 * typed next to it.
 * Target till date = Target x working days done up to the date / working days in the month.
 * Working days leave out Sundays and the Holidays tab (same rule as Circle wise).
 * Revenue = TOTAL FREIGHT, Rs Lacs, BOOKING BRANCH. Head Office GRs are left out (same rule as Circle wise).
 */

var BW_ = {
  SHEET: 'Branch wise',
  TARGETS: 'Branch Targets',
  DATA: 'Branch data',
  PROP_DAY: 'BW_FILTER_DAY',
  NC: 10
};


/* ================================ run (Google services) ================================ */

/** Called by CA_run_ after DPA_run_ with the rows it already read (CA_rec_ records, Rs). */
function BW_run_(ss, rows, today) {
  var tSh = ss.getSheetByName(BW_.TARGETS);
  var raw = tSh && tSh.getLastRow() >= 1 ? tSh.getRange(1, 1, tSh.getLastRow(), Math.max(1, tSh.getLastColumn())).getValues() : [];
  var props = PropertiesService.getScriptProperties();
  var pick = props.getProperty(BW_.PROP_DAY) === today ? BW_readPick_(ss) : null;   // new day: show the latest data day
  var m = BW_build_(rows, today, raw, pick);

  if (!tSh) BW_writeTargetsTab_(ss);
  else BW_fixHeaders_(tSh, m.headerFix);
  BW_writeData_(ss, m);
  BW_paint_(ss, m);
  props.setProperty(BW_.PROP_DAY, today);
  return 'Branch wise: updated (' + m.branches.length + ' branches' +
    (m.noData.length ? ', ' + m.noData.length + ' with a target and no bookings' : '') + ').';
}

function BW_readPick_(ss) {
  var sh = ss.getSheetByName(BW_.SHEET);
  if (!sh) return null;
  var mo = String(sh.getRange('B4').getDisplayValue() || '').trim(), d = sh.getRange('D4').getValue();
  return mo && d instanceof Date ? { m: mo, d: DPA_isoOf_(d) } : null;
}

/** A new Branch Targets tab: the header of one empty month block for the ongoing month. */
function BW_writeTargetsTab_(ss) {
  var sh = ss.insertSheet(BW_.TARGETS), C = DPA_.COLORS;
  var t = DPA_parts_(DPA_isoOf_(new Date()));
  sh.getRange('A1').setNumberFormat('@').setValue(DPA_month_(t.y, t.m).label);
  sh.getRange('A2:D2').setValues([['Zone', 'Circle', 'Branch', 'Target']]);
  DPA_head_(sh.getRange('A1:D2'));
  sh.getRange('A3:D300').setBackground(C.input);
  sh.setFrozenRows(2);
}

/** Month labels in row 1 written the tracker's way (Dec-26), so the Month filter finds them. */
function BW_fixHeaders_(sh, fixes) {
  (fixes || []).forEach(function (f) { sh.getRange(1, f.col).setNumberFormat('@').setValue(f.label); });
}

function BW_writeData_(ss, m) {
  var sh = DPA_sheet_(ss, BW_.DATA);
  var rev = [['Date', 'Branch', 'Revenue (Rs Lacs)']].concat(m.data);
  var tg = [['Month', 'Branch', 'Target (Rs Lacs)']].concat(m.targetRows);
  sh.clear();
  DPA_fit_(sh, Math.max(rev.length, tg.length) + 1, 9);
  sh.getRange(1, 2, rev.length, 1).setNumberFormat('@');
  sh.getRange(1, 1, rev.length, 1).setNumberFormat('dd-mm-yyyy');
  DPA_put_(sh, 1, 1, rev, [0]);
  sh.getRange(1, 5, tg.length, 2).setNumberFormat('@');
  sh.getRange(1, 5, tg.length, 3).setValues(tg);
  if (!sh.isSheetHidden()) sh.hideSheet();
}

function BW_paint_(ss, m) {
  var sh = DPA_sheet_(ss, BW_.SHEET), C = DPA_.COLORS, v = m.view, nc = BW_.NC;
  sh.clear();
  sh.clearConditionalFormatRules();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations();
  DPA_fit_(sh, v.rows.length + 8, 14);
  sh.setHiddenGridlines(true);

  sh.getRange('A1').setValue('Target vs Achievement: Zone, Circle, Branch').setFontSize(16).setFontWeight('bold').setFontColor('#1F2937');
  sh.getRange('A2').setValue(v.sub).setFontColor(C.sub);
  sh.getRange('B4').setNumberFormat('@');
  sh.getRange('A4:J4').setValues([['Month', m.pick.m, 'Date', '', 'Working days in month', '', 'Working days done', '', 'Working days left', '']]);
  sh.getRange('D4').setValue(DPA_date_(m.pick.d)).setNumberFormat('dd-mmm-yy');
  sh.getRange('F4').setFormula(v.wdMonth);
  sh.getRange('H4').setFormula(v.wdDone);
  sh.getRange('J4').setFormula(v.wdLeft);
  sh.getRange('L4').setFormula(v.mStart).setNumberFormat('dd-mm-yyyy');
  sh.getRange('M4').setFormula(v.mEnd).setNumberFormat('dd-mm-yyyy');
  sh.getRange('L3:M3').setValues([['Month start', 'Month end']]);
  sh.getRange('L3:M4').setFontColor('#9CA3AF').setFontSize(8);
  sh.getRange('A3').setFormula(v.warn).setFontColor(C.bad).setFontWeight('bold');
  var box = function (rg) {
    return rg.setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('center')
      .setBorder(true, true, true, true, false, false, C.head, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  };
  box(sh.getRange('B4')).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(m.months.map(function (x) { return x.label; }).reverse(), true).setAllowInvalid(false).build());
  box(sh.getRange('D4')).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireDateBetween(DPA_date_(m.months[0].start), DPA_date_(m.months[m.months.length - 1].end)).setAllowInvalid(false).build());
  ['A4', 'C4', 'E4', 'G4', 'I4'].forEach(function (a) { sh.getRange(a).setFontColor(C.sub).setHorizontalAlignment('right'); });
  ['F4', 'H4', 'J4'].forEach(function (a) { sh.getRange(a).setFontWeight('bold'); });

  var r0 = v.r0, rules = [];
  sh.getRange(r0, 1, v.rows.length, nc).setValues(v.rows);
  v.tables.forEach(function (t) {
    sh.getRange(r0 + t.title, 1).setFontWeight('bold').setFontSize(12).setFontColor(C.head);
    sh.getRange(r0 + t.title, 1, 1, nc).setBorder(null, null, true, null, null, null, C.head, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
    DPA_head_(sh.getRange(r0 + t.head, 1, 1, nc));
    sh.setRowHeight(r0 + t.head, 36);
    var first = r0 + t.first, n = t.last - t.first + 1;
    var col = function (k) { return sh.getRange(first, k, n, 1); };
    DPA_grid_(sh.getRange(first, 1, n, nc));
    sh.getRange(first, 4, n, 7).setHorizontalAlignment('right').setNumberFormat('#,##0.00;-#,##0.00;-');
    col(7).setNumberFormat('+#,##0.00;-#,##0.00;0.00');
    col(8).setNumberFormat('0%'); col(9).setNumberFormat('0%');
    col(6).setFontWeight('bold'); col(8).setFontWeight('bold');
    t.subRows.forEach(function (i) { sh.getRange(r0 + i, 1, 1, nc).setBackground(C.zoneRow).setFontWeight('bold'); });
    t.zoneRows.forEach(function (i) { sh.getRange(r0 + i, 1, 1, nc).setBackground('#E3E8F0').setFontWeight('bold'); });
    t.dimCols.forEach(function (k) { sh.getRange(first, k, n, 1).setFontColor(C.sub).setFontSize(9); });
    sh.getRange(r0 + t.last, 1, 1, nc).setBackground(C.total).setFontWeight('bold').setFontColor('#1F2937').setFontSize(10);

    var a = function (k) { return DPA_col_(k) + first; };
    var add = function (f, range, font, bg) {
      var b = SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(f).setFontColor(font).setRanges([range]);
      if (bg) b.setBackground(bg);
      rules.push(b.build());
    };
    add('=AND(ISNUMBER(' + a(7) + '),' + a(7) + '<0)', col(7), C.bad);
    add('=AND(ISNUMBER(' + a(7) + '),' + a(7) + '>=0)', col(7), C.good);
    add('=AND(ISNUMBER(' + a(8) + '),' + a(8) + '>=1)', col(8), C.good, C.goodBg);
    add('=AND(ISNUMBER(' + a(8) + '),' + a(8) + '>=0.9)', col(8), '#9A6200', '#FFF4E0');
    add('=ISNUMBER(' + a(8) + ')', col(8), C.bad, C.badBg);
  });
  sh.getRange(r0 + v.notes, 1, v.noteLines, 1).setFontColor(C.sub).setFontSize(9);
  sh.setConditionalFormatRules(rules);
  sh.setColumnWidth(1, 170); sh.setColumnWidth(2, 200); sh.setColumnWidth(3, 210);
  sh.setColumnWidths(4, 7, 105);
  sh.setFrozenRows(4);
}


/* ================================ the model (pure, testable in Node) ================================ */

/**
 * rows: CA_rec_ records ({d, z, ci, b, rev in Rs, ho}). today: 'yyyy-mm-dd'.
 * raw: the Branch Targets tab as a 2D array (row 1 = months). pick: {m, d} kept from the sheet, or null.
 */
function BW_build_(rows, today, raw, pick) {
  var t = DPA_parts_(today), cur = DPA_month_(t.y, t.m), prev = DPA_month_(t.m === 1 ? t.y - 1 : t.y, t.m === 1 ? 12 : t.m - 1);
  var months = [prev, cur], labels = {};
  months.forEach(function (x) { labels[x.label] = x; });
  var txt = function (v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); };
  var key = function (v) { return txt(v).toUpperCase(); };

  // revenue by date and branch (two months); each branch's zone and circle from its latest booking
  var agg = {}, dataTo = '', home = {}, revBy = {};
  rows.forEach(function (r) {
    if (r.ho) return;
    var b = key(r.b);
    if (!b || b === 'UNSPECIFIED') return;
    if (!home[b] || r.d >= home[b].d) home[b] = { d: r.d, z: txt(r.z), ci: txt(r.ci), name: txt(r.b) };
    if (r.d >= prev.start && r.d <= cur.end) {
      var k = r.d + '\u0001' + b;
      agg[k] = (agg[k] || 0) + r.rev;
      revBy[b] = (revBy[b] || 0) + r.rev;
      if (r.d > dataTo) dataTo = r.d;
    }
  });
  var data = Object.keys(agg).sort().map(function (k) {
    var p = k.split('\u0001');
    return [p[0], home[p[1]].name, Math.round(agg[k] / 10) / 10000];   // Rs -> Lacs, 4 decimals
  });

  // targets: one block of 4 columns per month
  var tg = BW_readTargets_(raw, txt, key);
  var targetRows = [], tByBranch = {};
  tg.rows.forEach(function (r) {
    targetRows.push([r.m, home[r.b] ? home[r.b].name : r.name, r.v]);
    if (labels[r.m]) tByBranch[r.b] = Math.max(tByBranch[r.b] || 0, r.v);
  });

  // branches shown: booked in the two months, or with a target for one of them
  var info = {};
  Object.keys(revBy).forEach(function (b) { info[b] = home[b]; });
  tg.rows.forEach(function (r) {
    if (!labels[r.m] || info[r.b]) return;
    info[r.b] = home[r.b] || { z: r.z || 'UNSPECIFIED', ci: r.ci || 'UNSPECIFIED', name: r.name };
  });
  var noData = Object.keys(info).filter(function (b) { return !revBy[b] && tByBranch[b]; }).map(function (b) { return info[b].name; });

  // order: zones and circles by target (then revenue), branches by target then revenue
  var tz = {}, tc = {}, rz = {}, rc = {}, tree = {};
  Object.keys(info).forEach(function (b) {
    var z = info[b].z, c = info[b].ci, ck = z + '\u0001' + c, tv = tByBranch[b] || 0, rv = revBy[b] || 0;
    tz[z] = (tz[z] || 0) + tv; rz[z] = (rz[z] || 0) + rv;
    tc[ck] = (tc[ck] || 0) + tv; rc[ck] = (rc[ck] || 0) + rv;
    tree[z] = tree[z] || {}; tree[z][c] = tree[z][c] || []; tree[z][c].push(b);
  });
  var by = function (T, R) { return function (a, b) { return (T[b] || 0) - (T[a] || 0) || (R[b] || 0) - (R[a] || 0) || (a < b ? -1 : 1); }; };
  var zones = Object.keys(tree).sort(by(tz, rz));
  var circles = {}, branches = [];
  zones.forEach(function (z) {
    var ckT = {}, ckR = {};
    Object.keys(tree[z]).forEach(function (c) { ckT[c] = tc[z + '\u0001' + c]; ckR[c] = rc[z + '\u0001' + c]; });
    circles[z] = Object.keys(tree[z]).sort(by(ckT, ckR));
    circles[z].forEach(function (c) {
      tree[z][c].sort(by(tByBranch, revBy));
      tree[z][c].forEach(function (b) { branches.push({ z: z, c: c, b: info[b].name }); });
    });
  });

  // filters: kept unless not valid any more; otherwise the latest data day
  var lastDay = dataTo || DPA_addDay_(today, -1);
  while (lastDay > prev.start && DPA_dow_(lastDay) === 0) lastDay = DPA_addDay_(lastDay, -1);
  var dflt = { m: labels[DPA_label_(lastDay)] ? DPA_label_(lastDay) : cur.label, d: lastDay < prev.start ? prev.start : lastDay };
  var ok = pick && labels[pick.m] && pick.d >= prev.start && pick.d <= cur.end;

  return {
    months: months, data: data, dataTo: dataTo, pick: ok ? pick : dflt, targetRows: targetRows,
    headerFix: tg.headerFix, zones: zones, circles: circles, branches: branches, noData: noData,
    view: BW_view_(zones, circles, tree, info, dataTo, tg.months)
  };
}

/** Month blocks of the Branch Targets tab → [{m, z, ci, b (key), name, v}], plus header labels to rewrite. */
function BW_readTargets_(raw, txt, key) {
  var out = [], fixes = [], months = [];
  if (!raw || !raw.length) return { rows: out, headerFix: fixes, months: months };
  var head = raw[0];
  for (var j = 0; j < head.length; j++) {
    var lab = BW_monthLabel_(head[j]);
    if (!lab) continue;
    if (!(typeof head[j] === 'string' && txt(head[j]) === lab)) fixes.push({ col: j + 1, label: lab });
    months.push(lab);
    var seen = {};
    for (var i = 2; i < raw.length; i++) {
      var r = raw[i], z = txt(r[j]), c = txt(r[j + 1]), name = txt(r[j + 2]), v = BW_num_(r[j + 3]);
      if (!name || v == null) continue;
      if (/\bTOTAL\b/i.test(z + ' ' + c + ' ' + name)) continue;
      var b = key(name);
      if (seen[b]) continue;   // the same branch twice in one month: the first row counts
      seen[b] = 1;
      out.push({ m: lab, z: z, ci: c, b: b, name: name, v: v });
    }
  }
  return { rows: out, headerFix: fixes, months: months };
}

/** 'Dec-26', "Dec'26", 'Dec`26', 'DEC 26', 'December 2026', a date → 'Dec-26'; anything else → ''. */
function BW_monthLabel_(v) {
  if (v instanceof Date && !isNaN(v)) return DPA_MON_[v.getMonth()] + '-' + String(v.getFullYear()).slice(-2);
  var s = String(v == null ? '' : v).trim();
  var mt = /^([A-Za-z]{3})[A-Za-z]*\s*['`’\-\s.\/]?\s*(\d{2}|\d{4})$/.exec(s);
  if (!mt) return '';
  var i = DPA_MON_.map(function (x) { return x.toUpperCase(); }).indexOf(mt[1].toUpperCase());
  return i < 0 ? '' : DPA_MON_[i] + '-' + mt[2].slice(-2);
}

/** 12.3, '₹ 12.30', '1,249.80', '12.3 L' → number; 'Target missing', '#VALUE!', '' → null. */
function BW_num_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  var s = String(v == null ? '' : v).replace(/[₹,\s]/g, '').replace(/L$/i, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

/** The report rows (columns A..J) from row r0, with live formulas. */
function BW_view_(zones, circles, tree, info, dataTo, tMonths) {
  var D = "'" + BW_.DATA + "'!", H = DPA_.HOLIDAYS + '!$A$2:$A', MD = "'" + DPA_.DATA + "'!";
  var MON = '$B$4', DT = '$D$4', MS = '$L$4', ME = '$M$4', WDM = '$F$4', WDD = '$H$4', WDL = '$J$4';
  var r0 = 6, rows = [], nc = BW_.NC, blank = DPA_BLANK_;
  var tail = function (n) {   // columns E, G..J from D (target) and F (revenue)
    var c = function (L) { return L + n; };
    return {
      E: '=IF(OR(' + WDM + '="",' + WDD + '=""),"",' + c('D') + '*' + WDD + '/' + WDM + ')',
      G: '=IF(' + c('F') + '="","",' + c('F') + '-N(' + c('E') + '))',
      H: '=IF(OR(' + c('F') + '="",N(' + c('E') + ')=0),"",' + c('F') + '/' + c('E') + ')',
      I: '=IF(OR(' + c('F') + '="",N(' + c('D') + ')=0),"",' + c('F') + '/' + c('D') + ')',
      J: '=IF(OR(N(' + c('D') + ')=0,' + WDL + '="",N(' + WDL + ')<=0),"",MAX(0,' + c('D') + '-N(' + c('F') + '))/' + WDL + ')'
    };
  };
  var line = function (a, b, c, n, d, f) { var t = tail(n); return [a, b, c, d, t.E, f, t.G, t.H, t.I, t.J]; };
  var heads = function (first) {
    return [first[0], first[1], first[2], '="Target "&' + MON, 'Target till date', 'Revenue MTD', 'Variance',
      'Achv % (till date)', 'Achv % (month)', 'Daily asking rate'];
  };

  // the branch table is built first (its rows are what the zone and circle tables add up), then placed last
  var nZones = zones.length, nCircles = 0;
  zones.forEach(function (z) { nCircles += circles[z].length; });
  var zoneTitle = 0, zoneFirst = 2, zoneLast = zoneFirst + nZones;             // + TOTAL row
  var circTitle = zoneLast + 2, circFirst = circTitle + 2, circLast = circFirst + nCircles + nZones;   // + zone totals, TOTAL
  var brTitle = circLast + 2, brFirst = brTitle + 2;

  // branch table
  var br = [], brT = { title: brTitle, head: brTitle + 1, first: brFirst, subRows: [], zoneRows: [], dimCols: [1, 2] };
  var zoneTotRows = [];
  zones.forEach(function (z) {
    var circleTotRows = [];
    circles[z].forEach(function (c) {
      var firstRow = r0 + brFirst + br.length;
      tree[z][c].forEach(function (b) {
        var n = r0 + brFirst + br.length, nm = info[b].name;
        br.push(line(z, c, nm, n,
          '=SUMIFS(' + D + '$G:$G,' + D + '$E:$E,' + MON + ',' + D + '$F:$F,$C' + n + ')',
          '=IF(OR(' + DT + '="",' + MS + '=""),"",SUMIFS(' + D + '$C:$C,' + D + '$B:$B,$C' + n + ',' + D + '$A:$A,">="&' + MS + ',' + D + '$A:$A,"<="&' + DT + '))'));
      });
      var lastRow = r0 + brFirst + br.length - 1, n = lastRow + 1;
      brT.subRows.push(brFirst + br.length);
      circleTotRows.push(n);
      br.push(line(z, c, 'Circle total', n, '=SUM(D' + firstRow + ':D' + lastRow + ')', '=SUM(F' + firstRow + ':F' + lastRow + ')'));
    });
    var n = r0 + brFirst + br.length, s = function (L) { return '=SUM(' + circleTotRows.map(function (r) { return L + r; }).join(',') + ')'; };
    brT.zoneRows.push(brFirst + br.length);
    zoneTotRows.push(n);
    br.push(line(z, 'Zone total', '', n, s('D'), s('F')));
  });
  var nG = r0 + brFirst + br.length, sG = function (L) { return '=SUM(' + zoneTotRows.map(function (r) { return L + r; }).join(',') + ')'; };
  br.push(line('GRAND TOTAL', '', '', nG, sG('D'), sG('F')));
  brT.last = brFirst + br.length - 1;

  // zone and circle rows add up the branch table's Circle total rows
  var bA = '$A$' + (r0 + brFirst) + ':$A$' + nG, bB = '$B$' + (r0 + brFirst) + ':$B$' + nG, bC = '$C$' + (r0 + brFirst) + ':$C$' + nG;
  var bCol = function (L) { return '$' + L + '$' + (r0 + brFirst) + ':$' + L + '$' + nG; };
  var sumC = function (L, zRef, cRef) {
    return '=SUMIFS(' + bCol(L) + ',' + bA + ',' + zRef + (cRef ? ',' + bB + ',' + cRef : '') + ',' + bC + ',"Circle total")';
  };

  rows.push(['Zone wise'].concat(blank(nc - 1)));
  rows.push(heads(['Zone', '', '']));
  var zT = { title: zoneTitle, head: zoneTitle + 1, first: zoneFirst, subRows: [], zoneRows: [], dimCols: [] }, zRefs = [];
  zones.forEach(function (z) {
    var n = r0 + rows.length; zRefs.push(n);
    rows.push(line(z, '', '', n, sumC('D', '$A' + n), sumC('F', '$A' + n)));
  });
  var n1 = r0 + rows.length, s1 = function (L) { return '=SUM(' + zRefs.map(function (r) { return L + r; }).join(',') + ')'; };
  rows.push(line('TOTAL', '', '', n1, s1('D'), s1('F')));
  zT.last = rows.length - 1;
  rows.push(blank(nc));

  rows.push(['Circle wise'].concat(blank(nc - 1)));
  rows.push(heads(['Zone', 'Circle', '']));
  var cT = { title: circTitle, head: circTitle + 1, first: circFirst, subRows: [], zoneRows: [], dimCols: [1] }, czRefs = [];
  zones.forEach(function (z) {
    circles[z].forEach(function (c) {
      var n = r0 + rows.length;
      rows.push(line(z, c, '', n, sumC('D', '$A' + n, '$B' + n), sumC('F', '$A' + n, '$B' + n)));
    });
    var n = r0 + rows.length; czRefs.push(n);
    cT.zoneRows.push(rows.length);
    rows.push(line(z, 'Zone total', '', n, sumC('D', '$A' + n), sumC('F', '$A' + n)));
  });
  var n2 = r0 + rows.length, s2 = function (L) { return '=SUM(' + czRefs.map(function (r) { return L + r; }).join(',') + ')'; };
  rows.push(line('TOTAL', '', '', n2, s2('D'), s2('F')));
  cT.last = rows.length - 1;
  rows.push(blank(nc));

  rows.push(['Branch wise'].concat(blank(nc - 1)));
  rows.push(heads(['Zone', 'Circle', 'Branch']));
  rows = rows.concat(br);
  rows.push(blank(nc));
  var notes = rows.length;
  [
    'Target till date = Target x working days done up to the date / working days in the month.   Variance = Revenue MTD - Target till date.',
    'Achv % (till date) = Revenue MTD / Target till date: green 100%+, amber 90-100%, red below 90%.   Daily asking rate = (Target - Revenue MTD) / working days left.',
    'Targets: tab "' + BW_.TARGETS + '", one block per month (' + (tMonths.length ? tMonths.join(', ') : 'none yet') + '). Circle and zone targets = sum of their branches.',
    'Working days leave out Sundays and the Holidays tab. Head Office excluded. Changing Month or Date updates every number; target edits show after the next refresh.'
  ].forEach(function (x) { rows.push([x].concat(blank(nc - 1))); });

  var dd = dataTo ? +dataTo.slice(8, 10) + '-' + DPA_MON_[+dataTo.slice(5, 7) - 1] + '-' + dataTo.slice(2, 4) : '-';
  return {
    r0: r0, rows: rows, tables: [zT, cT, brT], notes: notes, noteLines: 4,
    sub: 'Rs in Lacs   |   Head Office excluded   |   Branch targets from tab "' + BW_.TARGETS + '"   |   Data up to ' + dd,
    mStart: '=IFERROR(VLOOKUP(' + MON + ',' + MD + '$G:$H,2,FALSE),"")',
    mEnd: '=IF(' + MS + '="","",EOMONTH(' + MS + ',0))',
    wdMonth: '=IF(' + MS + '="","",NETWORKDAYS.INTL(' + MS + ',' + ME + ',"0000001",' + H + '))',
    wdDone: '=IF(OR(' + MS + '="",' + DT + '=""),"",MAX(0,NETWORKDAYS.INTL(' + MS + ',MIN(' + DT + ',' + ME + '),"0000001",' + H + ')))',
    wdLeft: '=IF(OR(' + WDM + '="",' + WDD + '=""),"",MAX(0,' + WDM + '-' + WDD + '))',
    warn: '=IF(OR(' + DT + '="",' + MS + '=""),"",IF(OR(' + DT + '<' + MS + ',' + DT + '>' + ME + '),"Pick a date inside "&' + MON + ',""))'
  };
}
