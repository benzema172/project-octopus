import {createReadStream} from "node:fs";
import {createHash} from "node:crypto";
import {createGunzip} from "node:zlib";
import {Readable} from "node:stream";
import {SaxesParser} from "saxes";
const MAX_COMPRESSED=40_000_000, MAX_UNCOMPRESSED=400_000_000, MAX_XML=24_000_000, MAX_MEMBERS=8000, MAX_DEPTH=96;
const NAMES={cbc:"urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",cac:"urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",ext:"urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2",efac:"http://data.europa.eu/p27/eforms-ubl-extension-aggregate-components/1",efbc:"http://data.europa.eu/p27/eforms-ubl-extension-basic-components/1",efext:"http://data.europa.eu/p27/eforms-ubl-extensions/1"};
const NS=Object.fromEntries(Object.entries(NAMES).map(([k,v])=>[v,k]));
const pubId=/^\d{1,9}-\d{4}$/;
export function canonicalPublicationId(v){return typeof v==="string"&&pubId.test(v)&&!/^0+-/.test(v)?v.replace(/^0+(?=\d)/,""):null;}
const issueDate=/^\d{4}-\d{2}-\d{2}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const unique=a=>[...new Set(a)];
function dateOk(s){return issueDate.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;}
function validDeadline(day,time){const m=/^(\d{4}-\d{2}-\d{2})([+-]\d{2}:\d{2}|Z)?$/.exec(day);
 if(!m||!dateOk(m[1])||!/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:[+-]\d{2}:\d{2}|Z)$/.test(time))return null;
 const tz=time.slice(8);const validOffset=v=>v==="Z"||/^[+-](?:0[0-9]|1[0-3]):[0-5][0-9]$|^[+-]14:00$/.test(v);
 if(!validOffset(tz)||(m[2]&&(!validOffset(m[2])||m[2]!==tz)))return null;
 const n=Date.parse(m[1]+"T"+time);return Number.isFinite(n)?new Date(n).toISOString():null;}
