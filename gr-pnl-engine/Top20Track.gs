/**
 * TOP20TRACK.GS
 * -------------
 * Tab "Top 20 track" of the Sales Tracker sheet: Sr, Zone and Customer Name are typed (columns A:C, row 4 on),
 * the numbers next to them come from the dashboard data.
 *
 *   Row 1-2   filters: D2 Month (All = every month from April 2026), E2 From date, F2 To date. Blank date = no limit.
 *   Column D  Avg Business per month, T20_.FROM to T20_.TO: total / active months. Filters do not change it.
 *   Column E  Active Months: months of that period with business. A month without business is not counted.
 *   Column F  Business of the picked period
 *   Column G  the dashboard names that were added up, or a hint when the name is not found
 *
 * Business = TOTAL FREIGHT, Rs Lacs, booked in the zone of column B only (booking zone), Head Office left out. Names
 * follow the dashboard's merged names (XS_canon_). Nothing is merged here. In the zones of T20_.RECEIVER_ZONES the list
 * holds receivers: a name that is no consignor there is looked up as consignee (destination zone), and column G says so.
 *
 * It is refreshed together with Business Track (BT_run_ in BusinessTrack.gs), so the master is read once.
 */

var T20_ = {
  TAB: 'Top 20 track', DATA: 'Top 20 data', HEAD: 3, FIRST: 4,
  FROM: '2026-04', TO: '2026-11',
  RECEIVER_ZONES: ['NORTH EAST']
};


/* ================================ numbers (pure, testable in Node) ================================ */

/**
 * idx: BT_read_(). rows: [[zone, name]] as typed. dec: XS_decisions_().
 * Returns { last, months: [month index], data: [[key, date, Rs]], status: [[key, average Rs, active months, text]] }.
 */
function T20_build_(idx, rows, dec) {
  var start = T20_.FROM + '-01', a = WT_mi_(start), b = WT_mi_(T20_.TO + '-01');
  var out = { first: start, last: idx.last, months: [], data: [], status: [] };
  for (var m = WT_mi_(idx.last); m >= a; m--) if (idx.have[m]) out.months.push(m);
  var canon = { from: XS_canon_(dec, idx.pan, idx.fr), to: XS_canon_(dec, {}, {}) }, made = {}, usedBy = {};
  var all = T20_finder_(idx.by, idx.fr, canon.from, 'Consignor');
  var inZone = function (side, z) {
    var k = side + '|' + z, o = idx[side][z];
    return made[k] || (made[k] = T20_finder_(o.by, o.fr, canon[side], side === 'from' ? 'Consignor' : 'Consignee'));
  };
  rows.forEach(function (r) {
    var key = r[0] + '|' + r[1], z = T20_zone_(r[0], idx.from), as = '', none = function (text) { out.status.push([key, 0, 0, text]); };
    if (!z) { none('Not found: the dashboard has no zone "' + r[0] + '"'); return; }
    var hit = inZone('from', z)(r[1]), other = hit.exact ? null : all(r[1]);
    if (!hit.exact && T20_.RECEIVER_ZONES.indexOf(z) >= 0 && idx.to[z]) {
      var c = inZone('to', z)(r[1]);
      if (c.names.length) { hit = c; as = 'As consignee (receiver). '; other = null; }
      else hit = { names: [], hints: c.hints.map(function (x) { return x + ' (consignee)'; }).concat(hit.names.slice(0, 1), hit.hints).slice(0, 3) };
    }
    if (other && other.names.length && (other.exact || !hit.names.length)) {   // the company is there, but books in other zones only
      none('Not found in this zone. ' + (other.exact ? 'Business in other zones only: ' : 'Closest name, in other zones only: ') + other.names.join(' | '));
      return;
    }
    if (!hit.names.length) {
      none('Not found in this zone' + (hit.hints.length ? '. Did you mean: ' + hit.hints.join(' | ') : ', check the spelling'));
      return;
    }
    var by = idx[as ? 'to' : 'from'][z].by, sum = {}, mon = {};
    hit.names.forEach(function (n) {
      Object.keys(by[n]).forEach(function (d) { if (d >= start) sum[d] = (sum[d] || 0) + by[n][d]; });
    });
    Object.keys(sum).sort().forEach(function (d) {
      out.data.push([key, d, Math.round(sum[d] * 100) / 100]);
      var i = WT_mi_(d);
      if (i <= b) mon[i] = (mon[i] || 0) + sum[d];
    });
    var active = Object.keys(mon).filter(function (i) { return mon[i] > 0; });
    var total = active.reduce(function (s, i) { return s + mon[i]; }, 0);
    var text = (hit.exact ? '' : 'Please check, closest name used. ') + as + (hit.unit ? 'All units in this zone. ' : ''), id = z + '|' + as + hit.names.join('|');
    if (usedBy[id]) text += 'Same business as "' + usedBy[id] + '" above. '; else usedBy[id] = r[1];
    text += hit.names.length > 1 ? hit.names.length + ' names merged: ' + hit.names.join(' | ') : '1 name: ' + hit.names[0];
    if (hit.same.length) text += '. Same-looking, not merged in the dashboard: ' + hit.same.join(' | ');
    out.status.push([key, active.length ? Math.round(total / active.length * 100) / 100 : 0, active.length, text]);
  });
  return out;
}

