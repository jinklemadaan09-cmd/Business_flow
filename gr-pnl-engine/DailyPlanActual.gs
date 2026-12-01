/**
 * DAILYPLANACTUAL.GS
 * ------------------
 * Daily Plan vs Actual, written into the "Sales Tracker" Google Sheet (same file as Concised Analysis).
 * Refreshed with Concised Analysis (every hour, and from the menu Concised Analysis > Update now).
 *
 *   Tab "Daily Plan vs Actual"   two tables, zone wise and circle wise. Month filter (ongoing month and
 *                                last month only) and Date filter. All numbers are formulas, so a filter
 *                                change updates the tables at once.
 *   Tab "Zone Circle Targets"    monthly target per zone and per circle, typed by hand (blue cells).
 *   Tab "Daily Plan"             planned target per circle per date, typed one day before (blue cells).
 *                                The zone plan is the sum of its circles.
 *   Tab "Holidays"               Sundays of the two months are listed by themselves; holidays are typed.
 *   Tab "Daily Plan data"        hidden: revenue by date, zone and circle for the two months only.
 *
 * Columns: Monthly Target, MTD Achieved, MTD %, Daily Target, Planned Target, Achieved (date),
 *   Gap from Daily Target, Gap from Planned Target, Daily Asking Rate, Status.
 *   Daily Target      = Monthly Target / working days in the month
 *   Daily Asking Rate = (Monthly Target - MTD Achieved) / working days left after the date
 *   Working days      = all days except Sundays and the dates on the Holidays tab
 *   Status            = Achieved when Achieved >= Planned Target (Daily Target when no plan is typed)
 * Revenue = TOTAL FREIGHT, Rs Lacs. Zone = BOOKING ZONE, Circle = BOOKING CIRCLE.
 * Head Office GRs are left out with the dashboard's rule (WT_isHo_).
 *
 * Typed cells are never overwritten: the input tabs are only rewritten when a month, zone or circle is
 * missing, and then every typed value is carried over.
 */

var DPA_ = {
  SHEET: 'Daily Plan vs Actual',
  TARGETS: 'Zone Circle Targets',
  PLAN: 'Daily Plan',
  HOLIDAYS: 'Holidays',
  DATA: 'Daily Plan data',
  ZONE_TOTAL: 'Zone total',
  SUNDAY: 'Sunday (auto)',
  PROP_DAY: 'DPA_FILTER_DAY',   // the day the filters were last reset to the latest data day
  COLORS: { head: '#1F3864', headText: '#FFFFFF', line: '#D9DEE7', total: '#EEF1F6', sub: '#6B7280',
            zoneRow: '#F6F8FB', input: '#DDEBF7', ctl: '#DDEBF7', sunday: '#F3F4F6', holiday: '#FFF7E6',
            good: '#1E7B34', goodBg: '#E8F5EC', bad: '#B42318', badBg: '#FDECEA' }
};
var DPA_MON_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var DPA_DOW_ = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];


/* ================================ run (Google services) ================================ */

/**
 * Called by CA_run_ with the rows it already read (CA_rec_ records, Rs) and the zone targets it uses
 * (zone key -> Rs Lacs per month), which seed the targets of a month that has none yet.
 */
function DPA_run_(ss, rows, today, zoneTargets) {
  var inp = {
    targets: DPA_read_(ss, DPA_.TARGETS, 5),
    plan: DPA_read_(ss, DPA_.PLAN, 34, 1),
    holidays: DPA_read_(ss, DPA_.HOLIDAYS, 3),
    zoneTargets: zoneTargets || {},
    pick: DPA_readPick_(ss)
  };
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(DPA_.PROP_DAY) !== today) inp.pick = null;   // new day: show the latest data day
  var m = DPA_build_(rows, today, inp);

  DPA_writeData_(ss, m);
  if (m.targets) DPA_writeTargets_(ss, m);
  if (m.plan) DPA_writePlan_(ss, m);
  if (m.holidays) DPA_writeHolidays_(ss, m);
  DPA_paint_(ss, m);
  props.setProperty(DPA_.PROP_DAY, today);
  return 'Daily Plan vs Actual: updated.';
}

/** Raw cell values of an input tab from row 2, or from1 (dates as 'yyyy-mm-dd'); [] when the tab is new. */
function DPA_read_(ss, name, nCols, from1) {
  var sh = ss.getSheetByName(name), r0 = from1 || 2;
  if (!sh || sh.getLastRow() < r0) return [];
  return sh.getRange(r0, 1, sh.getLastRow() - r0 + 1, nCols).getValues().map(function (r) {
    return r.map(function (v) { return v instanceof Date ? DPA_isoOf_(v) : v; });
  });
}

function DPA_readPick_(ss) {
  var sh = ss.getSheetByName(DPA_.SHEET);
  if (!sh || sh.getLastRow() < 4) return null;
  var v = sh.getRange('B4:D4').getValues()[0];
  return { m: String(v[0] || ''), d: v[2] instanceof Date ? DPA_isoOf_(v[2]) : '' };
}

function DPA_isoOf_(d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function DPA_date_(iso) { return new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)); }

