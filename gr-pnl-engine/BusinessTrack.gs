/**
 * BUSINESSTRACK.GS
 * ----------------
 * Tab "Business Track" of the Sales Tracker sheet: the reader types consignor names in column A (row 4 on) and
 * their total revenue, GP and GP % show next to them, for a Month and / or a From - To date picked at the top.
 *
 *   Row 1-2   filters: B2 Month (All = every month), C2 From date, D2 To date. Blank date = no limit.
 *             Month and dates work together (both must fit).
 *   Column B  Total Revenue of the picked period
 *   Column C  GP of the same picked period = TOTAL FREIGHT - NET COSTING (TOTAL EXPENSE when there is no NET COSTING), as the dashboard
 *   Column D  GP % = GP / Total Revenue of the same period
 *   Column E  Complete Total Revenue: every month there is, half-years moved to the archive included
 *   Column F  the dashboard names that were added up, or a hint when the name is not found
 *
 * Names follow the dashboard's merged names (Name Groups + same PAN), see XS_canon_ in CrossSellSummary.gs.
 * Nothing is merged here. Revenue = TOTAL FREIGHT, Rs Lacs. Head Office GRs are left out, as in the other tabs.
 *
 * Columns B:F are formulas over the hidden tab "Business Track data" (revenue and GP per listed name and day), so a
 * filter change shows at once. The tab is laid out once; after that only the hidden tab is written.
 *
 * Refresh: about a minute after a name is typed, and with the hourly Concised Analysis run when the dashboard
 * data, Name Groups or the names changed. Menu: Concised Analysis > Refresh Business Track + Top 20.
 * The same run fills the tab "Top 20 track" (Top20Track.gs). When months moved to the archive cannot be read, nothing
 * is written: both tabs keep their last numbers, say so in row 2, and the next hourly run tries again.
 */

var BT_ = { TAB: 'Business Track', DATA: 'Business Track data', FIRST: 4, ALL: 'All', PROP: 'BT_KEY', BUSY: 'BT_RUNNING', LAYOUT: 2 };


/* ================================ run ================================ */

/** Menu: refresh now. */
function businessTrackUpdate() {
  var msg = BT_run_(true);
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, BT_.TAB, 8); } catch (e) { /* no UI */ }
  return msg;
}

/** One-off, queued by BT_check_ or after a name was typed. */
function businessTrackRefresh() {
  removeTriggers_('businessTrackRefresh');
  return BT_run_(false);
}

/** Edit trigger on the Sales Tracker: a name changed (Business Track column A, Top 20 track columns B:C). */
function businessTrackEdit(e) {
  var rg = e && e.range;
  if (!rg || rg.getColumn() > 3) return;
  var tab = rg.getSheet().getName();
  if ((tab === BT_.TAB && rg.getColumn() === 1 && rg.getLastRow() >= BT_.FIRST) ||
      (tab === T20_.TAB && rg.getLastColumn() > 1 && rg.getLastRow() >= T20_.FIRST)) BT_queue_(20);
}

/** Hourly (concisedAnalysisScheduled): installs the edit trigger once and queues a refresh when something changed. */
function BT_check_() {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'businessTrackEdit'; });
  if (!has) ScriptApp.newTrigger('businessTrackEdit').forSpreadsheet(CA_.SPREADSHEET_ID).onEdit().create();
  var state = loadState_();
  if (!hasMaster_(state)) return;
  var typed = BT_typed_(SpreadsheetApp.openById(CA_.SPREADSHEET_ID));
  if (PropertiesService.getScriptProperties().getProperty(BT_.PROP) !== BT_key_(state, typed, XS_decisions_())) BT_queue_(20);
}

/** What is typed in both tabs: { bt: [name], top: [[zone, name]] }, null for a tab that is not there. */
function BT_typed_(ss) {
  var sh = ss.getSheetByName(BT_.TAB), top = ss.getSheetByName(T20_.TAB);
  return { bt: sh ? BT_names_(sh) : null, top: top ? T20_rows_(top) : null };
}

