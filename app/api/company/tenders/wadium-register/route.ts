import {NextResponse} from 'next/server';
import {randomUUID} from 'node:crypto';
import {getRequestUser} from '@/lib/auth';
import {getWorkspaceRoleForUser} from '@/lib/data/workspace';
import {hasDomainAccess} from '@/lib/authorization';
import {createServiceSupabaseClient} from '@/lib/supabase/service';
import {lotCaseRef,safeLotUrl,type LotDoc} from '../../../../../lib/tenders/market-lots';
import {readNoticeFormalEvidence} from '../../../../../lib/tenders/notice-formal';
import {WADIUM_BOOK_KEY,WADIUM_CASE_LIMIT,WADIUM_LIMIT,readWadiumBook,appendWadium,wadiumScopes,requirementViews,caseInstrumentViews,wadiumPortfolio,warsawCivil,type WadiumCase,type WadiumContext,type WadiumBook} from '../../../../../lib/tenders/wadium-register';
const id=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const fields='id,title,buyer,source,reference,external_id,source_url,procedure_url,published_at,offer_deadline,source_revision_published_at,revision_key,updated_at';
type Db=ReturnType<typeof createServiceSupabaseClient>;
async function authorize(req:Request,w:unknown,t:unknown,level:'read'|'write'){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:'Brak aktywnej sesji.'},401)} as const;
 if(!id(w)||!(t===null&&level==='read'||id(t))||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:'investments',level,projectId:null}))return {ok:false,response:reply({error:'Brak dostępu.'},403)} as const;
 return {ok:true,w,t,user} as const;
}
async function evidence(db:Db,w:string,c:WadiumCase):Promise<WadiumContext|null>{
 const [d,e]=await Promise.all([
 db.from('tender_documents').select('id,title,version,source_url,content_excerpt',{count:'exact'}).eq('workspace_id',w).eq('tender_id',c.id).order('id',{ascending:true}).limit(75),
 db.from('tender_events').select('id,kind,detail,created_at',{count:'exact'}).eq('workspace_id',w).eq('tender_id',c.id).in('kind',['source_added','source_change','clarification_received','clarification_logged']).order('created_at',{ascending:true}).order('id',{ascending:true}).limit(120)]);
 if(d.error||e.error)throw Error();const after=await db.from('tender_cases').select('id,updated_at').eq('workspace_id',w).eq('id',c.id).maybeSingle();
 if(after.error)throw Error();if(!after.data||after.data.updated_at!==c.updated_at)return null;
 const docsComplete=d.count===(d.data??[]).length,eventsComplete=e.count===(e.data??[]).length,events=e.data??[];
 const originals=events.filter(r=>r.kind==='source_added'),o=originals[0]?.detail,sourceChanges=events.filter(r=>r.kind!=='source_added').map(r=>r.id);
 const wholeVerified=eventsComplete&&c.source==='bzp'&&!c.source_revision_published_at&&!c.revision_key&&sourceChanges.length===0&&originals.length===1&&obj(o)&&o.notice_external_id===c.external_id&&o.source_url===c.source_url&&typeof o.notice_published_at==='string'&&c.published_at!==null&&Date.parse(o.notice_published_at)===Date.parse(c.published_at)&&readNoticeFormalEvidence(o.original_formal_evidence)?.lots==='no';
 return {c,docs:docsComplete?(d.data??[]) as LotDoc[]:[],docsComplete,eventsComplete,wholeVerified,sourceChanges};
}
async function context(db:Db,w:string,t:string,write:boolean){
 const r=await db.from('tender_cases').select(fields+(write?',formal_checklist':',book:formal_checklist->wadium_register_book,lotBook:formal_checklist->market_lot_book')).eq('workspace_id',w).eq('id',t).maybeSingle();
 if(r.error)throw Error();if(!r.data)return null;
 const c=r.data as unknown as WadiumCase&{formal_checklist?:unknown};
 if(write){const b=obj(c.formal_checklist)?c.formal_checklist:{};c.book=b[WADIUM_BOOK_KEY];c.lotBook=b.market_lot_book;}
 const book=readWadiumBook(c.book),ctx=await evidence(db,w,c);
 return !book||!ctx?{invalid:true as const}:{invalid:false as const,book,ctx,c};
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams;if(p.getAll('workspaceId').length!==1||p.getAll('tenderId').length>1)return reply({error:'Nieprawidłowy zakres.'},400);
 const a=await authorize(req,p.get('workspaceId'),p.get('tenderId'),'read');if(!a.ok)return a.response;const db=createServiceSupabaseClient(),asOf=new Date().toISOString(),today=warsawCivil(asOf)!;
 if(a.t){const r=await context(db,a.w,a.t,false);if(!r)return reply({error:'Nie znaleziono sprawy.'},404);if(r.invalid)return reply({error:'Karta lub historia zmieniła się. Odśwież.'},409);
  const {c,ctx,book}=r;return reply({caseVersion:c.updated_at,caseRef:lotCaseRef(c),scopes:wadiumScopes(ctx),wholeVerified:ctx.wholeVerified,complete:ctx.docsComplete&&ctx.eventsComplete,sourceUrls:[...new Set([safeLotUrl(c.procedure_url),safeLotUrl(c.source_url)].filter(Boolean))],documents:ctx.docs.filter(d=>safeLotUrl(d.source_url)&&d.content_excerpt&&!ctx.docs.some(x=>x.title===d.title&&x.id!==d.id&&x.version>=d.version)).map(({id,title,version,source_url})=>({id,title,version,source_url})),requirements:requirementViews(book,ctx),instruments:caseInstrumentViews(book,ctx,today),records:book.records.map(({id,recordedAt,action})=>({id,recordedAt,action})),limit:WADIUM_LIMIT,today,asOf});}
 const result=await db.from('tender_cases').select('id,title,book:formal_checklist->wadium_register_book',{count:'exact'}).eq('workspace_id',a.w).not('formal_checklist->wadium_register_book','is',null).order('updated_at',{ascending:false}).order('id',{ascending:true}).limit(WADIUM_CASE_LIMIT+1);
 if(result.error)throw Error();const cases=(result.data??[]) as unknown as {id:string;title:string;book:unknown}[];let partial=result.count!==cases.length||cases.length>WADIUM_CASE_LIMIT,unavailable=0;
 const rows:{caseId:string;title:string;book:WadiumBook}[]=[];
 for(const c of cases.slice(0,WADIUM_CASE_LIMIT)){const book=readWadiumBook(c.book);if(!book){partial=true;unavailable++;continue;}rows.push({caseId:c.id,title:c.title,book});}
 return reply({...wadiumPortfolio(rows,today,partial),checked:Math.min(cases.length,WADIUM_CASE_LIMIT),unavailable,today,asOf});
 }catch{return reply({error:'Nie udało się odczytać rejestru wadium.'},500);}}
