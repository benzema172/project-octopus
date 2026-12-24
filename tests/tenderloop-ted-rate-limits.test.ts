import {expect,it,vi} from "vitest";
import {fetchTenderFeeds,tedRetryAfterMs} from "../lib/tenders/scanner";
const now=new Date("2026-12-23T19:00:00Z");
const row=(i:number)=>({"publication-number":`${100000+i}-2026`,"title-proc":{pol:"Roboty budowlane"},"publication-date":"2026-12-23","buyer-name":{pol:"Test"}});
const page=(start:number,n:number,total:number)=>Response.json({notices:Array.from({length:n},(_,i)=>row(start+i)),timedOut:false,totalNoticeCount:total});
it("TED uses documented 250 result pages without changing request cap",async()=>{
 const fetchImpl=vi.fn(async(_input:unknown,init:RequestInit)=>{const body=JSON.parse(String(init.body));expect(body.limit).toBe(250);expect(body.limit*body.fields.length).toBeLessThanOrEqual(10000);return body.page===1?page(0,250,251):page(250,1,251);});
 const r=await fetchTenderFeeds({now,sources:["ted"],fetchImpl:fetchImpl as unknown as typeof fetch});
 expect(fetchImpl).toHaveBeenCalledTimes(2);expect(r.sources[0]).toMatchObject({status:"ok",count:251});
});
it("honors one short explicit Retry-After then stops on another 429",async()=>{
 let time=0;
 const f=vi.fn(async()=>{if(f.mock.calls.length===1){time=Date.now();return new Response("",{status:429,headers:{"Retry-After":"0"}});}if(f.mock.calls.length===2){expect(Date.now()-time).toBeGreaterThanOrEqual(950);return page(0,250,251);}return new Response("",{status:429,headers:{"Retry-After":"0"}});});
 const r=await fetchTenderFeeds({now,sources:["ted"],fetchImpl:f as typeof fetch});
 expect(f).toHaveBeenCalledTimes(3);expect(r.sources[0]).toMatchObject({status:"partial",count:250,message:expect.stringContaining("HTTP 429")});
});
it("does not retry unknown or long provider cooldowns",async()=>{
 for(const header of [null,"120"]){const f=vi.fn(async()=>new Response("",{status:429,headers:header?{"Retry-After":header}:{}}));
  const r=await fetchTenderFeeds({now,sources:["ted"],fetchImpl:f as typeof fetch});
  expect(f).toHaveBeenCalledTimes(1);expect(r.sources[0]).toMatchObject({status:"error",message:expect.stringContaining("pozostała część nieodczytana")});}
 expect(tedRetryAfterMs("Wed, 23 Dec 2026 19:00:05 GMT",+now)).toBe(5000);
 expect(tedRetryAfterMs("garbage",+now)).toBeNull();
});
it("detects shifted page totals and duplicate IDs rather than claiming completeness",async()=>{
 for(const bad of [()=>page(249,1,251),()=>page(250,2,252)]){const f=vi.fn(async()=>f.mock.calls.length===1?page(0,250,251):bad());const r=await fetchTenderFeeds({now,sources:["ted"],fetchImpl:f as typeof fetch});expect(r.sources[0].status).toBe("partial");expect(r.notices).toHaveLength(250);}
});
