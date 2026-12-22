import { useState } from 'react';
import type { AuditEvent, Finance, Division, Order, Shipment, UpdateRequest, User } from './lib';
import { divisions } from './lib';
import { workflowCopy } from './workflow-copy';
import { formatStamp, historySummary, orderStatusLabel, orderStatusLabels, shipmentStatusLabels, type Lang } from './localization';
import { addCalendarDays, calendarDaysBetween, dateOnly, localDateKey } from './schedule.js';
import Icon from './Icon';
import { financeKinds, currencies, formatMoney, visibleAuditEvents } from './finance.js';
import { accessibleDivisions } from './access.js';

export function divisionName(division:Division,lang:Lang) {
  return lang==='ar'?{solar:'الألواح الشمسية',batteries:'البطاريات',equipment:'المعدات'}[division]:divisions[division];
}

export function ShipmentDates({shipment,lang}:{shipment:Partial<Shipment>;lang:Lang}) {
  const t=workflowCopy[lang];
  const originalStart=dateOnly(shipment.submissionDate)||dateOnly(shipment.createdAt)||localDateKey();
  const originalEta=dateOnly(shipment.eta)||'';
  const [start,setStart]=useState(originalStart),[eta,setEta]=useState(originalEta);
  const [duration,setDuration]=useState(originalEta?String(calendarDaysBetween(originalStart,originalEta)??''):'');
  const changed=Boolean(shipment.id)&&(start!==originalStart||eta!==originalEta);
  return <>
    <label>{t.submissionDate}<input type="date" name="submissionDate" value={start} required onChange={e=>{const value=e.target.value;setStart(value);if(eta)setDuration(String(calendarDaysBetween(value,eta)??''));}}/></label>
    <label>{t.shippingDays}<input type="number" name="shippingDays" min="0" max="3650" step="1" value={duration} onChange={e=>{const value=e.target.value;setDuration(value);setEta(value===''?'':addCalendarDays(start,Number(value)));}}/></label>
    <label>{lang==='ar'?'موعد الوصول المتوقع':'Expected arrival date'}<input type="date" name="eta" min={start} value={eta} required onChange={e=>{const value=e.target.value;setEta(value);setDuration(String(calendarDaysBetween(start,value)??''));}}/></label>
    {changed&&<label className="full-field">{t.delayReason}<textarea name="delayReason" required maxLength={1000} rows={2} placeholder={t.delayReasonHint}/></label>}
  </>;
}

export function FinancialFields({finance,lang}:{finance?:Finance;lang:Lang}) {
  const t=workflowCopy[lang];
  return <fieldset className="finance-editor full-field"><legend>{t.finance}</legend>{financeKinds.map(kind=>{
    const label=t[(kind+'Cost') as 'supplierCost'|'shippingCost'|'customsCost'];
    return <div className="finance-entry" key={kind}>
      <label>{label}<input name={kind+'Amount'} type="number" min="0" max="999999999999.99" step="0.01" defaultValue={finance?.[kind].amount||''}/></label>
      <label>{t.currency}<select name={kind+'Currency'} aria-label={t.currency+' '+label} defaultValue={finance?.[kind].currency||'EGP'}>{currencies.map(currency=><option key={currency} value={currency}>{currency}</option>)}</select></label>
      <label>{t.paymentStatus}<select name={kind+'PaymentStatus'} aria-label={t.paymentStatus+' '+label} defaultValue={finance?.[kind].paymentStatus||'unpaid'}><option value="unpaid">{t.unpaid}</option><option value="paid">{t.paid}</option></select></label>
    </div>;
  })}</fieldset>;
}