function DPA_sheet_(ss, name) { return ss.getSheetByName(name) || ss.insertSheet(name); }
function DPA_fit_(sh, rows, cols) {
  if (sh.getMaxRows() < rows) sh.insertRowsAfter(sh.getMaxRows(), rows - sh.getMaxRows());
  if (sh.getMaxColumns() < cols) sh.insertColumnsAfter(sh.getMaxColumns(), cols - sh.getMaxColumns());
}
function DPA_head_(rg) {
  var C = DPA_.COLORS;
  return rg.setBackground(C.head).setFontColor(C.headText).setFontWeight('bold').setWrap(true)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
}
function DPA_grid_(rg) { return rg.setBorder(true, true, true, true, true, true, DPA_.COLORS.line, SpreadsheetApp.BorderStyle.SOLID); }
/** Writes a 2D array; values are converted: 'yyyy-mm-dd' strings in dateCols become dates. */
function DPA_put_(sh, r, c, vals, dateCols) {
  if (!vals.length) return;
  var out = vals.map(function (row) {
    return row.map(function (v, j) {
      return dateCols && dateCols.indexOf(j) >= 0 && typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? DPA_date_(v) : v;
    });
  });
  sh.getRange(r, c, out.length, out[0].length).setValues(out);
}

/** Hidden data tab: revenue by date / zone / circle, and the filter helpers (K1:K5). */
function DPA_writeData_(ss, m) {
  var sh = DPA_sheet_(ss, DPA_.DATA);
  var vals = [['Date', 'Zone', 'Circle', 'Revenue (Rs Lacs)']].concat(m.data);
  sh.clear();
  DPA_fit_(sh, vals.length + 1, 11);
  sh.getRange(1, 2, vals.length, 2).setNumberFormat('@');
  sh.getRange(1, 1, vals.length, 1).setNumberFormat('dd-mm-yyyy');
  DPA_put_(sh, 1, 1, vals, [0]);
  sh.getRange(1, 7, m.months.length, 1).setNumberFormat('@');
  DPA_put_(sh, 1, 7, m.months.map(function (x) { return [x.label, x.start]; }), [1]);
  sh.getRange(1, 8, m.months.length, 1).setNumberFormat('dd-mm-yyyy');
  sh.getRange('J1:K5').setValues(m.helpers);
  sh.getRange('K1:K3').setNumberFormat('dd-mm-yyyy');
  if (!sh.isSheetHidden()) sh.hideSheet();
}

function DPA_writeTargets_(ss, m) {
  var sh = DPA_sheet_(ss, DPA_.TARGETS), C = DPA_.COLORS, t = m.targets, n = t.rows.length;
  sh.clear();
  sh.clearConditionalFormatRules();
  DPA_fit_(sh, n + 3, 7);
  sh.setHiddenGridlines(true);
  sh.getRange(1, 1, n + 1, 4).setNumberFormat('@');
  sh.getRange(1, 1, 1, 7).setValues([t.head]);
  DPA_head_(sh.getRange(1, 1, 1, 7));
  if (n) {
    sh.getRange(2, 1, n, 7).setValues(t.rows);
    DPA_grid_(sh.getRange(2, 1, n, 7));
    sh.getRange(2, 5, n, 2).setNumberFormat('#,##0.00');
    sh.getRange(2, 5, n, 1).setBackground(C.input).setFontColor(C.head);
    t.zoneRows.forEach(function (i) { sh.getRange(i + 2, 1, 1, 4).setBackground(C.zoneRow); sh.getRange(i + 2, 5).setFontWeight('bold'); });
    var g = sh.getRange(2, 7, n, 1);
    sh.setConditionalFormatRules([
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Matches').setFontColor(C.good).setRanges([g]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenTextStartsWith('Differs').setFontColor(C.bad).setRanges([g]).build()
    ]);
  }
  sh.getRange(n + 3, 1).setValue('Type the monthly target (Rs Lacs) in the blue cells. Circle Sum checks that the circles add up to the zone.')
    .setFontColor(C.sub).setFontStyle('italic');
  sh.setColumnWidth(1, 80); sh.setColumnWidth(2, 70); sh.setColumnWidth(3, 190); sh.setColumnWidth(4, 230);
  sh.setColumnWidths(5, 3, 110);
  sh.setFrozenRows(1);
}

