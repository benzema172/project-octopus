import {describe,it,expect} from 'vitest';
import {projectDocumentKey,drawingLinkSource,excerptLinkSource,linkRow,reviewProjectLink,projectLinkIdentity,readProjectLinkEvents,exactDrawingSource,readReviewedProjectLink,PROJECT_LINK_KIND,PROJECT_UNLINK_KIND,PROJECT_LINK_EVENT_LIMIT,currentProjectLinks,cachedReviewedDrawingPage,type ProjectLinkEvent} from '../lib/tenders/reviewed-project-links';
import type {DrawingCostRow,DrawingEstimateIndex,DrawingPageEvidence} from '../lib/tenders/drawing-estimate-links';
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const created="2026-12-25T18:00:00Z",doc={id:id(1),title:"Rzut.pdf",version:2,created_at:created},docs=[doc,{...doc,id:id(2),version:"1"}];
const key=projectDocumentKey(docs)!;
const row:DrawingCostRow={id:"r1",label:"Płytki podłogowe",reference:"KNR 1",documentRevision:"v2",unit:"m2",quantity:25,origin:"boq",variants:["full","boq"],unitCost:90,lineCost:2250};
const idx:DrawingEstimateIndex={revision:3,valid:true,rows:[row]};
const page={name:"Rzut.pdf",sha256:"a".repeat(64),page:2,total:5,geometry:{originalWidth:500,originalHeight:250,width:1000,height:500}};
const label={text:"Płytki podłogowe",start:0,end:16,x:100,y:100,w:75,h:20};
const source=drawingLinkSource(page,label);
const passage={id:"1",documentId:doc.id,title:doc.title,version:2,sourceUrl:null,quote:"Posadzka z płytek gresowych.",offset:20,pageLabel:2};
const prop={revision:3,documentKey:key,row:linkRow(row),source,confirmed:true};
const link=reviewProjectLink(prop,idx,key,"b".repeat(64),[])!;
const save=(n:number,generation=1,l=link):ProjectLinkEvent=>({id:id(n),kind:PROJECT_LINK_KIND,created_at:created,detail:{link:l,generation}});
const revoke=(n:number,target:number):ProjectLinkEvent=>({id:id(n),kind:PROJECT_UNLINK_KIND,created_at:created,detail:{targetId:id(target)}});
describe("durable reviewed project links",()=>{
 it("binds a stable complete document version set, rejects duplicate or malformed versions and partial lists",()=>{
  expect(projectDocumentKey([...docs].reverse())).toBe(key);
  expect(projectDocumentKey([{...doc,version:3},docs[1]])).not.toBe(key);
  expect(projectDocumentKey([doc,doc])).toBeNull();
  expect(projectDocumentKey([{...doc,version:""}])).toBeNull();
  expect(projectDocumentKey(Array.from({length:75},(_,n)=>({...doc,id:id(n)})))).toBeNull();
  expect(projectDocumentKey([])).toBe("[]");
 });
 it("requires explicit review of exact persisted row/version and bounded evidence",()=>{
  expect(link.row).toEqual(linkRow(row));expect(link.verification).toBe("user_reviewed");
  expect(link.row).not.toHaveProperty("unitCost");expect(link.row).not.toHaveProperty("lineCost");
  for(const p of [{...prop,confirmed:false},{...prop,revision:2},{...prop,documentKey:"[]"},
   {...prop,row:{...prop.row,quantity:26}},{...prop,row:{...prop.row,unitCost:90}},
   {...prop,source:{...source,geometry:{...page.geometry,width:500}}},
   {...prop,source:{...source,label:{...label,x:999}}},
   {...prop,source:{...source,blob:"private"}},{...prop,source:{...source,page:6}}]){
    expect(reviewProjectLink(p,idx,key,"b".repeat(64),[])).toBeNull();
  }
  expect(reviewProjectLink(prop,{...idx,revision:4},key,"b".repeat(64),[])).toBeNull();
 });
 it("exact source requires same bytes, page, geometry, coordinates and raw text; safe renamed file",()=>{
  expect(exactDrawingSource(source,page,label)).toBe(true);
  expect(exactDrawingSource(source,{...page,sha256:"c".repeat(64)},label)).toBe(false);
  expect(exactDrawingSource(source,{...page,page:3},label)).toBe(false);
  expect(exactDrawingSource(source,page,{...label,x:101})).toBe(false);
  expect(exactDrawingSource(source,page,{...label,text:"panele"})).toBe(false);
 });
 it("verifies saved excerpt against exact current passage, rejects invented quote/page, stale if excerpt changes",()=>{
  const ex=excerptLinkSource(passage),l=reviewProjectLink({...prop,source:ex},idx,key,"b".repeat(64),[passage]);
  expect(l?.source).toEqual(ex);
  expect(reviewProjectLink({...prop,source:{...ex,pageLabel:3}},idx,key,"b".repeat(64),[passage])).toBeNull();
  expect(reviewProjectLink({...prop,source:{...ex,quote:"Inne płytki"}},idx,key,"b".repeat(64),[passage])).toBeNull();
  expect(readProjectLinkEvents([save(5,1,l!)],idx,"b".repeat(64),[passage]).links[0].status).toBe("current");
  expect(readProjectLinkEvents([save(5,1,l!)],idx,"b".repeat(64),[]).links[0].status).toBe("stale");
 });
 it("one active link per identity, independent pages share row without summing, immutable ordered history",()=>{
  const l2=reviewProjectLink({...prop,source:{...source,page:3}},idx,key,"b".repeat(64),[])!;
  expect(projectLinkIdentity(l2)).not.toBe(projectLinkIdentity(link));
  const result=readProjectLinkEvents([save(5),save(6,1,l2)],idx,"b".repeat(64));
  expect(result.links).toHaveLength(2);expect(result.links.every(x=>x.status==="current")).toBe(true);
  expect(result.links.every(x=>x.link.row.quantity===25)).toBe(true);
  const revoked=readProjectLinkEvents([save(5),revoke(7,5),save(6,1,l2)],idx,"b".repeat(64));
  expect(revoked.links.map(x=>x.id)).toEqual([id(6)]);
  const again=readProjectLinkEvents([save(8,2),revoke(7,5),save(5)],idx,"b".repeat(64));
  expect(again.links.map(x=>x.id)).toEqual([id(8)]);
  expect(again.history.get(projectLinkIdentity(link))).toBe(2);
  expect(readProjectLinkEvents([save(5),save(8,2)],idx,"b".repeat(64)).invalid).toBeGreaterThan(0);
  expect(readProjectLinkEvents([save(5),save(8)],idx,"b".repeat(64)).writable).toBe(false);
  expect(readProjectLinkEvents([revoke(7,5)],idx,"b".repeat(64)).invalid).toBeGreaterThan(0);
 });
 it("stale version, altered row, or document set invalidates display in both directions",()=>{
  const stale=readProjectLinkEvents([save(5)],{...idx,revision:4},"b".repeat(64));
  expect(stale.links[0].status).toBe("stale");
  expect(readProjectLinkEvents([save(5)],idx,"c".repeat(64)).links[0].status).toBe("stale");
  expect(readProjectLinkEvents([save(5)],{...idx,rows:[{...row,quantity:26}]},"b".repeat(64)).links[0].status).toBe("stale");
  const list={links:readProjectLinkEvents([save(5)],idx,"b".repeat(64)).links,revision:3,documentKey:key,partial:false,invalid:0,writable:true};
  expect(currentProjectLinks(list,3,key)).toHaveLength(1);
  expect(currentProjectLinks(list,3,"[]")).toHaveLength(0);
  expect(currentProjectLinks({...list,partial:true},3,key)).toHaveLength(0);
  expect(currentProjectLinks({...list,invalid:1},3,key)).toHaveLength(0);
 });
 it("cached local raster is available only for exact reviewed current page, row revision and document set",()=>{
  const links=readProjectLinkEvents([save(5)],idx,"b".repeat(64)).links;
  const list={links,revision:3,documentKey:key,partial:false,invalid:0,writable:true};
  const evidence:DrawingPageEvidence={...page,revision:3,documentKey:key,blob:new Blob(["synthetic local raster"]),labels:[{label,matches:[]}]};
  expect(cachedReviewedDrawingPage(list,3,key,source,[evidence])).toBe(evidence);
  expect(cachedReviewedDrawingPage(null,3,key,source,[evidence])).toBeUndefined();
  expect(cachedReviewedDrawingPage({...list,partial:true},3,key,source,[evidence])).toBeUndefined();
  expect(cachedReviewedDrawingPage({...list,links:links.map(l=>({...l,status:"stale" as const}))},3,key,source,[evidence])).toBeUndefined();
  expect(cachedReviewedDrawingPage(list,4,key,source,[evidence])).toBeUndefined();
  expect(cachedReviewedDrawingPage(list,3,"[]",source,[evidence])).toBeUndefined();
  for(const old of [{...evidence,revision:2},{...evidence,page:1},{...evidence,sha256:"c".repeat(64)},{...evidence,documentKey:"[]"},{...evidence,labels:[{label:{...label,x:101},matches:[]}]}]){
   expect(cachedReviewedDrawingPage(list,3,key,source,[old])).toBeUndefined();
  }
  expect(cachedReviewedDrawingPage(list,3,key,{...source,page:3},[evidence])).toBeUndefined();
 });
 it("partial or corrupt history blocks writes, and malformed metadata cannot carry extra material/prices",()=>{
  expect(readReviewedProjectLink({...link,price:999})).toBeNull();
  const result=readProjectLinkEvents(Array.from({length:PROJECT_LINK_EVENT_LIMIT+1},(_,n)=>save(n+1000,1,{...link,source:{...source,sha256:n.toString(16).padStart(64,'0')}})),idx,"b".repeat(64));
  expect(result.partial).toBe(true);expect(result.writable).toBe(false);
 });
});