export function FinancialSummary({finance,lang}:{finance?:Finance;lang:Lang}) {
  const t=workflowCopy[lang];
  return <section className="drawer-section"><h3>{t.finance}</h3><div className="finance-summary">{financeKinds.map(kind=>{
    const entry=finance?.[kind];
    return <div className="finance-summary-entry" key={kind}><small>{t[(kind+'Cost') as 'supplierCost'|'shippingCost'|'customsCost']}</small><strong>{formatMoney(entry?.amount,entry?.currency,lang)}</strong><span className={'order-status '+(entry?.paymentStatus||'unpaid')}>{t[entry?.paymentStatus||'unpaid']}</span></div>;
  })}</div></section>;
}

function fieldName(key:string,lang:Lang) {
  const t=workflowCopy[lang];
  const names:Record<string,string>={supplier:t.supplier,finance:t.finance,submissionDate:t.submissionDate,eta:lang==='ar'?'موعد الوصول المتوقع':'Expected arrival',status:lang==='ar'?'الحالة':'Status',reference:lang==='ar'?'المرجع':'Reference',division:lang==='ar'?'القسم':'Division',customer:lang==='ar'?'العميل / المشروع':'Customer / project',origin:lang==='ar'?'الانطلاق':'Origin',destination:lang==='ar'?'الوجهة':'Destination',carrier:lang==='ar'?'شركة الشحن':'Carrier',location:lang==='ar'?'الموقع الحالي':'Current location',containerNo:lang==='ar'?'رقم الحاوية':'Container',billOfLading:lang==='ar'?'بوليصة الشحن':'Bill of lading',notes:lang==='ar'?'التفاصيل':'Details',contents:lang==='ar'?'محتويات الحاوية':'Container contents',requestedDate:lang==='ar'?'التسليم المطلوب':'Requested delivery',description:t.description,quantity:t.quantity,unit:t.unit,sku:t.sku};
  return names[key]||key;
}

export function auditValue(value:unknown,key:string,lang:Lang,context:'shipment'|'order'='shipment'):string {
  if(value===undefined||value===null||value==='')return '—';
  if(key==='finance'&&value&&typeof value==='object'){const finance=value as Finance,t=workflowCopy[lang];return financeKinds.map(kind=>{const entry=finance[kind];return t[(kind+'Cost') as 'supplierCost'|'shippingCost'|'customsCost']+': '+(entry?formatMoney(entry.amount,entry.currency,lang)+' · '+t[entry.paymentStatus]:'—');}).join('\n');}
  if(key==='status'&&typeof value==='string'){
    if(context==='order')return orderStatusLabel(value,lang);
    if(Object.hasOwn(shipmentStatusLabels[lang],value))return shipmentStatusLabels[lang][value as keyof typeof shipmentStatusLabels.en];
  }
  if(key==='division'&&typeof value==='string'&&Object.hasOwn(divisions,value))return divisionName(value as Division,lang);
  if(['eta','submissionDate','requestedDate'].includes(key)&&typeof value==='string')return formatStamp(value,lang);
  if(Array.isArray(value))return value.map(item=>typeof item==='object'&&item?Object.entries(item).map(([k,v])=>fieldName(k,lang)+': '+String(v)).join(' · '):String(item)).join('\n');
  if(typeof value==='object')return Object.entries(value).map(([k,v])=>fieldName(k,lang)+': '+String(v)).join(' · ');
  return String(value);
}

export function auditReportRows(events:AuditEvent[],lang:Lang,context:'shipment'|'order'='shipment',allowFinance=false) {
  return visibleAuditEvents(events,allowFinance).slice().reverse().map(event=>{
    const c=event.changes||{},before=c.before||{},after=c.after||{};
    const changes=Object.keys(after).filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key]));
    return [formatStamp(event.createdAt,lang,true),event.actor.name,historySummary(event.summary,lang),changes.map(key=>fieldName(key,lang)+': '+auditValue(before[key],key,lang,context)).join('\n'),changes.map(key=>fieldName(key,lang)+': '+auditValue(after[key],key,lang,context)).join('\n'),[c.reason,c.note,c.financeNote,c.message,c.response,c.fileName].filter(Boolean).join(' · ')];
  });
}

