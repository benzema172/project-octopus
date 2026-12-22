import {describe,it,expect,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {reviewPatch,reviewPendingLocations} from "../lib/tenders/location-review";
import {defaults} from "../lib/tenders/policy";
const now=new Date("2026-12-22T23:00:00Z");
describe("durable worksite review",()=>{
 it("limits retries and does not retry ambiguity",()=>{
  expect(reviewPatch({location_review_status:"pending"},now,0)).toMatchObject({location_review_attempts:1,location_review_next_at:"2026-12-23T01:00:00.000Z"});
  expect(reviewPatch({location_review_status:"provider_error"},now,1)).toMatchObject({location_review_next_at:"2026-12-23T11:00:00.000Z"});
  expect(reviewPatch({location_review_status:"provider_error"},now,5)).toMatchObject({location_review_status:"missing",location_review_next_at:null});
  expect(reviewPatch({location_review_status:"ambiguous"},now,1)).toMatchObject({location_review_next_at:null});
 });
 it("scopes tenant queue, never replays BZP/TED, retains manual correction and CAS",async()=>{
  const read:Record<string,ReturnType<typeof vi.fn>>={};
  for(const name of ["eq","is","in","or","order","limit","select"])read[name]=vi.fn(()=>read);
  read.returns=vi.fn(async()=>({data:[{id:"case",source:"bzp",external_id:"test",title:"Przebudowa w Warszawie",work_location:"miasto Gołańcz",location_review_source:"ręczna edycja użytkownika",updated_at:now.toISOString(),location_review_attempts:0}],error:null}));
  const write:Record<string,ReturnType<typeof vi.fn>>={};for(const name of ["eq","is","update","select"])write[name]=vi.fn(()=>write);
  write.maybeSingle=vi.fn(async()=>({data:{id:"case"},error:null}));
  const event={insert:vi.fn(async()=>({error:null}))},db={from:vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(write).mockReturnValueOnce(event)};
  const net=vi.fn();
  const result=await reviewPendingLocations({db:db as unknown as Parameters<typeof reviewPendingLocations>[0]["db"],workspaceId:"tenant",settings:defaults,now,notices:[],geocodeFetch:net as unknown as typeof fetch});
  expect(net).not.toHaveBeenCalled();expect(read.eq).toHaveBeenCalledWith("workspace_id","tenant");expect(write.eq).toHaveBeenCalledWith("workspace_id","tenant");expect(write.eq).toHaveBeenCalledWith("updated_at",now.toISOString());
  expect(write.update).toHaveBeenCalledWith(expect.objectContaining({work_location:"Gołańcz",location_review_status:"located",location_review_source:expect.stringMatching(/^ręczna /)}));expect(result).toMatchObject({checked:1,located:1,inside:1});
 });
});
