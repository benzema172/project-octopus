import {describe,it,expect,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {reviewPatch,reviewPendingLocations,reviewTerminalTitleLocations} from "../lib/tenders/location-review";
import {defaults} from "../lib/tenders/policy";
const now=new Date("2026-12-22T23:00:00Z");
describe("durable worksite review",()=>{
 it("limits retries and does not retry ambiguity",()=>{
  expect(reviewPatch({location_review_status:"pending"},now,0)).toMatchObject({location_review_attempts:1,location_review_next_at:"2026-12-23T01:00:00.000Z"});
  expect(reviewPatch({location_review_status:"provider_error"},now,1)).toMatchObject({location_review_next_at:"2026-12-23T11:00:00.000Z"});
  expect(reviewPatch({location_review_status:"provider_error"},now,5)).toMatchObject({location_review_status:"missing",location_review_next_at:null});
  expect(reviewPatch({location_review_status:"ambiguous"},now,1)).toMatchObject({location_review_next_at:null});
 });
 it("waiting for budget does not spend the attempt counter or exhaust a pending address",()=>{
  expect(reviewPatch({location_review_status:"pending",location_lookup_deferred:true},now,12)).toMatchObject({location_review_attempts:12,location_review_status:"pending",location_review_next_at:"2026-12-23T01:00:00.000Z"});
  expect(reviewPatch({location_review_status:"provider_error",locality_attempted:true,location_lookup_deferred:false},now,5)).toMatchObject({location_review_attempts:6,location_review_status:"missing",location_review_reason:expect.stringContaining("Limit faktycznych prób")});
  const address={city:"Poznań",street:"Zamenhofa",number:"142",simcs:["0969400"],source:"opis przedmiotu zamówienia" as const};
  expect(reviewPatch({location_review_status:"located",latitude:52.4,longitude:16.9,location_accuracy_km:10,address_query:address,location_lookup_deferred:true},now,7)).toMatchObject({location_review_status:"located",location_review_attempts:7,location_review_next_at:"2026-12-23T01:00:00.000Z"});
 });
 it("keeps an existing approximate position in the actual retry queue when no lookup budget remains",async()=>{
  const address={city:"Poznań",street:"Zamenhofa",number:"142",simcs:["0969400"],source:"opis przedmiotu zamówienia" as const};
  const read:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ["eq","is","in","or","order","limit","select"])read[k]=vi.fn(()=>read);
  read.returns=vi.fn(async()=>({data:[{id:"case",source:"bzp",external_id:"test",title:"Przebudowa szkoły w Poznaniu",work_location:"Poznań",location_review_source:"tytuł ogłoszenia + GUGiK PRNG",location_review_address:address,latitude:52.4,longitude:16.9,location_accuracy_km:10,updated_at:now.toISOString(),location_review_attempts:7}],error:null}));
  const write:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ["eq","is","update","select"])write[k]=vi.fn(()=>write);write.maybeSingle=vi.fn(async()=>({data:{id:"case"},error:null}));
  const net=vi.fn(),db={from:vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(write)};
  const result=await reviewPendingLocations({db:db as unknown as Parameters<typeof reviewPendingLocations>[0]["db"],workspaceId:"tenant",settings:{...defaults,radius_km:60},now,notices:[],geocodeFetch:net as unknown as typeof fetch,maxLookups:0,maxAddressLookups:0});
  expect(net).not.toHaveBeenCalled();expect(result).toMatchObject({checked:1,budgetDeferred:1,located:0});
  expect(write.update).toHaveBeenCalledWith(expect.objectContaining({location_review_attempts:7,location_review_status:"located",latitude:52.4,longitude:16.9,location_accuracy_km:10,location_review_next_at:"2026-12-23T01:00:00.000Z"}));
  expect(db.from).toHaveBeenCalledTimes(2);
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
 it("resolves the actual manually county-qualified Mirosław case without dropping the user's qualifier",async()=>{
  const read:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ["eq","is","in","or","order","limit","select"])read[k]=vi.fn(()=>read);
  read.returns=vi.fn(async()=>({data:[{id:"case",source:"bzp",external_id:"2026/BZP 00612741/01",title:"Budowa kanalizacji sanitarnej w ul. Piotrowskiej w m. Mirosław wraz z remontem drogi.",work_location:"Mirosław, pow. płocki",location_review_source:"ręczna edycja użytkownika",updated_at:now.toISOString(),location_review_attempts:0}],error:null}));
  const write:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ["eq","is","update","select"])write[k]=vi.fn(()=>write);write.maybeSingle=vi.fn(async()=>({data:{id:"case"},error:null}));
  const net=vi.fn(),event={insert:vi.fn(async()=>({error:null}))},db={from:vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(write).mockReturnValueOnce(event)};
  const result=await reviewPendingLocations({db:db as unknown as Parameters<typeof reviewPendingLocations>[0]["db"],workspaceId:"tenant",settings:{...defaults,radius_km:60},now,notices:[],geocodeFetch:net as unknown as typeof fetch});
  expect(net).not.toHaveBeenCalled();expect(result).toMatchObject({checked:1,located:1,outside:1,failed:0});
  expect(write.update).toHaveBeenCalledWith(expect.objectContaining({work_location:"Mirosław, pow. płocki",location_review_status:"located",worksite_set:null,distance_km:null,location_review_source:expect.stringMatching(/^ręczna /)}));
  expect(write.eq).toHaveBeenCalledWith("updated_at",now.toISOString());
 });
 it("persists scope-only address and upgrades an existing approximate point atomically",async()=>{
  const address={city:"Poznań",street:"Zamenhofa",number:"142",simcs:["0969400"],source:"opis przedmiotu zamówienia" as const};
  const base={location_review_status:"located" as const,address_query:address,latitude:52.4,longitude:16.9,location_accuracy_km:10};
  expect(reviewPatch(base,now,0)).toMatchObject({location_review_address:address,location_review_next_at:"2026-12-23T01:00:00.000Z"});
  expect(reviewPatch({...base,address_attempted:true,address_resolution:"provider_error"},now,0)).toMatchObject({location_review_status:"located",location_review_next_at:"2026-12-23T05:00:00.000Z"});
  expect(reviewPatch({...base,address_attempted:true,address_resolution:"rejected"},now,0)).toMatchObject({location_review_next_at:null});
  const read:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ["eq","is","in","or","order","limit","select"])read[k]=vi.fn(()=>read);
  read.returns=vi.fn(async()=>({data:[{id:"case",source:"bzp",external_id:"test",title:"Przebudowa szkoły w Poznaniu",work_location:"Poznań",location_review_source:"tytuł ogłoszenia + GUGiK PRNG",location_review_address:address,latitude:52.4,longitude:16.9,location_accuracy_km:10,updated_at:now.toISOString(),location_review_attempts:1}],error:null}));
  const write:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ["eq","is","update","select"])write[k]=vi.fn(()=>write);write.maybeSingle=vi.fn(async()=>({data:{id:"case"},error:null}));
  const event={insert:vi.fn(async()=>({error:null}))},db={from:vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(write).mockReturnValueOnce(event)};
  const net=vi.fn(async()=>Response.json({type:"address","only exact numbers":1,"found objects":15,"returned objects":1,results:{"1":{city:"Poznań",street:"Ludwika Zamenhofa",number:"142",simc:"0969400",x:"16.9409325",y:"52.38194855",city_accuracy:"1",street_part_accuracy:"1",street_accuracy:"0.55556"}}}));
  const result=await reviewPendingLocations({db:db as unknown as Parameters<typeof reviewPendingLocations>[0]["db"],workspaceId:"tenant",settings:{...defaults,radius_km:60},now,notices:[],geocodeFetch:net as unknown as typeof fetch,maxAddressLookups:1});
  expect(net).toHaveBeenCalledTimes(1);expect(result).toMatchObject({checked:1,located:1});
  expect(write.eq).toHaveBeenCalledWith("updated_at",now.toISOString());
  expect(write.eq).toHaveBeenCalledWith("latitude",52.4);expect(write.update).toHaveBeenCalledWith(expect.objectContaining({latitude:52.38194855,location_accuracy_km:0.1,location_review_next_at:null}));
  expect(event.insert).toHaveBeenCalledWith(expect.objectContaining({kind:"location_enriched",detail:expect.objectContaining({origin:"precise_address_upgrade"})}));
 });

});