export function AuditTimeline({events,lang,context='shipment',allowFinance=false}:{events:AuditEvent[];lang:Lang;context?:'shipment'|'order';allowFinance?:boolean}) {
  const t=workflowCopy[lang];
  if(!events.length)return <p className="muted">{t.noHistory}</p>;
  return <>{visibleAuditEvents(events,allowFinance).map(event=>{
    const c=event.changes||{},before=c.before||{},after=c.after||{};
    const keys=Object.keys(after).filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key]));
    return <div className="timeline-row" key={event.id}><i/><div>
      <b>{historySummary(event.summary,lang)}</b><small>{event.actor.name} · {formatStamp(event.createdAt,lang,true)}</small>
      {c.reason&&<p className="audit-reason"><strong>{t.reason}: </strong>{c.reason}</p>}
      {(c.message||c.response||c.fileName||c.note||c.financeNote)&&<p className="audit-note">{c.message||c.response||c.fileName||c.note||c.financeNote}</p>}
      {keys.length>0&&<details className="audit-details" open={event.kind==='rescheduled'}><summary>{t.viewChanges} ({keys.length})</summary><div className="audit-fields">{keys.map(key=><div key={key}><strong>{fieldName(key,lang)}</strong><span><small>{t.before}</small>{auditValue(before[key],key,lang,context)}</span><span><small>{t.after}</small>{auditValue(after[key],key,lang,context)}</span></div>)}</div></details>}
    </div></div>;
  })}</>;
}

export function DivisionPicker({selected,all,lang,onChange}:{selected:Division[];all:boolean;lang:Lang;onChange:(all:boolean,selected:Division[])=>void}) {
  const t=workflowCopy[lang];
  return <fieldset className="division-picker full-field"><legend>{t.scope}</legend>
    <label className="permission-field"><input type="checkbox" name="allDivisions" checked={all} onChange={e=>onChange(e.target.checked,selected)}/>{t.allAccess}</label>
    <div className="division-options" role="group" aria-label={t.selectedDivisions}>{(Object.keys(divisions) as Division[]).map((division,index)=><label className="permission-field" key={division}>
      <input type="checkbox" name="divisions" value={division} checked={all||selected.includes(division)} disabled={all} required={!all&&!selected.length&&index===0} onChange={e=>onChange(false,e.target.checked?[...selected,division]:selected.filter(value=>value!==division))}/>{divisionName(division,lang)}
    </label>)}</div><p className="field-help">{t.chooseDivisions}</p>
  </fieldset>;
}

export function TeamAccountForm({user,lang,busy,error,onSubmit,onCancel}:{user?:User|null;lang:Lang;busy:boolean;error:string;onSubmit:(event:React.FormEvent<HTMLFormElement>)=>void;onCancel:()=>void}) {
  const t=workflowCopy[lang];
  const [role,setRole]=useState(user?.role==='supply_manager'?'supply_manager':'sales');
  const [financialAccess,setFinancialAccess]=useState(user?.canViewFinance===true);
  const [all,setAll]=useState(user?.allDivisions===true);
  const [selected,setSelected]=useState<Division[]>(user?.role==='sales'?accessibleDivisions(user):['solar']);
  return <form className="form-body" onSubmit={onSubmit}><div className="form-grid">
    <label>{lang==='ar'?'الاسم الكامل':'Full name'}<input name="name" required defaultValue={user?.name}/></label>
    <label>{lang==='ar'?'اسم المستخدم':'Username'}<input name="username" required autoComplete="off" defaultValue={user?.username}/></label>
    <label>{lang==='ar'?'نوع الحساب':'Account type'}<select name="role" value={role} onChange={e=>setRole(e.target.value)}><option value="sales">{lang==='ar'?'مدير المبيعات':'Sales manager'}</option><option value="supply_manager">{lang==='ar'?'سلسلة الإمداد':'Supply chain'}</option></select></label>
    {role==='sales'&&<DivisionPicker selected={selected} all={all} lang={lang} onChange={(nextAll,nextSelected)=>{setAll(nextAll);setSelected(nextSelected);}}/>}
    <label className="permission-field full-field"><input type="checkbox" name="canViewFinance" checked={financialAccess} onChange={e=>setFinancialAccess(e.target.checked)}/><span>{t.allowFinance}<small>{t.financePermissionHint}</small></span></label>
    <label className="full-field">{lang==='ar'?'كلمة المرور':'Password'}<input type="password" name="password" minLength={8} maxLength={256} autoComplete="new-password" required={!user} placeholder={user?t.keepPassword:undefined}/></label>
  </div><p className="field-help">{lang==='ar'?'صلاحيات المسؤول الرئيسي محفوظة لحسابك. كلمة المرور لا تقل عن ٨ حروف.':'Super admin access is reserved for your account. Passwords need at least 8 characters.'}</p>{error&&<p className="error">{error}</p>}<div className="modal-actions"><button type="button" className="button ghost" onClick={onCancel}>{lang==='ar'?'إلغاء':'Cancel'}</button><button className="button primary" disabled={busy}>{user?t.saveAccess:lang==='ar'?'إنشاء الحساب':'Create account'}</button></div></form>;
}

