/**
 * Returns YYYY-MM-DD in the user's local timezone (safe for IST and positive/negative offsets,
 * avoiding the UTC off-by-one-day shift from `.toISOString().slice(0, 10)`).
 */
export function getLocalIsoDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addLocalDaysIso(date = new Date(), days = 0): string {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  return getLocalIsoDate(copy);
}