function DPA_writePlan_(ss, m) {
  var sh = DPA_sheet_(ss, DPA_.PLAN), C = DPA_.COLORS, p = m.plan, n = p.rows.length;
  sh.clear();
  DPA_fit_(sh, n + 3, 34);
  sh.setHiddenGridlines(true);
  sh.getRange(1, 1, n, 3).setNumberFormat('@');
  DPA_put_(sh, 1, 1, p.rows, []);
  sh.getRange(1, 4, n, 31).setNumberFormat('#,##0.00;-#,##0.00;-');
  p.blocks.forEach(function (b) {
    var hr = sh.getRange(b.head, 1, 1, 3 + b.days);
    DPA_head_(hr);
    DPA_put_(sh, b.head, 4, [b.dates], b.dates.map(function (_, j) { return j; }));
    sh.getRange(b.head, 4, 1, b.days).setNumberFormat('dd-mmm ddd');
    if (b.last > b.head) {
      DPA_grid_(sh.getRange(b.head + 1, 1, b.last - b.head, 3 + b.days));
      sh.getRange(b.head + 1, 4, b.last - b.head, b.days).setBackground(C.input).setFontColor(C.head);
      b.zoneRows.forEach(function (r) { sh.getRange(r, 1, 1, 3 + b.days).setBackground(C.zoneRow).setFontWeight('bold').setFontColor('#1F2937'); });
      b.offCols.forEach(function (j) { sh.getRange(b.head + 1, 4 + j, b.last - b.head, 1).setBackground(C.sunday); });
    }
  });
  sh.getRange(n + 2, 1).setValue('Type each circle\'s plan (Rs Lacs) the day before, in the blue cells. Zone total adds up by itself. Grey columns are Sundays and holidays.')
    .setFontColor(C.sub).setFontStyle('italic');
  sh.setColumnWidth(1, 70); sh.setColumnWidth(2, 170); sh.setColumnWidth(3, 210);
  sh.setColumnWidths(4, 31, 72);
  sh.setFrozenColumns(3);
}

function DPA_writeHolidays_(ss, m) {
  var sh = DPA_sheet_(ss, DPA_.HOLIDAYS), C = DPA_.COLORS, h = m.holidays, n = h.rows.length;
  sh.clear();
  sh.getRange(1, 1, sh.getMaxRows(), 3).clearDataValidations();
  DPA_fit_(sh, n + 60, 3);
  sh.setHiddenGridlines(true);
  sh.getRange(1, 1, 1, 3).setValues([['Date', 'Day', 'Holiday']]);
  DPA_head_(sh.getRange(1, 1, 1, 3));
  sh.getRange(2, 1, n + 50, 1).setNumberFormat('dd-mmm-yy')
    .setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).build());
  if (n) {
    DPA_put_(sh, 2, 1, h.rows, [0]);
    DPA_grid_(sh.getRange(2, 1, n, 3));
    h.rows.forEach(function (r, i) {
      sh.getRange(i + 2, 1, 1, 3).setBackground(r[2] === DPA_.SUNDAY ? C.sunday : C.holiday)
        .setFontColor(r[2] === DPA_.SUNDAY ? C.sub : '#1F2937');
    });
  }
  sh.getRange(n + 2, 1, 50, 3).setBackground(C.input);
  sh.getRange(1, 5).setValue('Sundays are listed by themselves. Type a holiday in the blue rows: date and name.')
    .setFontColor(C.sub).setFontStyle('italic');
  sh.setColumnWidth(1, 100); sh.setColumnWidth(2, 60); sh.setColumnWidth(3, 220);
  sh.setFrozenRows(1);
}

