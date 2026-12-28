export type SourceAnswer={number:number;excerpt:string;impact:string};
export type ClarificationSource={format:"tenderloop-clarification-source-v1";reference:string;externalId:string;procedureUrl:string;sourceProcedureUrl:string;sourceFile:string;sourceUrl:string;sourceSha256:string;sourceDate:string;items:SourceAnswer[]};
type Identity={external_id?:string|null;procedure_url?:string|null;reference?:string|null};
type Existing={id:string;detail:unknown};
const bag=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const text=(x:unknown,max:number):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=max;
const exactKeys=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).sort().join("|")===keys.sort().join("|");
const notice=/^\d{4}\/BZP \d{8}\/01$/;
const safeUrl=(x:unknown)=>{
 if(!text(x,500))return null;
 try{const u=new URL(x);if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.port)return null;return u.href===x?u:null;}catch{return null;}
};
const procedure=(x:unknown)=>{
 const u=safeUrl(x);if(!u)return null;
 return (u.hostname==="platformazakupowa.pl"&&/^\/transakcja\/\d+$/.test(u.pathname))||(u.hostname==="ezamowienia.gov.pl"&&/^\/mp-client\/search\/list\/ocds-148610-[a-f0-9-]{36}$/i.test(u.pathname))?u.href:null;
};
const sourceLink=(x:unknown)=>{
 const u=safeUrl(x);if(!u)return null;
 return u.hostname==="platformazakupowa.pl"&&/^\/file\/get_new\/[a-f0-9]{32}\.pdf$/i.test(u.pathname)?u.href:null;
};
export const canonicalTranscript=(x:string)=>x.normalize("NFC").replace(/\s+/gu," ").trim();
const markers=/(?:^|\n)[ \t]*(PYTANIE NR|ODPOWIED[ŹZ] NA PYTANIE NR)[ \t]+(\d{1,4})[ \t]*[:.]?[ \t]*(?=\r?\n|$)/giu;
export function parseNumberedAnswer(excerpt:string){
 const normalized=excerpt.replace(/\r\n?/g,"\n").replace(/\f/g,"\n").trim(),m=[...normalized.matchAll(markers)];
 if(m.length!==2||m[0].index!==0||!/^PYTANIE NR$/i.test(m[0][1])||!/^ODPOWIED[ŹZ] NA PYTANIE NR$/i.test(m[1][1])||m[0][2]!==m[1][2])return null;
 const n=Number(m[0][2]);if(!Number.isInteger(n)||n<1||n>9999)return null;
 const question=normalized.slice(m[0][0].length,m[1].index).trim(),answer=normalized.slice(m[1].index!+m[1][0].length).trim();
 return question&&answer?{number:n,question,answer,excerpt:normalized}:null;
}
export function parseClarificationSource(value:unknown,identity:Identity):ClarificationSource|null{
 if(!bag(value)||!exactKeys(value,["format","reference","externalId","procedureUrl","sourceProcedureUrl","sourceFile","sourceUrl","sourceSha256","sourceDate","items"])||value.format!=="tenderloop-clarification-source-v1"||!text(value.reference,250)||!text(value.externalId,30)||!notice.test(value.externalId)||!procedure(value.procedureUrl)||!procedure(value.sourceProcedureUrl)||!sourceLink(value.sourceUrl)||new URL(String(value.sourceProcedureUrl)).hostname!==new URL(String(value.sourceUrl)).hostname||!text(value.sourceFile,200)||!value.sourceFile.toLowerCase().endsWith(".pdf")||/[/\\\x00-\x1f]/u.test(value.sourceFile)||typeof value.sourceSha256!=="string"||!/^[a-f0-9]{64}$/.test(value.sourceSha256)||typeof value.sourceDate!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value.sourceDate)||!Number.isFinite(Date.parse(value.sourceDate))||new Date(Date.parse(value.sourceDate)).toISOString().slice(0,10)!==value.sourceDate||!Array.isArray(value.items)||value.items.length<1||value.items.length>50)return null;
 const ext=identity.external_id,stored=procedure(identity.procedure_url),provided=procedure(value.procedureUrl);
 if(!(ext===value.externalId||stored===provided)||ext&&notice.test(ext)&&ext!==value.externalId||stored&&new URL(stored).hostname===new URL(provided!).hostname&&stored!==provided)return null;
 const seen=new Set<number>(),items:SourceAnswer[]=[];let total=0;
 for(const raw of value.items){
  if(!bag(raw)||!exactKeys(raw,["number","excerpt","impact"])||!Number.isInteger(raw.number)||!text(raw.excerpt,18000)||!text(raw.impact,3000))return null;
  const parsed=parseNumberedAnswer(raw.excerpt);
  if(!parsed||parsed.number!==raw.number||seen.has(parsed.number))return null;
  total+=parsed.excerpt.length+raw.impact.length;
  if(total>220000)return null;
  seen.add(parsed.number);items.push({number:parsed.number,excerpt:parsed.excerpt,impact:raw.impact.trim()});
 }
 return {...value,items} as ClarificationSource;
}
export type SourceAnswerState={number:number;state:"new"|"existing"|"conflict";existingIds:string[]};
export function planClarificationSource(source:ClarificationSource,existing:readonly Existing[]):SourceAnswerState[]{
 return source.items.map(item=>{
  const related=existing.flatMap(row=>{
    if(!bag(row.detail))return [];
    const detail=row.detail;
    if(detail.source_url!==source.sourceUrl&&detail.source_url!==source.sourceProcedureUrl&&detail.source_sha256!==source.sourceSha256)return [];
    const parsed=typeof detail.excerpt==="string"?parseNumberedAnswer(detail.excerpt):null;
    const sameText=typeof detail.excerpt==="string"&&canonicalTranscript(detail.excerpt)===canonicalTranscript(item.excerpt);
    const titleNumber=typeof detail.title==="string"?detail.title.match(/odpowied[źz]\s+nr\.?\s*(\d{1,4})(?!\d)/iu)?.[1]:undefined;
    const n=detail.source_question_number??parsed?.number??(sameText?item.number:titleNumber?Number(titleNumber):null);
    if(n!==item.number)return [];
    return [{id:row.id,exact:sameText&&(!detail.source_sha256||detail.source_sha256===source.sourceSha256)}];
  });
  return {number:item.number,state:related.length===0?"new":related.length===1&&related[0].exact?"existing":"conflict",existingIds:related.map(x=>x.id)};
 });
}
