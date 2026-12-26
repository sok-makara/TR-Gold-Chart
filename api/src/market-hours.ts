const newYork = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23',
});

/** Spot gold and silver: closed on weekends and for one hour each day at 17:00 New York time. */
export function isMarketOpen(time: number): boolean {
  const parts = Object.fromEntries(newYork.formatToParts(time * 1000).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour);
  if (parts.weekday === 'Sat') return false;
  if (parts.weekday === 'Sun') return hour >= 18;
  if (parts.weekday === 'Fri') return hour < 17;
  return hour !== 17;
}