/** The report tab: rebuilt on every run, filters kept. */
function DPA_paint_(ss, m) {
  var sh = DPA_sheet_(ss, DPA_.SHEET), C = DPA_.COLORS, v = m.view, nc = 12;
  sh.clear();
  sh.clearConditionalFormatRules();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).breakApart();
  DPA_fit_(sh, v.rows.length + 2, nc);
  sh.setHiddenGridlines(true);

  sh.getRange('A1').setValue('Daily Plan vs Actual').setFontSize(16).setFontWeight('bold').setFontColor('#1F2937');
  sh.getRange('A2').setValue(v.sub).setFontColor(C.sub);
  sh.getRange('B4').setNumberFormat('@');
  sh.getRange('A4:H4').setValues([['Month', m.pick.m, 'Date', '', 'Working days in month', '', 'Working days left', '']]);
  sh.getRange('D4').setValue(DPA_date_(m.pick.d)).setNumberFormat('dd-mmm-yy');
  sh.getRange('F4').setFormula(v.wdMonth);
  sh.getRange('H4').setFormula(v.wdLeft);
  sh.getRange('I4').setFormula(v.warn).setFontColor(C.bad).setFontWeight('bold');
  var box = function (rg) {
    return rg.setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head).setHorizontalAlignment('center')
      .setBorder(true, true, true, true, false, false, C.head, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  };
  box(sh.getRange('B4')).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(m.months.map(function (x) { return x.label; }).reverse(), true).setAllowInvalid(false).build());
  box(sh.getRange('D4')).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireDateBetween(DPA_date_(m.months[0].start), DPA_date_(m.months[m.months.length - 1].end)).setAllowInvalid(false).build());
  ['A4', 'C4', 'E4', 'G4'].forEach(function (a) { sh.getRange(a).setFontColor(C.sub).setHorizontalAlignment('right'); });
  sh.getRange('F4').setFontWeight('bold'); sh.getRange('H4').setFontWeight('bold');

  var r0 = 6, rules = [];
  sh.getRange(r0, 1, v.rows.length, nc).setValues(v.rows);
  v.tables.forEach(function (t) {
    sh.getRange(r0 + t.title, 1).setFontWeight('bold').setFontSize(12).setFontColor(C.head);
    sh.getRange(r0 + t.title, 1, 1, nc).setBorder(null, null, true, null, null, null, C.head, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
    DPA_head_(sh.getRange(r0 + t.head, 1, 1, nc));
    sh.setRowHeight(r0 + t.head, 42);
    var first = r0 + t.first, n = t.last - t.first + 1;
    DPA_grid_(sh.getRange(first, 1, n, nc));
    sh.getRange(first, 3, n, nc - 2).setHorizontalAlignment('right');
    sh.getRange(first, 12, n, 1).setHorizontalAlignment('left');
    sh.getRange(first, 3, n, 2).setNumberFormat('#,##0.00');
    sh.getRange(first, 5, n, 1).setNumberFormat('0.00%');
    sh.getRange(first, 6, n, 6).setNumberFormat('#,##0.00;-#,##0.00;-');
    sh.getRange(first, 7, n, 1).setFontColor(C.head);
    sh.getRange(first, 8, n, 1).setFontWeight('bold');
    sh.getRange(first, 9, n, 2).setNumberFormat('+#,##0.00;-#,##0.00;0.00');
    sh.getRange(first, 11, n, 1).setFontWeight('bold');
    if (t.merge) sh.getRange(r0 + t.head, 1, t.last - t.head + 1, 2).mergeAcross();
    t.zoneRows.forEach(function (i) { sh.getRange(r0 + i, 1, 1, nc).setBackground(C.zoneRow).setFontWeight('bold'); });
    t.circleRows.forEach(function (i) { sh.getRange(r0 + i, 1).setFontColor(C.sub).setFontSize(9); });
    sh.getRange(r0 + t.last, 1, 1, nc).setBackground(C.total).setFontWeight('bold');

    var rg = function (col) { return sh.getRange(first, col, n, 1); };
    var a = function (col) { return col + first; };
    var add = function (f, range, font, bg) {
      var b = SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(f).setFontColor(font).setRanges([range]);
      if (bg) b.setBackground(bg);
      rules.push(b.build());
    };
    ['I', 'J'].forEach(function (L, k) {
      var r = rg(9 + k);
      add('=AND(ISNUMBER(' + a(L) + '),' + a(L) + '<0)', r, C.bad, C.badBg);
      add('=AND(ISNUMBER(' + a(L) + '),' + a(L) + '>=0)', r, C.good, C.goodBg);
    });
    add('=AND(ISNUMBER(' + a('K') + '),ISNUMBER(' + a('F') + '),' + a('K') + '>' + a('F') + ')', rg(11), C.bad, C.badBg);
    add('=AND(ISNUMBER(' + a('K') + '),ISNUMBER(' + a('F') + '),' + a('K') + '<=' + a('F') + ')', rg(11), C.good, C.goodBg);
    add('=ISNUMBER(SEARCH("Not achieved",' + a('L') + '))', rg(12), C.bad);
    add('=ISNUMBER(SEARCH("Achieved",' + a('L') + '))', rg(12), C.good);
  });
  sh.getRange(r0 + v.notes, 1, v.noteLines, 1).setFontColor(C.sub).setFontSize(9);
  sh.setConditionalFormatRules(rules);
  sh.setColumnWidth(1, 175); sh.setColumnWidth(2, 210);
  sh.setColumnWidths(3, 9, 100); sh.setColumnWidth(12, 120);
  sh.setFrozenRows(4);
  ss.setActiveSheet(sh);
}


/* ================================ the model (pure, testable in Node) ================================ */

/**
 * rows: CA_rec_ records ({d:'yyyy-mm-dd', z, ci, rev in Rs, ho}). today: 'yyyy-mm-dd'.
 * inp: { targets, plan, holidays: raw rows of the input tabs, zoneTargets: {ZONE KEY: Lacs}, pick: {m, d} or null }.
 * Returns what the writers need. targets / plan / holidays are null when the tab needs no rewrite.
 */
