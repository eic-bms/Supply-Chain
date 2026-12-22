export const financeKinds = ['supplier', 'shipping', 'customs'];
export const currencies = ['USD', 'EUR', 'EGP'];
const paymentStatuses = ['unpaid', 'paid'];

export function canViewFinance(user) {
  return Boolean(user && (user.role === 'admin' || user.can_view_finance === 1 || user.canViewFinance === true));
}

export function amountToMinor(value) {
  if (value === '' || value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(text)) throw new Error('Amount must be non-negative with at most two decimal places');
  const [whole, fraction = ''] = text.split('.');
  return Number(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0')));
}

export function amountFromMinor(value) {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid stored amount');
  return Math.floor(value / 100) + '.' + String(value % 100).padStart(2, '0');
}

export function normalizeFinance(input, previous = {}) {
  if (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input))) throw new Error('Financial details must be an object');
  if (input && Object.keys(input).some(key => !financeKinds.includes(key))) throw new Error('Unsupported financial category');
  return Object.fromEntries(financeKinds.map(kind => {
    const old = previous[kind] || { amountMinor: null, currency: 'EGP', paymentStatus: 'unpaid' };
    const update = input?.[kind];
    if (update !== undefined && (!update || typeof update !== 'object' || Array.isArray(update) || Object.keys(update).some(key => !['amount','currency','paymentStatus'].includes(key)))) throw new Error('Invalid financial entry');
    const amountMinor = update && Object.hasOwn(update, 'amount') ? amountToMinor(update.amount) : old.amountMinor;
    const currency = update?.currency ?? old.currency;
    const paymentStatus = update?.paymentStatus ?? old.paymentStatus;
    if (!currencies.includes(currency)) throw new Error('Currency must be USD, EUR or EGP');
    if (!paymentStatuses.includes(paymentStatus)) throw new Error('Payment status must be paid or unpaid');
    if (paymentStatus === 'paid' && amountMinor === null) throw new Error('Enter the amount before marking it paid');
    return [kind, { amountMinor, currency, paymentStatus }];
  }));
}

export function publicFinance(stored = {}) {
  return Object.fromEntries(financeKinds.map(kind => {
    const entry = stored[kind] || { amountMinor: null, currency: 'EGP', paymentStatus: 'unpaid' };
    return [kind, { amount: amountFromMinor(entry.amountMinor), currency: entry.currency, paymentStatus: entry.paymentStatus }];
  }));
}

export function redactFinanceChanges(changes, allowed) {
  if (allowed) return changes;
  const result = { ...changes };
  for (const key of ['finance','finance_json','financeNote','amount','amountMinor','amount_minor','currency']) delete result[key];
  for (const group of ['before','after']) if (result[group] && typeof result[group] === 'object') {
    result[group] = { ...result[group] };
    for (const key of ['finance','finance_json','amount','amountMinor','amount_minor','currency']) delete result[group][key];
  }
  return result;
}

export function visibleAuditEvents(events, allowed) {
  return events.filter(event => allowed || !event.changes?.financeOnly).map(event => ({ ...event, changes: redactFinanceChanges(event.changes || {}, allowed) }));
}

export function formatMoney(amount, currency = 'EGP', lang = 'en') {
  if (amount === null || amount === undefined || amount === '') return lang === 'ar' ? 'لم يُحدد المبلغ' : 'Amount not set';
  return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(amount));
}
