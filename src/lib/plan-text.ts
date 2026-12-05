import { formatDay, tripLength, type ItineraryDay, type Trip } from '@/data/trip';

/** "09:00:00" → "09:00". */
export function shortTime(value: string) {
  return value.slice(0, 5);
}

/** Plain-text itinerary suitable for pasting into a chat. */
export function buildPlanText(trip: Trip, itinerary: ItineraryDay[]): string {
  const { days } = tripLength(trip);
  const startLabel = formatDay(trip.startDate);
  const endLabel = formatDay(trip.startDate, days - 1);
  const endShort = endLabel.split(' ')[0] === startLabel.split(' ')[0] ? endLabel.split(' ')[1] : endLabel;
  const lines = [`${trip.name} (${startLabel} to ${endShort})`];
  for (const day of itinerary) {
    lines.push(`Day ${day.day} · ${formatDay(trip.startDate, day.day - 1)}`);
    if (day.items.length === 0) {
      lines.push('Nothing planned yet');
      continue;
    }
    for (const item of day.items) {
      const address = item.address ? `, ${item.address}` : '';
      lines.push(`${shortTime(item.startTime)}-${shortTime(item.endTime)} ${item.title}${address}`);
    }
  }
  return lines.join('\n');
}