/** Typed zone -> zone of the data: "GUJARAT" = GUJARAT WEST. '' when there is none. */
function T20_zone_(typed, zones) {
  var z = WT_zone_(typed).toUpperCase(), like = Object.keys(zones).filter(function (x) { return x.indexOf(z + ' ') === 0; });
  return zones[z] ? z : like.length === 1 ? like[0] : '';
}

/**
 * Finds a typed name among the merged names. by / fr: per spelling, canon: XS_canon_().
 * Returns find(typed) = { names: spellings to add up, exact: false when it is only the closest name, unit: true when only
 * the unit / place after PVT. LTD. differs, same: same-looking merged names left out, hints: suggestions when not found }.
 */
function T20_finder_(by, fr, canon, type) {
  var spell = {}, all = [], byCore = {}, byHead = {}, byWord = {};
  Object.keys(by).forEach(function (n) { var g = canon(type, n); (spell[g] || (spell[g] = [])).push(n); });
  var put = function (o, k, g) { if (k && (o[k] || (o[k] = [])).indexOf(g) < 0) o[k].push(g); };
  Object.keys(spell).forEach(function (g) {
    spell[g].concat(g).forEach(function (n) {
      var t = T20_parts_(n);
      put(byCore, t.core, g);
      if (t.legal) put(byHead, t.head, g);
      all.push([g, t]);
      n.split(/[^A-Z0-9]+/).forEach(function (w) { if (w.length > 3) put(byWord, w, g); });
    });
  });
  var rev = function (g) { return spell[g].reduce(function (s, n) { return s + fr[n]; }, 0); };
  var big = function (list) { return list.slice().sort(function (x, y) { return rev(y) - rev(x); }); };
  var groups = function (test) {
    var hit = {};
    all.forEach(function (x) { if (test(x[1])) hit[x[0]] = 1; });
    return big(Object.keys(hit));
  };
  var result = function (g, exact, same) {
    return { names: spell[g].slice().sort(function (x, y) { return fr[y] - fr[x]; }), exact: exact, same: (same || []).slice(0, 5), hints: [] };
  };

  var one = function (typed) {
    var up = typed.toUpperCase().replace(/^M\/?S\.?\s+/, ''), t = T20_parts_(up), g = canon(type, up);
    var like = big(byCore[t.core] || []);
    if (!spell[g]) g = like[0];                                       // only PVT. LTD., dots or spaces differ
    if (g && spell[g]) return result(g, true, like.filter(function (x) { return x !== g; }));

    // a unit or place after the company name ("... LTD.-BHIWANDI"), or a name typed short ("Kemin Industries")
    like = t.legal ? big(byHead[t.head] || []) : t.core.length < 4 ? [] : groups(function (x) { return x.core.indexOf(t.core) === 0; });
    if (!like.length && t.core.length >= 20) like = groups(function (x) { return x.core.length >= 20 && t.core.indexOf(x.core) === 0; });   // cut off in the data
    if (like.length === 1) {
      var hit = result(like[0], t.legal && !!byHead[t.head]);
      hit.unit = hit.exact;
      return hit;
    }

    // small spelling differences
    var first = up.split(/[^A-Z0-9]+/)[0], word = first.length > 3 ? first : '', len = t.head.length, max = len < 6 ? 0 : len < 13 ? 1 : 2, dist = {};
    all.forEach(function (x) {
      var s = t.legal && x[1].legal ? x[1].head : x[1].core;
      var d = T20_dist_(t.head, s, !t.legal);
      if (dist[x[0]] === undefined || d < dist[x[0]]) dist[x[0]] = d;
    });
    var near = Object.keys(dist).sort(function (x, y) { return dist[x] - dist[y] || rev(y) - rev(x); });
    if (!like.length && near.length && dist[near[0]] <= max && (near.length < 2 || dist[near[1]] > dist[near[0]]) &&
        spell[near[0]].some(function (n) { return !word || T20_dist_(word, T20_parts_(n).core, true) < 2; })) return result(near[0], false);
    var hints = like.concat(near.filter(function (x) { return like.indexOf(x) < 0 && dist[x] <= len * 0.25; }));
    if (!hints.length) hints = big(byWord[word] || []);
    return { names: [], exact: false, same: [], hints: hints.slice(0, 3) };
  };

  return function (typed) {
    var hit = one(typed), two = typed.replace(/^M\/?S\.?\s+/i, '').split('/');
    if (hit.names.length || two.length < 2) return hit;
    var each = two.map(one);                                          // two companies in one row: "A / B"
    if (!each.every(function (h) { return h.names.length; })) return hit;
    return {
      names: each.reduce(function (l, h) { return l.concat(h.names.filter(function (n) { return l.indexOf(n) < 0; })); }, []),
      exact: each.every(function (h) { return h.exact; }), hints: [],
      same: each.reduce(function (l, h) { return l.concat(h.same); }, [])
    };
  };
}

