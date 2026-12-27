import {describe,it,expect} from "vitest";
import {utils,write} from "xlsx";
import {admitRmsBatch,comparableRms,findRms,parseRmsCsv,parseRmsPrice,quarter,readRmsBook,readRmsMeta,type RmsBatch,type RmsMeta} from "../lib/tenders/licensed-rms";
import {parseRmsXlsx} from "../lib/tenders/licensed-rms-xlsx";
import {rmsScope,rmsKey,sealRmsBook,unsealRmsBook} from "../lib/tenders/licensed-rms-vault";
const bytes=(s:string)=>new TextEncoder().encode(s).buffer;
const header="typ;kod;opis;jednostka;cena";
const csv=header+'\nM;0001;"Kostka; 8 cm szara";m2;70,123456\nR;R01;Robocizna ogólna;r-g;30\nS;S01;Koparka 0,25 m³;m-g;120,50\n';
const meta:RmsMeta={source:"Źródło testowe",edition:"2026Q3",region:"Wielkopolska",asOf:"2026-09-01",currency:"PLN",basis:"net",licenseRef:"Syntetyczna fikstura testowa, nie licencja",validUntil:null,attested:true};
const book={schema:1 as const,batches:[]};
function batch(patch:Partial<RmsBatch>={}):RmsBatch{return {schema:1,sha256:"a".repeat(64),name:"test.csv",sheet:null,meta,rows:parseRmsCsv(bytes(csv),"comma"),importedAt:"2026-12-27T00:00:00Z",...patch};}
function workbook(data:(string|number)[][],modify?:(s:ReturnType<typeof utils.aoa_to_sheet>)=>void){
 const w=utils.book_new(),s=utils.aoa_to_sheet(data);modify?.(s);utils.book_append_sheet(w,s,"Cennik");return write(w,{bookType:"xlsx",type:"array",compression:true}) as ArrayBuffer;
}
const table=[["typ","kod","opis","jednostka","cena"],["M","0001","Kostka 8 cm szara","m²",70.123456],["R","R01","Robocizna","r-g",30]];
describe("licensed RMS local import",()=>{
 it("strict UTF-8 semicolon CSV, exact source rows and units; six decimal places",()=>{
  const r=parseRmsCsv(bytes(csv),"comma");expect(r).toHaveLength(3);expect(r[0]).toEqual({row:2,type:"M",code:"0001",description:"Kostka; 8 cm szara",unit:"m²",priceMicros:70123456});expect(r[1].priceMicros).toBe(30000000);expect(quarter(meta.asOf)).toBe("2026 Q3");
 });
 it("refuses ambiguous headers, duplicates, unknown units, wrong classes, formulas, grouping and multiline fields",()=>{
  for(const s of ["typ,kod,opis,jednostka,cena\nM,1,x,m2,1",header+"\nM;A;X;kg;1 000,00",header+"\nM;A;X;kg;1.50",header+"\nM;A;X;box;1",header+"\nR;A;X;kg;1",header+"\nM;A;=CMD();kg;1",header+"\nM;A;X;kg;1\nM;a;Y;kg;2",header+'\nM;A;"X\nY";kg;1'])expect(()=>parseRmsCsv(bytes(s),"comma")).toThrow();
  for(const p of ["0","-1","1e3","1,234.50","1,0000001","50 PLN"])expect(parseRmsPrice(p,"comma")).toBeNull();
  expect(parseRmsPrice("1.234567","dot")).toBe(1234567);expect(parseRmsPrice(70.123456,"comma")).toBe(70123456);expect(parseRmsPrice(1.1234567,"comma")).toBeNull();
 });
 it("reads actual compressed XLSX with exact sheet and cell rows; numeric price only",async()=>{
  const r=await parseRmsXlsx(workbook(table),"comma");expect(r.sheet).toBe("Cennik");expect(r.rows[0]).toMatchObject({code:"0001",row:2,priceMicros:70123456});
 });
 it("blocks formula cells, hidden rows, external hyperlinks and numeric code",async()=>{
  await expect(parseRmsXlsx(workbook(table,s=>{s.E2={t:"n",v:70,f:"35*2"};}),"comma")).rejects.toThrow();
  await expect(parseRmsXlsx(workbook(table,s=>{s["!rows"]=[{}, {hidden:true}];}),"comma")).rejects.toThrow();
  await expect(parseRmsXlsx(workbook(table,s=>{s.C2.l={Target:"https://example.test/hidden"};}),"comma")).rejects.toThrow();
  await expect(parseRmsXlsx(workbook(table,s=>{s.B2={t:"n",v:1};}),"comma")).rejects.toThrow();
 });
 it("license explicitly attested, strict date, source metadata, no duplicate hash or overlapping same edition",()=>{
  expect(readRmsMeta({...meta,attested:false})).toBeNull();expect(readRmsMeta({...meta,asOf:"2026-02-30"})).toBeNull();
  expect(()=>admitRmsBatch(book,batch({meta:{...meta,validUntil:"2026-12-01"}}),"2026-12-27")).toThrow();
  expect(()=>admitRmsBatch(book,batch({meta:{...meta,asOf:"2027-01-01"}}),"2026-12-27")).toThrow();
  const b=admitRmsBatch(book,batch(),"2026-12-27");expect(()=>admitRmsBatch(b,batch(),"2026-12-27")).toThrow("SHA-256");expect(()=>admitRmsBatch(b,batch({sha256:"b".repeat(64)}),"2026-12-27")).toThrow("Powtórzony kod");expect(readRmsBook(b)?.batches.length).toBe(1);
  expect(()=>admitRmsBatch(b,batch({sha256:"c".repeat(64),meta:{...meta,asOf:"2026-09-02"}}),"2026-12-27")).toThrow("sprzeczna data");
 });
 it("separates catalogue editions; only exact technical parameters, basis, currency, region, license",()=>{
  const b=batch(),a={batch:b,line:b.rows[0]},older=batch({sha256:"b".repeat(64),meta:{...meta,edition:"Q2",asOf:"2026-06-01"}}),old={batch:older,line:older.rows[0]};
  expect(comparableRms(a,old,"2026-12-27")).toBe(true);
  for(const patch of [{region:"Mazowsze"},{basis:"gross" as const},{currency:"EUR" as const},{validUntil:"2026-12-01"}])expect(comparableRms(a,{...old,batch:{...old.batch,meta:{...old.batch.meta,...patch}}},"2026-12-27")).toBe(false);
  expect(comparableRms(a,{...old,line:{...old.line,description:"Kostka 6 cm"}},"2026-12-27")).toBe(false);
  const registry=admitRmsBatch(admitRmsBatch(book,b,"2026-12-27"),older,"2026-12-27");
  expect(findRms(registry,"kostka","M","m²","2026-12-27")).toHaveLength(2);expect(findRms(registry,"kostka","M","m³","2026-12-27")).toHaveLength(0);
 });
 it("encrypted metadata and price book scoped to user/workspace; wrong key/revision blocked",async()=>{
  const a="11111111-1111-4111-8111-111111111111",w="22222222-2222-4222-8222-222222222222",s=rmsScope(a,w),salt=crypto.getRandomValues(new Uint8Array(16)).buffer,key=await rmsKey("synthetic-passphrase",salt),b=admitRmsBatch(book,batch(),"2026-12-27"),record=await sealRmsBook(s,b,1,salt,key);
  expect(new TextDecoder().decode(record.cipher)).not.toContain("Kostka");expect(await unsealRmsBook(record,s,key)).toEqual(b);
  await expect(unsealRmsBook(record,rmsScope(w,a),key)).rejects.toThrow();
  await expect(unsealRmsBook({...record,rev:2},s,key)).rejects.toThrow();
  await expect(unsealRmsBook(record,s,await rmsKey("wrong synthetic password",salt))).rejects.toThrow();
 });
});