function DPA_build_(rows, today, inp) {
  var t = DPA_parts_(today), cur = DPA_month_(t.y, t.m), prev = DPA_month_(t.m === 1 ? t.y - 1 : t.y, t.m === 1 ? 12 : t.m - 1);
  var months = [prev, cur];
  var txt = function (v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); };
  var key = function (z) { return txt(z).toUpperCase().replace(/ RO$/, ''); };

  // revenue by date / zone / circle, two months, Head Office left out
  var agg = {}, dataTo = '', hist = {};
  rows.forEach(function (r) {
    if (r.ho) return;
    if (r.d >= prev.start && r.d <= cur.end) {
      var k = r.d + '\u0001' + r.z + '\u0001' + r.ci;
      agg[k] = (agg[k] || 0) + r.rev;
      if (r.d > dataTo) dataTo = r.d;
    }
    var hk = r.d.slice(0, 7) + '\u0001' + r.z + '\u0001' + r.ci;
    hist[hk] = (hist[hk] || 0) + r.rev;
  });
  var data = Object.keys(agg).sort().map(function (k) {
    var p = k.split('\u0001');
    return [p[0], p[1], p[2], Math.round(agg[k] / 10) / 10000];   // Rs -> Lacs, 4 decimals
  });

  // zones and circles: from the data of the two months and the targets typed for them
  var labels = {}; months.forEach(function (x) { labels[x.label] = x; });
  var zc = {}, addZC = function (z, c) { z = txt(z); c = txt(c); if (!z) return; zc[z] = zc[z] || {}; if (c) zc[z][c] = 1; };
  data.forEach(function (r) { addZC(r[1], r[2]); });
  var tRows = (inp.targets || []).filter(function (r) { return txt(r[0]) && txt(r[2]); }).map(function (r) {
    return [txt(r[0]), txt(r[1]) === 'Circle' ? 'Circle' : 'Zone', txt(r[2]), txt(r[1]) === 'Circle' ? txt(r[3]) : '', r[4] === '' || r[4] == null ? '' : Number(r[4])];
  });
  tRows.forEach(function (r) { if (labels[r[0]]) addZC(r[2], r[1] === 'Circle' ? r[3] : ''); });
  var curTarget = {};
  tRows.forEach(function (r) { if (r[0] === cur.label && r[1] === 'Zone' && typeof r[4] === 'number') curTarget[r[2]] = r[4]; });
  var zoneRev = {};
  data.forEach(function (r) { zoneRev[r[1]] = (zoneRev[r[1]] || 0) + r[3]; });
  var zoneT = function (z) { var v = curTarget[z]; if (v == null) v = inp.zoneTargets[key(z)]; return v == null ? 0 : v; };
  var zones = Object.keys(zc).sort(function (a, b) { return zoneT(b) - zoneT(a) || (zoneRev[b] || 0) - (zoneRev[a] || 0) || (a < b ? -1 : 1); });
  var circleRev = {};
  data.forEach(function (r) { var k = r[1] + '\u0001' + r[2]; circleRev[k] = (circleRev[k] || 0) + r[3]; });
  var circles = {};
  zones.forEach(function (z) {
    circles[z] = Object.keys(zc[z]).sort(function (a, b) {
      return (circleRev[z + '\u0001' + b] || 0) - (circleRev[z + '\u0001' + a] || 0) || (a < b ? -1 : 1);
    });
  });

  var targets = DPA_targets_(tRows, months, zones, circles, hist, inp.zoneTargets, key);
  var hol = DPA_holidays_(inp.holidays || [], months);
  var off = {}; hol.dates.forEach(function (d) { off[d] = 1; });
  var plan = DPA_plan_(inp.plan || [], months, zones, circles, off, txt);

  // filters: kept unless they are not valid any more; new day = the latest data day
  var lastDay = dataTo || DPA_addDay_(today, -1);
  var dflt = { m: labels[DPA_label_(lastDay)] ? DPA_label_(lastDay) : cur.label, d: lastDay < prev.start ? prev.start : lastDay };
  var pick = inp.pick && labels[inp.pick.m] && inp.pick.d >= prev.start && inp.pick.d <= cur.end ? inp.pick : dflt;

  return {
    months: months, data: data, dataTo: dataTo, pick: pick, zones: zones, circles: circles,
    targets: targets, plan: plan, holidays: hol.changed ? hol : null,
    helpers: DPA_helpers_(),
    view: DPA_view_(zones, circles, dataTo)
  };
}

/** Targets tab rows. A month with no rows is seeded: zones from the Concised Analysis targets,
 *  circles by their share of the zone's revenue in the 3 months before. Missing zones / circles are added blank. */
function DPA_targets_(tRows, months, zones, circles, hist, zoneTargets, key) {
  var have = {}, changed = false, out = tRows.slice();
  tRows.forEach(function (r) { have[r[0] + '\u0001' + r[1] + '\u0001' + r[2] + '\u0001' + r[3]] = 1; });
  var hasMonth = {}; tRows.forEach(function (r) { hasMonth[r[0]] = 1; });
  months.forEach(function (mo) {
    var seed = !hasMonth[mo.label];
    zones.forEach(function (z) {
      var zt = zoneTargets[key(z)];
      if (!have[mo.label + '\u0001Zone\u0001' + z + '\u0001']) {
        out.push([mo.label, 'Zone', z, '', seed && zt != null ? Math.round(zt * 100) / 100 : '']); changed = true;
      }
      var share = {}, tot = 0;
      circles[z].forEach(function (c) {
        var s = 0;
        for (var i = 1; i <= 3; i++) s += hist[DPA_ym_(mo.start, -i) + '\u0001' + z + '\u0001' + c] || 0;
        share[c] = s; tot += s;
      });
      var left = zt, todo = circles[z].filter(function (c) { return !have[mo.label + '\u0001Circle\u0001' + z + '\u0001' + c]; });
      todo.forEach(function (c, i) {
        var v = '';
        if (seed && zt != null && tot > 0) {   // the last circle takes the rounding, so circles add up to the zone
          v = i < todo.length - 1 ? Math.round(zt * share[c] / tot * 100) / 100 : Math.round(left * 100) / 100;
          left -= v;
        }
        out.push([mo.label, 'Circle', z, c, v]); changed = true;
      });
    });
  });
  if (!changed) return null;
  // order: newest month first, zones in report order, zone row then its circles
  var mOrder = function (lab) { var p = lab.split('-'); return -((2000 + +p[1]) * 12 + DPA_MON_.indexOf(p[0])); };
  var zi = function (z) { var i = zones.indexOf(z); return i < 0 ? 999 : i; };
  var ci = function (z, c) { var l = circles[z] || []; var i = l.indexOf(c); return i < 0 ? 999 : i; };
  out.sort(function (a, b) {
    return mOrder(a[0]) - mOrder(b[0]) || zi(a[2]) - zi(b[2]) || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0) ||
      (a[1] === b[1] ? 0 : a[1] === 'Zone' ? -1 : 1) || ci(a[2], a[3]) - ci(b[2], b[3]) || (a[3] < b[3] ? -1 : 1);
  });
  var zoneRows = [];
  var rowsOut = out.map(function (r, i) {
    var n = i + 2;
    if (r[1] === 'Zone') {
      zoneRows.push(i);
      return r.concat(['=SUMIFS($E:$E,$A:$A,$A' + n + ',$B:$B,"Circle",$C:$C,$C' + n + ')',
        '=IF(COUNTIFS($A:$A,$A' + n + ',$B:$B,"Circle",$C:$C,$C' + n + ')=0,"",IF(ROUND(E' + n + '-F' + n + ',2)=0,"Matches","Differs by "&TEXT(E' + n + '-F' + n + ',"0.00")))']);
    }
    return r.concat(['', '']);
  });
  return { head: ['Month', 'Level', 'Zone', 'Circle', 'Monthly Target', 'Circle Sum', 'Check'], rows: rowsOut, zoneRows: zoneRows };
}