/** core = the name without M/S, PVT / LTD, dots and spaces; head = the part before PVT / LTD; legal = has PVT / LTD. */
function T20_parts_(n) {
  var s = n.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().replace(/^M S /, ''), at = s.search(/ (P LTD|PVT|PRIVATE|LTD|LIMITED|LLP)\b/);
  var core = function (x) { return x.replace(/\b(P LTD|PVT|PRIVATE|LTD|LIMITED|LLP)\b/g, '').replace(/ /g, ''); };
  return { core: core(s), head: core(at > 0 ? s.slice(0, at) : s), legal: at > 0 };
}

/** Letters to change to turn a into b (start: into the beginning of b). 99 when the first letters differ. */
function T20_dist_(a, b, start) {
  if (!a || !b || a[0] !== b[0] || (!start && Math.abs(a.length - b.length) > a.length * 0.34)) return 99;
  if (start) b = b.slice(0, a.length + 3);
  var row = [];
  for (var j = 0; j <= b.length; j++) row.push(j);
  for (var i = 1; i <= a.length; i++) {
    var prev = row[0];
    row[0] = i;
    for (j = 1; j <= b.length; j++) {
      var up = row[j];
      row[j] = Math.min(up + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = up;
    }
  }
  return start ? Math.min.apply(null, row) : row[b.length];
}


/* ================================ sheet ================================ */

/** Typed [zone, name] pairs, single spaces, each once. */
function T20_rows_(sh) {
  if (!T20_painted_(sh) || sh.getLastRow() < T20_.FIRST) return [];
  var seen = {};
  return sh.getRange(T20_.FIRST, 2, sh.getLastRow() - T20_.FIRST + 1, 2).getDisplayValues().map(function (r) {
    return [WT_txt_(r[0]), WT_txt_(r[1])];
  }).filter(function (r) {
    var k = r.join('|').toUpperCase();
    if (!r[1] || seen[k]) return false;
    return (seen[k] = true);
  });
}

function T20_painted_(sh) { return sh.getRange(T20_.HEAD, 6).getFormula().indexOf(T20_.DATA) >= 0; }

/** Formulas for the rows a..b, columns D:G. */
function T20_formulas_(a, b) {
  var D = "'" + T20_.DATA + "'!", out = [];
  for (var r = a; r <= b; r++) {
    var k = 'TRIM($B' + r + ')&"|"&TRIM($C' + r + ')';
    var cell = function (x) { return '=IF(TRIM($C' + r + ')="","",IFERROR(' + x + ',"Updating"))'; };
    var look = function (col) { return 'VLOOKUP(' + k + ',' + D + '$E:$H,' + col + ',FALSE)'; };
    out.push([
      cell(look(2) + '/100000'),
      cell(look(3)),
      cell('IF(' + look(3) + '>=0,SUMIFS(' + D + '$C:$C,' + D + '$A:$A,' + k + ',' + D + '$B:$B,">="&' + D + '$N$1,' + D + '$B:$B,"<="&' + D + '$N$2)/100000)'),
      cell(look(4))
    ]);
  }
  return out;
}

function T20_heads_() {
  var D = "'" + T20_.DATA + "'!", F = '"dd-mmm-yy"', a = WT_mi_(T20_.FROM + '-01'), b = WT_mi_(T20_.TO + '-01');
  return [
    'Avg Business / month (Rs Lacs)\n' + WT_mlab_(a) + ' to ' + WT_mlab_(b),
    'Active Months\n(of ' + (b - a + 1) + ')',
    '="Business (Rs Lacs)"&CHAR(10)&IF(' + D + '$N$1>' + D + '$N$2,"no days in this period",TEXT(' + D + '$N$1,' + F + ')&" to "&TEXT(' + D + '$N$2,' + F + '))',
    'Names in dashboard (auto)'
  ];
}

/** Lays the tab out once. Sr, Zone and Customer Name stay as typed. Returns '' or why it was left alone. */
function T20_layout_(ss, sh) {
  if (T20_painted_(sh)) return '';
  var C = DPA_.COLORS, last = sh.getLastRow(), H = T20_.HEAD, F = T20_.FIRST;
  var v = last ? sh.getRange(1, 3, Math.min(last, H), 1).getDisplayValues() : [], at = 0;
  v.forEach(function (r, i) { if (!at && /^customer name$/i.test(WT_txt_(r[0]))) at = i + 1; });
  if (!at) return '"Customer Name" heading not found in column C';
  if (last > at && sh.getRange(at + 1, 4, last - at, 3).getDisplayValues().some(function (r) { return r.join('').trim(); })) {
    return 'columns D:F already have values';
  }
  if (sh.getLastColumn() > 6 && sh.getRange(1, 7, last, 1).getDisplayValues().join('').replace(/,/g, '')) sh.insertColumnAfter(6);
  if (at < H) sh.insertRowsBefore(1, H - at);
  DPA_fit_(sh, F + 1, 7);

  var data = DPA_sheet_(ss, T20_.DATA), n = sh.getMaxRows() - F + 1;
  if (!data.isSheetHidden()) data.hideSheet();
  DPA_fit_(data, 2, 14);
  sh.getRange('C1:F1').setValues([['Filters (blank date = no limit)', 'Month', 'From date', 'To date']]).setFontColor(C.sub).setFontWeight('bold');
  sh.getRange('C2').setFormula("='" + T20_.DATA + "'!$N$5").setFontColor(C.sub);
  sh.getRange('D2').setNumberFormat('@').setValue(BT_.ALL).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInRange(data.getRange('J1:J'), true).setAllowInvalid(false).build());
  sh.getRange('E2:F2').setNumberFormat('dd-mmm-yy').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireDate().setAllowInvalid(false).setHelpText('Pick a date, or clear the cell for no limit.').build());
  sh.getRange('D1:F2').setHorizontalAlignment('center');
  sh.getRange('D2:F2').setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head)
    .setBorder(true, true, true, true, true, false, C.head, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(H, 4, 1, 4).setValues([T20_heads_()]);
  DPA_head_(sh.getRange(H, 1, 1, 7));
  sh.getRange(F, 4, n, 4).setFormulas(T20_formulas_(F, sh.getMaxRows()));
  sh.getRange(F, 4, n, 1).setNumberFormat('#,##0.00;-#,##0.00;"-"').setHorizontalAlignment('right');
  sh.getRange(F, 5, n, 1).setNumberFormat('0;-0;"-"').setHorizontalAlignment('center');
  sh.getRange(F, 6, n, 1).setNumberFormat('#,##0.00;-#,##0.00;"-"').setHorizontalAlignment('right');
  sh.getRange(F, 7, n, 1).setFontColor(C.sub).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  var names = sh.getRange(F, 7, n, 1), rule = function (start, color, back) {
    return SpreadsheetApp.newConditionalFormatRule().whenTextStartsWith(start).setFontColor(color).setBackground(back).setRanges([names]).build();
  };
  sh.setConditionalFormatRules(sh.getConditionalFormatRules().concat([rule('Not found', C.bad, C.badBg), rule('Please check', '#8A5A00', C.holiday)]));
  sh.setColumnWidth(4, 200); sh.setColumnWidth(5, 110); sh.setColumnWidth(6, 180); sh.setColumnWidth(7, 520);
  sh.setRowHeight(H, 40);
  sh.setFrozenRows(H);
  return '';
}

