import {validateDrawingLabels,type DrawingCostRow,type DrawingEstimateIndex,type DrawingLabel,type DrawingPageEvidence} from './drawing-estimate-links';
import {OCR_MIN_REVIEW_CONFIDENCE,validDrawingOcrProvenance} from './drawing-ocr-layout';
import type {PdfGeometry} from './pdf-page-compare';
import type {LocalDocumentPassage} from './local-document-semantic';
export const PROJECT_LINK_KIND='project_scope_link_reviewed_v1',PROJECT_UNLINK_KIND='project_scope_link_revoked_v1';
export const PROJECT_LINK_EVENT_LIMIT=800,PROJECT_LINK_ACTIVE_LIMIT=400,PROJECT_DOCUMENT_LIMIT=75,PROJECT_LINK_BODY_LIMIT=20_000;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const text=(x:unknown,min:number,max:number):x is string=>typeof x==='string'&&x.trim().length>=min&&x.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(x);
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const number=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const hex=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const projectLinkUuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
export type DocVersion={id:string;version?:number|string|null;created_at?:string|null};
/** Stable version set shared by case UI and route; no hidden ordering or title collisions. */
export function projectDocumentKey(documents:readonly DocVersion[]):string|null{
 if(documents.length>=PROJECT_DOCUMENT_LIMIT)return null;
 const ids=new Set<string>(),values=[];
 for(const d of documents){
  if(!projectLinkUuid(d.id)||ids.has(d.id)||!(typeof d.version==='number'||typeof d.version==='string'&&/^\d+$/.test(d.version))||!integer(Number(d.version),0,1e9)||!text(d.created_at,1,80)||!Number.isFinite(Date.parse(d.created_at)))return null;
  ids.add(d.id);values.push([d.id,Number(d.version),new Date(d.created_at).toISOString()] as const);
 }
 return JSON.stringify(values.sort((a,b)=>a[0].localeCompare(b[0])));
}
export type LinkRow=Pick<DrawingCostRow,'id'|'label'|'reference'|'documentRevision'|'unit'|'quantity'|'origin'|'variants'>;
export function linkRow(row:DrawingCostRow):LinkRow{return {id:row.id,label:row.label,reference:row.reference,documentRevision:row.documentRevision,unit:row.unit,quantity:row.quantity,origin:row.origin,variants:[...row.variants].sort()};}
export function readLinkRow(x:unknown):LinkRow|null{
 if(!object(x)||!exact(x,['id','label','reference','documentRevision','unit','quantity','origin','variants'])||!text(x.id,1,128)||!text(x.label,1,250)||!(x.reference===null||text(x.reference,0,500))||!(x.documentRevision===null||text(x.documentRevision,0,500))||
  !text(x.unit,1,24)||!number(x.quantity,0,1e12)||!['boq','design','added'].includes(String(x.origin))||!Array.isArray(x.variants)||!x.variants.length||x.variants.length>3||new Set(x.variants).size!==x.variants.length||!x.variants.every(v=>['boq','design','full'].includes(v)))return null;
 return {id:x.id,label:x.label,reference:x.reference as string|null,documentRevision:x.documentRevision as string|null,unit:x.unit,quantity:x.quantity,origin:x.origin as LinkRow['origin'],variants:[...x.variants].sort()};
}
export const sameLinkRow=(a:LinkRow,b:DrawingCostRow)=>JSON.stringify(a)===JSON.stringify(linkRow(b));
export type DrawingLinkSource={kind:'pdf_text'|'pdf_ocr';sha256:string;name:string;page:number;total:number;geometry:PdfGeometry;label:DrawingLabel};
export type ExcerptLinkSource={kind:'stored_excerpt';documentId:string;title:string;version:number|null;quote:string;offset:number;pageLabel:number|null};
export type ProjectLinkSource=DrawingLinkSource|ExcerptLinkSource;
export function drawingLinkSource(page:Pick<DrawingPageEvidence,'sha256'|'name'|'page'|'total'|'geometry'>,label:DrawingLabel):DrawingLinkSource{
 return {kind:label.ocr?'pdf_ocr':'pdf_text',sha256:page.sha256,name:page.name,page:page.page,total:page.total,geometry:page.geometry,label};
}
export function excerptLinkSource(p:LocalDocumentPassage):ExcerptLinkSource{
 return {kind:'stored_excerpt',documentId:p.documentId,title:p.title,version:p.version,quote:p.quote,offset:p.offset,pageLabel:p.pageLabel??null};
}
export function readProjectLinkSource(raw:unknown):ProjectLinkSource|null{
 if(!object(raw))return null;
 if(raw.kind==='pdf_text'||raw.kind==='pdf_ocr'){
  if(!exact(raw,['kind','sha256','name','page','total','geometry','label'])||!hex(raw.sha256)||!text(raw.name,1,250)||!integer(raw.total,1,200)||!integer(raw.page,1,raw.total)||!object(raw.geometry)||!object(raw.label))return null;
  const g=raw.geometry;
  if(!exact(g,['originalWidth','originalHeight','width','height'])||!number(g.originalWidth,1,20000)||!number(g.originalHeight,1,20000)||!integer(g.width,1,4096)||!integer(g.height,1,4096)||g.width*g.height>4_000_000||Math.abs(g.width*g.originalHeight-g.height*g.originalWidth)>g.originalWidth+g.originalHeight)return null;
  if(!exact(raw.label,raw.kind==='pdf_ocr'?['text','start','end','x','y','w','h','ocr']:['text','start','end','x','y','w','h']))return null;
  if(raw.kind==='pdf_ocr'&&(!validDrawingOcrProvenance(raw.label.ocr)||raw.label.ocr.confidence<OCR_MIN_REVIEW_CONFIDENCE))return null;
  const geometry={originalWidth:g.originalWidth,originalHeight:g.originalHeight,width:g.width,height:g.height};
  const valid=validateDrawingLabels({status:'ready',labels:[raw.label]},geometry);
  if(valid.status!=='ready'||valid.labels.length!==1)return null;
  const l=valid.labels[0],label:DrawingLabel={text:l.text,start:l.start,end:l.end,x:l.x,y:l.y,w:l.w,h:l.h,...(l.ocr?{ocr:{engine:l.ocr.engine,line:l.ocr.line,confidence:l.ocr.confidence,rotation:l.ocr.rotation}}:{})};
  return {kind:raw.kind,sha256:raw.sha256,name:raw.name,page:raw.page,total:raw.total,geometry,label};
 }
 if(raw.kind==='stored_excerpt'){
  if(!exact(raw,['kind','documentId','title','version','quote','offset','pageLabel'])||!projectLinkUuid(raw.documentId)||!text(raw.title,1,300)||!(raw.version===null||integer(raw.version,0,1e9))||!text(raw.quote,5,400)||!integer(raw.offset,0,20000)||raw.offset+raw.quote.length>20000||!(raw.pageLabel===null||integer(raw.pageLabel,1,200)))return null;
  return {kind:'stored_excerpt',documentId:raw.documentId,title:raw.title,version:raw.version as number|null,quote:raw.quote,offset:raw.offset,pageLabel:raw.pageLabel as number|null};
 }
 return null;
}
export type ReviewedProjectLink={schema:1;revision:number;documentDigest:string;row:LinkRow;source:ProjectLinkSource;verification:'user_reviewed'};
export function readReviewedProjectLink(x:unknown):ReviewedProjectLink|null{
 if(!object(x)||!exact(x,['schema','revision','documentDigest','row','source','verification'])||x.schema!==1||!integer(x.revision,1,1e9)||!hex(x.documentDigest)||x.verification!=='user_reviewed')return null;
 const row=readLinkRow(x.row),source=readProjectLinkSource(x.source);if(!row||!source)return null;
 return {schema:1,revision:x.revision,documentDigest:x.documentDigest,row,source,verification:'user_reviewed'};
}
/** The drawing text is locally attested by the reviewer, never advertised as independently verified by the server.
 * Stored excerpt is checked against the exact currently available quoted passage. */
