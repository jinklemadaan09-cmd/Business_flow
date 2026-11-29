/**
 * SUGAM GROUP - Field team & SC FMS for cross sell (REBUILD)
 * --------------------------------------------------------------
 * 1) sendVisitMails()  : har nayi row ke liye field person ko "Visit N Aligned" mail bhejta hai
 * 2) checkReplies()    : jab field person Reply karta hai, reply usi row mein likh deta hai
 * 3) setupTriggers()   : ek baar Run karo, dono kaam har 10 minute apne aap chalenge
 *
 * Columns header ke NAAM se dhoondhe jaate hain (row HEADER_ROW mein).
 * Agar aapke header ka naam alag hai, neeche COLS mein woh naam add kar do.
 * Mail Status / Thread ID / Reply / Reply At columns na hon to script khud end mein bana deta hai.
 */

var TAB_NAME   = 'Field team & SC FMS for cross sell';
var HEADER_ROW = 1;
var FROM_NAME  = 'Sugam Group - SCOT Team';
var LOGO_URL   = '';   // optional: Sugam logo ka public image link (Drive/website). Khali = text logo

// Har field ke liye possible header names (case / space matter nahi karte)
var COLS = {
  customer:  ['Customer', 'Customer Name', 'Party', 'Party Name', 'Consignor', 'Client'],
  person:    ['Field Person', 'Field Team', 'Field Person Name', 'Sales Person', 'Name', 'Assigned To', 'ASM'],
  email:     ['Field Person Email', 'Email', 'Email ID', 'Mail ID', 'To', 'Field Email'],
  cc:        ['CC', 'CC Email', 'SC Email', 'SC Mail'],
  visit:     ['Visit', 'Visit No', 'Visit Number', 'Visit #'],
  visitDate: ['Visit Date', 'Date', 'Appointment Date', 'Planned Date'],
  remarks:   ['Remarks', 'Remark', 'Agenda', 'Purpose', 'Cross Sell', 'Product', 'Service'],
  status:    ['Mail Status'],
  thread:    ['Thread ID'],
  reply:     ['Reply'],
  replyAt:   ['Reply At']
};
var AUTO_ADD = ['status', 'thread', 'reply', 'replyAt'];   // ye columns na hon to ban jaayenge

function fmsMailMenu_() {
  SpreadsheetApp.getUi().createMenu('FMS Mail')
    .addItem('Send pending visit mails', 'sendVisitMails')
    .addItem('Check replies now', 'checkReplies')
    .addItem('Setup auto (every 10 min)', 'setupTriggers')
    .addToUi();
}

function setupTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var f = t.getHandlerFunction();
    if (f === 'sendVisitMails' || f === 'checkReplies') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendVisitMails').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('checkReplies').timeBased().everyMinutes(10).create();
}

/* ---------- helpers ---------- */
function key_(s) { return String(s == null ? '' : s).replace(/[\s _]+/g, ' ').trim().toUpperCase(); }
function fmsEsc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function sheet_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(TAB_NAME);
  if (!sh) throw new Error('Tab nahi mila: ' + TAB_NAME);
  return sh;
}

/** returns {field: columnNumber(1-based)}; missing AUTO_ADD columns are created */
function cols_(sh) {
  var lastCol = sh.getLastColumn();
  var head = sh.getRange(HEADER_ROW, 1, 1, lastCol).getValues()[0].map(key_);
  var map = {};
  Object.keys(COLS).forEach(function (f) {
    for (var i = 0; i < COLS[f].length; i++) {
      var idx = head.indexOf(key_(COLS[f][i]));
      if (idx > -1) { map[f] = idx + 1; break; }
    }
  });
  AUTO_ADD.forEach(function (f) {
    if (!map[f]) {
      lastCol++;
      sh.getRange(HEADER_ROW, lastCol).setValue(COLS[f][0]).setFontWeight('bold');
      map[f] = lastCol;
    }
  });
  return map;
}

function val_(row, map, f) { return map[f] ? row[map[f] - 1] : ''; }

function fmtDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'dd-MMM-yyyy');
  return String(v || '');
}

/* ---------- 1) send mails ---------- */
function sendVisitMails() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    var sh = sheet_(), map = cols_(sh);
    if (!map.email || !map.customer) throw new Error('Customer ya Email column nahi mila. COLS mein header naam add karo.');
    var last = sh.getLastRow();
    if (last <= HEADER_ROW) return;
    var data = sh.getRange(HEADER_ROW + 1, 1, last - HEADER_ROW, sh.getLastColumn()).getValues();

    data.forEach(function (row, i) {
      var r = HEADER_ROW + 1 + i;
      var to = String(val_(row, map, 'email')).trim();
      var customer = String(val_(row, map, 'customer')).trim();
      if (!to || !customer || String(val_(row, map, 'status')).trim()) return;   // already sent / empty

      var visit = String(val_(row, map, 'visit') || '1').replace(/[^0-9]/g, '') || '1';
      var person = String(val_(row, map, 'person') || '').trim() || 'Team';
      var subject = 'Visit ' + visit + ' Aligned: ' + customer + ' | Sugam Group';
      var html = mailHtml_({
        visit: visit, person: person, customer: customer,
        date: fmtDate_(val_(row, map, 'visitDate')),
        remarks: String(val_(row, map, 'remarks') || ''),
        rowNo: r
      });
      try {
        var opts = { htmlBody: html, name: FROM_NAME };
        var cc = String(val_(row, map, 'cc') || '').trim();
        if (cc) opts.cc = cc;
        var msg = GmailApp.createDraft(to, subject, 'Please open this mail in HTML view.', opts).send();
        sh.getRange(r, map.thread).setValue(msg.getThread().getId());
        sh.getRange(r, map.status).setValue('Sent ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd-MMM-yyyy HH:mm'));
      } catch (e) {
        sh.getRange(r, map.status).setValue('ERROR: ' + e.message);
      }
    });
  } finally { lock.releaseLock(); }
}

