import {describe,it,expect} from "vitest";
import {analyzeTradeDependencies} from "../lib/tenders/trade-dependencies";
import {linkRow,type ProjectLinkList} from "../lib/tenders/reviewed-project-links";
import type {DrawingCostRow,DrawingEstimateIndex} from "../lib/tenders/drawing-estimate-links";
const doc=(id:string,title:string,content_excerpt:string,version:number|null=1)=>({id,title,content_excerpt,version,source_url:"https://example.test/doc"});
const row=(id:string,label:string,variants=["full"],lineCost:number|null=100):DrawingCostRow=>({id,label,reference:id,documentRevision:null,unit:"szt",quantity:1,origin:"boq",variants,unitCost:lineCost,lineCost});
const index:DrawingEstimateIndex={revision:2,valid:true,rows:[row("a","Zasilanie pomp"),row("b","Zasilanie placu budowy",["boq"]),row("c","Kabel zasilający"),row("d","Odtworzenie nawierzchni"),row("e","Montaż sterownika SCADA",["full"],null),row("f","Przejścia instalacyjne przez ściany"),row("g","Uszczelnienia ppoż. przejść")]};
describe("trade interfaces",()=>{
 it("extracts exact evidence of tracked interfaces, separate responsibilities and qualified statements",()=>{
  const text="[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; test]\n[Strona 3]\nPrzejścia instalacyjne przez ściany wykonać z uszczelnieniem ppoż. przejść. Zasilanie pomp zapewnia wykonawca branży elektrycznej. Automatyka SCADA w zakresie branży technologicznej. Odtworzenie nawierzchni po wykopach wykonać po próbach. Układ sterowania pompy nie obejmuje dostawy sterownika.";
  const r=analyzeTradeDependencies([doc("a","PT.pdf",text)],index,2,"key",null);
  for(const kind of ["penetration","firestop","power","control","restoration","responsibility"])expect(r.items.some(x=>x.kind===kind)).toBe(true);
  for(const e of r.items){expect(text.slice(e.source.offset,e.source.offset+e.source.quote.length)).toBe(e.source.quote);expect(e.source.pageLabel).toBe(3);}
  const power=r.items.find(x=>x.kind==="power")!;expect(power.rows.map(x=>x.row.id)).toEqual(["a","c"]);expect(power.reviewedCount).toBe(0);
  expect(r.items.find(x=>x.kind==="control")?.rows.some(x=>x.row.id==="e"&&x.row.lineCost===null)).toBe(true);
  expect(r.items.some(x=>x.qualified)).toBe(true);
 });
 it("does not mix terms in different lines or claim missing scope or cost for unavailable revisions",()=>{
  const a=doc("a","PT","Przejścia drogowe.\nŚciany wykonane z cegły.\nInstalacje.\nZasilanie pomp zapewnić.");
  expect(analyzeTradeDependencies([a],index,3,"key",null).items.map(x=>x.kind)).toEqual(["power"]);
  expect(analyzeTradeDependencies([a],index,3,"key",null)).toMatchObject({estimateState:"unavailable",fullRows:0,items:[{rows:[],rowCount:0}]});
  expect(analyzeTradeDependencies([a],{...index,rows:[]},2,"key",null).estimateState).toBe("empty");
 });
 it("keeps unique latest versions, ignores falsely attributed pages and unsafe source links",()=>{
  const a=doc("a","PT","Zasilanie pomp zapewnić.",1), b=doc("b","PT","[Strona 7]\nOdtworzenie chodnika po wykopach.",2);
  const r=analyzeTradeDependencies([a,{...b,source_url:"javascript:alert(1)"}],index,2,"key",null);
  expect(r.items.map(x=>x.kind)).toEqual(["restoration"]);expect(r.items[0].source.pageLabel).toBeUndefined();expect(r.items[0].source.sourceUrl).toBeNull();
  expect(analyzeTradeDependencies([a,b,doc("c","PT","Zasilanie pomp zapewnić.",2)],index,2,"key",null)).toMatchObject({items:[],ambiguous:1});
  expect(analyzeTradeDependencies([a,b,{...b,title:"Inny"}],index,2,"key",null).items).toEqual([]);
 });
 it("shows a verified exact excerpt relation only with current revision, full row signature and complete map",()=>{
  const d=doc("x","PT","Zasilanie pomp zapewnić.");const source={kind:"stored_excerpt" as const,documentId:"x",title:"PT",version:1,quote:d.content_excerpt,offset:0,pageLabel:null};
  const link={schema:1 as const,revision:2,documentDigest:"a".repeat(64),row:linkRow(index.rows[0]),source,verification:"user_reviewed" as const};
  const map:ProjectLinkList={revision:2,documentKey:"key",links:[{id:"l",createdAt:"2026-12-01T10:00:00Z",link,generation:1,status:"current"}],partial:false,invalid:0,writable:true};
  const r=analyzeTradeDependencies([d],index,2,"key",map);expect(r.items[0].reviewedCount).toBe(1);expect(r.items[0].rows[0].reviewed).toBe(true);
  for(const invalid of [{...map,partial:true},{...map,documentKey:"different"},{...map,revision:1},{...map,links:[{...map.links[0],link:{...link,source:{...source,offset:1}}}]},{...map,links:[{...map.links[0],link:{...link,row:{...link.row,quantity:8}}}]}]){
   expect(analyzeTradeDependencies([d],index,2,"key",invalid).items[0].reviewedCount).toBe(0);
  }
  expect(analyzeTradeDependencies([d],{...index,rows:index.rows.map(r=>r.id==="a"?{...r,variants:["boq"]}:r)},2,"key",map).items[0].reviewedCount).toBe(0);
 });
 it("bounds and discloses coverage, does not aggregate candidates into costs",()=>{
  const d=Array.from({length:76},(_,i)=>doc(String(i),"PT "+i,"Zasilanie pomp zapewnić. Odtworzenie nawierzchni po wykopach."));
  const r=analyzeTradeDependencies(d,index,2,"key",null);expect(r.capped).toBe(true);expect(r.recordLimit).toBe(true);expect(r.items).toHaveLength(80);expect(r.total).toBe(150);
  expect(r.items.some(x=>x.rowCount>0)).toBe(true);
 });
});