function BT_queue_(seconds) {
  removeTriggers_('businessTrackRefresh');
  ScriptApp.newTrigger('businessTrackRefresh').timeBased().after(seconds * 1000).create();
}

function BT_key_(state, typed, dec) {
  return XS_hash_(JSON.stringify([state.buildId, state.version, Object.keys(state.frozenHalves || {}), dec, typed, BT_.LAYOUT, T20_.LAYOUT, T20_.RULES]));
}

function BT_run_(force) {
  var props = PropertiesService.getScriptProperties(), busy = Number(props.getProperty(BT_.BUSY) || 0);
  if (busy && Date.now() - busy < 6 * 60 * 1000) {
    if (!force) BT_queue_(60);
    return 'A refresh is already running.';
  }
  props.setProperty(BT_.BUSY, String(Date.now()));
  try {
    var state = loadState_();
    if (!hasMaster_(state)) return 'No master data yet.';
    var ss = SpreadsheetApp.openById(CA_.SPREADSHEET_ID), sh = ss.getSheetByName(BT_.TAB), top = ss.getSheetByName(T20_.TAB), why = '';
    if (!sh && !top) return 'Tabs "' + BT_.TAB + '" and "' + T20_.TAB + '" not found.';
    if (sh) BT_layout_(ss, sh);
    var typed = BT_typed_(ss), dec = XS_decisions_(), key = BT_key_(state, typed, dec);
    if (!force && props.getProperty(BT_.PROP) === key) return 'Nothing changed.';

    var problems = [], extra = WT_extraHistory_(state, problems);
    var idx = BT_read_(function (each) {
      (state.masterParts || []).forEach(function (id) { each(state.headers, readJsonFile_(id).rows); });
      if (extra) extra(each);
    });
    if (!idx.last) return 'No dated rows in the master data.';
    var gone = BT_unread_(state.frozenHalves, idx);
    if (gone.length) {
      var note = 'Last good numbers kept: older months (' + gone.join(', ') + ') could not be read. Tried again every hour' +
        (problems.length ? '. Reason: ' + problems[0].slice(0, 200) : '');
      if (sh) DPA_sheet_(ss, BT_.DATA).getRange('L5').setValue(note);
      if (top && T20_painted_(top) === T20_.LAYOUT) DPA_sheet_(ss, T20_.DATA).getRange('U5').setValue(note);
      props.deleteProperty(BT_.PROP);   // or the hourly check says "Nothing changed" and the note stays
      console.warn('Business Track: ' + note);
      return note + '.';
    }
    if (sh) {
      BT_writeData_(ss, BT_match_(idx, typed.bt, dec));
      BT_upgrade_(sh);   // only now: the GP columns need the GP in the data tab
    }
    if (top) why = T20_layout_(ss, top, WT_mi_(idx.last));   // only now: a new layout needs the data tab written right after it
    if (why) console.warn(T20_.TAB + ' not filled: ' + why);
    if (top && !why) T20_writeData_(ss, T20_build_(idx, typed.top, dec));
    props.setProperty(BT_.PROP, key);
    if (JSON.stringify(BT_typed_(ss)) !== JSON.stringify(typed)) BT_queue_(60);   // names typed meanwhile
    return 'Updated: ' + (typed.bt || []).length + ' consignors, Top 20 ' + (why ? 'not filled (' + why + ')' : (typed.top || []).length + ' names') +
      ', data up to ' + WT_dmy_(idx.last) + '.';
  } finally {
    props.deleteProperty(BT_.BUSY);
  }
}


/* ================================ numbers (pure, testable in Node) ================================ */

/** Archived half-years (state.frozenHalves) with no row in the data that was read. */
function BT_unread_(frozen, idx) {
  return Object.keys(frozen || {}).sort().filter(function (k) {
    for (var i = WT_mi_(frozen[k].start); i <= WT_mi_(frozen[k].end); i++) if (idx.have[i]) return false;
    return true;
  });
}

