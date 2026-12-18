/** A publish time as it reads around YuhShi's world (YuhBlog scheduling, owner 2026-12-17). */
const ZONES: [string, string][] = [
  ['Africa/Douala', 'Douala'],
  ['Europe/London', 'London'],
  ['America/New_York', 'New York'],
  ['Asia/Tokyo', 'Tokyo'],
];

export function timesAround(at: Date): string[] {
  return ZONES.map(([zone, name]) => `${name} ${new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(at)}`);
}
