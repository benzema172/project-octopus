import {describe,it,expect} from 'vitest';
import {draftValue,inspectFormDraft,formDraftText,type DraftCase,type DraftRow} from '../lib/tenders/form-draft';
const tender:DraftCase={title:'Przebudowa testowa',reference:'ZP.1',buyer:'Gmina',updated_at:'2026-12-25T02:00:00Z',pending:0};
const r=(field:DraftRow['field'],manual='',reviewed=true):DraftRow=>({field,label:field,manual,reviewed,evidence:'Zał. 1, str. 2'});
describe('local tender form draft',()=>{
 it('never invents bidder, title comes from case and needs review',()=>{expect(draftValue(r('bidder'),tender,[]).issue).toBe('Brak wartości.');expect(draftValue(r('title','wrong',false),tender,[])).toMatchObject({value:tender.title,issue:'Wymaga potwierdzenia.'});});
 it('validates NIP and price and computes rounded one-rate gross',()=>{const rows=[r('net','100,01'),r('vat','23'),r('gross')];expect(draftValue(rows[2],tender,rows).value).toBe('123.01');expect(draftValue(r('nip','1234567890'),tender,[]).issue).toContain('NIP');expect(draftValue(r('net','1e6'),tender,[]).issue).toContain('liczbowa');});
 it('does not compute gross for unreviewed, duplicate or unproven values',()=>{for(const rows of [[r('net','100',false),r('vat','23')],[r('net','100'),r('net','200'),r('vat','23')],[{...r('net','100'),evidence:''},r('vat','23')]])expect(draftValue(r('gross'),tender,rows).value).toBe('');});
 it('does not call incomplete or changed draft ready',()=>{expect(inspectFormDraft(tender,'zał.1',[r('title')]).ready).toBe(true);expect(inspectFormDraft({...tender,pending:1},'zał.1',[r('title')]).ready).toBe(false);expect(inspectFormDraft(tender,'',[r('title')]).ready).toBe(false);expect(inspectFormDraft(tender,'zał.1',[r('title'),r('title')]).ready).toBe(false);expect(formDraftText(tender,'zał.1',[r('bidder')])).toContain('NIEKOMPLETNY SZKIC');});
});