/**
 * eachFile(fn) calls fn(headers, rows) for the master parts first, then for the archived half-years.
 * Returns { first, last, have: { month index: 1 }, by: { consignor: { date: Rs } }, gp: the same for GP, fr: { consignor: Rs },
 * pan: { consignor: { PAN: GR count } }, from / to: { zone: { by, fr } } } (from = consignors per booking zone,
 * to = consignees per destination zone, for Top20Track.gs).
 */
function BT_read_(eachFile) {
  var by = {}, gp = {}, pan = {}, fr = {}, from = {}, to = {}, have = {}, seen = {}, first = '', last = '';
  var zone = function (o, r, i) { var z = WT_zone_(i >= 0 ? r[i] : '').toUpperCase(); return o[z] || (o[z] = { by: {}, fr: {} }); };
  var add = function (days, sum, n, d, v) {
    var o = days[n] || (days[n] = {});
    o[d] = (o[d] || 0) + v;
    sum[n] = (sum[n] || 0) + v;
  };
  eachFile(function (h, rows) {
    var ix = {
      gr: WT_colIn_(h, ['GR NO', 'GRNO']), d: WT_colIn_(h, ['GR DT', 'GR DATE']), p: WT_colIn_(h, ['CONSIGNOR', 'CNGR']), c: WT_colIn_(h, ['CONSIGNEE', 'CNGE']),
      bz: WT_colIn_(h, ['BOOKING ZONE', 'ORIGIN ZONE']), dz: WT_colIn_(h, ['DESTINATION ZONE', 'DEST ZONE']),
      pan: WT_colIn_(h, ['CONSIGNOR UNIQUE ID', 'CONSIGNOR PAN', 'PAN']), tf: WT_colIn_(h, ['TOTAL FREIGHT'])
    };
    var cost = WT_colIn_(h, ['NET COSTING', 'TOTAL EXPENSE', 'TOTAL EXPENSES']);   // the first one there is, as the dashboard
    if (ix.d < 0 || ix.p < 0 || ix.tf < 0) return;
    var ho = WT_hoCols_(h);
    rows.forEach(function (r) {
      var d = r[ix.d];
      if (typeof d !== 'string' || d.length < 10 || WT_hoRow_(r, ho)) return;
      var gr = ix.gr >= 0 ? WT_txt_(r[ix.gr]).replace(/\.0$/, '') : '';
      if (gr) { if (seen[gr]) return; seen[gr] = 1; }   // a half-year both in the master and in the archive
      d = d.slice(0, 10);
      if (d > last) last = d;
      if (!first || d < first) first = d;
      have[WT_mi_(d)] = 1;
      var p = WT_up_(r, ix.p), v = WT_n_(r[ix.tf]), id = WT_up_(r, ix.pan);
      var c = WT_up_(r, ix.c), z;
      if (c) { z = zone(to, r, ix.dz); add(z.by, z.fr, c, d, v); }
      if (!p) return;
      add(by, fr, p, d, v);
      var g = gp[p] || (gp[p] = {});
      g[d] = (g[d] || 0) + v - (cost >= 0 ? WT_n_(r[cost]) : 0);
      z = zone(from, r, ix.bz); add(z.by, z.fr, p, d, v);
      if (id) { var q = pan[p] || (pan[p] = {}); q[id] = (q[id] || 0) + 1; }
    });
  });
  return { first: first, last: last, have: have, by: by, gp: gp, fr: fr, pan: pan, from: from, to: to };
}

/**
 * idx: BT_read_(). names: as typed. dec: XS_decisions_().
 * Returns { first, last, months: [month index], missing: [month index], data: [[typed name, date, Rs, GP Rs]], status: [[typed name, text]] }.
 */
