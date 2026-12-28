/**
 * TOP20TRACK.GS
 * -------------
 * Tab "Top 20 track" of the Sales Tracker sheet: Sr, Zone and Customer Name are typed (columns A:C, row 4 on),
 * the numbers next to them come from the dashboard data.
 *
 *   Row 1-2    filters: D2 Month (All = every month from April 2026), E2 From date, F2 To date. Blank date = no limit.
 *              They work on all numbers but the single month. The tab starts with T20_.FROM to T20_.TO.
 *              I2 Single month, J2 From date, K2 To date do the same for the single month columns G and K only.
 *   Columns D:G  business booked in the zone of column B only: average per month, active months, total, single month
 *   Columns H:K  the same for all zones together
 *   Column L     the dashboard names that were added up, or a hint when the name is not found
 *
 * Active months = months of the picked period with business; average = their total / active months, so a month without
 * business is not counted. Business = TOTAL FREIGHT, Rs Lacs, Head Office left out; zone = booking zone. Names follow the
 * dashboard's merged names (XS_canon_). Nothing is merged here. In the zones of T20_.RECEIVER_ZONES the list holds
 * receivers: a name that is no consignor there is looked up as consignee (destination zone), and column L says so.
 *
 * It is refreshed together with Business Track (BT_run_ in BusinessTrack.gs), so the master is read once.
 */

var T20_ = {
  TAB: 'Top 20 track', DATA: 'Top 20 data', HEAD: 3, FIRST: 4, LAYOUT: 3,
  RULES: 2,   // raise it when the name matching changes: the next hourly run then fills the tab again
  FROM: '2026-04', TO: '2026-11',
  RECEIVER_ZONES: ['NORTH EAST']
};


/* ================================ numbers (pure, testable in Node) ================================ */

/**
 * idx: BT_read_(). rows: [[zone, name]] as typed. dec: XS_decisions_().
 * Returns { first, last, months: [month index, newest first], data: [[key, date, Rs in the zone, Rs in all zones]] (rows of one
 * key together), status: [[key, text]] }.
 */
