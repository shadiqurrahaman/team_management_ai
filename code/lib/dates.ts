import { OUTDATED_AFTER_MONTHS } from "./config";

/** Formats a date as YYYY-MM-DD (UTC). */
export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** True when an ISO date (YYYY-MM-DD) is more than `months` months before `today`. */
export function isOutdated(isoDate: string, today: Date, months = OUTDATED_AFTER_MONTHS): boolean {
  const cutoff = new Date(today);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  return new Date(`${isoDate}T00:00:00Z`) < cutoff;
}