/** Holidays tab: Sundays of the two months are added; typed rows are kept; sorted by date. */
function DPA_holidays_(raw, months) {
  var rows = [], seen = {}, changed = false, undated = [];
  raw.forEach(function (r) {
    var d = typeof r[0] === 'string' && /^\d{4}-\d\d-\d\d$/.test(r[0]) ? r[0] : '';
    var name = String(r[2] == null ? '' : r[2]).trim();
    if (!d) { if (name) undated.push(['', '', name]); return; }   // kept at the end until a date is typed
    if (seen[d + name]) { changed = true; return; }
    seen[d + name] = 1;
    rows.push([d, DPA_DOW_[DPA_dow_(d)], name || 'Holiday']);
    if (r[1] !== DPA_DOW_[DPA_dow_(d)] || !name) changed = true;
  });
  months.forEach(function (mo) {
    for (var i = 1; i <= mo.days; i++) {
      var d = mo.start.slice(0, 8) + ('0' + i).slice(-2);
      if (DPA_dow_(d) === 0 && !seen[d + DPA_.SUNDAY]) { rows.push([d, 'Sun', DPA_.SUNDAY]); seen[d + DPA_.SUNDAY] = 1; changed = true; }
    }
  });
  var sorted = rows.slice().sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
  if (sorted.some(function (r, i) { return r !== rows[i]; })) changed = true;
  var dates = sorted.map(function (r) { return r[0]; });
  if (changed) sorted = sorted.concat(undated);
  return { rows: sorted, dates: dates, changed: changed };
}

/** Daily Plan tab: one block per month (newest first): header row with the dates, then per zone a
 *  "Zone total" row (formulas) and one row per circle (typed). Typed values are carried over. */
function DPA_plan_(raw, months, zones, circles, off, txt) {
  var typed = {}, order = [], blocks = [], rows = [];
  raw.forEach(function (r) {
    var mo = txt(r[0]), z = txt(r[1]), c = txt(r[2]);
    if (!mo || !z || !c || z === 'Zone' || c === DPA_.ZONE_TOTAL) return;
    var k = mo + '\u0001' + z + '\u0001' + c;
    if (!typed[k]) order.push(k);
    typed[k] = r.slice(3, 34);
  });
  var want = [], wantSet = {};
  months.slice().reverse().forEach(function (mo) {
    zones.forEach(function (z) { circles[z].forEach(function (c) { var k = mo.label + '\u0001' + z + '\u0001' + c; want.push(k); wantSet[k] = 1; }); });
  });
  var missing = want.some(function (k) { return !typed[k]; });
  if (!missing && raw.length) {
    // rewrite only when a row is missing, or the layout is not ours (first run)
    var firstOk = txt(raw[0][1]) === 'Zone' && txt(raw[0][2]) === 'Circle';
    if (firstOk) return null;
  }
  var known = {}; months.forEach(function (m) { known[m.label] = m; });
  var extraMonths = [];
  order.forEach(function (k) { var mo = k.split('\u0001')[0]; if (!known[mo] && extraMonths.indexOf(mo) < 0) extraMonths.push(mo); });
  var all = months.slice().reverse().concat(extraMonths.map(function (lab) {
    var p = lab.split('-'), mi = DPA_MON_.indexOf(p[0]) + 1;
    return mi > 0 ? DPA_month_(2000 + +p[1], mi) : null;
  }).filter(Boolean));
  all.forEach(function (mo) {
    var head = rows.length + 1, dates = [], offCols = [], zoneRows = [];
    for (var i = 1; i <= mo.days; i++) {
      var d = mo.start.slice(0, 8) + ('0' + i).slice(-2);
      dates.push(d);
      if (DPA_dow_(d) === 0 || off[d]) offCols.push(i - 1);
    }
    var hr = [mo.label, 'Zone', 'Circle']; for (var j = 0; j < 31; j++) hr.push(j < mo.days ? dates[j] : '');
    rows.push(hr);
    var zs = zones.slice();
    order.forEach(function (k) { var p = k.split('\u0001'); if (p[0] === mo.label && zs.indexOf(p[1]) < 0) zs.push(p[1]); });
    zs.forEach(function (z) {
      var cs = (circles[z] || []).slice();
      order.forEach(function (k) { var p = k.split('\u0001'); if (p[0] === mo.label && p[1] === z && cs.indexOf(p[2]) < 0) cs.push(p[2]); });
      var zr = rows.length + 1;
      zoneRows.push(zr);
      var row = [mo.label, z, DPA_.ZONE_TOTAL];
      for (var j = 0; j < 31; j++) {
        var col = DPA_col_(4 + j);
        row.push(j < mo.days ? '=SUMIFS(' + col + ':' + col + ',$A:$A,$A' + zr + ',$B:$B,$B' + zr + ',$C:$C,"<>' + DPA_.ZONE_TOTAL + '")' : '');
      }
      rows.push(row);
      cs.forEach(function (c) {
        var v = typed[mo.label + '\u0001' + z + '\u0001' + c] || [];
        var r = [mo.label, z, c];
        for (var j = 0; j < 31; j++) r.push(v[j] == null ? '' : v[j]);
        rows.push(r);
      });
    });
    blocks.push({ head: head, last: rows.length, days: mo.days, dates: dates, offCols: offCols, zoneRows: zoneRows });
    rows.push(new Array(34).join(' ').split(' ').map(function () { return ''; }));
  });
  rows.pop();
  return { rows: rows, blocks: blocks };
}