describe("offline repair for terminal public titles",()=>{
 it("corrects the full locality and linear scope with no provider call, leaving unchanged ambiguities alone",async()=>{
  const rows=[
   {id:"full",title:"Remont oczyszczalni ścieków w miejscowości Lipnica Wielka w roku 2027",work_location:"Lipnica",location_review_source:"tytuł ogłoszenia"},
   {id:"linear",title:"Budowa drogi na odcinku od Strzelewa do Zielonczyna - etap I",work_location:"Zielonczyn",location_review_source:"opis przedmiotu zamówienia"},
   {id:"same",title:"Modernizacja boiska przy ul. Horacego w Poznaniu",work_location:"Poznań",location_review_source:"tytuł ogłoszenia"}
  ].map(r=>({...r,source_url:"https://example.test/notice",updated_at:now.toISOString(),location_review_attempts:1}));
  const read:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ["eq","is","in","gt","order","select"])read[k]=vi.fn(()=>read);
  read.limit=vi.fn(async()=>({data:rows,error:null}));
  const write:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ["eq","is","update","select"])write[k]=vi.fn(()=>write);write.maybeSingle=vi.fn(async()=>({data:{id:"case"},error:null}));
  const event={insert:vi.fn(async()=>({error:null}))},db={from:vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(write).mockReturnValueOnce(event).mockReturnValueOnce(write).mockReturnValueOnce(event)};
  const result=await reviewTerminalTitleLocations({db:db as unknown as Parameters<typeof reviewTerminalTitleLocations>[0]["db"],workspaceId:"tenant",settings:defaults,now});
  expect(result).toEqual({checked:3,corrected:2,located:0,failed:0});
  expect(read.is).toHaveBeenCalledWith("source_revision_published_at",null);
  expect(write.eq).toHaveBeenCalledWith("updated_at",now.toISOString());
  expect(write.update.mock.calls[0][0]).toMatchObject({work_location:"Lipnica Wielka",location_review_status:"pending",location_review_attempts:1});
  expect(write.update.mock.calls[1][0]).toMatchObject({location_review_status:"area"});
  expect(write.update.mock.calls[0][0]).not.toHaveProperty("latitude");
  expect(event.insert).toHaveBeenCalledTimes(2);
 });
});

