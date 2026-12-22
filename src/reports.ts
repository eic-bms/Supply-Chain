export type Report = { title:string; generatedAt:string; columns:string[]; rows:(string|number|null|undefined)[][] };

function csvCell(value:unknown) {
  const text=String(value??'');
  const safe=/^[\s]*[=+\-@]|^[\t\r]/.test(text)?"'"+text:text;
  return '"'+safe.replace(/"/g,'""')+'"';
}
export function reportCSV(report:Report):string {
  return '\uFEFF'+[[report.title],[report.generatedAt],[],report.columns,...report.rows].map(row=>row.map(csvCell).join(',')).join('\r\n');
}