function langPick(list){return list.find(x=>x.lang==="POL")?.value??list[0]?.value??"";}
export function parseNotice(data,expected){
 if(!Buffer.isBuffer(data)||data.length>MAX_XML)throw Error("XML limit");
 const p=new SaxesParser({xmlns:true}), stack=[];
 let root,publication="",date="",gazette="",form="",changed="",procedure="",changedSeen=false;
 const titles=[],desc=[],cpv=[],cities=[],nuts=[],buyers=[],orgs=new Map(),lots=new Map(),values=[];
 const singleton=new Set();let descriptionTruncated=false;
 const once=(key,value)=>{if(singleton.has(key))throw Error("duplicate "+key);singleton.add(key);return value;};
 let lot=0,orgId="",orgNames=[],currentLot=null,ctxLoc=null;
 const cap=(xs,value,max=512)=>{if(xs.length>=max)throw Error("field count limit");xs.push(value)};
 p.on("doctype",()=>{throw Error("DTD prohibited")});p.on("error",e=>{throw e});
 p.on("opentag",tag=>{
  if(stack.length>=MAX_DEPTH)throw Error("XML depth");
  if(!stack.length){root=tag.local;if(tag.uri!==`urn:oasis:names:specification:ubl:schema:xsd:${root}-2`||!["ContractNotice","ContractAwardNotice","PriorInformationNotice","QualificationApplicationResponse","Notice"].includes(root))throw Error("unknown root");}
  const seg=(NS[tag.uri]??(stack.length?"other":"root"))+":"+tag.local;
  const parent=stack.at(-1);const path=!parent||stack.length===1?seg:parent.path+"/"+seg;
  const frame={seg,path,t:"",truncated:false,attrs:Object.fromEntries(Object.entries(tag.attributes).filter(([,v])=>v.uri==="").map(([,v])=>[v.local,v.value]))};
  stack.push(frame);
  if(path==="cac:ProcurementProjectLot"){if(lot>=512)throw Error("lot limit");currentLot={dates:[],times:[],city:[],nuts:[]};lots.set(++lot,currentLot);}
  if(path==="ext:UBLExtensions/ext:UBLExtension/ext:ExtensionContent/efext:EformsExtension/efac:Organizations/efac:Organization"){orgId="";orgNames=[];}
  if(path==="ext:UBLExtensions/ext:UBLExtension/ext:ExtensionContent/efext:EformsExtension/efac:Changes")changedSeen=once("change block",true);
  const proj=/^(?:cac:ProcurementProjectLot\/)?cac:ProcurementProject\/cac:RealizedLocation$/.test(path);
  if(proj)ctxLoc={city:[],nuts:[],isLot:path.startsWith("cac:ProcurementProjectLot")};
 });
 p.on("text",v=>{const f=stack.at(-1);if(f){if(f.t.length+v.length>24000)f.truncated=true;if(f.t.length<24000)f.t+=v.slice(0,24000-f.t.length)}});
 p.on("cdata",v=>{const f=stack.at(-1);if(f){if(f.t.length+v.length>24000)f.truncated=true;if(f.t.length<24000)f.t+=v.slice(0,24000-f.t.length)}});
 const e="ext:UBLExtensions/ext:UBLExtension/ext:ExtensionContent/efext:EformsExtension/";
 p.on("closetag",()=>{
  const f=stack.pop();if(!f)return;const {path,attrs}=f,value=f.t.trim();
  if(path===e+"efac:Publication/efbc:NoticePublicationID")publication=once("publication",value);
  if(path===e+"efac:Publication/efbc:PublicationDate")date=once("date",value);
  if(path===e+"efac:Publication/efbc:GazetteID")gazette=once("gazette",value);
  if(path===e+"efac:Changes/efbc:ChangedNoticeIdentifier")changed=once("changed",value);
  if(path==="cbc:NoticeTypeCode")form=once("notice type",attrs.listName??"");
  if(path==="cbc:ContractFolderID")procedure=once("procedure",value);
  if(path==="cac:ProcurementProject/cbc:Name"&&value){if(f.truncated)throw Error("title limit");cap(titles,{lang:attrs.languageID,value});}
  if(/^(?:cac:ProcurementProjectLot\/)?cac:ProcurementProject\/cbc:Description$/.test(path)&&value){if(f.truncated||value.length>4000)descriptionTruncated=true;cap(desc,{lang:attrs.languageID,value:value.slice(0,4000)});}
  if(/^(?:cac:ProcurementProjectLot\/)?cac:ProcurementProject\/cac:(?:Main|Additional)CommodityClassification\/cbc:ItemClassificationCode$/.test(path)&&attrs.listName==="cpv"&&/^\d{8}$/.test(value))cap(cpv,value);
  if(ctxLoc&&/^(?:cac:ProcurementProjectLot\/)?cac:ProcurementProject\/cac:RealizedLocation\/cac:Address\/cbc:CityName$/.test(path)&&value){if(f.truncated||value.length>200)throw Error("city limit");cap(ctxLoc.city,value);}
  if(ctxLoc&&/^(?:cac:ProcurementProjectLot\/)?cac:ProcurementProject\/cac:RealizedLocation\/cac:Address\/cbc:CountrySubentityCode$/.test(path)&&attrs.listName==="nuts"&&/^[A-Z0-9]{5}$/.test(value))cap(ctxLoc.nuts,value);
  if(ctxLoc&&/^(?:cac:ProcurementProjectLot\/)?cac:ProcurementProject\/cac:RealizedLocation$/.test(path)){
   for(const v of ctxLoc.city)cap(ctxLoc.isLot&&currentLot?currentLot.city:cities,v);for(const v of ctxLoc.nuts)cap(ctxLoc.isLot&&currentLot?currentLot.nuts:nuts,v);ctxLoc=null;
  }
  if(currentLot&&path==="cac:ProcurementProjectLot/cac:TenderingProcess/cac:TenderSubmissionDeadlinePeriod/cbc:EndDate")cap(currentLot.dates,value,10);
  if(currentLot&&path==="cac:ProcurementProjectLot/cac:TenderingProcess/cac:TenderSubmissionDeadlinePeriod/cbc:EndTime")cap(currentLot.times,value,10);
  if(path==="cac:ProcurementProjectLot")currentLot=null;
  if(path==="cac:ContractingParty/cac:Party/cac:PartyIdentification/cbc:ID"&&attrs.schemeName==="organization")cap(buyers,value);
  const op=e+"efac:Organizations/efac:Organization/efac:Company/";
  if(path===op+"cac:PartyIdentification/cbc:ID"&&attrs.schemeName==="organization"){if(orgId)throw Error("duplicate organization id");orgId=value;}
  if(path===op+"cac:PartyName/cbc:Name"&&value)cap(orgNames,{lang:attrs.languageID,value:value.slice(0,250)});
  if(path===e+"efac:Organizations/efac:Organization"&&orgId){if(orgs.has(orgId))throw Error("duplicate organization");orgs.set(orgId,langPick(orgNames));}
  if(path==="cac:ProcurementProject/cac:RequestedTenderTotal/cbc:EstimatedOverallContractAmount"&&attrs.currencyID==="PLN"&&/^\d+(?:\.\d+)?$/.test(value))cap(values,value);
 });
 // Fatal UTF-8 conversion, no entity resolution. Sax parser throws on malformed XML.
 p.write(new TextDecoder("utf-8",{fatal:true}).decode(data)).close();
 const id=canonicalPublicationId(publication);
 const declaredDay=/^(\d{4}-\d{2}-\d{2})(?:Z|[+-]\d{2}:\d{2})?$/.exec(date)?.[1];
 if(!id||id!==expected.id||!declaredDay||!dateOk(declaredDay)||!/^\d{3}\/\d{4}$/.test(gazette)||gazette.slice(4)!==declaredDay.slice(0,4)||id.slice(-4)!==declaredDay.slice(0,4)||(expected.gazette!==undefined&&gazette!==expected.gazette)||(expected.date!==undefined&&declaredDay!==expected.date))throw Error("publication identity mismatch");
 if(changedSeen)form="change";
 const allLots=[...lots.values()];
 const lotNuts=unique(allLots.flatMap(l=>l.nuts)),lotCities=unique(allLots.flatMap(l=>l.city));
 const performanceNuts=unique([...nuts,...lotNuts]);
 if(!["competition","change"].includes(form))return {id,form,performanceNuts,candidate:null};
 if(expected.nuts.length&&!expected.nuts.some(c=>performanceNuts.includes(c)))return {id,form,performanceNuts,candidate:null};
 const deadlines=allLots.map(l=>l.dates.length===1&&l.times.length===1?validDeadline(l.dates[0],l.times[0]):null);
 const deadline=deadlines.length&&deadlines.every(x=>x!==null&&x===deadlines[0])?deadlines[0]:null;
 const prior=canonicalPublicationId(changed);
 const title=langPick(titles);
 if(!title)throw Error("missing scoped title");
 return {id,form,performanceNuts,candidate:{id,printedId:publication,form,procedure:uuid.test(procedure)?procedure:null,prior,publicationDate:declaredDay,gazette,title,buyer:unique(buyers.map(x=>orgs.get(x)).filter(Boolean)).join("; "),cpv:unique(cpv),performanceNuts,cityProc:unique(cities),cityLots:lotCities,description:desc.filter(x=>x.lang==="POL").map(x=>x.value).slice(0,12).join("; "),descriptionTruncated:descriptionTruncated||desc.filter(x=>x.lang==="POL").length>12,officialPlacesComplete:allLots.length?allLots.every(l=>l.city.length>0):cities.length>0,deadline,lotCount:allLots.length,lotDeadlineConflict:deadlines.length>0&&deadline===null,estimatedValuePln:values.length===1&&Number.isFinite(Number(values[0]))?Number(values[0]):null}};
}
function octal(buf){const t=buf.toString("ascii").replace(/\0.*$/,"").trim();if(!/^[0-7]+$/.test(t))throw Error("non-octal tar field");return parseInt(t,8)}
function parseHeader(b){const expected=octal(b.subarray(148,156));let actual=0;for(let i=0;i<512;i++)actual+=i>=148&&i<156?32:b[i];if(actual!==expected)throw Error("tar checksum");
 const name=b.subarray(0,100).toString("utf8").replace(/\0.*$/,""),prefix=b.subarray(345,500).toString("utf8").replace(/\0.*$/,"");
 return {name:prefix?prefix+"/"+name:name,size:octal(b.subarray(124,136)),type:b[156]};}
