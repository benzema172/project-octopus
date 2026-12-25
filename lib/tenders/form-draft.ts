export const DRAFT_FIELDS = {
 title: 'Nazwa postępowania', reference: 'Numer postępowania', buyer: 'Zamawiający',
 bidder: 'Nazwa wykonawcy', nip: 'NIP wykonawcy', address: 'Adres wykonawcy',
 representative: 'Osoba uprawniona do reprezentacji', email: 'Adres e-mail do kontaktu',
 net: 'Cena netto (PLN)', vat: 'Stawka VAT (%)', gross: 'Cena brutto (PLN)',
 warranty: 'Gwarancja (miesiące)', validity: 'Termin związania ofertą', custom: 'Inne pole',
} as const;
export type DraftField = keyof typeof DRAFT_FIELDS;
export type DraftRow = { label: string; field: DraftField; manual: string; evidence: string; reviewed: boolean };
export type DraftCase = { title: string; reference?: string | null; buyer?: string | null; updated_at?: string | null; source_url?: string | null; pending: number };
export type DraftValue = { value: string; source: string; issue: string };
export const MAX_DRAFT_ROWS = 30;
const singleLine = (s: string) => s.trim().replace(/[\r\n\t]+/g, ' ');
const decimal = (s: string, max: number) => {
 const t = s.trim().replace(',', '.');
 if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(t)) return null;
 const n = Number(t); return Number.isFinite(n) && n <= max ? n : null;
};
function nipValid(s: string) {
 const digits = s.replace(/[ -]/g, '');
 return /^\d{10}$/.test(digits) && !/^0+$/.test(digits) && [6,5,7,2,3,4,5,6,7].reduce((sum,w,i)=>sum+w*Number(digits[i]),0)%11===Number(digits[9]);
}
function price(rows: DraftRow[], field: 'net'|'vat') {
 const matches = rows.filter(r=>r.field===field);
 if (matches.length!==1 || !matches[0].reviewed || !matches[0].evidence.trim()) return null;
 return decimal(matches[0].manual, field==='net'?10000000000:100);
}
export function draftValue(row: DraftRow, tender: DraftCase, rows: DraftRow[]): DraftValue {
 let value = singleLine(row.manual), source = singleLine(row.evidence), issue = '';
 if (row.field==='title'||row.field==='reference'||row.field==='buyer') {
  value=singleLine(tender[row.field]??''); source='Rejestr postępowania · '+(tender.updated_at??'brak wersji')+(tender.source_url?' · '+tender.source_url:'');
 } else if (row.field==='gross') {
  const net=price(rows,'net'),vat=price(rows,'vat');
  if(net===null||net<=0||vat===null){value='';issue='Podaj i potwierdź dokładnie jedną cenę netto i stawkę VAT.';}
  else {const cents=(BigInt(Math.round(net*100))*BigInt(10000+Math.round(vat*100))+5000n)/10000n;value=(Number(cents)/100).toFixed(2);source='Obliczono z potwierdzonej ceny netto i stawki VAT (jedna stawka).';}
 } else if(row.field==='net'||row.field==='vat') {
  const n=decimal(value,row.field==='net'?10000000000:100);
  if(n===null||(row.field==='net'&&n<=0)) issue='Nieprawidłowa wartość liczbowa.'; else value=n.toFixed(2);
 } else if(row.field==='nip'&&value&&!nipValid(value)) issue='Nieprawidłowa suma kontrolna NIP.';
 else if(row.field==='email'&&value&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) issue='Nieprawidłowy e-mail.';
 else if(row.field==='warranty'&&value&&(!/^\d{1,3}$/.test(value)||Number(value)>600)) issue='Podaj liczbę miesięcy (0–600).';
 if(!issue&&!value) issue='Brak wartości.';
 if(!issue&&!source) issue='Brak odwołania do źródła.';
 if(!issue&&!row.reviewed) issue='Wymaga potwierdzenia.';
 return {value,source,issue};
}
export function inspectFormDraft(tender:DraftCase, template:string, rows:DraftRow[]) {
 const labels=rows.map(r=>singleLine(r.label).toLocaleLowerCase('pl'));
 const fields=rows.map((r,i)=>{const v=draftValue(r,tender,rows);return {...v,label:singleLine(r.label),issue:!labels[i]?'Brak nazwy pola.':labels.filter(l=>l===labels[i]).length>1?'Powtórzona nazwa pola.':v.issue};});
 const blockers=[!template.trim()?'Brak oznaczenia formularza / wersji.':'',!tender.updated_at?'Brak wersji rekordu.':'', tender.pending>0?'Nierozpatrzone wyjaśnienia zamawiającego.':'',!rows.length||rows.length>MAX_DRAFT_ROWS?'Nieprawidłowa liczba pól.':''].filter(Boolean);
 return {fields,blockers,ready:!blockers.length&&fields.every(f=>!f.issue)};
}
export function formDraftText(tender:DraftCase,template:string,rows:DraftRow[]) {
 const result=inspectFormDraft(tender,template,rows);
 return ['SZKIC ROBOCZY – NIE JEST OFERTĄ', 'Wymaga sprawdzenia z aktualnym formularzem zamawiającego, podpisu i odrębnego złożenia.', `Postępowanie: ${singleLine(tender.title)}`, `Wersja rekordu: ${tender.updated_at??'nieustalona'}`, `Formularz: ${singleLine(template)||'nieustalony'}`, result.ready?'Wprowadzone pola potwierdzone; nie jest to potwierdzenie kompletności oferty.':'NIEKOMPLETNY SZKIC', ...result.blockers.map(b=>'UWAGA: '+b), '', ...result.fields.flatMap(f=>[`${f.label||'[bez nazwy]'}: ${f.value||'[brak]'}`,`Źródło: ${f.source||'[brak]'}`, ...(f.issue?[`UWAGA: ${f.issue}`]:[]),''])].join('\n');
}