function BT_match_(idx, names, dec) {
  var by = idx.by, pan = idx.pan, fr = idx.fr, have = idx.have, first = idx.first, last = idx.last;
  var out = { first: first, last: last, months: [], missing: [], data: [], status: [] };
  if (!last) return out;
  for (var m = WT_mi_(last); m >= WT_mi_(first); m--) (have[m] ? out.months : out.missing).push(m);

  var canon = XS_canon_(dec, pan, fr), spell = {}, byCore = {};
  Object.keys(by).forEach(function (n) { var g = canon('Consignor', n); (spell[g] || (spell[g] = [])).push(n); });
  Object.keys(spell).forEach(function (g) { var k = XS_core_(g); if (k) (byCore[k] || (byCore[k] = [])).push(g); });
  var rev = function (g) { return spell[g].reduce(function (s, n) { return s + fr[n]; }, 0); };

  // words of every spelling, to find a short or slightly different name ("Lotte India", "Richa Cables")
  var words = [];
  Object.keys(spell).forEach(function (g) { spell[g].concat(g).forEach(function (n) { words.push([g, BT_words_(n)]); }); });
  var starting = function (w) {   // groups with a spelling that starts with these words
    var hit = {};
    if (w.length) words.forEach(function (x) { if (w.every(function (y, i) { return x[1][i] === y; })) hit[x[0]] = 1; });
    return Object.keys(hit).sort(function (a, b) { return rev(b) - rev(a); });
  };

  var usedBy = {};
  names.forEach(function (typed) {
    var up = typed.toUpperCase(), g = canon('Consignor', up), like = byCore[XS_core_(up)] || [], text = '';
    if (!spell[g] && like.length === 1) g = like[0];   // typed without PVT. LTD. and only one such consignor
    if (!spell[g] && !like.length) {
      var w = BT_words_(up);
      like = starting(w);
      if (like.length === 1) { g = like[0]; text = 'Closest name used. '; }
      else if (!like.length) like = starting(w.slice(0, 1));
    }
    if (spell[g]) {
      var list = spell[g].slice().sort(function (a, b) { return fr[b] - fr[a]; }), sum = {}, r2 = function (x) { return Math.round(x * 100) / 100; };
      list.forEach(function (n) {
        Object.keys(by[n]).forEach(function (d) {
          var o = sum[d] || (sum[d] = [0, 0]);
          o[0] += by[n][d];
          o[1] += idx.gp[n][d];
        });
      });
      Object.keys(sum).sort().forEach(function (d) { out.data.push([typed, d, r2(sum[d][0]), r2(sum[d][1])]); });
      if (usedBy[g]) text += 'Same consignor as "' + usedBy[g] + '" above. ';
      else usedBy[g] = typed;
      text += list.length > 1 ? list.length + ' names merged: ' + list.join(' | ') : '1 name: ' + list[0];
      like = like.filter(function (x) { return x !== g; });
      if (like.length) text += '. Same-looking, not merged: ' + like.slice(0, 5).join(' | ');
    } else {
      text = 'Not found as a consignor in the dashboard' + (like.length ? '. Did you mean: ' + like.slice(0, 5).join(' | ') : ', check the spelling');
    }
    out.status.push([typed, text]);
  });
  return out;
}

/** Words of a name without PVT / LTD, COMPANY = CO, no plural S: "RICHA CABLES P LTD" = [RICHA, CABLE]. */
function BT_words_(n) {
  return n.toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\b(P|PVT|PRIVATE|LTD|LIMITED|LLP)\b/g, ' ').replace(/\bCOMPANY\b/g, 'CO')
    .trim().split(/\s+/).filter(Boolean).map(function (w) { return w.length > 3 ? w.replace(/S$/, '') : w; });
}


/* ================================ sheet ================================ */

/** Typed names, single spaces, each once (any case). */
function BT_names_(sh) {
  if (sh.getLastRow() < 1) return [];
  var seen = {}, v = sh.getRange(1, 1, sh.getLastRow(), 1).getDisplayValues();
  return v.slice(BT_painted_(sh) ? BT_.FIRST - 1 : 0).map(function (r) { return WT_txt_(r[0]); }).filter(function (n) {
    var k = n.toUpperCase();
    if (!n || seen[k]) return false;
    return (seen[k] = true);
  });
}