function T20_build_(idx, rows, dec) {
  var start = T20_.FROM + '-01', out = { first: start, last: idx.last, months: [], data: [], status: [] };
  for (var m = WT_mi_(idx.last); m >= WT_mi_(start); m--) if (idx.have[m]) out.months.push(m);
  var canon = { from: XS_canon_(dec, idx.pan, idx.fr), to: XS_canon_(dec, {}, {}) }, type = { from: 'Consignor', to: 'Consignee' };
  var made = {}, spell = {}, usedBy = {};
  // names are looked up among those with business since T20_.FROM: an old spelling must not hide the one used now
  var recent = function (o) {
    var by = {}, fr = {};
    Object.keys(o.by).forEach(function (n) {
      var v = 0, any = false;
      Object.keys(o.by[n]).forEach(function (d) { if (d >= start) { any = true; v += o.by[n][d]; } });
      if (any) { by[n] = o.by[n]; fr[n] = v; }
    });
    return { by: by, fr: fr };
  };
  var now = recent(idx), all = T20_finder_(now.by, now.fr, canon.from, type.from), ever = null;
  var inZone = function (side, z) {
    var k = side + '|' + z, o = made[k] ? null : recent(idx[side][z]);
    return made[k] || (made[k] = T20_finder_(o.by, o.fr, canon[side], type[side]));
  };
  var everywhere = function (side, names) {   // every spelling of these merged names, whatever the zone
    if (!spell[side]) {
      var seen = {}, o = spell[side] = {};
      Object.keys(idx[side]).forEach(function (z) {
        Object.keys(idx[side][z].by).forEach(function (n) {
          if (seen[n]) return;
          seen[n] = 1;
          var g = canon[side](type[side], n);
          (o[g] || (o[g] = [])).push(n);
        });
      });
    }
    var done = {}, list = [];
    names.forEach(function (n) {
      var g = canon[side](type[side], n);
      if (!done[g]) { done[g] = 1; list = list.concat(spell[side][g]); }
    });
    return list;
  };
  rows.forEach(function (r) {
    var key = r[0] + '|' + r[1], z = T20_zone_(r[0], idx.from), side = 'from', text = '';
    if (!z) { out.status.push([key, 'Not found: the dashboard has no zone "' + r[0] + '"']); return; }
    var hit = inZone('from', z)(r[1]), other = all(r[1]), receivers = T20_.RECEIVER_ZONES.indexOf(z) >= 0 && idx.to[z];
    if (!hit.exact && receivers) {
      var c = inZone('to', z)(r[1]);
      if (c.names.length) { hit = c; side = 'to'; }
      else hit = { names: [], hints: c.hints.map(function (x) { return x + ' (consignee)'; }).concat(hit.names.slice(0, 1), hit.hints).slice(0, 3) };
    }
    if (side === 'from' && !hit.exact && other.names.length && (other.exact || (!hit.names.length && !receivers))) {   // books in other zones only
      hit = other;
      text = 'No business in this zone, only in other zones. ';
    }
    if (!hit.names.length) {
      if (!ever) ever = T20_finder_(idx.by, idx.fr, canon.from, type.from);
      var old = ever(r[1]);
      if (old.exact) { out.status.push([key, 'Not found since ' + WT_mlab_(WT_mi_(start)) + ', only older business: ' + old.names.join(' | ')]); return; }
      out.status.push([key, 'Not found' + (hit.hints.length ? '. Did you mean: ' + hit.hints.join(' | ') : ', check the spelling')]);
      return;
    }
    var names = everywhere(side, hit.names), sum = {}, total = {};
    Object.keys(idx[side]).forEach(function (x) {
      names.forEach(function (n) {
        var days = idx[side][x].by[n];
        if (days) Object.keys(days).forEach(function (d) {
          if (d < start) return;
          var o = sum[d] || (sum[d] = [0, 0]);
          if (x === z) o[0] += days[d];
          o[1] += days[d];
          total[n] = (total[n] || 0) + days[d];
        });
      });
    });
    Object.keys(sum).sort().forEach(function (d) {
      out.data.push([key, d, Math.round(sum[d][0] * 100) / 100, Math.round(sum[d][1] * 100) / 100]);
    });
    names = names.filter(function (n) { return total[n] !== undefined; });
    names.sort(function (x, y) { return (total[y] || 0) - (total[x] || 0); });
    var id = z + '|' + side + '|' + names.join('|');
    text = (hit.exact ? '' : 'Please check, closest name used. ') + text + (side === 'to' ? 'As consignee (receiver). ' : '') + (hit.unit ? 'All units. ' : '');
    if (usedBy[id]) text += 'Same business as "' + usedBy[id] + '" above. '; else usedBy[id] = r[1];
    text += names.length > 1 ? names.length + ' names merged: ' + names.join(' | ') : '1 name: ' + names[0];
    var same = hit.same.concat(side === 'from' ? other.same : []).filter(function (n, i, l) { return l.indexOf(n) === i && names.indexOf(n) < 0; });
    if (same.length) text += '. Same-looking, not merged in the dashboard: ' + same.join(' | ');
    out.status.push([key, text]);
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

/** Row of the "Customer Name" heading (column C, first rows), 0 when there is none. */
function T20_headRow_(sh) {
  var n = Math.min(sh.getLastRow(), T20_.HEAD), at = 0;
  if (n) sh.getRange(1, 3, n, 1).getDisplayValues().forEach(function (r, i) { if (!at && /^customer name$/i.test(WT_txt_(r[0]))) at = i + 1; });
  return at;
}

/** Typed [zone, name] pairs, single spaces, each once. */
function T20_rows_(sh) {
  var at = T20_headRow_(sh), seen = {};
  if (!at || sh.getLastRow() <= at) return [];
  return sh.getRange(at + 1, 2, sh.getLastRow() - at, 2).getDisplayValues().map(function (r) {
    return [WT_txt_(r[0]), WT_txt_(r[1])];
  }).filter(function (r) {
    var k = r.join('|').toUpperCase();
    if (!r[1] || seen[k]) return false;
    return (seen[k] = true);
  });
}

/** 0 = not laid out, 1 = zone columns only (names in G), 2 = with all zones (names in J), 3 = this layout. */
function T20_painted_(sh) {
  var on = function (c) { return sh.getMaxColumns() >= c && sh.getRange(T20_.HEAD, c).getFormula().indexOf(T20_.DATA) >= 0; };
  return on(11) ? 3 : on(9) ? 2 : on(6) ? 1 : 0;
}

/** Formulas for the rows a..b, columns D:L. */
function T20_formulas_(a, b) {
  var D = "'" + T20_.DATA + "'!", out = [];
  for (var r = a; r <= b; r++) {
    out.push([2, 3, 4, 8, 5, 6, 7, 9, 10].map(function (col) {
      return '=IF(TRIM($C' + r + ')="","",IFERROR(VLOOKUP(TRIM($B' + r + ')&"|"&TRIM($C' + r + '),' + D + '$F:$O,' + col + ',FALSE)' +
        (col === 3 || col === 6 || col === 10 ? '' : '/100000') + ',"Updating"))';
    }));
  }
  return out;
}

function T20_heads_() {
  var D = "'" + T20_.DATA + "'!", F = '"dd-mmm-yy"';
  var span = function (x, y) {
    return 'IF(' + D + x + '>' + D + y + ',"no days in this period",TEXT(' + D + x + ',' + F + ')&" to "&TEXT(' + D + y + ',' + F + '))';
  };
  var total = function (who, what, x, y) { return '="' + who + '"&CHAR(10)&"' + what + ' (Rs Lacs)"&CHAR(10)&' + span(x, y); };
  var four = function (who) {
    return [who + '\nAvg Business / month (Rs Lacs)', who + '\nActive Months', total(who, 'Business', '$U$1', '$U$2'),
      total(who, 'Month Business', '$U$6', '$U$7')];
  };
  return four('Own zone').concat(four('All zones'), ['Names in dashboard (auto)']);
}

/**
 * Lays the tab out once. Sr, Zone and Customer Name stay as typed. newest: month index the
 * single month starts with. Returns '' or why it was left alone.
 */
function T20_layout_(ss, sh, newest) {
  var was = T20_painted_(sh);
  if (was === T20_.LAYOUT) return '';
  var C = DPA_.COLORS, last = sh.getLastRow(), H = T20_.HEAD, F = T20_.FIRST, at = T20_headRow_(sh);
  if (!at) return '"Customer Name" heading not found in column C';
  if (was === 2) { sh.insertColumnsAfter(9, 1); sh.insertColumnsAfter(6, 1); }
  else if (was === 1) sh.insertColumnsAfter(6, 5);
  else {
    if (last > at && sh.getRange(at + 1, 4, last - at, 3).getDisplayValues().some(function (r) { return r.join('').trim(); })) {
      return 'columns D:F already have values';
    }
    if (sh.getLastColumn() > 6) sh.insertColumnsAfter(6, 6);
    if (at < H) sh.insertRowsBefore(1, H - at);
  }
  DPA_fit_(sh, F + 1, 12);

  var data = DPA_sheet_(ss, T20_.DATA), n = sh.getMaxRows() - F + 1;
  if (!data.isSheetHidden()) data.hideSheet();
  DPA_fit_(data, 7, 22);
  sh.getRange('C1:F1').setValues([['Filters (blank date = no limit)', 'Month', 'From date', 'To date']]).setFontColor(C.sub).setFontWeight('bold');
  sh.getRange('C2').setFormula("='" + T20_.DATA + "'!$U$5").setFontColor(C.sub);
  sh.getRange('I1:K1').setValues([['Single month', 'From date', 'To date']]).setFontColor(C.good).setFontWeight('bold');
  if (was !== 2) {   // a tab that is in use keeps its picked filters
    sh.getRange('D2').setNumberFormat('@').setValue(BT_.ALL);
    sh.getRange('E2:F2').setValues([[DPA_date_(T20_.FROM + '-01'), DPA_date_(WT_mdate_(WT_mi_(T20_.TO + '-01'), 31))]]);
  }
  sh.getRange('I2').setNumberFormat('@').setValue(WT_mlab_(newest));
  ['D2', 'I2'].forEach(function (x) {
    sh.getRange(x).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(data.getRange('Q1:Q'), true).setAllowInvalid(false).build());
  });
  ['E2:F2', 'J2:K2'].forEach(function (x) {
    sh.getRange(x).setNumberFormat('dd-mmm-yy').setDataValidation(SpreadsheetApp.newDataValidation()
      .requireDate().setAllowInvalid(false).setHelpText('Pick a date, or clear the cell for no limit.').build());
  });
  sh.getRange('D1:K2').setHorizontalAlignment('center');
  [['D2:F2', C.ctl, C.head], ['I2:K2', C.goodBg, C.good]].forEach(function (x) {
    sh.getRange(x[0]).setBackground(x[1]).setFontWeight('bold').setFontColor(x[2])
      .setBorder(true, true, true, true, true, false, x[2], SpreadsheetApp.BorderStyle.SOLID);
  });
  sh.getRange(H, 4, 1, 9).setValues([T20_heads_()]);
  DPA_head_(sh.getRange(H, 1, 1, 12));
  sh.getRange(H, 8, 1, 3).setBackground('#2E5597');
  sh.getRange(F, 4, n, 9).setFormulas(T20_formulas_(F, sh.getMaxRows()));
  [4, 8].forEach(function (c) {
    sh.getRange(F, c, n, 4).setNumberFormat('#,##0.00;-#,##0.00;"-"').setHorizontalAlignment('right');
    sh.getRange(F, c + 1, n, 1).setNumberFormat('0;-0;"-"').setHorizontalAlignment('center');
    [170, 100, 180, 180].forEach(function (w, i) { sh.setColumnWidth(c + i, w); });
    sh.getRange(H, c + 3).setBackground(C.good);
    sh.getRange(F, c + 3, n, 1).setBackground(C.goodBg);
  });
  sh.getRange(F, 8, n, 3).setBackground(C.zoneRow);
  sh.getRange(F, 12, n, 1).setFontColor(C.sub).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  sh.setColumnWidth(12, 520);
  if (!was) {
    var names = sh.getRange(F, 12, n, 1), rule = function (start, color, back) {
      return SpreadsheetApp.newConditionalFormatRule().whenTextStartsWith(start).setFontColor(color).setBackground(back).setRanges([names]).build();
    };
    sh.setConditionalFormatRules(sh.getConditionalFormatRules().concat([rule('Not found', C.bad, C.badBg), rule('Please check', '#8A5A00', C.holiday)]));
  }
  sh.setRowHeight(H, 56);
  sh.setFrozenRows(H);
  return '';
}

/**
 * Hidden tab: A:D business per name and day (own zone, all zones), F:O the numbers the tab shows (Rs) and the names,
 * Q:R months, T:U helpers of the formulas, from W on business per month inside the picked period (own zone, then all zones).
 */
function T20_writeData_(ss, m) {
  var sh = DPA_sheet_(ss, T20_.DATA), T = "'" + T20_.TAB + "'!", M = m.months.slice().reverse(), k = M.length, U = 23;
  var rows = [['Zone | Name', 'Date', 'Own zone (Rs)', 'All zones (Rs)']].concat(m.data);
  var mo = [[BT_.ALL, '']].concat(m.months.map(function (i) { return [WT_mlab_(i), WT_mdate_(i, 1)]; }));
  var start = function (cell) { return 'IFERROR(VLOOKUP(' + T + cell + ',$Q$2:$R,2,FALSE),0)'; };
  var L = function (c) { var s = ''; for (; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; };
  var from = {}, to = {};
  m.data.forEach(function (r, i) { if (!from[r[0]]) from[r[0]] = i + 2; to[r[0]] = i + 2; });

  var nums = [['Own zone: average', 'Own zone: active months', 'Own zone: business', 'All zones: average', 'All zones: active months', 'All zones: business', 'Own zone: month', 'All zones: month']];
  var grid = [M.concat(M).map(function (i) { return WT_mdate_(i, 1); })];
  m.status.forEach(function (s, i) {
    var r = i + 2, a = from[s[0]], b = to[s[0]], line = [], cells = [];
    [0, 1].forEach(function (side) {
      var x = L(U + side * k) + r + ':' + L(U + side * k + k - 1) + r, v = side ? 'D' : 'C';
      line.push('=IFERROR(SUMIF(' + x + ',">0")/COUNTIF(' + x + ',">0"),0)', '=COUNTIF(' + x + ',">0")', '=SUM(' + x + ')');
      for (var j = 0; j < k; j++) {
        var h = L(U + side * k + j) + '$1', D = '$B$' + a + ':$B$' + b;
        cells.push(!a ? 0 : '=ROUND(SUMIFS($' + v + '$' + a + ':$' + v + '$' + b + ',' + D + ',">="&MAX($U$1,' + h + '),' + D + ',"<="&MIN($U$2,EOMONTH(' + h + ',0))),2)');
      }
    });
    ['C', 'D'].forEach(function (v) {
      var D = '$B$' + a + ':$B$' + b;
      line.push(!a ? 0 : '=ROUND(SUMIFS($' + v + '$' + a + ':$' + v + '$' + b + ',' + D + ',">="&$U$6,' + D + ',"<="&$U$7),2)');
    });
    nums.push(line);
    grid.push(cells);
  });

  sh.clear();
  DPA_fit_(sh, Math.max(rows.length, nums.length, mo.length, 7) + 1, U + 2 * k);
  ['A:A', 'F:F', 'O:O', 'Q:Q'].forEach(function (x) { sh.getRange(x).setNumberFormat('@'); });
  ['B:B', 'R:R'].forEach(function (x) { sh.getRange(x).setNumberFormat('dd-mm-yyyy'); });
  DPA_put_(sh, 1, 1, rows, [1]);
  DPA_put_(sh, 1, 6, [['Zone | Name']].concat(m.status.map(function (s) { return [s[0]]; })));
  DPA_put_(sh, 1, 15, [['Names in dashboard']].concat(m.status.map(function (s) { return [s[1]]; })));
  DPA_put_(sh, 1, 17, mo, [1]);
  sh.getRange('T1:T7').setValues([['From'], ['To'], ['First day'], ['Last day'], ['Note'], ['Single month: from'], ['Single month: to']]);
  sh.getRange('U3:U4').setValues([[DPA_date_(m.first)], [DPA_date_(m.last)]]);
  [[1, '$D$2', '$E$2', '$F$2'], [6, '$I$2', '$J$2', '$K$2']].forEach(function (x) {
    var mon = start(x[1]), till = T + x[3];
    sh.getRange('U' + x[0]).setFormula('=MAX(N(' + T + x[2] + '),' + mon + ',$U$3)');
    sh.getRange('U' + (x[0] + 1)).setFormula('=MIN(IF(N(' + till + ')>0,' + till + ',$U$4),IF(' + mon + '>0,EOMONTH(' + mon + ',0),$U$4),$U$4)');
  });
  ['U1:U4', 'U6:U7'].forEach(function (x) { sh.getRange(x).setNumberFormat('dd-mm-yyyy'); });
  sh.getRange('U5').setValue('Data up to ' + WT_dmy_(m.last));
  sh.getRange(1, U, 1, 2 * k).setNumberFormat('dd-mm-yyyy');
  DPA_put_(sh, 1, U, [grid[0]], grid[0].map(function (x, i) { return i; }));
  if (grid.length > 1) sh.getRange(2, U, grid.length - 1, 2 * k).setValues(grid.slice(1));
  sh.getRange(1, 7, nums.length, 8).setValues(nums);
  if (!sh.isSheetHidden()) sh.hideSheet();
}
