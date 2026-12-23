import {expect,test} from 'vitest';
import {documentInventory,packageType,registeredSource} from '../lib/tenders/document-inventory';
test('classifies conventional Polish filenames conservatively without treating combined archives as full coverage',()=>{
 expect(['SWZ_Budowa garażu.pdf','Przedmiary robót.7z','Dokumentacja projektowa.zip','STWiOR.7z','Projekt umowy.pdf','Modyfikacja treści SWZ.pdf','SWZ i projekt umowy.zip','Załączniki nr 8.zip'].map(packageType)).toEqual(['swz','boq','project','st','contract','clarifications',null,null]);
});
test('exact title histories select highest number, expose missing versions and link/excerpt gaps',()=>{
 const docs=[{id:'one',title:'SWZ',version:1,source_url:'https://example.test/1'},{id:'three',title:'SWZ',version:3},{id:'name',title:'swz',version:1,content_excerpt:'foo'}];
 const x=documentInventory(docs);expect(x.types[0].packages).toHaveLength(2);expect(x.packages[0].latest?.id).toBe('three');expect(x.packages[0].warnings).toHaveLength(3);
 expect(documentInventory([...docs,{...docs[1],id:'duplicate'}]).packages[0].latest).toBeNull();
 expect(documentInventory(Array.from({length:75},(_,i)=>({id:String(i),title:String(i)}))).limited).toBe(true);
 expect(documentInventory([]).types.every(t=>!t.packages.length)).toBe(true);
});
test('rejects unsafe URLs rather than pretending source has been verified',()=>{
 for(const bad of ['javascript:alert(1)','https://user:pass@example.test','ftp://example.test','/local'])expect(registeredSource(bad)).toBeNull();
 expect(registeredSource('https://example.test/doc.pdf')).toBe('https://example.test/doc.pdf');
});
