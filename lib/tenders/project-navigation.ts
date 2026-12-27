import {linkRow,readLinkRow,readProjectLinkSource,sameLinkRow,exactDrawingSource,type LinkRow,type DrawingLinkSource,type ProjectLinkSource} from "./reviewed-project-links";
import type {DrawingCostRow,DrawingEstimateIndex,DrawingPageEvidence} from "./drawing-estimate-links";
export type CrossRowNavigation={id:string;variants:string[];revision:number;documentKey:string;row:LinkRow;source?:ProjectLinkSource;proof:"candidate"|"reviewed"};
export type RowNavigation={id:string;variants:string[];cross?:CrossRowNavigation};
export function makeCrossRowNavigation(row:DrawingCostRow,revision:number,documentKey:string,source:ProjectLinkSource|undefined,proof:CrossRowNavigation["proof"]):CrossRowNavigation|null{
 const exact=readLinkRow(linkRow(row));if(!exact||!Number.isSafeInteger(revision)||revision<1||!documentKey||documentKey.startsWith("unknown:")||!["candidate","reviewed"].includes(proof))return null;
 const valid=source?readProjectLinkSource(source):null;
 if(source&&!valid)return null;
 return {id:exact.id,variants:exact.variants,revision,documentKey,row:exact,proof,...(valid?{source:valid}:{})};
}
export function navAtRevision(nav:CrossRowNavigation,revision:number,documentKey:string){
 return nav.revision===revision&&nav.documentKey===documentKey&&revision>0&&!!documentKey&&!documentKey.startsWith("unknown:");
}
export function navMatchesEstimate(nav:CrossRowNavigation,index:DrawingEstimateIndex,documentKey:string){
 return index.valid&&navAtRevision(nav,index.revision,documentKey)&&index.rows.some(r=>r.id===nav.id&&sameLinkRow(nav.row,r));
}
export function cachedCandidateDrawingPage(nav:CrossRowNavigation|undefined,revision:number,documentKey:string,requested:DrawingLinkSource|null|undefined,pages:readonly DrawingPageEvidence[]){
 if(!nav||nav.proof!=="candidate"||!nav.source||nav.source.kind==="stored_excerpt"||!requested||!navAtRevision(nav,revision,documentKey)||!exactDrawingSource(requested,nav.source,nav.source.label))return undefined;
 return pages.find(p=>p.revision===revision&&p.documentKey===documentKey&&p.labels.some(e=>exactDrawingSource(requested,p,e.label)&&e.matches.some(m=>m.row.id===nav.id&&sameLinkRow(nav.row,m.row))));
}
