import {expect,test} from "vitest";
import {buildResultWatch,checkScope,nextWatchDay,type ResultWatchCase,type ResultWatchEvent} from "../lib/tenders/result-watch";
const now=new Date("2026-12-24T21:00:00Z");
const base:ResultWatchCase={id:"a",title:"Gołańcz",reference:"ZP.271.14.2026",status:"observed",offer_deadline:"2026-12-23T09:00:00Z",source_url:"https://example.test/a",procedure_url:"https://example.test/case",source_revision_published_at:"2026-12-22T09:00:00Z"};
const ev=(kind:string,detail:unknown,id="1",tender_id="a"):ResultWatchEvent=>({id,tender_id,kind,detail,created_at:"2026-12-24T20:00:00Z"});
const opening=ev("market_opening_logged",{publishedAt:"2026-12-23T10:08:08Z",sourceUrl:"https://example.test/open",offers:[{bidder:"A",gross:698000}]});
const selected=ev("market_award_logged",{publishedAt:"2026-12-24T10:00:00Z",sourceUrl:"https://example.test/result",outcome:"selected",bidder:"A",gross:698000});
const cancelled=ev("market_award_logged",{publishedAt:"2026-12-24T10:00:00Z",sourceUrl:"https://example.test/cancel",outcome:"cancelled",note:"Budżet przekroczony"},"2");
test("after deadline, opening is not award; exact sources and recorded result remain separate",()=>{
 const empty=buildResultWatch([base],[],1,false,now);expect(empty.rows[0]).toMatchObject({status:"awaiting_opening",nextReviewDay:"2026-12-25",dueToday:true});
 expect(buildResultWatch([base],[opening],1,false,now).rows[0]).toMatchObject({status:"awaiting_award",opening:{sourceUrl:"https://example.test/open"}});
 expect(buildResultWatch([base],[opening,selected],1,false,now).rows[0]).toMatchObject({status:"selected",nextReviewDay:null,dueToday:false});
 expect(buildResultWatch([base],[opening,cancelled],1,false,now).rows[0]).toMatchObject({status:"cancelled",nextReviewDay:null});
});
test("conflicting, stale, future or truncated histories cannot close a watch",()=>{
 expect(buildResultWatch([base],[selected,cancelled],1,false,now).rows[0].status).toBe("review");
 expect(buildResultWatch([{...base,source_revision_published_at:"2026-12-24T19:00:00Z"}],[selected],1,false,now).rows[0].status).toBe("review");
 expect(buildResultWatch([base],[{...selected,detail:{...selected.detail as object,publishedAt:"2026-12-25T10:00:00Z"}}],1,false,now).rows[0].status).toBe("review");
 expect(buildResultWatch([base],[selected],1,true,now).rows[0].status).toBe("history_incomplete");
 expect(buildResultWatch([base],[{...selected,tender_id:"other"}],1,false,now).rows[0].status).toBe("awaiting_opening");
});
test("manual check never equals award, is tied to deadline/source revision, and reschedules only by Warsaw day",()=>{
 const check=ev("result_watch_checked",{...checkScope(base),outcome:"unavailable"});
 expect(buildResultWatch([base],[check],1,false,now).rows[0]).toMatchObject({status:"awaiting_opening",dueToday:false,lastCheck:{outcome:"unavailable"},nextReviewDay:"2026-12-25"});
 expect(buildResultWatch([{...base,procedure_url:"https://example.test/new"}],[check],1,false,now).rows[0].lastCheck).toBeNull();
 expect(nextWatchDay(new Date("2027-03-28T17:59:00Z"),null)).toEqual({day:"2027-03-28",dueToday:true});
 expect(nextWatchDay(new Date("2027-03-28T18:00:00Z"),null)).toEqual({day:"2027-03-29",dueToday:true});
 expect(buildResultWatch([{...base,status:"new"}],[],1,false,now).rows).toHaveLength(0);
});
