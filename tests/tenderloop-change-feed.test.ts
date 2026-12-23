import {describe,it,expect} from "vitest";
import {buildChangeFeed,CHANGE_LIMIT,type ChangeEvent} from "../lib/tenders/change-feed";
const row={id:"a",title:"Łekno",status:"observed"};
const other={id:"b",title:"Inna",status:"new"};
const e=(id:string,kind:string,detail:unknown,tender_id="a"):ChangeEvent=>({id,kind,detail,tender_id,created_at:"2026-12-23T09:00:00Z"});
describe("change feed",()=>{
 it("reports precise changed deadline, separate publication and recorded dates; deduplicates revision",()=>{
 const detail={revision:"v2",published_at:"2026-12-22T09:00:00Z",source_url:"https://example.test/swz",old_deadline:"2026-12-22T10:00:00Z",new_deadline:"2027-01-05T09:00:00Z"};
 const view=buildChangeFeed([e("1","source_change",detail),e("2","source_change",detail),e("3","source_change",detail,"unknown")],[row],[],[],{status:"partial",created_at:"2026-12-23",summary:{sources:[{source:"bzp",status:"error"}]}});
 expect(view.rows).toHaveLength(1);expect(view.rows[0]).toMatchObject({before:"2026-12-22T10:00:00.000Z",after:"2027-01-05T09:00:00.000Z",publishedAt:"2026-12-22T09:00:00.000Z",recordedAt:"2026-12-23T09:00:00.000Z",sourceUrl:"https://example.test/swz",action:"review"});
 expect(view.scan?.sources).toEqual([{source:"bzp",status:"error"}]);
 });
 it("only exact same-case resolution can resolve a logged answer, unsafe source dropped",()=>{
 const events=[e("1","clarification_logged",{title:"Odpowiedź",source_url:"javascript:alert(1)"}),e("2","clarification_logged",{title:"Druga"})];
 const view=buildChangeFeed(events,[row,other],[],[{tender_id:"b",detail:{event_id:"1"}},{tender_id:"a",detail:{event_id:"2"}}],null);
 expect(view.rows.map(r=>[r.action,r.sourceUrl,r.publishedAt])).toEqual([["review",null,null],["resolved",null,null]]);
 });
 it("does not mistake opening budget for award or missing docs for linked documents",()=>{
 const v=buildChangeFeed([e("1","market_opening_logged",{budgetGross:100000,offers:[]}),e("2","market_award_logged",{outcome:"cancelled",sourceUrl:"https://example.test/result"}),e("3","document_added",{document_id:"x"})],[row],[{id:"x",tender_id:"b",title:"Secret",version:2,source_url:"https://example.test/b"}],[],null);
 expect(v.rows[0].summary).toContain("budżet brutto");expect(v.rows[1].summary).toContain("unieważnienie");expect(v.rows[2].sourceUrl).toBeNull();expect(v.rows[2].summary).not.toContain("Secret");
 });
 it("caps rows and does not invent date differences",()=>{
 const v=buildChangeFeed(Array.from({length:CHANGE_LIMIT+1},(_,i)=>e(String(i),"source_change",{old_deadline:"2027-01-01",new_deadline:"2027-01-01"})),[row],[],[],null);
 expect(v.truncated).toBe(true);expect(v.rows).toHaveLength(CHANGE_LIMIT);expect(v.rows[0].before).toBeNull();
 });
});

it("late opening and award are distinct, exact repeated observation is deduplicated and unread notification is not invented",()=>{const detail={revision:"opening-sha",publishedAt:"2026-12-23T10:08:08Z",firstSeenAt:"2026-12-23T19:43:00Z",notificationAt:null,offers:[{bidder:"A",gross:698000}]};const result=buildChangeFeed([e("1","market_opening_logged",detail),e("2","market_opening_logged",detail),e("3","market_award_logged",{...detail,outcome:"cancelled",revision:"award-sha"})],[row],[],[],null);expect(result.rows).toHaveLength(2);expect(result.rows[0]).toMatchObject({label:"Informacja z otwarcia",publishedAt:"2026-12-23T10:08:08.000Z",firstSeenAt:"2026-12-23T19:43:00.000Z",notificationAt:null});expect(result.rows[1].label).toBe("Rozstrzygnięcie");});
