import {beforeEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({user:vi.fn(),role:vi.fn(),access:vi.fn(),service:vi.fn(),from:vi.fn(),failScope:false}));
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
import {GET} from '../app/api/company/tenders/document-facts/route';
const w='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',url='https://example.test/api/company/tenders/document-facts?workspaceId='+w+'&tenderId='+id;
beforeEach(()=>{vi.resetAllMocks();m.failScope=false;m.user.mockResolvedValue({id:'actor'});m.role.mockResolvedValue('member');m.access.mockResolvedValue(true);m.service.mockReturnValue({from:m.from});});
function sourceFixture(){
 const c={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:{id},error:null})};c.select.mockReturnValue(c);c.eq.mockReturnValue(c);
 const docs={select:vi.fn(),eq:vi.fn(),order:vi.fn(),limit:vi.fn().mockResolvedValue({data:[{id:'d',title:'SWZ',version:1,source_url:'https://example.test/swz',content_excerpt:'Termin składania ofert: 05.01.2027 09:00\nMontaż hydrantów naziemnych DN80.'}],count:1,error:null})};docs.select.mockReturnValue(docs);docs.eq.mockReturnValue(docs);docs.order.mockReturnValue(docs);
 m.from.mockReturnValueOnce(c).mockReturnValueOnce(docs);return docs;
}
describe('document facts route',()=>{
 it('denies access before any case data read',async()=>{
  m.access.mockResolvedValue(false);expect((await GET(new Request(url))).status).toBe(403);expect(m.service).not.toHaveBeenCalled();
 });
 it('exactly scopes source reads and returns facts and scope from the same authorized read',async()=>{
  const docs=sourceFixture(),r=await GET(new Request(url));expect(r.status).toBe(200);
  expect(docs.eq).toHaveBeenCalledWith('workspace_id',w);expect(docs.eq).toHaveBeenCalledWith('tender_id',id);expect(docs.limit).toHaveBeenCalledWith(150);expect(m.from).toHaveBeenCalledTimes(2);
  expect(await r.json()).toMatchObject({candidates:[{kind:'date',date:'2027-01-05T08:00:00.000Z',documentId:'d'}],coverage:{read:1,partial:false},
    scope:{method:'local_rules',evidence:[{documentId:'d',version:1,kind:'works',quote:'Montaż hydrantów naziemnych DN80.'}],coverage:{series:1,readable:1}}});
 });
 it('keeps already verified fact candidates available if the optional local scope agent fails',async()=>{
  sourceFixture();m.failScope=true;const r=await GET(new Request(url));expect(r.status).toBe(200);
  expect(await r.json()).toMatchObject({candidates:[{kind:'date',documentId:'d'}],scopeError:'Nie udało się potwierdzić odczytu zakresu.'});
  expect(m.from).toHaveBeenCalledTimes(2);
 });
});
