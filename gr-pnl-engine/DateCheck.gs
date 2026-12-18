/**
 * GR DT check: written to the GR_DT_CHECK tab of the mirror file every time the DASHBOARD_MASTER mirror is written
 * (and from the menu: GR PNL Engine > Check date column (diagnostic) still works as before).
 *
 * For every loaded file of every source: rows, rows with a blank GR DT, first / last GR DT.
 * Then the master: rows with a blank GR DT and which source files hold those GRs with a date.
 * Read only: it changes no data.
 */
function GRD_dateCheck_(state) {
  var ss = SpreadsheetApp.openById(MIRROR_FILE_ID);
  var sh = ss.getSheetByName('GR_DT_CHECK') || ss.insertSheet('GR_DT_CHECK');
  var out = [['Checked at', Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd-MM-yyyy HH:mm'), '', '', '', '', '']];
  out.push(['Source', 'File', 'Rows', 'Blank GR DT', 'First GR DT', 'Last GR DT', 'Date column in cache']);
  var sources = getActiveSources_(), cfg = {};
  sources.forEach(function (s) { cfg[s.Source_Code] = getColumnConfigForSource_(s.Source_Code); });
  var dated = {};   // GR -> 'file|date' from the base source
  sources.forEach(function (src, si) {
    var code = src.Source_Code;
    var keyCol = resolveOutputColumnName_(code, src.Unique_Key, cfg);
    var man = (state.sources[code] || { files: {} }).files;
    Object.keys(man).forEach(function (fid) {
      var m = man[fid], rows = 0, blank = 0, lo = '', hi = '', dcol = '';
      try {
        var data = readJsonFile_(m.cacheId);
        var d = -1;
        for (var i = 0; i < data.cols.length; i++) if (/^GR\s*(DT|DATE)$/i.test(String(data.cols[i]).trim())) { d = i; break; }
        var k = data.cols.indexOf(keyCol);
        dcol = d >= 0 ? data.cols[d] : '(none)';
        data.rows.forEach(function (r) {
          rows++;
          var v = d >= 0 ? String(r[d] == null ? '' : r[d]) : '';
          if (!v) { blank++; return; }
          if (!lo || v < lo) lo = v; if (!hi || v > hi) hi = v;
          if (si === 0 && k >= 0) dated[normKey_(r[k])] = m.fileName + ' | ' + v;
        });
      } catch (e) { dcol = 'cache unreadable: ' + e; }
      out.push([code, m.fileName, rows, blank, lo, hi, dcol]);
    });
  });
  out.push(['', '', '', '', '', '', '']);
  var h = state.headers || [], di = h.indexOf('GR DT'), ki = h.indexOf(state.keyColumn);
  var total = 0, blankM = 0, samples = [];
  readMasterRows_(state).forEach(function (r) {
    total++;
    var v = di >= 0 ? r[di] : '';
    if (v === '' || v == null) {
      blankM++;
      if (samples.length < 25) { var g = normKey_(r[ki]); samples.push([g, dated[g] || 'no dated row in base source']); }
    }
  });
  out.push(['Master', 'rows ' + total, 'blank GR DT ' + blankM, 'GR DT column index ' + di, 'key ' + state.keyColumn, '', '']);
  samples.forEach(function (s) { out.push(['Blank in master', s[0], s[1], '', '', '', '']); });
  sh.clearContents();
  sh.getRange(1, 1, out.length, 7).setNumberFormat('@').setValues(out);
  SpreadsheetApp.flush();
}

/** Menu: same check now. */
function GRD_dateCheckMenu() { GRD_dateCheck_(loadState_()); show_('GR_DT_CHECK tab written in the mirror file.'); }
