import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ItineraryDay, Trip } from '@/data/trip';

import { buildItineraryIcs, escapeIcsText, foldIcsLine, icsFileName } from './calendar-export.ts';

const trip: Trip = {
  id: 'trip-1',
  name: 'Tokyo, Spring',
  destination: 'Tokyo',
  startDate: '2027-05-14',
  endDate: '2027-05-15',
  inviteCode: 'ABC123',
};

const item = (overrides: Record<string, unknown>) => ({
  id: 'item-1',
  start: '09:00 AM',
  end: '10:30 AM',
  startTime: '09:00:00',
  endTime: '10:30:00',
  status: 'confirmed',
  title: 'Tsukiji Food Tour',
  stopLabel: 'Tsukiji',
  category: 'Food & Drink',
  meta: '',
  address: '4-16-2 Tsukiji, Chuo City, Tokyo',
  price: '¥1,500',
  ...overrides,
});

const itinerary = [
  {
    day: 1,
    date: 'May 14',
    items: [
      item({}),
      item({ id: 'pending-1', status: 'pending', title: 'Vote stop', startTime: '12:00:00', endTime: '13:00:00' }),
    ],
  },
  {
    day: 2,
    date: 'May 15',
    items: [item({ id: 'item-2', title: 'Sunset, walk; deck', startTime: '18:00:00', endTime: '20:00:00', address: '' })],
  },
] as unknown as ItineraryDay[];

const now = new Date('2026-12-07T19:33:53Z');

test('escapes TEXT values per RFC 5545', () => {
  assert.equal(escapeIcsText('a,b;c\\d\nlast'), 'a\\,b\\;c\\\\d\\nlast');
});

test('folds long lines at 75 octets without splitting characters', () => {
  const folded = foldIcsLine(`SUMMARY:${'é'.repeat(60)}`);
  for (const physical of folded.split('\r\n')) {
    assert.ok(new TextEncoder().encode(physical).length <= 75);
  }
  assert.equal(folded.split('\r\n').map((line, i) => (i ? line.slice(1) : line)).join(''), `SUMMARY:${'é'.repeat(60)}`);
});

test('emits only confirmed stops, with stable UIDs and floating local times', () => {
  const ics = buildItineraryIcs(trip, itinerary, now);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal(ics.split('BEGIN:VEVENT').length - 1, 2);
  assert.ok(!ics.includes('Vote stop'));
  assert.ok(ics.includes('UID:item-1@travelwise\r\n'));
  assert.ok(ics.includes('DTSTART:20270514T090000\r\n'));
  assert.ok(ics.includes('DTEND:20270514T103000\r\n'));
  assert.ok(ics.includes('DTSTART:20270515T180000\r\n'));
  assert.ok(ics.includes('DTSTAMP:20261207T193353Z\r\n'));
  assert.ok(ics.includes('SUMMARY:Sunset\\, walk\\; deck\r\n'));
  assert.ok(ics.includes('LOCATION:4-16-2 Tsukiji\\, Chuo City\\, Tokyo\r\n'));
  assert.ok(!ics.includes('LOCATION:\r\n'));
  assert.ok(ics.includes('X-WR-CALNAME:Tokyo\\, Spring\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), 'every line ends with CRLF');
});

test('same input gives identical output, so re-exports do not change UIDs', () => {
  assert.equal(buildItineraryIcs(trip, itinerary, now), buildItineraryIcs(trip, itinerary, now));
});

test('skips stops with reversed or malformed times', () => {
  const broken = [{ day: 1, date: 'May 14', items: [item({ endTime: '08:00:00' }), item({ id: 'x', startTime: 'soon' })] }] as unknown as ItineraryDay[];
  const ics = buildItineraryIcs(trip, broken, now);
  assert.equal(ics.split('BEGIN:VEVENT').length - 1, 0);
});

test('builds a safe file name', () => {
  assert.equal(icsFileName(trip), 'tokyo-spring.ics');
  assert.equal(icsFileName({ ...trip, name: '!!!' }), 'itinerary.ics');
});
