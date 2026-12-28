import {describe,it,expect} from 'vitest';
import {crosscheckObservations,compareModelRuns,compareSourceExcerpts,crosscheckModelIdentity,type CrosscheckRun} from '../lib/tenders/ai-crosscheck';
const fragment='Termin składania ofert: 05.01.2027 09:00\nWartość szacunkowa: 1 054 030,01 PLN netto\nMiejsce wykonania robót: Łekno\nIlość: 25,00 m²';
const quotes={deadline:'Termin składania ofert: 05.01.2027 09:00',amount:'Wartość szacunkowa: 1 054 030,01 PLN netto',location:'Miejsce wykonania robót: Łekno',quantity:'Ilość: 25,00 m²'};
const observations=crosscheckObservations(JSON.stringify(quotes),fragment);
const run=(model:string,override:Partial<CrosscheckRun>={}):CrosscheckRun=>({provider:'openrouter',requestedModel:model,returnedModel:model,status:'complete',observations,...override});
describe('public exact crosscheck',()=>{
 it('requires source lines, valid deadline, explicit amount semantics, actual worksite and quantity',()=>{expect(observations).toMatchObject({deadline:{status:'literal',value:'2027-01-05 09:00'},amount:{status:'literal',value:'wartość szacunkowa 1054030.01 PLN netto'},location:{status:'literal',value:'łekno'},quantity:{status:'literal',value:'25 m2'}});});
 it('rejects hallucinated and selectively truncated source quotes',()=>{expect(crosscheckObservations(JSON.stringify({...quotes,deadline:'Termin składania ofert: 05.01.2027',location:'Łekno'}),fragment)).toMatchObject({deadline:{status:'invalid'},location:{status:'invalid'}});});
 it('rejects bad dates, unlabelled quote, ambiguous sources and wrong amount basis',()=>{const bad={...quotes,deadline:'Termin składania ofert: 31.02.2027 09:00',location:'Siedziba zamawiającego: Łekno',amount:'Wartość szacunkowa: 1 054 030,01 PLN'};expect(crosscheckObservations(JSON.stringify(bad),Object.values(bad).join('\n'))).toMatchObject({deadline:{status:'invalid'},amount:{status:'invalid'},location:{status:'invalid'}});expect(crosscheckObservations(JSON.stringify(quotes),fragment+'\nTermin składania ofert: 07.01.2027 09:00').deadline.status).toBe('invalid');});
 it('accepts ISO deadline and keeps official amount categories separate',()=>{const q={...quotes,deadline:'Termin składania ofert: 2027-01-05 09:00',amount:'Budżet zamawiającego: 1 054 030,01 PLN brutto'};expect(crosscheckObservations(JSON.stringify(q),Object.values(q).join('\n'))).toMatchObject({deadline:{value:'2027-01-05 09:00'},amount:{value:'budżet 1054030.01 PLN brutto'}});expect(crosscheckObservations(JSON.stringify(q),Object.values(q).join('\n')+'\n'+quotes.amount).amount.status).toBe('invalid');expect(crosscheckObservations(JSON.stringify({...q,amount:'Budżet: 1 234.567,00 PLN brutto'}),'Budżet: 1 234.567,00 PLN brutto').amount.status).toBe('invalid');});
 it('unknown and malformed output never becomes a fact',()=>{const missing={deadline:null,amount:null,quantity:null,location:null};expect(crosscheckObservations(JSON.stringify(missing),fragment).deadline.status).toBe('missing');expect(crosscheckObservations('```'+JSON.stringify(quotes)+'```',fragment).deadline.status).toBe('invalid');expect(crosscheckObservations(JSON.stringify({...quotes,extra:'x'}),fragment).deadline.status).toBe('invalid');});
 it('requires two distinct actual models, no partial/failed agreement',()=>{expect(compareModelRuns([run('a/b:free'),run('c/d')]).fields.every(x=>x.status==='consistent')).toBe(true);expect(compareModelRuns([run('google/gemini-x:free'),run('gemini-x')]).completed).toBe(1);expect(compareModelRuns([run('a/b'),run('c/d',{status:'partial'})]).fields.every(x=>x.status==='partial')).toBe(true);expect(compareModelRuns([run('a/b'),run('c/d',{status:'failed'})]).fields.every(x=>x.status==='partial')).toBe(true);});
 it('disagreement and malformed result remain visible even with one literal model',()=>{const wrong={...observations,deadline:{status:'literal' as const,value:'2027-02-01',quote:'different'}};expect(compareModelRuns([run('a/b'),run('c/d',{observations:wrong})]).fields[0].status).toBe('conflict');expect(compareModelRuns([run('a/b'),run('c/d',{observations:crosscheckObservations('broken',fragment)})]).fields[0].status).toBe('invalid');expect(crosscheckModelIdentity('google/gemini-x:free')).toBe('gemini-x');});
});