export function reviewProjectLink(proposal:unknown,index:DrawingEstimateIndex,documentKey:string|null,documentDigest:string,passages:readonly LocalDocumentPassage[]):ReviewedProjectLink|null{
 if(!object(proposal)||!exact(proposal,['revision','documentKey','row','source','confirmed'])||!documentKey||proposal.documentKey!==documentKey||!hex(documentDigest)||proposal.confirmed!==true||!index.valid||!index.revision||proposal.revision!==index.revision)return null;
 const supplied=readLinkRow(proposal.row),source=readProjectLinkSource(proposal.source);
 const row=supplied&&index.rows.find(r=>r.id===supplied.id);
 if(!supplied||!source||!row||!sameLinkRow(supplied,row))return null;
 if(source.kind==='stored_excerpt'&&!passages.some(p=>JSON.stringify(excerptLinkSource(p))===JSON.stringify(source)))return null;
 return {schema:1,revision:index.revision,documentDigest,row:linkRow(row),source,verification:'user_reviewed'};
}
// One logical edge per exact case revision, document set, source position and row ID. No summed quantities.
export function projectLinkIdentity(link:ReviewedProjectLink):string{
 const s=link.source;
 return JSON.stringify([link.revision,link.documentDigest,link.row.id,s.kind,...(s.kind==='stored_excerpt'?[s.documentId,s.offset,s.quote.length]:s.kind==='pdf_text'?[s.sha256,s.page,s.label.start,s.label.end]:[s.sha256,s.page,s.label.ocr?.engine,s.label.ocr?.rotation,s.label.ocr?.line,s.label.start,s.label.end])]);
}
export function sameProjectLink(a:ReviewedProjectLink,b:ReviewedProjectLink){return JSON.stringify(a)===JSON.stringify(b);}
export type ProjectLinkEvent={id:string;kind:string;detail:unknown;created_at:string};
export type StoredProjectLink={id:string;createdAt:string;link:ReviewedProjectLink;generation:number;status:'current'|'stale'};
export function readProjectLinkEvents(events:readonly ProjectLinkEvent[],index:DrawingEstimateIndex,documentDigest:string|null,passages?:readonly LocalDocumentPassage[]){
 const saves=new Map<string,{id:string;createdAt:string;link:ReviewedProjectLink;generation:number}>(),revoked=new Set<string>();let invalid=0;
 const partial=events.length>PROJECT_LINK_EVENT_LIMIT;
 const seen=new Set<string>();
 for(const e of events.slice(0,PROJECT_LINK_EVENT_LIMIT)){
  if(!projectLinkUuid(e.id)||seen.has(e.id)||!text(e.created_at,1,80)||!Number.isFinite(Date.parse(e.created_at))||!object(e.detail)){invalid++;continue;}
  seen.add(e.id);
  if(e.kind===PROJECT_LINK_KIND){
   const l=readReviewedProjectLink(e.detail.link);
   if(!exact(e.detail,['link','generation'])||!l||!integer(e.detail.generation,1,PROJECT_LINK_EVENT_LIMIT)){invalid++;continue;}
   saves.set(e.id,{id:e.id,createdAt:e.created_at,link:l,generation:e.detail.generation});
  }else if(e.kind===PROJECT_UNLINK_KIND&&exact(e.detail,['targetId'])&&projectLinkUuid(e.detail.targetId)&&!revoked.has(e.detail.targetId))revoked.add(e.detail.targetId);
  else invalid++;
 }
 for(const id of revoked)if(!saves.has(id))invalid++;
 type Saved={id:string;createdAt:string;link:ReviewedProjectLink;generation:number};
 const groups=new Map<string,Saved[]>();
 for(const x of saves.values()){const key=projectLinkIdentity(x.link),list=groups.get(key)??[];list.push(x);groups.set(key,list);}
 const links:StoredProjectLink[]=[];const history=new Map<string,number>();
 const currentRows=new Map(index.rows.map(r=>[r.id,r]));
 for(const [key,list] of groups){
  list.sort((a,b)=>a.generation-b.generation);
  if(list.some((x,i)=>x.generation!==i+1||i>0&&!revoked.has(list[i-1].id))){invalid++;continue;}
  const last=list[list.length-1];history.set(key,last.generation);
  if(revoked.has(last.id))continue;
  const row=currentRows.get(last.link.row.id);
  const current=index.valid&&index.revision===last.link.revision&&documentDigest===last.link.documentDigest&&!!row&&sameLinkRow(last.link.row,row)&&(last.link.source.kind!=='stored_excerpt'||!!passages?.some(p=>JSON.stringify(excerptLinkSource(p))===JSON.stringify(last.link.source)));
  links.push({...last,status:current?'current':'stale'});
 }
 links.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)||a.id.localeCompare(b.id));
 return {links,history,partial,invalid,writable:!partial&&invalid===0&&events.length<PROJECT_LINK_EVENT_LIMIT};
}
export type ProjectLinkList={links:StoredProjectLink[];revision:number;documentKey:string|null;partial:boolean;invalid:number;writable:boolean};
export function exactDrawingSource(source:DrawingLinkSource,page:Pick<DrawingPageEvidence,'sha256'|'page'|'total'|'geometry'>,label:DrawingLabel){
 return source.sha256===page.sha256&&source.page===page.page&&source.total===page.total&&(['width','height','originalWidth','originalHeight'] as const).every(k=>source.geometry[k]===page.geometry[k])&&(['text','start','end','x','y','w','h'] as const).every(k=>source.label[k]===label[k])&&source.kind===(label.ocr?'pdf_ocr':'pdf_text')&&(!source.label.ocr&&!label.ocr||!!source.label.ocr&&!!label.ocr&&(['engine','line','confidence','rotation'] as const).every(k=>source.label.ocr?.[k]===label.ocr?.[k]));
}
export function currentProjectLinks(list:ProjectLinkList|null,revision:number,documentKey:string){
 return list&&list.revision===revision&&list.documentKey===documentKey&&!list.partial&&!list.invalid?list.links.filter(l=>l.status==='current'):[];
}