export function OrderWorkflow({order,lang,manager,pending,busy,onStatus,onRequest,onReport}:{order:Order;lang:Lang;manager:boolean;pending:boolean;busy:boolean;onStatus:(order:Order,status:string,note:string)=>void;onRequest:()=>void;onReport:()=>void}) {
  const t=workflowCopy[lang];
  return <>
    {manager?<form className="status-controls" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);onStatus(order,String(f.get('status')),String(f.get('note')||''));}}><label>{t.currentStatus}<select name="status" defaultValue={order.status} key={order.status}>{Object.entries(orderStatusLabels[lang]).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label><label>{t.statusNote}<input name="note" maxLength={1000}/></label><button className="button soft" disabled={busy}>{t.updateStatus}</button></form>:<button className="button soft" disabled={pending||busy} onClick={onRequest}>{pending?t.pendingRequest:t.requestUpdate}</button>}
    <details className="order-history"><summary>{t.history} ({order.events?.length||0})</summary><button className="text-button" onClick={onReport}><Icon name="download"/>{t.orderLogReport}</button><AuditTimeline events={order.events||[]} lang={lang} context="order"/></details>
  </>;
}

export function UpdateRequestsPanel({requests,lang,manager,busy,onAnswer,onOpen}:{requests:UpdateRequest[];lang:Lang;manager:boolean;busy:boolean;onAnswer:(id:string,response:string)=>void;onOpen:(request:UpdateRequest)=>void}) {
  const t=workflowCopy[lang];
  return <div className="orders-grid">{!requests.length&&<div className="panel empty-panel"><p className="muted">{t.noUpdates}</p></div>}{requests.map(request=><article className="panel order-card update-request" key={request.id}>
    <div className="order-top"><button className="text-button" onClick={()=>onOpen(request)}>{request.reference} <Icon name="arrow"/></button><span className={'order-status '+request.status}>{t[request.status]}</span></div>
    <p className="request-message">{request.message}</p><div className="request-meta"><span>{divisionName(request.division,lang)}</span><span>{t.requestedBy}: {request.requestedBy.name}</span><span>{formatStamp(request.createdAt,lang,true)}</span></div>
    {request.status==='answered'?<div className="request-response"><strong>{t.response}</strong><p>{request.response}</p><small>{t.answeredBy}: {request.answeredBy?.name} · {formatStamp(request.answeredAt,lang,true)}</small></div>:manager&&<form className="response-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);onAnswer(request.id,String(f.get('response')));}}><label>{t.response}<textarea name="response" required maxLength={2000} rows={3}/></label><button className="button primary" disabled={busy}>{t.answerUpdate}</button></form>}
  </article>)}</div>;
}
