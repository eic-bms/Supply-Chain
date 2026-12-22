import type { Status } from './lib';

export type Lang = 'en' | 'ar';
export const shipmentStatusLabels = {
  en: { booked: 'Booked', in_transit: 'In transit', customs: 'At customs', arrived: 'Arrived', delivered: 'Delivered', exception: 'Needs attention' },
  ar: { booked: 'تم الحجز', in_transit: 'قيد النقل', customs: 'بالتخليص الجمركي', arrived: 'وصلت', delivered: 'تم التسليم', exception: 'تحتاج متابعة' },
} as const satisfies Record<Lang, Record<Status, string>>;
export const orderStatusLabels = {
  en: { submitted: 'Submitted', reviewing: 'Under review', accepted: 'Accepted', declined: 'Declined', converted: 'Converted' },
  ar: { submitted: 'تم الإرسال', reviewing: 'قيد المراجعة', accepted: 'مقبول', declined: 'مرفوض', converted: 'تم التحويل' },
} as const;
export function orderStatusLabel(status: string, lang: Lang): string {
  const labels = orderStatusLabels[lang];
  return Object.hasOwn(labels, status) ? labels[status as keyof typeof labels] : lang === 'ar' ? 'حالة غير معروفة' : 'Unknown status';
}
export function formatStamp(value: string | null, lang: Lang, time = false): string {
  if (!value) return lang === 'ar' ? 'لم يُحدد بعد' : 'Not scheduled';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return lang === 'ar' ? 'تاريخ غير صالح' : 'Invalid date';
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', ...(time ? { hour: '2-digit', minute: '2-digit' } as const : {}),
  }).format(date);
}
// Translate system messages only. User-entered shipment notes are never rewritten.
export function historySummary(summary: string, lang: Lang): string {
  const known: Record<string, Record<Lang, string>> = {
    'Booking confirmed and shipment created': { en: 'Booking confirmed and shipment created', ar: 'تم تأكيد الحجز وإنشاء الشحنة' },
    'Shipment financial details updated': { en:'Shipment financial details updated', ar:'تم تحديث التفاصيل المالية للشحنة' },
    'Expected arrival changed': { en:'Expected arrival changed', ar:'تم تعديل موعد الوصول المتوقع' },
    'Sales request submitted': { en:'Sales request submitted', ar:'تم إرسال طلب المبيعات' },
    'Sales request status changed': { en:'Sales request status changed', ar:'تم تغيير حالة طلب المبيعات' },
    'Status update requested': { en:'Status update requested', ar:'تم طلب تحديث الحالة' },
    'Status update answered': { en:'Status update answered', ar:'تم الرد على طلب التحديث' },
    'Shipment created': { en: 'Shipment created', ar: 'تم إنشاء الشحنة' },
    'Shipment updated': { en: 'Shipment updated', ar: 'تم تحديث الشحنة' },
    'Post update': { en: 'Shipment updated', ar: 'تم تحديث الشحنة' },
    'نشر تحديث': { en: 'Shipment updated', ar: 'تم تحديث الشحنة' },
    'Shipment file added': { en: 'Shipment file added', ar: 'تمت إضافة مستند للشحنة' },
    'تم إنشاء الشحنة': { en: 'Shipment created', ar: 'تم إنشاء الشحنة' },
    'تم تحديث الشحنة': { en: 'Shipment updated', ar: 'تم تحديث الشحنة' },
  };
  if (Object.hasOwn(known, summary)) return known[summary][lang];
  if (Object.hasOwn(shipmentStatusLabels.en, summary)) return shipmentStatusLabels[lang][summary as Status];
  const entry = Object.entries(shipmentStatusLabels.en).find(([, label]) => label === summary);
  return entry ? shipmentStatusLabels[lang][entry[0] as Status] : summary;
}
