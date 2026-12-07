import type { ItineraryDay, ItineraryItem, Trip } from '@/data/trip';

/**
 * Builds an iCalendar (RFC 5545) file from the confirmed stops of a trip.
 *
 * Pure: no React Native, Supabase, or DOM calls, so the output can be unit tested.
 *
 * Times are "floating" (no TZID or Z suffix). The app does not store the destination's time zone,
 * so each stop keeps its wall-clock time and the calendar app shows it in the viewer's zone.
 */

const CRLF = '\r\n';
const PRODID = '-//TravelWise//Itinerary export//EN';
const UID_DOMAIN = 'travelwise';
/** RFC 5545 section 3.1: lines longer than 75 octets must be folded. */
const MAX_LINE_OCTETS = 75;

const pad = (value: number) => String(value).padStart(2, '0');

/** Escapes a TEXT value (RFC 5545 section 3.3.11). The backslash must be escaped first. */
export function escapeIcsText(value: string) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function utf8Octets(char: string) {
  const code = char.codePointAt(0) ?? 0;
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code < 0x10000) return 3;
  return 4;
}

/**
 * Folds one content line to 75 octets per physical line. Continuation lines start with a space and
 * carry up to 74 more octets. Folding never splits a multi-byte character.
 */
export function foldIcsLine(line: string) {
  const parts: string[] = [];
  let current = '';
  let currentOctets = 0;
  let limit = MAX_LINE_OCTETS;
  for (const char of line) {
    const octets = utf8Octets(char);
    if (currentOctets + octets > limit) {
      parts.push(current);
      current = '';
      currentOctets = 0;
      limit = MAX_LINE_OCTETS - 1;
    }
    current += char;
    currentOctets += octets;
  }
  parts.push(current);
  return parts.map((part, index) => (index === 0 ? part : ` ${part}`)).join(CRLF);
}

/** "2027-05-14" plus `offset` days → "20270514". */
function basicDate(startIso: string, offset: number) {
  const [year, month, day] = startIso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + offset));
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
}

/** "09:00" or "09:00:00" → "090000". Returns undefined when the value is not a clock time. */
function basicTime(value: string) {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  if (!match) return undefined;
  return `${match[1]}${match[2]}00`;
}

/** UTC timestamp for DTSTAMP, e.g. "20261207T193353Z". */
function utcStamp(now: Date) {
  return (
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`
  );
}

/** Only confirmed stops go to a calendar. Pending votes and optional stops stay in the app. */
export function calendarStops(itinerary: ItineraryDay[]) {
  return itinerary.flatMap((entry) =>
    entry.items
      .filter((item) => item.status === 'confirmed')
      .map((item) => ({ day: entry.day, item }))
  );
}

function eventLines(trip: Trip, day: number, item: ItineraryItem, now: Date): string[] | undefined {
  const start = basicTime(item.startTime);
  const end = basicTime(item.endTime);
  if (!start || !end || item.endTime.slice(0, 5) <= item.startTime.slice(0, 5)) return undefined;
  const date = basicDate(trip.startDate, day - 1);

  const description = [
    `Trip: ${trip.name}`,
    item.category ? `Category: ${item.category}` : '',
    item.price ? `Price: ${item.price}` : '',
    item.note ? `Note: ${item.note.text}` : '',
  ].filter(Boolean).join('\n');

  const lines = [
    'BEGIN:VEVENT',
    // Stable across exports, so re-importing updates the same event instead of duplicating it.
    `UID:${item.id}@${UID_DOMAIN}`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${date}T${start}`,
    `DTEND:${date}T${end}`,
    `SUMMARY:${escapeIcsText(item.title)}`,
  ];
  if (item.address) lines.push(`LOCATION:${escapeIcsText(item.address)}`);
  lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
  lines.push('END:VEVENT');
  return lines;
}

/**
 * Returns the .ics text for the trip's confirmed stops, with CRLF line endings.
 * `now` sets DTSTAMP. Stops with a missing or reversed time are skipped.
 */
export function buildItineraryIcs(trip: Trip, itinerary: ItineraryDay[], now = new Date()): string {
  const events = calendarStops(itinerary).flatMap(({ day, item }) => eventLines(trip, day, item, now) ?? []);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(trip.name)}`,
    ...events,
    'END:VCALENDAR',
  ];
  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}

/** "Tokyo Spring Trip" → "tokyo-spring-trip.ics". */
export function icsFileName(trip: Trip) {
  const slug = trip.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'itinerary'}.ics`;
}
