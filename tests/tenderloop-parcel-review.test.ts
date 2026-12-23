import {expect,test,vi} from "vitest";
import {initialParcelReview,reviewOneParcel,shouldReviewParcel,type ParcelCase,type SharedGeoBudget} from "../lib/tenders/parcel-review";
import type {ParcelCandidate} from "../lib/tenders/worksite-parcel";
const candidate:ParcelCandidate={kind:"id",id:"301705_2.0009.307",parcel:"307",source:"opis przedmiotu zamówienia"};
const center={center_lat:51.59,center_lon:17.81,radius_km:40},now=new Date("2026-12-22T23:00:00Z");
const base:ParcelCase={status:"new",parcel_review:initialParcelReview(candidate)};
const budget=():SharedGeoBudget=>({remaining:6,parcelRemaining:2,blocked:false});
const actual="1\n301705_2.0009.307|wielkopolskie|powiat ostrowski|Przygodzice|Przygodzice|307|SRID=4326;POLYGON((17.8156091433846 51.589755861997,17.8169703766392 51.5894815016323,17.8175507253707 51.5893663326657,17.817650150049 51.5893368619971,17.8178150668479 51.5893289584174,17.8175810261656 51.5899394538322,17.817226747041 51.5907793926049,17.8167792170349 51.5917630102445,17.8164487920806 51.5925309695766,17.8156091433846 51.589755861997))|powiat ostrowski (wfs)\n";
test("strict actual administrative priority, protects manual or precise/area/multi stage and address",async()=>{
 const fetch=vi.fn() as unknown as typeof globalThis.fetch;
 expect(shouldReviewParcel(base,center,now)).toBe(true);
 expect(shouldReviewParcel(base,{center_lat:52.808,center_lon:17.199,radius_km:40},now)).toBe(false);
 for(const row of [{...base,status:"formal"},{...base,location_review_source:"ręczna weryfikacja użytkownika"},{...base,location_review_status:"area"},{...base,worksite_set:{}},{...base,location_review_address:{}},{...base,latitude:51.59,longitude:17.81,location_accuracy_km:.1}]){
  expect((await reviewOneParcel(row,center,now,budget(),fetch)).attempted).toBe(false);
 }
 expect(fetch).not.toHaveBeenCalled();
});
test("shared budget charges at most two attempts; genuine polygon patch only, no extra query",async()=>{
 const fetch=vi.fn(async()=>new Response(actual,{status:200})),b=budget();
 const first=await reviewOneParcel(base,center,now,b,fetch as unknown as typeof globalThis.fetch);
 expect(first).toMatchObject({attempted:true,state:{status:"matched",verified_id:candidate.id},point:{location_review_status:"located"},providerStatus:200});
 expect(first.point?.location_accuracy_km).toBeGreaterThan(.25);
 expect(b).toEqual({remaining:5,parcelRemaining:1,blocked:false});
 await reviewOneParcel(base,center,now,b,fetch as unknown as typeof globalThis.fetch);
 expect((await reviewOneParcel(base,center,now,b,fetch as unknown as typeof globalThis.fetch)).attempted).toBe(false);
 expect(fetch).toHaveBeenCalledTimes(2);expect(b.remaining).toBe(4);
});
test("403/429 global stop, 503 durable exponential cooldown, old locality fallback survives",async()=>{
 const old={...base,latitude:51.59,longitude:17.81,location_accuracy_km:5};
 const b=budget(),fetch=vi.fn(async()=>new Response("",{status:429}));
 const failed=await reviewOneParcel(old,center,now,b,fetch as unknown as typeof globalThis.fetch);
 expect(failed).toMatchObject({attempted:true,priorPointPreserved:true,state:{status:"provider_error",attempts:1,next_at:"2026-12-23T05:00:00.000Z"}});
 expect(failed).not.toHaveProperty("point");expect(b.blocked).toBe(true);
 expect((await reviewOneParcel(base,center,now,b,fetch as unknown as typeof globalThis.fetch)).attempted).toBe(false);
 const retry={...old,parcel_review:failed.state};
 expect((await reviewOneParcel(retry,center,now,budget(),fetch as unknown as typeof globalThis.fetch)).attempted).toBe(false);
 const second=await reviewOneParcel(retry,center,new Date(failed.state.next_at!),budget(),vi.fn(async()=>new Response("",{status:503})) as unknown as typeof globalThis.fetch);
 expect(second.state.next_at).toBe("2026-12-23T17:00:00.000Z");expect(second.state.attempts).toBe(2);
 const terminal=await reviewOneParcel({...old,parcel_review:{...base.parcel_review,attempts:5}},center,now,budget(),vi.fn(async()=>new Response("",{status:503})) as unknown as typeof globalThis.fetch);
 expect(terminal.state).toMatchObject({attempts:6,status:"missing",next_at:null});
});
test("ambiguous geometry terminal; preserve prior point if envelope is worse",async()=>{
 const old={...base,latitude:51.59,longitude:17.81,location_accuracy_km:.2};
 const result=await reviewOneParcel(old,center,now,budget(),vi.fn(async()=>new Response(actual,{status:200})) as unknown as typeof globalThis.fetch);
 expect(result.state.status).toBe("not_needed");expect(result).not.toHaveProperty("point");
 const duplicate=await reviewOneParcel(base,center,now,budget(),vi.fn(async()=>new Response("2\n"+actual.trim().split("\n")[1]+"\n"+actual.trim().split("\n")[1],{status:200})) as unknown as typeof globalThis.fetch);
 expect(duplicate.state).toMatchObject({status:"ambiguous",next_at:null});expect(duplicate).not.toHaveProperty("point");
});
