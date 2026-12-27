import {officeContainer} from "./offer-package-audit";
import {RMS_FILE_BYTES,RMS_EXPANDED_BYTES,RMS_ROWS,parseRmsTable} from "./licensed-rms";
const bad=():never=>{throw Error("Nieobsługiwany lub niebezpieczny XLSX. Zapisz jeden jawny arkusz wartości A:E, bez formuł, ukrytych komórek, makr i połączeń zewnętrznych.");};
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc(b:Uint8Array){let c=0xffffffff;for(const x of b)c=crcTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
async function inflate(b:Uint8Array,size:number){
 const result=new Uint8Array(size);
 const reader=new Blob([new Uint8Array(b)]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
 let offset=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.length>size)bad();result.set(value,offset);offset+=value.length;}if(offset!==size)bad();return result;}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
/** Before SheetJS expands the workbook, verify the actual expanded bytes, lengths, CRC and XML policy. */
async function preflight(buffer:ArrayBuffer){
 const b=new Uint8Array(buffer);if(b.length>RMS_FILE_BYTES||officeContainer(b)!=="xlsx")bad();
 const v=new DataView(buffer),u16=(p:number)=>v.getUint16(p,true),u32=(p:number)=>v.getUint32(p,true);
 let e=-1;for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===b.length){e=i;break;}
 if(e<0||u16(e+10)>80)bad();
 let p=u32(e+16),total=0;const parts:{name:string;start:number;end:number;size:number;crc:number;method:number}[]=[];
 const decoder=new TextDecoder("utf-8",{fatal:true});
 for(let i=0;i<u16(e+10);i++){
  const n=u16(p+28),name=decoder.decode(b.subarray(p+46,p+46+n)),size=u32(p+24),local=u32(p+42),start=local+30+u16(local+26)+u16(local+28),end=start+u32(p+20),method=u16(p+10);
  if(!/\.(?:xml|rels)$/i.test(name)||/externalLinks|embeddings|connections|queryTables|vba|pivotCache|customXml|activeX|drawing/i.test(name)||size>RMS_EXPANDED_BYTES||(total+=size)>RMS_EXPANDED_BYTES)bad();
  parts.push({name,start,end,size,crc:u32(p+16),method});p+=46+n+u16(p+30)+u16(p+32);
 }
 for(const part of parts){
  const packed=b.subarray(part.start,part.end),data=part.method===0?packed:await inflate(packed,part.size);
  if(data.length!==part.size||crc(data)!==part.crc)bad();
  const xml=decoder.decode(data);
  if(/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(xml)||/<!DOCTYPE|<!ENTITY|TargetMode\s*=\s*["']External["']|<(?:\w+:)?(?:f|definedName|mergeCell|hyperlink|oleObject|externalReference)(?:\s|\/?>)|\bhidden\s*=\s*["'](?:1|true)["']|\bstate\s*=\s*["'](?:hidden|veryHidden)["']/i.test(xml))bad();
 }
}
export async function parseRmsXlsx(bytes:ArrayBuffer,decimal:"comma"|"dot"){
 await preflight(bytes);
 const {read,utils}=await import("xlsx");
 const wb=read(bytes,{type:"array",sheetRows:RMS_ROWS+2,bookVBA:false,cellFormula:true,cellDates:true,cellStyles:true});
 if(wb.SheetNames.length!==1||wb.Workbook?.Sheets?.some(x=>x.Hidden))bad();
 const name=wb.SheetNames[0],sheet=wb.Sheets[name];
 if(!name||!sheet?.["!ref"]||sheet["!merges"]?.length||sheet["!rows"]?.some(r=>r?.hidden)||sheet["!cols"]?.some(c=>c?.hidden))bad();
 const range=utils.decode_range(sheet["!fullref"]??sheet["!ref"]!);
 if(range.s.r!==0||range.s.c!==0||range.e.c!==4||range.e.r<1||range.e.r>RMS_ROWS)bad();
 const rows:(string|number)[][]=[];
 for(let r=0;r<=range.e.r;r++){
  const line:(string|number)[]=[];
  for(let c=0;c<5;c++){
   const cell=sheet[utils.encode_cell({r,c})];
   if(!cell||cell.f||cell.F||cell.l||!["s","str","n"].includes(cell.t??"")||!(typeof cell.v==="string"||typeof cell.v==="number")||typeof cell.v==="number"&&c!==4)bad();
   line.push(typeof cell.v==="string"?cell.v.trim():cell.v as number);
  }rows.push(line);
 }
 return {sheet:name,rows:parseRmsTable(rows,decimal)};
}
