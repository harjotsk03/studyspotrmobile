export function isSpotAlwaysOpen(spot: { is_24_hours?: unknown } | null | undefined) {
  if (!spot) return false;
  const value = spot.is_24_hours;
  return value === true || value === 1 || value === "1" || value === "true";
}

/** Minutes after midnight for "08:00", "8:30 PM", "21:00:00"-style strings. */
export function parseClockMinutes(raw: unknown): number | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*(AM|PM))?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();
  if (Number.isNaN(hours) || Number.isNaN(minutes) || minutes > 59) return null;
  if (meridiem === "AM" && hours === 12) hours = 0;
  if (meridiem === "PM" && hours < 12) hours += 12;
  if (hours > 23) return null;
  return hours * 60 + minutes;
}

/** true / false when we know the hours, null when we don't. */
export function isSpotOpenNow(spot: {
  is_24_hours?: unknown;
  open_time?: unknown;
  close_time?: unknown;
}): boolean | null {
  if (isSpotAlwaysOpen(spot)) return true;
  const open = parseClockMinutes(spot.open_time);
  const close = parseClockMinutes(spot.close_time);
  if (open === null || close === null) return null;
  const now = new Date();
  const current = now.getHours() * 60 + now.getMinutes();
  if (close === open) return true;
  if (close > open) return current >= open && current < close;
  return current >= open || current < close;
}