/** Hidden tab: A:C business per name and day, E:H average / active months / names, J:K months, M:N helpers of the formulas. */
function T20_writeData_(ss, m) {
  var sh = DPA_sheet_(ss, T20_.DATA), T = "'" + T20_.TAB + "'!";
  var rows = [['Zone | Name', 'Date', 'Total Freight (Rs)']].concat(m.data);
  var st = [['Zone | Name', 'Average / month (Rs)', 'Active months', 'Names in dashboard']].concat(m.status);
  var mo = [[BT_.ALL, '']].concat(m.months.map(function (i) { return [WT_mlab_(i), WT_mdate_(i, 1)]; }));
  var start = 'IFERROR(VLOOKUP(' + T + '$D$2,$J$2:$K,2,FALSE),0)';
  sh.clearContents();
  DPA_fit_(sh, Math.max(rows.length, st.length, mo.length) + 1, 14);
  ['A:A', 'E:E', 'H:H', 'J:J'].forEach(function (x) { sh.getRange(x).setNumberFormat('@'); });
  ['B:B', 'K:K'].forEach(function (x) { sh.getRange(x).setNumberFormat('dd-mm-yyyy'); });
  DPA_put_(sh, 1, 1, rows, [1]);
  DPA_put_(sh, 1, 5, st);
  DPA_put_(sh, 1, 10, mo, [1]);
  sh.getRange('M1:M5').setValues([['From'], ['To'], ['First day'], ['Last day'], ['Note']]);
  sh.getRange('N3:N4').setValues([[DPA_date_(m.first)], [DPA_date_(m.last)]]);
  sh.getRange('N1').setFormula('=MAX(N(' + T + '$E$2),' + start + ',$N$3)');
  sh.getRange('N2').setFormula('=MIN(IF(N(' + T + '$F$2)>0,' + T + '$F$2,$N$4),IF(' + start + '>0,EOMONTH(' + start + ',0),$N$4),$N$4)');
  sh.getRange('N1:N4').setNumberFormat('dd-mm-yyyy');
  sh.getRange('N5').setValue('Data up to ' + WT_dmy_(m.last));
  if (!sh.isSheetHidden()) sh.hideSheet();
}