/** Hidden helper cells (data tab J1:K5), read by the report. */
function DPA_helpers_() {
  var S = "'" + DPA_.SHEET + "'!", H = DPA_.HOLIDAYS + '!$A$2:$A$2000';
  return [
    ['Month start', '=IFERROR(VLOOKUP(' + S + '$B$4,$G:$H,2,FALSE),"")'],
    ['Month end', '=IF($K$1="","",EOMONTH($K$1,0))'],
    ['Date', '=' + S + '$D$4'],
    ['Working days in month', '=IF($K$1="","",NETWORKDAYS.INTL($K$1,$K$2,"0000001",' + H + '))'],
    ['Working days left', '=IF(OR($K$1="",$K$3=""),"",MAX(0,NETWORKDAYS.INTL($K$3+1,$K$2,"0000001",' + H + ')))']
  ];
}

/** The report layout: rows of 12 cells (values and formulas), and where each table sits (0-based from row 6). */
function DPA_view_(zones, circles, dataTo) {
  var D = "'" + DPA_.DATA + "'!", T = "'" + DPA_.TARGETS + "'!", P = "'" + DPA_.PLAN + "'!";
  var MS = D + '$K$1', DT = D + '$K$3', WDM = D + '$K$4', WDL = D + '$K$5', MON = '$B$4';
  var R0 = 6, rows = [], tables = [];
  var blank = function () { return ['', '', '', '', '', '', '', '', '', '', '', '']; };
  var heads = function (first) {
    return [first[0], first[1], 'Monthly Target', 'MTD Achieved', 'MTD %', 'Daily Target', 'Planned Target',
      '="Achieved ("&TEXT(' + DT + ',"d mmm")&")"', 'Gap from Daily Target', 'Gap from Planned Target', 'Daily Asking Rate', 'Status'];
  };
  // formulas for one row; c = circle name or '' for a zone row
  var line = function (n, zoneRef, circleRef) {
    var tc = circleRef ? ',' + T + '$B:$B,"Circle",' + T + '$D:$D,' + circleRef : ',' + T + '$B:$B,"Zone"';
    var dc = circleRef ? ',' + D + '$C:$C,' + circleRef : '';
    var pc = circleRef ? ',' + P + '$C:$C,' + circleRef : ',' + P + '$C:$C,"<>' + DPA_.ZONE_TOTAL + '"';
    return [
      '=SUMIFS(' + T + '$E:$E,' + T + '$A:$A,' + MON + ',' + T + '$C:$C,' + zoneRef + tc + ')',
      '=IF(' + DT + '="","",SUMIFS(' + D + '$D:$D,' + D + '$B:$B,' + zoneRef + dc + ',' + D + '$A:$A,">="&' + MS + ',' + D + '$A:$A,"<="&' + DT + '))',
    ].concat(DPA_tail_(n, WDM, WDL, [
      '=IF(' + DT + '="",0,IFERROR(SUMIFS(INDEX(' + P + '$D:$AH,0,DAY(' + DT + ')),' + P + '$A:$A,' + MON + ',' + P + '$B:$B,' + zoneRef + pc + '),0))',
      '=IF(' + DT + '="","",SUMIFS(' + D + '$D:$D,' + D + '$B:$B,' + zoneRef + dc + ',' + D + '$A:$A,' + DT + '))'
    ]));
  };
  var sumLine = function (n, refs) {
    var s = function (col) { return '=SUM(' + refs.map(function (r) { return col + r; }).join(',') + ')'; };
    return [s('C'), s('D')].concat(DPA_tail_(n, WDM, WDL, [s('G'), s('H')]));
  };

  rows.push(['Zone wise'].concat(blank().slice(1)));
  var zt = { title: 0, head: 1, merge: true, zoneRows: [], circleRows: [] };
  rows.push(heads(['Zone', '']));
  zt.first = rows.length;
  var zoneSheetRows = [];
  zones.forEach(function (z) {
    var n = R0 + rows.length;
    zoneSheetRows.push(n);
    rows.push([z, ''].concat(line(n, '$A' + n, '')));
  });
  var n = R0 + rows.length;
  rows.push(['TOTAL', ''].concat(sumLine(n, zoneSheetRows)));
  zt.last = rows.length - 1;
  tables.push(zt);

  rows.push(blank());
  var ct = { title: rows.length, head: rows.length + 1, merge: false, zoneRows: [], circleRows: [] };
  rows.push(['Circle wise'].concat(blank().slice(1)));
  rows.push(heads(['Zone', 'Circle']));
  ct.first = rows.length;
  var totRows = [];
  zones.forEach(function (z) {
    circles[z].forEach(function (c) {
      var n = R0 + rows.length;
      ct.circleRows.push(rows.length);
      rows.push([z, c].concat(line(n, '$A' + n, '$B' + n)));
    });
    var n = R0 + rows.length;
    ct.zoneRows.push(rows.length);
    totRows.push(n);
    rows.push([z, DPA_.ZONE_TOTAL].concat(line(n, '$A' + n, '')));
  });
  n = R0 + rows.length;
  rows.push(['TOTAL', ''].concat(sumLine(n, totRows)));
  ct.last = rows.length - 1;
  tables.push(ct);

  rows.push(blank());
  var notes = rows.length;
  [
    'Daily Target = Monthly Target / working days in the month.   Daily Asking Rate = (Monthly Target - MTD Achieved) / working days left after the date.',
    'Working days leave out Sundays and the Holidays tab.   Status = Achieved vs Planned Target (Daily Target when no plan is typed).   Green = achieved, red = short.',
    'Targets: tab "' + DPA_.TARGETS + '".   Planned Target: tab "' + DPA_.PLAN + '" (zone = sum of its circles).'
  ].forEach(function (s) { rows.push([s].concat(blank().slice(1))); });

  var dd = dataTo ? +dataTo.slice(8, 10) + '-' + DPA_MON_[+dataTo.slice(5, 7) - 1] + '-' + dataTo.slice(2, 4) : '-';
  return {
    rows: rows, tables: tables, notes: notes, noteLines: 3,
    sub: 'Rs in Lacs   |   Head Office excluded   |   Working days exclude Sundays and holidays   |   Data up to ' + dd,
    wdMonth: '=' + WDM, wdLeft: '=' + WDL,
    warn: '=IF(OR(' + DT + '="",' + MS + '=""),"",IF(OR(' + DT + '<' + MS + ',' + DT + '>' + D + '$K$2),"Pick a date inside "&' + MON + ',""))'
  };
}

