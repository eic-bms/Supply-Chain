const DAY_MS = 86400000;

export function dateOnly(value) {
  if (typeof value !== 'string') return null;
  const key = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const time = Date.parse(key + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === key ? key : null;
}

export function localDateKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function calendarDaysBetween(from, to) {
  const start = dateOnly(from), end = dateOnly(to);
  return start && end ? Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / DAY_MS) : null;
}

export function addCalendarDays(from, days) {
  const start = dateOnly(from);
  if (!start || !Number.isInteger(days) || days < 0 || days > 3650) return '';
  return new Date(Date.parse(start + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10);
}

export function remainingLabel(eta, status, lang, today = localDateKey()) {
  if (status === 'delivered') return lang === 'ar' ? 'تم التسليم' : 'Delivered';
  const days = calendarDaysBetween(today, eta);
  if (days === null) return lang === 'ar' ? 'لم يُحدد الموعد' : 'Not scheduled';
  if (days === 0) return lang === 'ar' ? 'موعد الوصول اليوم' : 'Due today';
  const count = Math.abs(days);
  if (lang !== 'ar') return count + (count === 1 ? ' day' : ' days') + (days > 0 ? ' left' : ' overdue');
  const number = new Intl.NumberFormat('ar-EG').format(count);
  const unit = count === 1 ? 'يوم واحد' : count === 2 ? 'يومان' : number + (new Intl.PluralRules('ar-EG').select(count) === 'few' ? ' أيام' : ' يومًا');
  return (days > 0 ? 'متبقي ' : 'تأخير ') + unit;
}
