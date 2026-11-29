// public/add-to-calendar.js: the .ics file for an event, run in a small fake page: no network, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../public/add-to-calendar.js', import.meta.url), 'utf8');
const win = {}; vm.runInNewContext(code, { window: win, Date, Math, String, Number, RegExp });
const cal = win.nrnCal;
const NOW = new Date('2026-11-29T12:00:00Z');
const field = (text, name) => (text.split('\r\n').find((l) => l.startsWith(name)) || '');

test('"7–11 PM" is 7 to 11 in the evening; "8 PM" is 8 for three hours; no time means all day', () => {
  assert.deepEqual({ ...cal.times('7–11 PM') }, { sh: 19, sm: 0, eh: 23, em: 0 });
  assert.deepEqual({ ...cal.times('7:30 - 10 PM') }, { sh: 19, sm: 30, eh: 22, em: 0 });
  assert.deepEqual({ ...cal.times('8 PM') }, { sh: 20, sm: 0, eh: 23, em: 0 });
  assert.deepEqual({ ...cal.times('11–1 PM') }, { sh: 11, sm: 0, eh: 13, em: 0 });
  assert.deepEqual({ ...cal.times('10 PM – 2 AM') }, { sh: 22, sm: 0, eh: 2, em: 0 });
  for (const none of ['', 'Doors at the door', 'TBA', '25 PM', '9:75 PM']) assert.equal(cal.times(none), null, none);
});
test('a timed event has a start and an end on the right day, a reminder a day before, and CRLF line ends', () => {
  const t = cal.build({ title: 'Certified Lounge', day: '2026-12-06', time: '7–11 PM', where: 'The Venue, Nashville', url: 'https://www.nrnszn.com/events/x/' }, NOW);
  assert.match(t, /^BEGIN:VCALENDAR\r\n/); assert.match(t, /END:VCALENDAR\r\n$/); assert.ok(!/[^\r]\n/.test(t), 'every line ends with CRLF');
  assert.equal(field(t, 'DTSTART'), 'DTSTART:20261206T190000'); assert.equal(field(t, 'DTEND'), 'DTEND:20261206T230000');
  assert.equal(field(t, 'LOCATION'), 'LOCATION:The Venue\\, Nashville'); assert.match(t, /TRIGGER:-P1D/); assert.equal(field(t, 'DTSTAMP'), 'DTSTAMP:20261129T120000Z');
  assert.match(t, /URL:https:\/\/www\.nrnszn\.com\/events\/x\//);
});
test('an event past midnight ends the next day; one without a time is all day', () => {
  const late = cal.build({ title: 'Late show', day: '2026-12-31', time: '10 PM – 2 AM' }, NOW);
  assert.equal(field(late, 'DTEND'), 'DTEND:20270101T020000');
  const all = cal.build({ title: 'Festival', day: '2026-12-31' }, NOW);
  assert.equal(field(all, 'DTSTART'), 'DTSTART;VALUE=DATE:20261231'); assert.equal(field(all, 'DTEND'), 'DTEND;VALUE=DATE:20270101');
});
test('text is escaped and cleaned, long lines are folded, only https links go in', () => {
  const t = cal.build({ title: 'A, B; C\nD', day: '2026-12-06', details: 'x'.repeat(300), tickets: 'javascript:alert(1)', url: 'http://insecure.example/' }, NOW);
  assert.equal(field(t, 'SUMMARY'), 'SUMMARY:A\\, B\; C\\nD');
  assert.ok(t.split('\r\n').every((l) => l.length <= 75), 'no line longer than 75 characters');
  assert.ok(!/javascript:/.test(t) && !/insecure/.test(t) && !/^URL:/m.test(t));
});
test('a bad date gives no file, and the file name is safe', () => {
  assert.equal(cal.build({ title: 'x', day: '12/06/2026' }, NOW), ''); assert.equal(cal.build({}, NOW), '');
  assert.equal(cal.fileName({ title: 'Cert/ified: Lounge?' }), 'Certified-Lounge.ics'); assert.equal(cal.fileName({ title: '' }), 'event.ics');
});
