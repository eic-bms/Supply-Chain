export function dateOnly(value: unknown): string | null;
export function localDateKey(date?: Date): string;
export function calendarDaysBetween(from: unknown, to: unknown): number | null;
export function addCalendarDays(from: unknown, days: number): string;
export function remainingLabel(eta: unknown, status: string, lang: 'en' | 'ar', today?: string): string;
