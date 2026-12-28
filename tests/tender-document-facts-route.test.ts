import {beforeEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({user:vi.fn(),role:vi.fn(),access:vi.fn(),service:vi.fn(),from:vi.fn(),failScope:false,failWorksite:false,failDates:false,failAmounts:false,failFormal:false}));
vi.mock('@/lib/auth',()=>({getRequestUser:m.user}));
vi.mock('@/lib/data/workspace',()=>({getWorkspaceRoleForUser:m.role}));
vi.mock('@/lib/authorization',()=>({hasDomainAccess:m.access}));
vi.mock('@/lib/supabase/service',()=>({createServiceSupabaseClient:m.service}));
vi.mock('@/lib/tenders/document-required-facts',()=>import('../lib/tenders/document-required-facts'));
vi.mock('@/lib/tenders/scope-agent',async()=>{
 const actual=await import('../lib/tenders/scope-agent');
 return {...actual,recognizeTenderScope:(...args:Parameters<typeof actual.recognizeTenderScope>)=>{
  if(m.failScope)throw Error('fixture scope failure');return actual.recognizeTenderScope(...args);
 }};
});
vi.mock('@/lib/tenders/worksite-agent',async()=>{
 const actual=await import('../lib/tenders/worksite-agent');
 return {...actual,recognizeTenderWorksite:(...args:Parameters<typeof actual.recognizeTenderWorksite>)=>{
  if(m.failWorksite)throw Error('fixture worksite failure');return actual.recognizeTenderWorksite(...args);
 }};
});
vi.mock('@/lib/tenders/date-agent',async()=>{
 const actual=await import('../lib/tenders/date-agent');return {...actual,recognizeTenderDates:(...args:Parameters<typeof actual.recognizeTenderDates>)=>{if(m.failDates)throw Error('fixture dates failure');return actual.recognizeTenderDates(...args);}};
});
vi.mock('@/lib/tenders/value-agent',async()=>{
 const actual=await import('../lib/tenders/value-agent');return {...actual,recognizeTenderAmounts:(...args:Parameters<typeof actual.recognizeTenderAmounts>)=>{if(m.failAmounts)throw Error('fixture amounts failure');return actual.recognizeTenderAmounts(...args);}};
});
vi.mock('@/lib/tenders/formal-agent',async()=>{
 const actual=await import('../lib/tenders/formal-agent');return {...actual,recognizeTenderFormal:(...args:Parameters<typeof actual.recognizeTenderFormal>)=>{if(m.failFormal)throw Error('fixture formal failure');return actual.recognizeTenderFormal(...args);}};
});
import {GET} from '../app/api/company/tenders/document-facts/route';
const w='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',url='https://example.test/api/company/tenders/document-facts?workspaceId='+w+'&tenderId='+id;
beforeEach(()=>{vi.resetAllMocks();m.failScope=false;m.failWorksite=false;m.failDates=false;m.failAmounts=false;m.failFormal=false;m.user.mockResolvedValue({id:'actor'});m.role.mockResolvedValue('member');m.access.mockResolvedValue(true);m.service.mockReturnValue({from:m.from});});
function sourceFixture(){
 const c={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:{id,value_pln:1250000,value_basis:'net',value_kind:'official_estimate',offer_deadline:'2027-01-05T08:00:00Z',work_location:'Łekno',latitude:52.839,longitude:17.295,location_review_source:'miejsce wskazane w ogłoszeniu + GUGiK PRNG, SIMC 0531909'},error:null})};c.select.mockImplementation((projection:string)=>{expect(projection.split(",").sort()).toEqual(["id","latitude","location_accuracy_km","location_review_source","location_review_status","longitude","work_location","worksite_set","offer_deadline","questions_deadline","site_visit_at","value_pln","value_basis","value_kind","value_source_url","planned_value_pln","planned_value_plan_ref","planned_value_position","planned_value_source_url","planned_value_items"].sort());return c;});c.eq.mockReturnValue(c);
 const docs={select:vi.fn(),eq:vi.fn(),order:vi.fn(),limit:vi.fn().mockResolvedValue({data:[{id:'d',title:'SWZ',version:1,source_url:'https://example.test/swz',content_excerpt:'Termin składania ofert: 05.01.2027 09:00\nMontaż hydrantów naziemnych DN80.\nMiejsce robót: Łekno, gmina Wągrowiec\nSzacunkowa wartość zamówienia netto: 1 250 000,00 PLN\nWadium: 15 000 PLN'}],count:1,error:null})};docs.select.mockReturnValue(docs);docs.eq.mockReturnValue(docs);docs.order.mockReturnValue(docs);
 m.from.mockReturnValueOnce(c).mockReturnValueOnce(docs);return docs;
}
describe('document facts route',()=>{
 it('denies access before any case data read',async()=>{
  m.access.mockResolvedValue(false);expect((await GET(new Request(url))).status).toBe(403);expect(m.service).not.toHaveBeenCalled();
 });
 it('exactly scopes source reads and returns facts and scope from the same authorized read',async()=>{
  const docs=sourceFixture(),r=await GET(new Request(url));expect(r.status).toBe(200);
  expect(docs.eq).toHaveBeenCalledWith('workspace_id',w);expect(docs.eq).toHaveBeenCalledWith('tender_id',id);expect(docs.limit).toHaveBeenCalledWith(150);expect(m.from).toHaveBeenCalledTimes(2);
  expect(await r.json()).toMatchObject({candidates:expect.arrayContaining([expect.objectContaining({kind:'date',date:'2027-01-05T08:00:00.000Z',documentId:'d'})]),coverage:{read:1,partial:false},
    scope:{method:'local_rules',evidence:expect.arrayContaining([expect.objectContaining({documentId:'d',version:1,kind:'works',quote:'Montaż hydrantów naziemnych DN80.'})]),coverage:{series:1,readable:1}},worksite:{evidence:[{documentId:'d',result:{status:'located'},comparison:'same_locality'}]},dates:{evidence:[{documentId:'d',kind:'offer',comparison:'matches',value:{instant:'2027-01-05T08:00:00.000Z'}}]},amounts:{evidence:expect.arrayContaining([{documentId:'d',kind:'estimate',comparison:'matches',amount:1250000,basis:'net'}].map(e=>expect.objectContaining(e)))},formal:{evidence:[expect.objectContaining({documentId:'d',kind:'wadium',quote:'Wadium: 15 000 PLN'})]}});
 });
 it('isolates formal agent failure with exactly the same two reads',async()=>{
  sourceFixture();m.failFormal=true;const r=await GET(new Request(url));expect(r.status).toBe(200);const body=await r.json();expect(body.scope.evidence.length).toBeGreaterThan(0);expect(body.formalError).toBeTruthy();expect(body.formal).toBeUndefined();expect(m.from).toHaveBeenCalledTimes(2);
 });
 it('isolates value agent failure from facts and other agents',async()=>{
  sourceFixture();m.failAmounts=true;const r=await GET(new Request(url));expect(r.status).toBe(200);const body=await r.json();expect(body.candidates.some((c:{kind:string})=>c.kind==='amount')).toBe(true);expect(body.scope.evidence.length).toBeGreaterThan(0);expect(body.dates.evidence.length).toBeGreaterThan(0);expect(body.amountsError).toBeTruthy();expect(m.from).toHaveBeenCalledTimes(2);
 });
 it('isolates date agent failure from facts and other agents',async()=>{
  sourceFixture();m.failDates=true;const r=await GET(new Request(url));expect(r.status).toBe(200);const body=await r.json();expect(body.candidates[0].kind).toBe('date');expect(body.scope.evidence.length).toBeGreaterThan(0);expect(body.worksite.evidence.length).toBeGreaterThan(0);expect(body.datesError).toBeTruthy();expect(m.from).toHaveBeenCalledTimes(2);
 });
 it('isolates worksite failure from facts and scope',async()=>{
  sourceFixture();m.failWorksite=true;const r=await GET(new Request(url));expect(r.status).toBe(200);const body=await r.json();expect(body.candidates[0].kind).toBe('date');expect(body.scope.evidence.length).toBeGreaterThan(0);expect(body.worksiteError).toBeTruthy();expect(m.from).toHaveBeenCalledTimes(2);
 });
 it('keeps already verified fact candidates available if the optional local scope agent fails',async()=>{
  sourceFixture();m.failScope=true;const r=await GET(new Request(url));expect(r.status).toBe(200);
  expect(await r.json()).toMatchObject({candidates:expect.arrayContaining([expect.objectContaining({kind:'date',documentId:'d'})]),scopeError:'Nie udało się potwierdzić odczytu zakresu.'});
  expect(m.from).toHaveBeenCalledTimes(2);
 });
});