describe('local source conflict evidence',()=>{
 const review=(a:string,b:string)=>compareSourceExcerpts([{label:'BZP / rev 1',fragment:a},{label:'Wyjaśnienie / rev 2',fragment:b}]);
 it('retains literal conflicting deadline evidence with source and line and no winning revision',()=>{
  const result=review('nagłówek\n'+quotes.deadline,'Termin składania ofert: 07.01.2027 09:00')[0];
  expect(result.status).toBe('potential-conflict');expect(result.evidence).toMatchObject([{source:1,label:'BZP / rev 1',line:2,quote:quotes.deadline},{source:2,label:'Wyjaśnienie / rev 2',line:1,quote:'Termin składania ofert: 07.01.2027 09:00'}]);
 });
 it('distinguishes date-only from incompatible times and rejects malformed dates',()=>{
  expect(review(quotes.deadline,'Termin składania ofert: 05.01.2027')[0].status).toBe('precision');
  expect(review(quotes.deadline,'Termin składania ofert: 05.01.2027 11:00')[0].status).toBe('potential-conflict');
  expect(review(quotes.deadline,'Termin składania ofert: 31.02.2027')[0].status).toBe('single');
 });
 it('compares only equal amount bases',()=>{
  expect(review(quotes.amount,'Budżet zamawiającego: 1 054 030,01 PLN brutto')[1].status).toBe('different-basis');
  expect(review(quotes.amount,'Wartość szacunkowa: 1 054 030,02 PLN netto')[1].status).toBe('potential-conflict');
  expect(review(quotes.amount,'Wartość szacunkowa: 1054030,01 PLN netto')[1].status).toBe('matching');
 });
 it('does not equate buyer HQ with worksite or bare quantities between different objects',()=>{
  expect(review(quotes.location,'Siedziba zamawiającego: Wągrowiec')[2].status).toBe('single');
  expect(review(quotes.location,'Miejsce robót: Wągrowiec')[2].status).toBe('potential-conflict');
  expect(review(quotes.quantity,'Ilość: 25 m2')[3].status).toBe('scope-unverified');
  expect(review(quotes.quantity,'Ilość: 30 m3')[3].status).toBe('scope-unverified');
 });
 it('checks every line including later conflicts, bounds the evidence display',()=>{
  const result=review(Array(12).fill(quotes.deadline).join('\n'),'Termin składania ofert: 07.01.2027 09:00')[0];
  expect(result.status).toBe('potential-conflict');expect(result.total).toBe(13);expect(result.evidence).toHaveLength(8);expect(result.evidence.some(row=>row.source===2)).toBe(true);
 });
 it('does not hide conflicting outputs from the same returned model across providers',()=>{
  const wrong={...observations,deadline:{status:'literal' as const,value:'2027-02-01',quote:'different'}};
  const result=compareModelRuns([run('google/gemini-x:free'),run('gemini-x',{provider:'gemini',observations:wrong})]);
  expect(result.completed).toBe(1);expect(result.fields[0].status).toBe('conflict');expect(result.fields[0].values).toHaveLength(2);
 });
});

it('reads official BZP offer-deadline field and labelled amendment block, not opening dates',()=>{
 const original='8.1.) Termin składania ofert: 2026-12-22 09:00';
 const amendment='8.1. Termin składania ofert\n\nPrzed zmianą:\n2026-12-22 09:00\n\nPo zmianie:\n2027-01-05 09:00\n\n8.3. Termin otwarcia ofert\n\nPrzed zmianą:\n2026-12-22 09:15\n\nPo zmianie:\n2027-01-05 09:15';
 const result=compareSourceExcerpts([{label:'BZP 2026/BZP 00582494/01',fragment:original},{label:'BZP 2026/BZP 00611217/01',fragment:amendment}])[0];
 expect(result.status).toBe('revision-change');
 expect(result.evidence).toMatchObject([{quote:original,value:'2026-12-22 09:00'},{revisionRole:'before',value:'2026-12-22 09:00'},{revisionRole:'after',value:'2027-01-05 09:00'}]);
 expect(result.total).toBe(3);
 expect(result.evidence[2].quote).toContain('Po zmianie:\n2027-01-05 09:00');
});
