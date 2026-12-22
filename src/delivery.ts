/** "18:00-02:00" wraps past midnight. Times are IST. Malformed input counts as closed. */
export function isOpenAt(hours: string, now: number): boolean {
  const m = /^(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(hours);
  if (!m) return false;
  const start = +m[1]! * 60 + +m[2]!, end = +m[3]! * 60 + +m[4]!;
  const t = Math.floor(now / 60_000 + 330) % 1440;
  return start < end ? t >= start && t < end : t >= start || t < end;
}

export interface Point { lat: number; lng: number }
/** Straight-line travel simulation; speed and pickup buffer are configurable. */
export function etaMinutes(prep: number[], from: Point, to: Point, kmph = 20, bufferMin = 5): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(to.lat - from.lat) / 2) ** 2 +
    Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(rad(to.lng - from.lng) / 2) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(h));
  return Math.ceil(Math.max(0, ...prep) + bufferMin + (km / kmph) * 60);
}