function BT_painted_(sh) { return sh.getRange('B3').getFormula().indexOf(BT_.DATA) >= 0; }

/** Formulas of the tab for the names in rows a..b, columns B:F. */
function BT_formulas_(a, b) {
  var D = "'" + BT_.DATA + "'!", out = [];
  for (var r = a; r <= b; r++) {
    var n = 'TRIM($A' + r + ')';
    var sum = function (c) { return 'SUMIFS(' + D + '$' + c + ':$' + c + ',' + D + '$A:$A,' + n; };
    var period = ',' + D + '$B:$B,">="&' + D + '$L$1,' + D + '$B:$B,"<="&' + D + '$L$2';
    var cell = function (x) {
      return '=IF($A' + r + '="","",IF(ISNA(MATCH(' + n + ',' + D + '$E:$E,0)),"Updating",' + x + ')/100000))';
    };
    out.push([
      cell(sum('C') + period),
      cell(sum('D') + period),
      '=IF($A' + r + '="","",IF(ISNUMBER($B' + r + '),IF($B' + r + '=0,0,$C' + r + '/$B' + r + '),"Updating"))',
      cell(sum('C')),
      '=IF($A' + r + '="","",IFERROR(VLOOKUP(' + n + ',' + D + '$E:$F,2,FALSE),"Updating, about 2 minutes"))'
    ]);
  }
  return out;
}

function BT_heads_() {
  var D = "'" + BT_.DATA + "'!", F = '"dd-mmm-yy"';
  var span = function (a, b) { return 'TEXT(' + D + a + ',' + F + ')&" to "&TEXT(' + D + b + ',' + F + ')'; };
  var period = '&CHAR(10)&IF(' + D + '$L$1>' + D + '$L$2,"no days in this period",' + span('$L$1', '$L$2') + ')';
  return ['="Total Revenue (Rs Lacs)"' + period, '="GP (Rs Lacs)"' + period, '="GP %"' + period,
    '="Complete Total Revenue (Rs Lacs)"&CHAR(10)&' + span('$L$3', '$L$4')];
}

/** Lays the tab out once. The names stay as typed; anything already next to them moves to the right. */
function BT_layout_(ss, sh) {
  if (BT_painted_(sh)) return;
  var C = DPA_.COLORS, top = 1, last = sh.getLastRow();
  if (last && sh.getLastColumn() > 1 && sh.getRange(1, 2, last, 5).getDisplayValues().join('').replace(/,/g, '')) sh.insertColumnsAfter(1, 5);
  if (last) {
    var v = sh.getRange(1, 1, last, 1).getDisplayValues();
    while (top <= last && !WT_txt_(v[top - 1][0])) top++;
  }
  if (last && top < BT_.FIRST) sh.insertRowsBefore(1, BT_.FIRST - top);
  DPA_fit_(sh, BT_.FIRST + 1, 6);

  var data = DPA_sheet_(ss, BT_.DATA);
  if (!data.isSheetHidden()) data.hideSheet();
  DPA_fit_(data, 2, 12);
  sh.getRange('A1:D1').setValues([['Filters (blank date = no limit)', 'Month', 'From date', 'To date']])
    .setFontColor(C.sub).setFontWeight('bold');
  sh.getRange('A2').setFormula("='" + BT_.DATA + "'!$L$5").setFontColor(C.sub);
  sh.getRange('B2').setNumberFormat('@').setValue(BT_.ALL).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInRange(data.getRange('H1:H'), true).setAllowInvalid(false).build());
  sh.getRange('C2:D2').setNumberFormat('dd-mmm-yy').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireDate().setAllowInvalid(false).setHelpText('Pick a date, or clear the cell for no limit.').build());
  sh.getRange('B1:D2').setHorizontalAlignment('center');
  sh.getRange('B2:D2').setBackground(C.ctl).setFontWeight('bold').setFontColor(C.head)
    .setBorder(true, true, true, true, true, false, C.head, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange('A3').setValue('Consignor');
  sh.setColumnWidth(1, 320);
  BT_table_(sh);
  sh.setRowHeight(3, 40);
  sh.setFrozenRows(3);
}

