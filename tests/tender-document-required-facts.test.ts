import {describe,it,expect} from 'vitest';
import {detectDocumentFacts} from '../lib/tenders/document-required-facts';
const d=(id:string,title:string,content_excerpt:string,version=1)=>({id,title,version,content_excerpt,source_url:'https://example.test/notice'});
describe('exact document facts',()=>{it('extracts labeled date, explicit PLN basis and independent known worksite',()=>{const r=detectDocumentFacts([d('a','SWZ','Termin składania ofert: 05.01.2027 godz. 09:00\nWartość zamówienia netto: 1 054 030,01 PLN\nMiejsce realizacji zamówienia: Łekno, powiat wągrowiecki')],1);expect(r.candidates.find(c=>c.kind==='date')?.date).toBe('2027-01-05T08:00:00.000Z');expect(r.candidates.find(c=>c.kind==='amount')).toMatchObject({amount:1054030.01,basis:'net'});expect(r.candidates.find(c=>c.kind==='location')?.location?.name).toContain('Łekno');expect(r.coverage.partial).toBe(false);});it('never guesses buyer location, gross/net, old amendment dates or hidden missing fields',()=>{const r=detectDocumentFacts([d('a','SWZ','Siedziba zamawiającego: Wągrowiec\nWartość zamówienia: 1 000,00 PLN\nWadium: 10 000 zł\nTermin składania ofert przed zmianą: 05.01.2027 09:00\nMiejsce robót: Wągrowiec i okolice')],2);expect(r.candidates).toEqual([]);expect(r.coverage.partial).toBe(true);});it('latest series and conflicting independent current dates visible',()=>{const r=detectDocumentFacts([d('old','SWZ','Termin składania ofert: 04.01.2027 09:00'),d('new','SWZ','Termin składania ofert: 05.01.2027 09:00',2),d('b','Odpowiedzi','Termin składania ofert: 06.01.2027 09:00')],3);expect(r.candidates.map(c=>c.documentId)).toEqual(['new','b']);expect(r.conflictTypes).toEqual(['date']);});});

it('does not present a bidder-proposed or superseded worksite as current evidence',()=>{
 const contents='Pytanie nr 1:\nMiejsce robót: Wągrowiec, powiat wągrowiecki\nOdpowiedź zamawiającego:\nPrzed zmianą:\nMiejsce robót: Skoki, powiat wągrowiecki\nPo zmianie:\nMiejsce robót: Łekno, gmina Wągrowiec';
 const r=detectDocumentFacts([d('a','Wyjaśnienia SWZ',contents)],1);
 expect(r.candidates.filter(c=>c.kind==='location').map(c=>c.location?.name)).toEqual([expect.stringContaining('Łekno')]);
 expect(r.conflictTypes).not.toContain('location');
});

it('worksite reviewer independently rejects proposed and historical locations',async()=>{
 const {recognizeTenderWorksite}=await import('../lib/tenders/worksite-agent');
 const contents='Pytanie nr 1:\nMiejsce robót: Wągrowiec, powiat wągrowiecki\nOdpowiedź zamawiającego:\nPrzed zmianą:\nMiejsce robót: Skoki, powiat wągrowiecki\nPo zmianie:\nMiejsce robót: Łekno, gmina Wągrowiec';
 const r=recognizeTenderWorksite([d('a','Wyjaśnienia SWZ',contents)],1,{});
 expect(r.evidence.map(e=>e.result.label)).toEqual([expect.stringContaining('Łekno')]); expect(r.review.namedLocalities).toBe(1);
});

it('accepts a source-linked current split-line worksite only after an authoritative answer',async()=>{
 const {recognizeTenderWorksite}=await import('../lib/tenders/worksite-agent');
 const contents='Pytanie wykonawcy:\r\nMiejsce robót:\r\n   Skoki, powiat wągrowiecki\r\nOdpowiedź zamawiającego:\r\nMiejsce robót:\r\n  Łekno, gmina Wągrowiec';
 const r=recognizeTenderWorksite([d('a','Wyjaśnienia SWZ',contents)],1,{});
 expect(r.evidence).toHaveLength(1);
 expect(r.evidence[0].quote).toBe('Miejsce robót:\r\n  Łekno, gmina Wągrowiec');
 expect(contents.slice(r.evidence[0].offset,r.evidence[0].offset+r.evidence[0].quote.length)).toBe(r.evidence[0].quote);
});