function mailHtml_(d) {
  var logo = LOGO_URL
    ? '<img src="' + LOGO_URL + '" alt="Sugam" style="height:90px;background:#fff;padding:6px">'
    : '<div style="background:#fff;color:#1f2f7a;font:bold 26px Arial;padding:18px 20px">Sugam<div style="font-size:9px;text-align:right">GROUP</div></div>';
  var line = function (k, v) {
    return v ? '<tr><td style="padding:6px 0;color:#667;width:140px">' + k + '</td><td style="padding:6px 0;color:#223;font-weight:bold">' + fmsEsc_(v) + '</td></tr>' : '';
  };
  return '' +
  '<div style="background:#e8eef8;padding:30px 0;font-family:Arial,sans-serif">' +
  '<table align="center" width="620" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #d5dcea">' +
  '<tr><td style="background:#10336f;padding:30px 36px;border-bottom:6px solid #1f5fc8">' +
    '<table width="100%"><tr><td>' +
    '<div style="color:#a9c1ef;font-size:13px;letter-spacing:3px;font-weight:bold">FIELD TEAM APPOINTMENT</div>' +
    '<div style="color:#fff;font-size:28px;font-weight:bold;margin-top:10px">Customer Visit Aligned</div>' +
    '</td><td align="right">' + logo + '</td></tr></table>' +
  '</td></tr>' +
  '<tr><td style="padding:30px 36px;color:#334;font-size:15px;line-height:1.6">' +
    '<span style="display:inline-block;background:#1f5fc8;color:#fff;font-weight:bold;letter-spacing:2px;padding:8px 20px">VISIT ' + fmsEsc_(d.visit) + '</span>' +
    '<p style="margin-top:22px">Dear ' + fmsEsc_(d.person) + ',</p>' +
    '<p>A customer visit has been aligned for you. Details are below.</p>' +
    '<table style="font-size:14px;margin:10px 0 18px">' +
      line('Customer', d.customer) + line('Visit Date', d.date) + line('Remarks', d.remarks) +
    '</table>' +
    '<p style="background:#f3f6fc;border-left:4px solid #1f5fc8;padding:12px 14px">After the visit, please just <b>Reply</b> to this mail with the outcome. ' +
    'Your reply is recorded automatically against this visit.</p>' +
    '<p>Regards,<br><b>SCOT Team</b><br>Sugam Group</p>' +
    '<p style="color:#99a;font-size:11px">Ref: Row ' + d.rowNo + '</p>' +
  '</td></tr></table></div>';
}

/* ---------- 2) record replies ---------- */
function checkReplies() {
  var sh = sheet_(), map = cols_(sh);
  var last = sh.getLastRow();
  if (last <= HEADER_ROW) return;
  var me = Session.getEffectiveUser().getEmail().toLowerCase();
  var data = sh.getRange(HEADER_ROW + 1, 1, last - HEADER_ROW, sh.getLastColumn()).getValues();

  data.forEach(function (row, i) {
    var id = String(val_(row, map, 'thread')).trim();
    if (!id) return;
    var thread;
    try { thread = GmailApp.getThreadById(id); } catch (e) { return; }
    if (!thread) return;
    var msgs = thread.getMessages(), latest = null;
    for (var j = msgs.length - 1; j >= 1; j--) {            // message 0 = our own mail
      if (msgs[j].getFrom().toLowerCase().indexOf(me) === -1) { latest = msgs[j]; break; }
    }
    if (!latest) return;
    var when = latest.getDate();
    var prev = val_(row, map, 'replyAt');
    if (prev instanceof Date && prev.getTime() >= when.getTime()) return;   // already recorded
    var r = HEADER_ROW + 1 + i;
    sh.getRange(r, map.reply).setValue(cleanReply_(latest.getPlainBody()));
    sh.getRange(r, map.replyAt).setValue(when);
  });
}

/** keeps only the new text, drops the quoted old mail */
function cleanReply_(body) {
  var lines = String(body || '').split(/\r?\n/), out = [];
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i];
    if (/^On .+wrote:\s*$/.test(l) || /^-{2,}\s*Original Message/i.test(l) || /^From:\s/.test(l) || /^>/.test(l)) break;
    out.push(l);
  }
  return out.join('\n').trim().slice(0, 4000);
}
