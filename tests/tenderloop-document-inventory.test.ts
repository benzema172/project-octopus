import {expect,test} from 'vitest';
import {documentInventory,packageType,registeredSource} from '../lib/tenders/document-inventory';
test('classifies conventional Polish filenames conservatively without treating combined archives as full coverage',()=>{
 expect(['SWZ_Budowa garażu.pdf','Przedmiary robót.7z','Dokumentacja projektowa.zip','STWiOR.7z','Projekt umowy.pdf','Modyfikacja treści SWZ.pdf','SWZ i projekt umowy.zip','Załączniki nr 8.zip'].map(packageType)).toEqual(['swz','boq','project','st','contract','clarifications',null,null]);
});
test('exact title histories select highest number, expose missing versions and link/excerpt gaps',()=>{
 const docs=[{id:'one',title:'SWZ',version:1,source_url:'https://example.test/1'},{id:'three',title:'SWZ',version:3},{id:'name',title:'swz',version:1,content_excerpt:'foo'}];
 const x=documentInventory(docs);expect(x.types[0].packages).toHaveLength(1);expect(x.packages[0].latest?.id).toBe('three');expect(x.packages[0].warnings).toHaveLength(4);
 expect(documentInventory([...docs,{...docs[1],id:'duplicate'}]).packages[0].latest).toBeNull();
 expect(documentInventory(Array.from({length:151},(_,i)=>({id:String(i),title:String(i)}))).limited).toBe(true);
 expect(documentInventory([]).types.every(t=>!t.packages.length)).toBe(true);
});
test('rejects unsafe URLs rather than pretending source has been verified',()=>{
 for(const bad of ['javascript:alert(1)','https://user:pass@example.test','ftp://example.test','/local'])expect(registeredSource(bad)).toBeNull();
 expect(registeredSource('https://example.test/doc.pdf')).toBe('https://example.test/doc.pdf');
});

test('recognizes new categories and source headers without using random body mentions',()=>{
 const docs=[{id:'p',title:'Załącznik 4.pdf',version:1,content_excerpt:'[Strona 1]\nProjekt sanitarny\nBranża sanitarna / HVAC\nMontaż instalacji elektrycznej.'},{id:'a',title:'SWZ i projekt umowy.zip',version:1,content_excerpt:'Plik zawiera różne dokumenty.'},{id:'b',title:'PFU.pdf',version:1,content_excerpt:'Program funkcjonalno-użytkowy'},{id:'n',title:'Ogłoszenie BZP.pdf',version:1,content_excerpt:'Ogłoszenie o zamówieniu'}];
 const x=documentInventory(docs);
 expect(x.packages[0]).toMatchObject({type:'project',typeBasis:'header'});
 expect(x.packages[0].branches.map(b=>b.branch)).toEqual(expect.arrayContaining(['sanitary','hvac']));
 expect(x.packages[0].branches.some(b=>b.branch==='electrical')).toBe(false);
 for(const e of x.packages[0].branches)expect(docs[0].content_excerpt.slice(e.offset!,e.offset!+e.quote.length)).toBe(e.quote);
 expect(x.packages.map(p=>p.type)).toEqual(['project',null,'opz','notice']);
});
test('does not choose unknown/tied or duplicated current versions and alerts header conflicts',()=>{
 const docs=[{id:'a',title:'Projekt sanitarny.pdf',version:2,content_excerpt:'SWZ\nProjekt sanitarny'},{id:'b',title:'SWZ.pdf',version:1},{id:'c',title:'swz.pdf',version:null}];
 const x=documentInventory(docs,{total:4,partial:true});expect(x.historyPartial).toBe(true);
 expect(x.packages[0].type).toBeNull();expect(x.packages[0].warnings).toContain("Tytuł i nagłówek wskazują różne typy — do weryfikacji");
 expect(x.packages[1].latest).toBeNull();expect(x.packages[1].branches).toEqual([]);
 expect(documentInventory([{...docs[0],id:'dup'},{...docs[0],id:'dup',title:'Inny projekt'}]).packages.every(p=>p.latest===null)).toBe(true);
});
test('separates filename revision hints, retains source identities and never merges different drawings',()=>{
 const docs=[{id:'a',title:'Rysunek 12 - rev 1.pdf',version:1},{id:'b',title:'Rysunek 12 - rev 2.pdf',version:1},{id:'c',title:'Rysunek 13 - rev 2.pdf',version:1}];
 const x=documentInventory(docs);expect(x.packages).toHaveLength(3);expect(x.revisionCandidates).toHaveLength(1);expect(x.revisionCandidates[0].map(p=>p.documentId)).toEqual(['a','b']);
});
test('maps distinct branch labels only from technical titles and exact headers, not references or telecom as sanitary',()=>{
 const docs=[{id:'a',title:'Przedmiar kanalizacji kablowej.pdf',version:1},{id:'b',title:'Projekt konstrukcyjny i elektryczny.pdf',version:1},{id:'c',title:'Wyjaśnienia SWZ nr 2',version:1,content_excerpt:'Pytanie nr 1: Referencje branży elektrycznej.'}];
 const x=documentInventory(docs);expect(x.packages[0].branches.map(b=>b.branch)).toEqual(['telecom']);expect(x.packages[1].branches.map(b=>b.branch)).toEqual(['structure','electrical']);expect(x.packages[2].branches).toEqual([]);
});