/** Columns E..L of a row, given G (plan) and H (achieved) formulas. n = sheet row. */
function DPA_tail_(n, WDM, WDL, gh) {
  var c = function (L) { return L + n; };
  return [
    '=IFERROR(' + c('D') + '/' + c('C') + ',"")',
    '=IF(OR(' + c('C') + '=0,' + WDM + '=""),"",' + c('C') + '/' + WDM + ')',
    gh[0], gh[1],
    '=IF(OR(' + c('F') + '="",' + c('H') + '=""),"",' + c('H') + '-' + c('F') + ')',
    '=IF(OR(' + c('G') + '=0,' + c('H') + '=""),"",' + c('H') + '-' + c('G') + ')',
    '=IF(OR(' + c('C') + '=0,' + WDL + '="",' + WDL + '<=0),"",MAX(0,' + c('C') + '-' + c('D') + ')/' + WDL + ')',
    '=IF(' + c('H') + '="","",IF(' + c('G') + '>0,IF(' + c('H') + '>=' + c('G') + ',"● Achieved","● Not achieved"),IF(' + c('F') + '="","",IF(' + c('H') + '>=' + c('F') + ',"● Achieved","● Not achieved"))))'
  ];
}


/* ================================ date helpers ================================ */

function DPA_parts_(iso) { return { y: +iso.slice(0, 4), m: +iso.slice(5, 7), d: +iso.slice(8, 10) }; }
function DPA_month_(y, m) {
  var days = new Date(Date.UTC(y, m, 0)).getUTCDate(), mm = ('0' + m).slice(-2);
  return { y: y, m: m, label: DPA_MON_[m - 1] + '-' + String(y).slice(-2), start: y + '-' + mm + '-01', end: y + '-' + mm + '-' + days, days: days };
}
function DPA_label_(iso) { var p = DPA_parts_(iso); return DPA_MON_[p.m - 1] + '-' + String(p.y).slice(-2); }
function DPA_dow_(iso) { var p = DPA_parts_(iso); return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); }
function DPA_addDay_(iso, n) {
  var p = DPA_parts_(iso), d = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}
/** 'yyyy-mm' of the month k months from the month of iso (k < 0 = back). */
function DPA_ym_(iso, k) {
  var p = DPA_parts_(iso), t = p.y * 12 + (p.m - 1) + k;
  return Math.floor(t / 12) + '-' + ('0' + (t % 12 + 1)).slice(-2);
}
function DPA_col_(n) { var s = ''; while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