it('keeps verified administrative qualifier for a deferred exact-original locality lookup',async()=>{
  const read:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ['eq','is','in','or','order','limit','select'])read[k]=vi.fn(()=>read);
  read.returns=vi.fn(async()=>({data:[{id:'case',source:'bzp',external_id:'test',title:'Remont drogi w Łomnicy',work_location:'Łomnica, gmina Mysłakowice, woj. dolnośląskie',location_review_source:'oryginał BZP – kwalifikator miejsca robót',latitude:null,longitude:null,location_accuracy_km:null,location_review_address:null,updated_at:now.toISOString(),location_review_attempts:0}],error:null}));
  const write:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ['eq','is','update','select'])write[k]=vi.fn(()=>write);write.maybeSingle=vi.fn(async()=>({data:{id:'case'},error:null}));
  const event={insert:vi.fn(async()=>({error:null}))},db={from:vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(write).mockReturnValueOnce(event)};
  const net=vi.fn(async(input:URL)=>{expect(input.searchParams.get('address')).toBe('Łomnica');return Response.json({type:'city','found objects':2,results:{
    '1':{city:'Łomnica',commune:'Mysłakowice',county:'karkonoski',voivodeship:'dolnośląskie',x:'15.81',y:'50.85',simc:'0123456',accuracy:'1'},
    '2':{city:'Łomnica',commune:'Trzcianka',county:'czarnkowsko-trzcianecki',voivodeship:'wielkopolskie',x:'16.5',y:'53.03',simc:'0123457',accuracy:'1'}
  }})});
  const result=await reviewPendingLocations({db:db as unknown as Parameters<typeof reviewPendingLocations>[0]['db'],workspaceId:'tenant',settings:defaults,now,notices:[],geocodeFetch:net as unknown as typeof fetch,maxLookups:1});
  expect(result).toMatchObject({checked:1,located:1,outside:1});expect(net).toHaveBeenCalledTimes(1);
  expect(write.update).toHaveBeenCalledWith(expect.objectContaining({latitude:50.85,longitude:15.81,location_review_status:'located',location_accuracy_km:5,distance_km:null,location_review_source:expect.stringContaining('kwalifikator miejsca robót')}));
});
