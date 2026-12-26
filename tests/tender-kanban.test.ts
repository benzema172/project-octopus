import {describe,it,expect} from "vitest";
import {KANBAN_DEFAULTS,KANBAN_PHASES,kanbanColumns,kanbanQuery,validateKanbanPage,type KanbanPage,type KanbanRow} from "../components/company/tender-kanban";
import {indexCursor,parseIndexQuery} from "../lib/tenders/tender-index";
const at="2026-12-26T05:34:00.000Z",now=Date.parse(at),workspace="10000000-0000-4000-8000-000000000001";
const row=(id:string,status:KanbanRow["status"],date?:string):KanbanRow=>({id,title:"Sprawa "+id,status,offer_deadline:date});
function page():KanbanPage{return {tenders:[row("a","new","2027-01-08T10:00:00Z"),row("b","new","2027-01-01T10:00:00Z"),row("c","observed"),row("d","archived","2026-12-21T10:00:00Z"),row("e","rejected"),row("f","submitted")],counts:{total:106,workspaceTotal:106,mapTotal:4,phaseCounts:{new:100,formal:1,observed:1,detailed:1,submitted:1,rejected:1,archived:1},locationCounts:{unknown:102},deadlineCounts:{all:106}},index:{format:"index",limit:100,asOf:at,hasMore:false,truncated:false,nextCursor:null,order:"created_at_desc_id_desc",radius:60,phase:"all",deadline:"all",location:"all"}};}
describe("Kanban workspace portfolio",()=>{
 it("uses explicit all-scope bounded authorized index, stage filter independent, no exclusions or map calls",()=>{
  const params=new URLSearchParams(kanbanQuery(KANBAN_DEFAULTS));
  expect(Object.fromEntries(params)).toEqual({format:"index",phase:"all",deadline:"all",location:"all",limit:"100"});
  const q=parseIndexQuery(params,workspace,{center_lat:52.8,center_lon:17.2,radius_km:60},new Date(at));
  const cursor=indexCursor(q,{id:workspace,created_at:at});
  expect(parseIndexQuery(new URLSearchParams(kanbanQuery(KANBAN_DEFAULTS,cursor)),workspace,{center_lat:52.8,center_lon:17.2,radius_km:60},new Date(at)).afterId).toBe(workspace);
  expect(()=>parseIndexQuery(new URLSearchParams(kanbanQuery({...KANBAN_DEFAULTS,phase:"formal"},cursor)),workspace,{center_lat:52.8,center_lon:17.2,radius_km:60},new Date(at))).toThrow();
 });
 it("shows all 8 stages, exact global vs page counts and urgency sorting; does not relabel or skip decisions",()=>{
  const p=validateKanbanPage(page(),KANBAN_DEFAULTS),cols=kanbanColumns(p,"all",now);
  expect(cols.map(c=>c.phase)).toEqual(KANBAN_PHASES);
  expect(cols[0]).toMatchObject({total:100,rows:[{id:"b"},{id:"a"}]});
  expect(cols.find(c=>c.phase==="formal")).toMatchObject({total:1,rows:[]});
  expect(cols.find(c=>c.phase==="priced")).toMatchObject({total:0,rows:[]});
  expect(kanbanColumns(p,"archived",now)[0].rows[0].status).toBe("archived");
 });
 it("rejects crossed query, unknown phase, duplicate, inconsistent total, and stale cursor anchor",()=>{
  const p=page();expect(()=>validateKanbanPage(p,{...KANBAN_DEFAULTS,phase:"formal"})).toThrow();
  expect(()=>validateKanbanPage(p,KANBAN_DEFAULTS,"2026-12-25T05:34:00Z")).toThrow();
  expect(()=>validateKanbanPage({...p,tenders:[...p.tenders,p.tenders[0]]},KANBAN_DEFAULTS)).toThrow();
  expect(()=>validateKanbanPage({...p,tenders:[{...p.tenders[0],status:"fake"}]},KANBAN_DEFAULTS)).toThrow();
  expect(()=>validateKanbanPage({...p,counts:{...p.counts,total:1}},KANBAN_DEFAULTS)).toThrow();
  expect(()=>validateKanbanPage({...p,index:{...p.index,hasMore:true,nextCursor:"next"}},KANBAN_DEFAULTS)).toThrow();
  const formal={...p,tenders:[row("z","formal")],counts:{...p.counts,total:1},index:{...p.index,phase:"formal"}};
  expect(validateKanbanPage(formal,{...KANBAN_DEFAULTS,phase:"formal"}).counts.total).toBe(1);
 });
});
