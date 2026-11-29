// "Add to calendar" for event pages and cards (Nov 29, 2026). Builds a small .ics file in the browser; nothing is sent anywhere.
// A time like "7–11 PM" or "8 PM" becomes that clock time (floating, so it lands at that time wherever the calendar is);
// an event with no time becomes an all-day entry. window.nrnCal.build(event) returns the file's text; window.nrnCal.button(event, className)
// returns a link that downloads it. Events look like { title, day: 'YYYY-MM-DD', time, where, details, url, tickets }.
(function () {
  'use strict';
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var clean = function (v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, n); };
  var esc = function (v) { return String(v).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\;').replace(/,/g, '\\,'); };
  var DAY = /^\d{4}-\d{2}-\d{2}$/;

  // "7–11 PM" -> 19:00 to 23:00; "8 PM" -> 20:00 for 3 hours; anything else -> null (all day)
  function times(text) {
    var t = String(text || '').toLowerCase();
    var to = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|\u2013|\u2014|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/.exec(t);
    var h24 = function (h, mer) { return (Number(h) % 12) + (mer === 'pm' ? 12 : 0); };
    if (to) {
      var endMer = to[6], startMer = to[3] || endMer;
      var sh = h24(to[1], startMer), sm = to[2] ? Number(to[2]) : 0, eh = h24(to[4], endMer), em = to[5] ? Number(to[5]) : 0;
      if (!to[3] && sh * 60 + sm > eh * 60 + em && endMer === 'pm') sh = h24(to[1], 'am'); // "11-1 PM" starts at 11 in the morning
      if (Number(to[1]) > 12 || Number(to[4]) > 12 || sm > 59 || em > 59) return null;
      return { sh: sh, sm: sm, eh: eh, em: em };
    }
    var one = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)/.exec(t);
    if (one && Number(one[1]) <= 12 && (!one[2] || Number(one[2]) < 60)) {
      var h = h24(one[1], one[3]), m = one[2] ? Number(one[2]) : 0;
      return { sh: h, sm: m, eh: (h + 3) % 24, em: m };
    }
    return null;
  }

  // Add days to a YYYY-MM-DD date without time zones getting in the way
  function addDays(day, n) {
    var d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + n));
    return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate());
  }
  function fold(line) {
    // lines are cut at 75 characters; the rest continues on the next line after a space
    var out = [], s = line;
    while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); }
    out.push(s);
    return out;
  }
  function hash(s) { var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }

  function build(ev, now) {
    var day = String((ev && ev.day) || '');
    if (!DAY.test(day)) return '';
    var title = clean(ev.title, 120) || 'Event';
    var t = times(ev.time);
    var stamp = (now || new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    var ymd = day.replace(/-/g, '');
    var start, end;
    if (t) {
      var endDay = t.eh * 60 + t.em <= t.sh * 60 + t.sm ? addDays(day, 1) : ymd;
      start = 'DTSTART:' + ymd + 'T' + pad(t.sh) + pad(t.sm) + '00';
      end = 'DTEND:' + endDay + 'T' + pad(t.eh) + pad(t.em) + '00';
    } else {
      start = 'DTSTART;VALUE=DATE:' + ymd;
      end = 'DTEND;VALUE=DATE:' + addDays(day, 1);
    }
    var url = /^https:\/\/[^\s<>"']+$/i.test(String(ev.url || '')) ? String(ev.url) : '';
    var tickets = /^https:\/\/[^\s<>"']+$/i.test(String(ev.tickets || '')) ? String(ev.tickets) : '';
    var desc = [clean(ev.details, 600), ev.time ? 'Time: ' + clean(ev.time, 60) : '', tickets ? 'Tickets: ' + tickets : '', url ? 'Details: ' + url : ''].filter(Boolean).join('\n');
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NuRenaissance//Events//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
      'UID:' + hash(title + day) + '-' + ymd + '@nrnszn.com', 'DTSTAMP:' + stamp, start, end, 'SUMMARY:' + esc(title)];
    if (ev.where) lines.push('LOCATION:' + esc(clean(ev.where, 200)));
    if (desc) lines.push('DESCRIPTION:' + esc(desc));
    if (url) lines.push('URL:' + url);
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(title), 'TRIGGER:-P1D', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR');
    return lines.reduce(function (acc, l) { return acc.concat(fold(l)); }, []).join('\r\n') + '\r\n';
  }

  function fileName(ev) { return (clean(ev.title, 60).replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || 'event') + '.ics'; }

  function button(ev, cls, label) {
    var a = document.createElement('a');
    a.className = cls || 'ev-btn ev-btn-alt';
    a.textContent = label || 'Add to calendar';
    a.href = '#';
    a.setAttribute('role', 'button');
    a.addEventListener('click', function (e) {
      e.preventDefault();
      var text = build(ev);
      if (!text) return;
      var url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
      var tmp = document.createElement('a');
      tmp.href = url; tmp.download = fileName(ev);
      document.body.appendChild(tmp); tmp.click(); tmp.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    });
    return a;
  }

  window.nrnCal = { build: build, times: times, button: button, fileName: fileName };
})();