export async function inspectArchive(source,expected){
 if(!dateOk(expected.date)||!/^\d{3}\/\d{4}$/.test(expected.gazette)||!Array.isArray(expected.nuts)||!expected.nuts.length||expected.nuts.some(x=>!/^PL[A-Z0-9]{3}$/.test(x)))throw Error("invalid expected scope");
 const [issue,year]=expected.gazette.split("/");if(year!==expected.date.slice(0,4))throw Error("issue year mismatch");
 const folder=expected.date.replaceAll("-","")+"_"+Number(issue), hash=createHash("sha256");
 let compressed=0,uncompressed=0,buf=Buffer.alloc(0),part=null,zero=0,count=0,bytes=0;
 const ids=new Set(),forms=Object.create(null),candidates=[],seenNames=new Set();const start=Date.now();
 const input=Readable.from((async function*(){for await(const chunk of source){const b=Buffer.from(chunk);compressed+=b.length;if(compressed>MAX_COMPRESSED)throw Error("compressed archive limit");hash.update(b);yield b;}})());
 const gzip=createGunzip();input.on("error",e=>gzip.destroy(e));input.pipe(gzip);
 try{for await(const chunk of gzip){
  if(Date.now()-start>60_000)throw Error("archive processing time limit");uncompressed+=chunk.length;if(uncompressed>MAX_UNCOMPRESSED)throw Error("decompressed archive limit");buf=Buffer.concat([buf,chunk]);
  while(true){
   if(part){
    // Accumulate exactly one bounded member into its allocated buffer.
    // Avoid repeatedly concatenating a 20 MB XML member at every gzip chunk.
    if(!buf.length)break;
    const take=Math.min(buf.length,part.padded-part.offset);
    if(part.offset<part.size)buf.copy(part.data,part.offset,0,Math.min(take,part.size-part.offset));
    part.offset+=take;buf=buf.subarray(take);
    if(part.offset<part.padded)continue;
    const parsed=parseNotice(part.data,{...expected,id:part.id});
    if(ids.has(parsed.id))throw Error("duplicate notice");ids.add(parsed.id);forms[parsed.form]=(forms[parsed.form]??0)+1;
    if(parsed.candidate)candidates.push(parsed.candidate);part=null;continue;
   }
   if(buf.length<512)break;const head=buf.subarray(0,512);buf=buf.subarray(512);
   if(head.every(x=>x===0)){zero++;continue;}if(zero)throw Error("data after tar terminator");
   const item=parseHeader(head);if(item.type===53&&item.size===0&&item.name.replace(/\/$/,"")===folder)continue;
   const match=new RegExp("^"+folder+"/(\\d{8})_"+year+"\\.xml$").exec(item.name);
   if(!match||!(item.type===0||item.type===48)||item.size<=0||item.size>MAX_XML||seenNames.has(item.name))throw Error("unexpected tar member");
   if(++count>MAX_MEMBERS)throw Error("member limit");seenNames.add(item.name);bytes+=item.size;
   part={...item,id:canonicalPublicationId(match[1]+"-"+year),padded:Math.ceil(item.size/512)*512,data:Buffer.allocUnsafe(item.size),offset:0};
  }
 }
 if(part||zero<2||buf.length!==0||!count||ids.size!==count)throw Error("incomplete tar archive");
 return {sha256:hash.digest("hex"),compressed,uncompressed,xmlBytes:bytes,validated:count,forms,candidates};
 }finally{input.destroy();gzip.destroy();}
}
export const openArchive=path=>createReadStream(path);