/** Headings, formulas and formats of columns B:F, row 3 on. */
function BT_table_(sh) {
  var C = DPA_.COLORS, F = BT_.FIRST, n = sh.getMaxRows() - F + 1;
  sh.getRange('B3:F3').setValues([BT_heads_().concat('Names in dashboard (auto)')]);
  DPA_head_(sh.getRange('A3:F3'));
  sh.getRange(F, 2, n, 5).setFormulas(BT_formulas_(F, sh.getMaxRows()));
  sh.getRange(F, 2, n, 4).setNumberFormat('#,##0.00;-#,##0.00;"-"').setHorizontalAlignment('right');
  sh.getRange(F, 4, n, 1).setNumberFormat('0.0%;-0.0%;"-"');
  sh.getRange(F, 6, n, 1).setFontColor(C.sub).setHorizontalAlignment('left').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  [190, 190, 190, 230, 460].forEach(function (w, i) { sh.setColumnWidth(i + 2, w); });
}

/** A tab laid out before the GP columns gets them after Total Revenue. The filters in rows 1-2 and the names stay. */
function BT_upgrade_(sh) {
  if (sh.getRange('C3').getFormula().indexOf('"GP (Rs Lacs)"') >= 0) return;
  sh.getRange(3, 3, sh.getMaxRows() - 2, 2).insertCells(SpreadsheetApp.Dimension.COLUMNS);   // anything on the right moves along
  BT_table_(sh);
}

/** Hidden tab: A:D revenue and GP, E:F names, H:I months, K:L helpers used by the formulas. */
function BT_writeData_(ss, m) {
  var sh = DPA_sheet_(ss, BT_.DATA), T = "'" + BT_.TAB + "'!";
  var rows = [['Consignor', 'Date', 'Total Freight (Rs)', 'GP (Rs)']].concat(m.data);
  var st = [['Consignor', 'Names in dashboard']].concat(m.status);
  var mo = [[BT_.ALL, '']].concat(m.months.map(function (i) { return [WT_mlab_(i), WT_mdate_(i, 1)]; }));
  var miss = m.missing.length ? '. Not loaded: ' + m.missing.map(WT_mlab_).join(', ') : '';
  var start = 'IFERROR(VLOOKUP(' + T + '$B$2,$H$2:$I,2,FALSE),0)';
  sh.clearContents();
  DPA_fit_(sh, Math.max(rows.length, st.length, mo.length) + 1, 12);
  sh.getRange('A:A').setNumberFormat('@'); sh.getRange('E:F').setNumberFormat('@'); sh.getRange('H:H').setNumberFormat('@');
  sh.getRange('B:B').setNumberFormat('dd-mm-yyyy'); sh.getRange('I:I').setNumberFormat('dd-mm-yyyy');
  DPA_put_(sh, 1, 1, rows, [1]);
  DPA_put_(sh, 1, 5, st);
  DPA_put_(sh, 1, 8, mo, [1]);
  sh.getRange('K1:K5').setValues([['From'], ['To'], ['First day'], ['Last day'], ['Note']]);
  sh.getRange('L3:L4').setValues([[DPA_date_(m.first)], [DPA_date_(m.last)]]);
  sh.getRange('L1').setFormula('=MAX(N(' + T + '$C$2),' + start + ',$L$3)');
  sh.getRange('L2').setFormula('=MIN(IF(N(' + T + '$D$2)>0,' + T + '$D$2,$L$4),IF(' + start + '>0,EOMONTH(' + start + ',0),$L$4),$L$4)');
  sh.getRange('L1:L4').setNumberFormat('dd-mm-yyyy');
  sh.getRange('L5').setValue('Data up to ' + WT_dmy_(m.last) + miss);
  if (!sh.isSheetHidden()) sh.hideSheet();
}