/** A session raster is only a shortcut to an already reviewed exact source.
 * Never reopen an obsolete document set, page, or unconfirmed extraction. */
export function cachedReviewedDrawingPage(list:ProjectLinkList|null,revision:number,documentKey:string,requested:DrawingLinkSource|null|undefined,pages:readonly DrawingPageEvidence[]):DrawingPageEvidence|undefined{
 if(!requested||!currentProjectLinks(list,revision,documentKey).some(l=>l.link.source.kind!=="stored_excerpt"&&exactDrawingSource(requested,l.link.source,l.link.source.label)))return undefined;
 return pages.find(p=>p.revision===revision&&p.documentKey===documentKey&&p.labels.some(e=>exactDrawingSource(requested,p,e.label)));
}

export function savedOcrLabels(list:ProjectLinkList|null,revision:number,documentKey:string,page:Pick<DrawingPageEvidence,'sha256'|'page'|'total'|'geometry'>|null):DrawingLabel[]{
 if(!page)return [];const found=new Map<string,DrawingLabel>();
 for(const l of currentProjectLinks(list,revision,documentKey)){const s=l.link.source;if(s.kind!=='pdf_ocr'||!exactDrawingSource(s,page,s.label))continue;
  const key=JSON.stringify([s.label.ocr?.engine,s.label.ocr?.rotation,s.label.ocr?.line,s.label.text,s.label.start,s.label.end,s.label.x,s.label.y,s.label.w,s.label.h]);found.set(key,s.label);}
 return [...found.values()];
}
/** Prevent double approval of the same visible area via native extraction and OCR
 * (or a second OCR orientation). Never silently merge two distinct records. */
export function overlappingExtraction(a:ReviewedProjectLink,b:ReviewedProjectLink){
 if(a.revision!==b.revision||a.documentDigest!==b.documentDigest||a.row.id!==b.row.id)return false;
 const s=a.source,t=b.source;
 if(s.kind==='stored_excerpt'||t.kind==='stored_excerpt'||s.sha256!==t.sha256||s.page!==t.page||s.total!==t.total||
  !(['width','height','originalWidth','originalHeight'] as const).every(k=>s.geometry[k]===t.geometry[k]))return false;
 if(s.kind==='pdf_text'&&t.kind==='pdf_text')return false;
 // Re-running OCR may split/expand a line: a reviewed contained label still counts as overlapping.
 const x=Math.max(0,Math.min(s.label.x+s.label.w,t.label.x+t.label.w)-Math.max(s.label.x,t.label.x));
 const y=Math.max(0,Math.min(s.label.y+s.label.h,t.label.y+t.label.h)-Math.max(s.label.y,t.label.y));
 return x*y/Math.min(s.label.w*s.label.h,t.label.w*t.label.h)>=.7;
}
