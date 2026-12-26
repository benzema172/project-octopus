import {describe,it,expect} from "vitest";
import {deflateRawSync} from "node:zlib";
import {buildFreezeRecord,freezeCurrent,inspectFinalZip,readFreezeHistory,PACKAGE_FREEZE_KEY} from "../lib/tenders/offer-package-freeze";
import {inspectOfferFiles} from "../lib/tenders/offer-package-audit";
import {buildSwzTaskBook,generateSwzCandidates,selectionFor,type SwzDoc} from "../lib/tenders/swz-document-tasks";
const text=(s:string)=>Buffer.from(s);
function crc(b:Buffer){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;}return (c^0xffffffff)>>>0;}
function archive(items:{name:string;bytes:Buffer;deflate?:boolean;descriptor?:boolean}[]){
 const local:Buffer[]=[],central:Buffer[]=[];let offset=0;
 for(const i of items){const name=text(i.name),data=i.deflate?deflateRawSync(i.bytes):i.bytes,c=crc(i.bytes),flag=0x800+(i.descriptor?8:0),method=i.deflate?8:0;
 const a=Buffer.alloc(30),b=Buffer.alloc(46);a.writeUInt32LE(0x04034b50);a.writeUInt16LE(20,4);a.writeUInt16LE(flag,6);a.writeUInt16LE(method,8);a.writeUInt16LE(name.length,26);
 if(!i.descriptor){a.writeUInt32LE(c,14);a.writeUInt32LE(data.length,18);a.writeUInt32LE(i.bytes.length,22);}
 b.writeUInt32LE(0x02014b50);b.writeUInt16LE(20,4);b.writeUInt16LE(20,6);b.writeUInt16LE(flag,8);b.writeUInt16LE(method,10);b.writeUInt32LE(c,16);b.writeUInt32LE(data.length,20);b.writeUInt32LE(i.bytes.length,24);b.writeUInt16LE(name.length,28);b.writeUInt32LE(offset,42);
 const desc=Buffer.alloc(i.descriptor?16:0);if(i.descriptor){desc.writeUInt32LE(0x08074b50);desc.writeUInt32LE(c,4);desc.writeUInt32LE(data.length,8);desc.writeUInt32LE(i.bytes.length,12);}
 local.push(a,name,data,desc);central.push(b,name);offset+=a.length+name.length+data.length+desc.length;
 }
 const c=Buffer.concat(central),e=Buffer.alloc(22);e.writeUInt32LE(0x06054b50);e.writeUInt16LE(items.length,8);e.writeUInt16LE(items.length,10);e.writeUInt32LE(c.length,12);e.writeUInt32LE(offset,16);return Buffer.concat([...local,c,e]);
}
const file=(bytes:Buffer,name="final.zip")=>new File([new Uint8Array(bytes)],name);
const items=[{name:"oferta.txt",bytes:text("Oferta cenowa test"),deflate:true,descriptor:true},{name:"polisa.txt",bytes:text("Polisa aktualna")}];
const actor="10000000-0000-4000-8000-000000000099",at="2026-12-26T01:00:00.000Z",deadline="2027-01-05T08:00:00.000Z";
const docs:SwzDoc[]=[{id:"10000000-0000-4000-8000-000000000001",title:"SWZ.pdf",source_url:"https://example.test",version:1,created_at:at,content_excerpt:"[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; test]\n[Strona 1]\nDo oferty należy dołączyć formularz ofertowy.\n[Strona 2]\nDo oferty należy dołączyć polisę OC."}];
const g=generateSwzCandidates(docs),book=buildSwzTaskBook({documentKey:g.documentKey,offerAnchor:deadline,confirmed:true,tasks:g.candidates.map(c=>selectionFor(c,null,false))},docs,deadline,actor,at)!;
async function fixture(){const files=await inspectOfferFiles(items.map(i=>file(i.bytes,i.name))),zip=await inspectFinalZip(file(archive(items)),files);return {files,zip,revision:7,confirmed:true,signature:{status:"checked",basis:"Ręczna kontrola w programie podpisów"},tasks:Object.fromEntries(book.tasks.map((t,i)=>[t.id,{files:[files[i].id],formats:["txt"],formatBasis:"SWZ 5",contentConfirmed:true}])),fileReviews:Object.fromEntries(files.map(f=>[f.id,{validity:"not_required",validUntil:"",validityBasis:"Ręczna kontrola"}]))};}
describe("final offer ZIP",()=>{
 it("inspects deflate and stored entries, data descriptor, CRC and exact SHA; archive order affects ZIP but not members",async()=>{
 const x=await fixture();expect(x.zip.members).toHaveLength(2);expect(x.zip.sha256).toMatch(/^[a-f0-9]{64}$/);const reordered=await inspectFinalZip(file(archive([...items].reverse())),x.files);expect(reordered.sha256).not.toBe(x.zip.sha256);expect(reordered.members).toEqual([...x.zip.members].reverse());
 });
 it("fails closed on changed bytes, extra files, traversal, encrypted, damaged CRC and non-ZIP",async()=>{
 const x=await fixture(),bad=[archive([{...items[0],bytes:text("Oferta cenowa TEST")},items[1]]),archive([...items,{name:"other.txt",bytes:text("a")}]),archive([{...items[0],name:"../oferta.txt"},items[1]]),text("oops")];
 const encrypted=archive(items);encrypted.writeUInt16LE(encrypted.readUInt16LE(6)|1,6);bad.push(encrypted);
 const changed=archive(items);changed[30+items[0].name.length+2]^=1;bad.push(changed);
 for(const bytes of bad)await expect(inspectFinalZip(file(bytes),x.files)).rejects.toThrow();
 });
 it("recalculates audited manifest binding and rejects stale revision, missing signature, unknown formats and swapped members",async()=>{
 const x=await fixture(),r=buildFreezeRecord(x,book,7,actor,at)!;expect(r.revision).toBe(7);expect(r.zip).toEqual(x.zip);expect(readFreezeHistory({[PACKAGE_FREEZE_KEY]:[r]})).toEqual([r]);expect(freezeCurrent(r,book,7,0,Date.parse(at))).toBe(true);
 expect(freezeCurrent(r,book,8,0,Date.parse(at))).toBe(false);expect(freezeCurrent(r,book,7,1,Date.parse(at))).toBe(false);expect(freezeCurrent(r,book,7,0,Date.parse(deadline))).toBe(false);
 for(const bad of [{...x,revision:8},{...x,confirmed:false},{...x,signature:{status:"checked",basis:""}},{...x,tasks:{}},{...x,fileReviews:{}},{...x,files:[x.files[0],x.files[0]]},{...x,zip:{...x.zip,members:[{...x.zip.members[0],sha256:"f".repeat(64)},x.zip.members[1]]}}])expect(buildFreezeRecord(bad,book,7,actor,at)).toBeNull();
 expect(readFreezeHistory({[PACKAGE_FREEZE_KEY]:Array(11).fill(r)})).toBeNull();
 });
});