export async function POST(req:Request){try{
 if(req.headers.get('sec-fetch-site')==='cross-site'||req.headers.get('origin')&&req.headers.get('origin')!==new URL(req.url).origin)return reply({error:'Żądanie spoza aplikacji.'},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')??''))return reply({error:'Wymagany JSON.'},415);
 const cap=24000;if(Number(req.headers.get('content-length')||0)>cap)return reply({error:'Za duże żądanie.'},413);
 let b:Record<string,unknown>;try{const reader=req.body?.getReader();if(!reader)return reply({error:'Brak treści.'},400);const dec=new TextDecoder();let size=0,raw='';try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>cap)return reply({error:'Za duże żądanie.'},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}const x=JSON.parse(raw);if(!obj(x)||Object.keys(x).length!==4||Object.keys(x).some(k=>!['workspaceId','tenderId','caseVersion','review'].includes(k)))throw Error();b=x;}catch{return reply({error:'Nieprawidłowy JSON.'},400);}
 const a=await authorize(req,b.workspaceId,b.tenderId,'write');if(!a.ok||!a.t)return a.ok?reply({error:'Brak dostępu.'},403):a.response;
 const db=createServiceSupabaseClient(),r=await context(db,a.w,a.t,true);if(!r)return reply({error:'Nie znaleziono sprawy.'},404);if(r.invalid||b.caseVersion!==r.c.updated_at)return reply({error:'Karta zmieniła się. Odśwież.'},409);
 const next=appendWadium(r.book,b.review,r.ctx,randomUUID(),a.user.id,new Date().toISOString());
 if(!next)return reply({error:'Niepotwierdzony zakres, źródło, forma, kwota, data, powielony dowód lub sprzeczna kolejność zdarzeń.'},409);
 const saved=await db.from('tender_cases').update({formal_checklist:{...(obj(r.c.formal_checklist)?r.c.formal_checklist:{}),[WADIUM_BOOK_KEY]:next}}).eq('workspace_id',a.w).eq('id',a.t).eq('updated_at',r.c.updated_at).select('id,updated_at').maybeSingle();
 if(saved.error)throw Error();if(!saved.data)return reply({error:'Karta zmieniła się równocześnie. Odśwież.'},409);return reply({saved:true,caseVersion:saved.data.updated_at},201);
 }catch{return reply({error:'Nie udało się zapisać rejestru wadium.'},500);}}
