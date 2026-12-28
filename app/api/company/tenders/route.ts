import {parseClarificationSource,planClarificationSource} from "../../../../lib/tenders/clarification-source";
import type {InferenceReceipt} from "@/lib/tenders/inference-budget";
import {WADIUM_BOOK_KEY} from "../../../../lib/tenders/wadium-register";
import {RENEWAL_KEY} from "../../../../lib/tenders/contract-renewal";
import {FUNNEL_KEY} from "../../../../lib/tenders/bid-funnel";
import {MARKET_LOT_KEY} from "../../../../lib/tenders/market-lots";
import {MARKET_RATE_KEY} from "../../../../lib/tenders/market-unit-rates";
import {ORGANIZATION_KEY} from "../../../../lib/tenders/organization-register";
import {WORK_SCHEDULE_KEY,WORK_PLAN_LIMIT,readWorkBook,buildWorkPlan,duplicateWorkPlan} from "../../../../lib/tenders/work-schedule";
import {SUPPLY_REQUEST_KEY,SUPPLY_PACK_LIMIT,readSupplyBook,buildSupplyPack,duplicateSupplyPack,appendSupplyReply} from "../../../../lib/tenders/supply-requests";
import {localWarsawDate} from "../../../../lib/tenders/subcontractor-comparison";
import {frozenRealizationRecord,projectRealizationBasis,realizationStatus} from "../../../../lib/tenders/realization-review";
import {PACKAGE_FREEZE_KEY,buildFreezeRecord,readFreezeHistory} from "../../../../lib/tenders/offer-package-freeze";
import {projectDocumentKey} from "../../../../lib/tenders/reviewed-project-links";
import {swzBookCurrent} from "../../../../lib/tenders/swz-document-tasks";
import {CUSTOM_PREP_KEY,changeCustomTask,invalidateCustomDependencies} from "../../../../lib/tenders/custom-preparation";
import {PROJECT_LINK_KIND,PROJECT_UNLINK_KIND} from "../../../../lib/tenders/reviewed-project-links";
import {reviewPlatformNotice,platformCaseFields,platformIdentityPatterns,canonicalPlatformCard} from "../../../../lib/tenders/platform-manual";
import {reviewBkNotice,bkCaseFields} from "../../../../lib/tenders/bk-manual";
import {parseQualificationMatrix} from "@/lib/tenders/qualification-matrix";
import {PREPARATION_KEY,updatePreparation,assignPreparation,validAssignee} from "@/lib/tenders/preparation-tasks";
import {SWZ_TASK_KEY,buildSwzTaskBook,readSwzTaskBook,type SwzDoc} from "../../../../lib/tenders/swz-document-tasks";
import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/auth";
import { hasDomainAccess, type AccessLevel } from "@/lib/authorization";
import { getWorkspaceRoleForUser } from "@/lib/data/workspace";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { buyerHistory, BUYER_HISTORY_LIMIT, BUYER_AWARD_LIMIT } from "@/lib/tenders/buyer-history";
import {marketHistory,MARKET_HISTORY_LIMIT} from "../../../../lib/tenders/market-chronology";
import {marketResultLearning,verifiedLearningCostBasis} from "../../../../lib/tenders/market-learning";
import {marketPortfolio,MARKET_EVENT_KINDS,PORTFOLIO_EVENT_LIMIT} from "@/lib/tenders/market-portfolio";
import { historicalRates,RATE_HISTORY_LIMIT } from "@/lib/tenders/rate-history";
import {estimateReadiness} from "../../../../lib/tenders/estimate-readiness";
import { calculateEstimates, validateEstimate } from "@/lib/tenders/estimates";
import { draftTenderQuestions,type QuestionCoverage } from "@/lib/tenders/questions";
import { worksiteRanges,parseWorksiteSet } from "@/lib/tenders/worksite-set";
import {capWagrowiecScope} from "@/lib/tenders/wagrowiec-source-scope";
import { canTransitionTender, hasRecordedTenderOffer, defaults, distanceKm, externalLink, MAX_RADIUS_KM, questionDraftingAvailable, sourceChoices, tenderScanDistance, tenderStatuses, type TenderStatus } from "@/lib/tenders/policy";
import { parseOfferReview } from "@/lib/tenders/offer-review";
import {marketObservationRevision,marketObservationId,matchesOpeningCase} from "../../../../lib/tenders/market-observation";
import { makeHypotheticalPrice, money, type MarketOffer } from "@/lib/tenders/market-comparison";
import { isIndustry } from "@/lib/tenders/industries";
import { isBzpProvince,BZP_PROVINCES,isRegionalWindow,DEFAULT_REGIONAL_WINDOW,REGIONAL_WINDOWS } from "@/lib/tenders/bzp-regions";
import { emptyScanSettings, runTenderScan, type ScanSettings } from "@/lib/tenders/run-scan";
import { parsePlannedValue,withPlannedValueTier,EMPTY_PLANNED_VALUE,PLANNED_VALUE_FIELDS,type PlannedTenderValue } from "@/lib/tenders/planned-value";
import { parseTenderValue,parseValueThresholds,valueThresholds,withTenderValueTier,type TenderValue } from "@/lib/tenders/value";

import { parseIndexQuery,indexRpcArgs,advancedIndex,advancedIndexRpcArgs,excludedIndexRpcArgs,indexCursor,TenderIndexInputError,type IndexCounts } from "@/lib/tenders/tender-index";

import {parseAgendaQuery,agendaRpcArgs,agendaCursor,type AgendaItem} from "@/lib/tenders/tender-agenda";

import {parseRotationSettings} from "@/lib/tenders/regional-rotation";

export const runtime = "nodejs";
export const maxDuration = 150;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Db = ReturnType<typeof createServiceSupabaseClient>;
type Bag = Record<string, unknown>;
class InputError extends Error { constructor(message: string, public status = 400) { super(message); } }
const reply = (value: unknown, status=200) => NextResponse.json(value, {status,headers:{"Cache-Control":"no-store"}});
const trim = (v: unknown, max=250) => typeof v==="string"?v.trim().slice(0,max):"";
const object = (v:unknown):Bag => v && typeof v==="object"&&!Array.isArray(v)?v as Bag:{};
const hash = (v:string) => createHash("sha256").update(v).digest("hex");
function uuid(v:unknown, label:string){const s=trim(v,50);if(!uuidPattern.test(s))throw new InputError(`Nieprawidłowy identyfikator: ${label}.`);return s;}
function num(v:unknown,min:number,max:number,label:string) {
  const x = typeof v==="number"?v:typeof v==="string"&&v.trim()?Number(v):NaN;
  if(!Number.isFinite(x)||x<min||x>max)throw new InputError(`Nieprawidłowa wartość: ${label}.`);
  return x;
}
function url(v:unknown){if(v==null||v==="")return null;const p=externalLink(trim(v,2048));if(!p)throw new InputError("Adres źródła musi być poprawnym adresem HTTPS.");return p;}
function timestamp(v:unknown){
  if(v==null||v==="")return null;
  const s=trim(v,64);
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(s)||!Number.isFinite(Date.parse(s)))throw new InputError("Nieprawidłowa data: wymagana strefa czasowa.");
  return new Date(s).toISOString();
}
function requiredText(v:unknown,max:number,label:string){if(typeof v!=="string"||!v.trim()||v.trim().length>max)throw new InputError(`${label}: wymagany tekst do ${max} znaków.`);return v.trim();}
function checked<T>(r:{data:T;error:unknown}){if(r.error)throw r.error;return r.data;}
function normalizePatch(raw:unknown) {
  const x=object(raw), patch:Bag={};
  if("title" in x)patch.title=requiredText(x.title,350,"Nazwa");
  for(const key of ["reference","buyer","work_location","notes"] as const)if(key in x)patch[key]=trim(x[key],key==="notes"?8000:250)||null;
  for(const key of ["source_url","procedure_url"] as const)if(key in x)patch[key]=url(x[key]);
  for(const key of ["offer_deadline","questions_deadline","site_visit_at"] as const)if(key in x)patch[key]=timestamp(x[key]);
  if("wadium" in x)patch.wadium=x.wadium===null||x.wadium===""?null:num(x.wadium,0,1e9,"wadium");
  if("formal_checklist" in x){
    const rows=Object.entries(object(x.formal_checklist));
    if(rows.length>30 || rows.some(([k,v])=>["offer_record","qualification_matrix",PREPARATION_KEY,SWZ_TASK_KEY,CUSTOM_PREP_KEY,PACKAGE_FREEZE_KEY,SUPPLY_REQUEST_KEY,WORK_SCHEDULE_KEY,ORGANIZATION_KEY,MARKET_RATE_KEY,MARKET_LOT_KEY,FUNNEL_KEY,RENEWAL_KEY,WADIUM_BOOK_KEY].includes(k)||!(/^[a-zA-Z0-9_-]{1,60}$/.test(k)) || typeof v!=="boolean"))throw new InputError("Nieprawidłowa checklista formalna.");
    patch.formal_checklist=Object.fromEntries(rows);
  }
  return patch;
}
async function auth(request:Request,workspaceId:string,level:AccessLevel){
  const u=await getRequestUser(request);
  if(!u)throw new InputError("Brak aktywnej sesji.",401);
  if(!await getWorkspaceRoleForUser(u,workspaceId) || !await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level}))
    throw new InputError("Brak dostępu do modułu Przetargi w tej firmie.",403);
  return u;
}
async function findCase(db:Db,workspace:string,id:string){
  const row=checked(await db.from("tender_cases").select("*").eq("workspace_id",workspace).eq("id",id).maybeSingle());
  if(!row)throw new InputError("Nie znaleziono przetargu w tej firmie.",404);
  return row;
}
async function insertEvent(db:Db, workspaceId:string,tenderId:string|null, actorId:string,kind:string,detail:Bag={}){
  checked(await db.from("tender_events").insert({workspace_id:workspaceId,tender_id:tenderId,actor_id:actorId,kind,detail}));
}
async function insertMarketObservation(db:Db,workspaceId:string,tenderId:string,actorId:string,kind:"market_opening_logged"|"market_award_logged",detail:Bag){
  const revision=marketObservationRevision(kind,detail), id=marketObservationId(workspaceId,tenderId,kind,revision);
  const result=await db.from("tender_events").insert({id,workspace_id:workspaceId,tender_id:tenderId,actor_id:actorId,kind,detail:{...detail,revision,firstSeenAt:new Date().toISOString(),notificationAt:null}});
  if(!result.error)return true;
  if(result.error.code!=="23505")throw result.error;
  const existing=checked(await db.from("tender_events").select("detail").eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("id",id).eq("kind",kind).maybeSingle());
  if(object(existing?.detail).revision!==revision)throw result.error;
  return false;
}
async function pendingClarificationsForCase(db:Db, workspaceId:string, tenderId:string) {
  // Unlike the activity feed, action items never age out. Read both event kinds
  // under the same tenant and tender scope, using a stable keyset rather than offsets.
  const pageSize=100;
  const pending:Array<{id:string;kind:string;detail:unknown;created_at:string}>=[];
  let after:string|undefined;
  while(true){
    const base=db.from("tender_events").select("id,kind,detail,created_at").eq("workspace_id",workspaceId)
      .eq("tender_id",tenderId).eq("kind","clarification_logged");
    const page=checked(await (after?base.gt("id",after):base).order("id",{ascending:true}).limit(pageSize))??[];
    if(!page.length)break;
    // The existing unique index permits at most one resolution per logged event.
    const resolved=checked(await db.from("tender_events").select("detail").eq("workspace_id",workspaceId)
      .eq("tender_id",tenderId).eq("kind","clarification_resolved")
      .in("detail->>event_id",page.map(row=>row.id)).limit(pageSize))??[];
    const resolvedIds=new Set(resolved.map(row=>object(row.detail).event_id));
    pending.push(...page.filter(row=>!resolvedIds.has(row.id)));
    if(page.length<pageSize)break;
    after=page[page.length-1].id;
  }
  return pending.sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||a.id.localeCompare(b.id));
}
function recover(error:unknown){
  if(error instanceof TenderIndexInputError)return reply({error:error.message},400);
  if(error instanceof InputError)return reply({error:error.message},error.status);
  const code=typeof error==="object"&&error&&"code" in error?String(error.code):"";
  if(code==="42P01"||code==="PGRST205"||code==="PGRST202"||code==="42883")return reply({error:"Moduł wymaga zastosowania migracji TenderLoop w Supabase."},503);
  if(code==="23505")return reply({error:"Taki zapis już istnieje. Odśwież dane."},409);
  return reply({error:"Nie udało się wykonać operacji w TenderLoop."},500);
}
export async function GET(request:Request){
  try{
    const params=new URL(request.url).searchParams;
    const workspaceId=uuid(params.get("workspaceId"),"firma");
    const reader=await auth(request,workspaceId,"read");
    const db=createServiceSupabaseClient();
    const rawTender=params.get("tenderId");
    if(rawTender){
      const tenderId=uuid(rawTender,"przetarg");
      const tender=await findCase(db,workspaceId,tenderId);
      const format=params.get("format");
      if(format==="preparation-team"){
        await auth(request,workspaceId,"write");
        const members=checked(await db.from("workspace_members").select("user_id,role").eq("workspace_id",workspaceId).order("user_id").limit(41))??[];
        if(members.length>40)throw new InputError("Lista zespołu przekracza bezpieczny limit 40 osób. Przypisanie niedostępne.",409);
        const eligible=[];
        for(const member of members){
          if(!validAssignee(member.user_id)||!["owner","admin","member"].includes(member.role))continue;
          if(await hasDomainAccess({workspaceId,userId:member.user_id,domain:"investments",level:"write"}))eligible.push({id:member.user_id,role:member.role,self:member.user_id===reader.id});
        }
        return reply({members:eligible});
      }
      if(format==="rate-history"){
        if(!questionDraftingAvailable(tender.status as TenderStatus))throw new InputError("Historia stawek jest dostępna po dopuszczeniu analizy szczegółowej.",409);
        const label=requiredText(params.get("label"),250,"Opis pozycji"),unit=requiredText(params.get("unit"),24,"Jednostka");
        if(label.length<3)throw new InputError("Podaj co najmniej trzy znaki opisu.");
        const revisions=checked(await db.from("tender_estimate_revisions").select("tender_id,revision,created_at,snapshot")
          .eq("workspace_id",workspaceId).neq("tender_id",tenderId).order("created_at",{ascending:false}).order("revision",{ascending:false}).limit(RATE_HISTORY_LIMIT))??[];
        const rates=historicalRates(revisions,label,unit,tenderId);
        const ids=[...new Set(rates.map(x=>x.tenderId))];
        const titles=ids.length?checked(await db.from("tender_cases").select("id,title").eq("workspace_id",workspaceId).in("id",ids).limit(ids.length))??[]:[];
        const map=new Map(titles.map(x=>[x.id,x.title]));
        return reply({rates:rates.filter(x=>map.has(x.tenderId)).map(x=>({...x,tenderTitle:map.get(x.tenderId)})),limit:RATE_HISTORY_LIMIT});
      }
      if(format==="buyer-history"){
        const buyer=typeof tender.buyer==="string"?tender.buyer:"";
        if(!buyer.trim())return reply({history:buyerHistory("",tenderId,[],[],0)});
        // Never use a buyer argument from the client; the selected case, exact
        // buyer name, and authenticated workspace are the only query scope.
        const result=await db.from("tender_cases").select("id,title,buyer,status,source_url,offer_deadline,published_at",{count:"exact"})
          .eq("workspace_id",workspaceId).eq("buyer",buyer).neq("id",tenderId)
          .order("published_at",{ascending:false,nullsFirst:false}).order("id",{ascending:false}).limit(BUYER_HISTORY_LIMIT);
        const rows=checked(result)??[];
        const ids=rows.filter(row=>row.buyer===buyer&&row.id!==tenderId).map(row=>row.id);
        const events=ids.length?checked(await db.from("tender_events").select("tender_id,detail,created_at")
          .eq("workspace_id",workspaceId).eq("kind","market_award_logged").in("tender_id",ids)
          .order("created_at",{ascending:false}).order("id",{ascending:false}).limit(BUYER_AWARD_LIMIT+1))??[]:[];
        return reply({history:buyerHistory(buyer,tenderId,rows,events,result.count??null)});
      }
      if(format==="market-comparison"){
        const events=(kind:string)=>db.from("tender_events").select("id,detail,created_at").eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("kind",kind).order("created_at",{ascending:false}).order("id",{ascending:false});
        const [benchmark,openingRows,awardRows]=await Promise.all([events("hypothetical_price_frozen").limit(1).maybeSingle(),events("market_opening_logged").limit(MARKET_HISTORY_LIMIT+1),events("market_award_logged").limit(MARKET_HISTORY_LIMIT+1)]);
        const frozen=checked(benchmark),opening=marketHistory(checked(openingRows)??[]),award=marketHistory(checked(awardRows)??[]);
        const learning=marketResultLearning(frozen,checked(openingRows)??[],checked(awardRows)??[],opening.truncated||award.truncated);
        const frozenDetail=object(frozen?.detail),revision=frozenDetail.estimateRevision;
        let learningCostBasis=null;
        if(learning.minimumTarget&&typeof revision==="number"&&Number.isSafeInteger(revision)&&revision>0){
          const saved=await db.from("tender_estimate_revisions").select("revision,snapshot").eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("revision",revision).maybeSingle();
          if(!saved.error)learningCostBasis=verifiedLearningCostBasis(frozenDetail,saved.data);
        }
        return reply({benchmark:frozen,opening:opening.latest,award:award.latest,learning,learningCostBasis,history:{opening:opening.history,award:award.history,limit:MARKET_HISTORY_LIMIT,truncated:opening.truncated||award.truncated}});
      }
      if(format==="frozen-cost-basis"){
        if(!realizationStatus(tender.status))throw new InputError("Porównanie po złożeniu oferty lub archiwizacji, z ręcznym potwierdzeniem umowy.",409);
        const version=params.get("revision"),record=typeof version==="string"&&/^[1-9]\d{0,6}$/.test(version)?frozenRealizationRecord(tender.formal_checklist,Number(version),params.get("zipSha"),params.get("recordedAt")):null;
        if(!record)throw new InputError("Nie znaleziono dokładnego zapisanego protokołu paczki ofertowej.",404);
        const snapshot=checked(await db.from("tender_estimate_revisions").select("revision,snapshot").eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("revision",record.revision).maybeSingle());
        const basis=snapshot&&snapshot.revision===record.revision?projectRealizationBasis({...snapshot.snapshot,revision:snapshot.revision},record):null;
        if(!basis)throw new InputError("Nie udało się potwierdzić kompletnego zamrożonego kosztorysu FULL.",409);
        return reply({basis});
      }
      if(format==="estimate-readiness"){
        if(!["detailed","priced"].includes(String(tender.status)))throw new InputError("Kontrola kosztorysu jest dostępna po dopuszczeniu analizy szczegółowej.",409);
        const expected=params.get("revision");
        if(!expected||!/^\d{1,7}$/.test(expected)||Number(expected)<1||params.getAll("revision").length!==1)throw new InputError("Podaj dokładny numer rewizji.");
        const current=checked(await db.from("tender_estimate_revisions").select("revision,created_at,snapshot").eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("revision",{ascending:false}).limit(1).maybeSingle());
        if(!current||current.revision!==Number(expected))throw new InputError("Rewizja kosztorysu zmieniła się. Odśwież kartę.",409);
        const readiness=estimateReadiness(current);
        if(!readiness)throw new InputError("Nie udało się potwierdzić zapisanej wyceny.",409);
        return reply({readiness});
      }
      if(format==="estimate"||format==="xlsx"){
        const [current,previous]=checked(await db.from("tender_estimate_revisions").select("revision,snapshot").eq("workspace_id",workspaceId)
          .eq("tender_id",tenderId).order("revision",{ascending:false}).limit(2))??[];
        if(format==="xlsx"){
          if(!current)throw new InputError("Nie ma zapisanej wersji kosztorysu.",404);
          const {exportEstimateWorkbook}=await import("@/lib/tenders/estimate-workbook");
          const bytes=exportEstimateWorkbook({...current.snapshot,revision:current.revision},previous?{...previous.snapshot,revision:previous.revision}:null);
          return new NextResponse(new Uint8Array(bytes).buffer,{headers:{
            "Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition":'attachment; filename="TenderLoop_kosztorys_v'+current.revision+'.xlsx"',
            "Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
        }
        return reply({estimates:current?{...current.snapshot,revision:current.revision}:{rows:[],overhead:0,profit:0,labor_rate:30,revision:0},
          previousEstimate:previous?{...previous.snapshot,revision:previous.revision}:null});
      }
      if(format==="detail-history"){
        const kind=params.get("kind"),rawPage=params.get("page")??"0";
        if(!["documents","questions","events"].includes(kind??"")||!/^\d{1,3}$/.test(rawPage)||Number(rawPage)>300||params.getAll("kind").length!==1||params.getAll("page").length>1)throw new InputError("Nieprawidłowa strona historii.");
        const page=Number(rawPage),size=30,from=page*size,to=from+size-1;
        const result=kind==="documents"?await db.from("tender_documents").select("id,title,source_url,content_excerpt,version,created_at",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from,to):kind==="questions"?await db.from("tender_questions").select("id,title,body,evidence,status,version,receipt,created_at,approved_at,sent_at,document_id",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("created_at",{ascending:true}).order("id",{ascending:true}).range(from,to):await db.from("tender_events").select("id,kind,detail,created_at",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).not("kind","in",`(${PROJECT_LINK_KIND},${PROJECT_UNLINK_KIND})`).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from,to);
        if(result.error)throw result.error;
        const rows=result.data??[],total=result.count;
        if(total===null||total<0)throw new InputError("Nie potwierdzono liczby zapisów. Odśwież.",503);
        return reply({kind,page,size,total,rows,hasMore:from+rows.length<total,capped:page===300&&from+rows.length<total});
      }
      const [docs,questions,events,estimateRef,pendingClarifications,siteSettings]=await Promise.all([
        db.from("tender_documents").select("id,title,source_url,content_excerpt,version,created_at",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(75),
        db.from("tender_questions").select("id,title,body,evidence,status,version,receipt,created_at,approved_at,sent_at,document_id",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("created_at",{ascending:true}).order("id",{ascending:true}).limit(150),
        db.from("tender_events").select("id,kind,detail,created_at",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).not("kind","in",`(${PROJECT_LINK_KIND},${PROJECT_UNLINK_KIND})`).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(50),
        db.from("tender_estimate_revisions").select("revision").eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("revision",{ascending:false}).limit(1).maybeSingle(),
        pendingClarificationsForCase(db,workspaceId,tenderId),
        parseWorksiteSet(tender.worksite_set)?db.from("tender_settings").select("*").eq("workspace_id",workspaceId).maybeSingle():Promise.resolve({data:null,error:null}),
      ]);
      const documentRows=checked(docs)??[],questionRows=checked(questions)??[],eventRows=checked(events)??[];
      const pageInfo=(read:number,total:number|null|undefined)=>({read,total:total??null,partial:typeof total!=="number"||read!==total});
      return reply({tender:{...tender,...worksiteRanges(tender.worksite_set,checked(siteSettings)??emptyScanSettings(workspaceId))},documents:documentRows,questions:questionRows,events:eventRows,history:{documents:pageInfo(documentRows.length,docs.count),questions:pageInfo(questionRows.length,questions.count),events:pageInfo(eventRows.length,events.count)},pendingClarifications,estimates:{revision:checked(estimateRef)?.revision??0}});
    }
    if(params.get("format")==="market-portfolio"){
      const groups=await Promise.all(MARKET_EVENT_KINDS.map(kind=>db.from("tender_events").select("tender_id,kind,detail,created_at")
        .eq("workspace_id",workspaceId).eq("kind",kind).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(PORTFOLIO_EVENT_LIMIT+1)));
      const lists=groups.map(result=>checked(result)??[]),events=lists.flatMap(list=>list.slice(0,PORTFOLIO_EVENT_LIMIT));
      const ids=[...new Set(events.map(event=>event.tender_id).filter((id):id is string=>typeof id==="string"&&uuidPattern.test(id)))];
      const cases=ids.length?checked(await db.from("tender_cases").select("id,title,buyer,source_url").eq("workspace_id",workspaceId).in("id",ids).limit(ids.length))??[]:[];
      return reply({portfolio:marketPortfolio(cases,events,lists.some(list=>list.length>PORTFOLIO_EVENT_LIMIT))});
    }
    if(params.get("format")==="open_nexus_candidates"){
      const limit=params.get("limit")??"25";
      if(!/^\d{1,3}$/.test(limit)||Number(limit)<1||Number(limit)>100||params.getAll("limit").length>1)throw new InputError("Nieprawidłowy limit kandydatów CSV.");
      return reply({preview:checked(await db.rpc("read_tender_open_nexus_candidates",{p_workspace:workspaceId,p_limit:Number(limit)}))});
    }
    if(params.get("format")==="open_nexus_coverage"){
      const hours=params.get("hours")??"24";
      if(!/^\d{1,2}$/.test(hours)||Number(hours)<1||Number(hours)>48||params.getAll("hours").length>1)throw new InputError("Nieprawidłowy okres pokrycia CSV.");
      const [coverage,settings,role]=await Promise.all([db.rpc("tender_open_nexus_coverage",{p_hours:Number(hours)}),
        db.from("tender_settings").select("enabled,open_nexus_daily_enabled,open_nexus_hourly_enabled").eq("workspace_id",workspaceId).maybeSingle(),
        getWorkspaceRoleForUser(reader,workspaceId)]);
      const profile=checked(settings);
      return reply({coverage:{...object(checked(coverage)),workspaceDailyEnabled:profile?.open_nexus_daily_enabled===true,workspaceHourlyEnabled:profile?.open_nexus_hourly_enabled===true,dailyScannerEnabled:profile?.enabled===true,canManageDaily:["owner","admin"].includes(role??"")}});
    }
    if(params.get("format")==="deferred"){
      const filter=params.get("filter")??"all",pageText=params.get("page")??"0";
      if(!["all","due","waiting","manual","expired"].includes(filter)||!/^\d{1,2}$/.test(pageText)||Number(pageText)>15||params.getAll("filter").length>1||params.getAll("page").length>1)throw new InputError("Nieprawidłowy filtr kolejki.");
      return reply({deferred:checked(await db.rpc("read_tender_deferred_review",{p_workspace:workspaceId,p_filter:filter,p_page:Number(pageText)}))});
    }
    if(params.get("format")==="rotation"){
      return reply({rotation:checked(await db.rpc("read_tender_rotation",{p_workspace:workspaceId}))});
    }
    if(params.get("format")==="agenda"){
      const settings=checked(await db.from("tender_settings").select("*").eq("workspace_id",workspaceId).maybeSingle());
      const profile=settings??emptyScanSettings(workspaceId),thresholds=valueThresholds(profile);
      const q=parseAgendaQuery(params,workspaceId,profile);
      const raw=checked(await db.rpc("read_tender_agenda",agendaRpcArgs(q))) as {deadlines:AgendaItem[];total:number;caseTotal:number;kindCounts:Record<string,number>};
      if(!raw||!Array.isArray(raw.deadlines))throw new Error("Missing tender agenda result");
      const {deadlines:rows,...counts}=raw,hasMore=rows.length>q.limit,deadlines=rows.slice(0,q.limit);
      return reply({deadlines,settings:{...profile,...thresholds},counts,
        agenda:{asOf:q.asOf,from:q.from,to:q.to,period:q.period,days:q.days,kind:q.kind,limit:q.limit,hasMore,
        nextCursor:hasMore?agendaCursor(q,deadlines[deadlines.length-1]):null,radius:q.radius,phase:q.phase,location:q.location,
        order:q.period==="past"?"date_id_kind_desc":"date_id_kind_asc"}});
    }
    if(params.get("format")==="index"||params.get("format")==="map"){
      const settings=checked(await db.from("tender_settings").select("*").eq("workspace_id",workspaceId).maybeSingle());
      const profile=settings??emptyScanSettings(workspaceId),thresholds=valueThresholds(profile);
      const q=parseIndexQuery(params,workspaceId,profile);
      const raw=checked(await db.rpc(q.exclusions?"read_tender_index_excluded":advancedIndex(q)?"read_tender_index_filtered":"read_tender_index",q.exclusions?excludedIndexRpcArgs(q):advancedIndex(q)?advancedIndexRpcArgs(q):indexRpcArgs(q))) as IndexCounts & {tenders:Array<{id:string;created_at:string} & TenderValue & Record<string,unknown>>};
      if(!raw||!Array.isArray(raw.tenders))throw new Error("Missing tender index result");
      const {tenders:rows,...counts}=raw;
      const hasMore=rows.length>q.limit,page=rows.slice(0,q.limit);
      const plannedRows=page.length?checked(await db.from("tender_cases").select("id,"+PLANNED_VALUE_FIELDS).eq("workspace_id",workspaceId).in("id",page.map(row=>row.id)))??[]:[];
      const plans=new Map((plannedRows as unknown as Array<PlannedTenderValue&{id:string}>).map(row=>[row.id,row]));
      const tenders=page.map(row=>withPlannedValueTier(withTenderValueTier({...row,...plans.get(row.id)},thresholds),thresholds));
      const runs=q.format==="index"&&!q.afterId?checked(await db.from("tender_scan_runs").select("id,run_key,status,summary,created_at,finished_at").eq("workspace_id",workspaceId).order("created_at",{ascending:false}).limit(20))??[]:undefined;
      return reply({tenders,settings:{...profile,...thresholds},...(runs!==undefined?{runs}:{}),counts,
        index:{format:q.format,limit:q.limit,asOf:q.asOf,hasMore,truncated:q.format==="map"&&hasMore,nextCursor:q.format==="index"&&hasMore?indexCursor(q,page[page.length-1]):null,
        order:q.format==="map"?"local_first_created_at_desc_id_desc":"created_at_desc_id_desc",radius:q.radius,phase:q.phase,deadline:q.deadline,location:q.location}});
    }
    const [cases,settings,runs] = await Promise.all([
      db.from("tender_cases").select("*").eq("workspace_id",workspaceId).order("updated_at",{ascending:false}).limit(250),
      db.from("tender_settings").select("*").eq("workspace_id",workspaceId).maybeSingle(),
      db.from("tender_scan_runs").select("id,run_key,status,summary,created_at,finished_at").eq("workspace_id",workspaceId).order("created_at",{ascending:false}).limit(20),
    ]);
    const profile=checked(settings)??emptyScanSettings(workspaceId),thresholds=valueThresholds(profile);
    return reply({tenders:(checked(cases)??[]).map(row=>({...withPlannedValueTier(withTenderValueTier(row,thresholds),thresholds),...worksiteRanges(row.worksite_set,profile)})),settings:{...profile,...thresholds},runs:checked(runs)??[]});
  }catch(e){return recover(e);}
}
export async function POST(request:Request){
  try{
    // Do not accept cross-origin browser mutation requests. Same-origin cookie auth
    // and explicitly authorized internal Bearer clients keep their existing behavior.
    if(request.headers.get("sec-fetch-site")==="cross-site")throw new InputError("Żądanie spoza aplikacji.",403);
    if(!/^application\/json(?:;|$)/i.test(request.headers.get("content-type")??""))throw new InputError("Wymagany JSON.",415);
    if(Number(request.headers.get("content-length")||0)>512000)throw new InputError("Żądanie jest za duże.",413);
    let b:Bag;
    try{const raw=await request.text();if(raw.length>512000)throw new InputError("Żądanie jest za duże.",413);b=object(JSON.parse(raw));}
    catch(e){if(e instanceof InputError)throw e;throw new InputError("Nieprawidłowy JSON.");}
    const workspaceId=uuid(b.workspaceId,"firma");
    const action=trim(b.action,35);
    const approvalAction=["approveQuestion","recordQuestionSent","resolveClarification","freezeHypotheticalPrice","freezeOfferPackage"].includes(action) || (action==="update" && ["detailed","submitted"].includes(trim(object(b.patch).status)));
    const user=await auth(request,workspaceId,approvalAction?"approve":["settings","valueThresholds","rotationSettings","openNexusDaily","openNexusHourly"].includes(action)?"admin":"write");
    const db=createServiceSupabaseClient();
    if(action==="openNexusDaily"||action==="openNexusHourly"){
      const role=await getWorkspaceRoleForUser(user,workspaceId);
      if(!["owner","admin"].includes(role??""))throw new InputError("Wymagany właściciel lub administrator firmy.",403);
      if(typeof b.enabled!=="boolean")throw new InputError("Wymagana wyraźna decyzja.");
      if(b.enabled){
        const profile=checked(await db.from("tender_settings").select("enabled").eq("workspace_id",workspaceId).maybeSingle());
        if(!profile?.enabled)throw new InputError("Najpierw włącz i zapisz skaner dzienny.");
      }
      const enabled=checked(await db.rpc(action==="openNexusHourly"?"set_tender_open_nexus_hourly":"set_tender_open_nexus_daily",{p_workspace:workspaceId,p_enabled:b.enabled}));
      await insertEvent(db,workspaceId,null,user.id,action==="openNexusHourly"?"open_nexus_hourly_changed":"open_nexus_daily_changed",{enabled});
      return reply({ok:true,enabled});
    }
    if(action==="settings"){
      const x=object(b.settings);
      const sourceInput=Array.isArray(x.sources)?x.sources:[];
      if(sourceInput.some(value=>!sourceChoices.some(s=>s===value)))throw new InputError("Nieobsługiwane źródło.");
      const sources=sourceInput.filter((value):value is typeof sourceChoices[number]=>sourceChoices.some(s=>s===value));
      const requestedIndustries=x.industries===undefined?defaults.industries:x.industries;
      if(!Array.isArray(requestedIndustries)||requestedIndustries.some(value=>!isIndustry(value)))throw new InputError("Nieobsługiwana branża.");
      const industries=[...new Set(requestedIndustries.filter(isIndustry))];
      const keywords=[...new Set((Array.isArray(x.keywords)?x.keywords:[]).map(k=>trim(k,70)).filter(Boolean))].slice(0,30);
      if(x.enabled===true&&!sources.length)throw new InputError("Włącz co najmniej jedno obsługiwane źródło.");
      if(x.enabled===true&&!industries.length&&!keywords.length)throw new InputError("Wybierz branżę lub wpisz dodatkowe słowa kluczowe.");
      const row=capWagrowiecScope({...defaults,workspace_id:workspaceId,enabled:x.enabled===true,
        area_label:trim(x.area_label,100)||defaults.area_label,radius_km:num(x.radius_km,1,MAX_RADIUS_KM,"promień"),
        center_lat:num(x.center_lat,-90,90,"szerokość"),center_lon:num(x.center_lon,-180,180,"długość"),
        sources:[...new Set(sources)],industries,keywords});
      const settings=checked(await db.from("tender_settings").upsert(row,{onConflict:"workspace_id"}).select("*").single());
      await insertEvent(db,workspaceId,null,user.id,"settings_changed",{enabled:row.enabled,sources:row.sources,industries:row.industries,radius_km:row.radius_km});
      return reply({ok:true,settings});
    }
    if(action==="rotationSettings"){
      const rotation=parseRotationSettings(b.rotation);
      if(!rotation)throw new InputError("Wybierz maksymalnie 4 województwa, przedziały publikacji i częstotliwość 1, 2, 3 lub 7 dni.");
      if(rotation.enabled){
        const settings=checked(await db.from("tender_settings").select("*").eq("workspace_id",workspaceId).maybeSingle<ScanSettings>());
        if(!settings?.enabled||!settings.sources.includes("bzp"))throw new InputError("Włącz zapisany skaner i źródło BZP przed uruchomieniem rotacji.");
      }
      checked(await db.from("tender_regional_rotation").upsert({workspace_id:workspaceId,...rotation},{onConflict:"workspace_id"}));
      await insertEvent(db,workspaceId,null,user.id,"regional_rotation_changed",rotation);
      return reply({ok:true,rotation:checked(await db.rpc("read_tender_rotation",{p_workspace:workspaceId}))});
    }
    if(action==="valueThresholds"){
      const thresholds=parseValueThresholds(b.thresholds);
      if(!thresholds)throw new InputError("Podaj dodatnie progi PLN, przy czym drugi musi być wyższy od pierwszego (maks. 2 miejsca po przecinku).");
      // A settings-only write must preserve the geographical scanner profile.
      const settings=checked(await db.from("tender_settings").upsert({workspace_id:workspaceId,...thresholds},{onConflict:"workspace_id"}).select("*").single());
      await insertEvent(db,workspaceId,null,user.id,"value_thresholds_changed",thresholds);
      return reply({ok:true,settings});
    }
    if(action==="scan"||action==="regionalScan"){
      const settings=checked(await db.from("tender_settings").select("*").eq("workspace_id",workspaceId).maybeSingle<ScanSettings>());
      if(!settings?.enabled)throw new InputError("Włącz i zapisz profil skanera przed uruchomieniem.");
      const regional=action==="regionalScan";
      const province=b.province;
      const regionalWindow=b.window===undefined?DEFAULT_REGIONAL_WINDOW:b.window;
      if(regional&&(!settings.sources.includes("bzp")||!isBzpProvince(province)))throw new InputError("Włącz BZP i wybierz województwo zamawiającego.");
      if(regional&&!isRegionalWindow(regionalWindow))throw new InputError("Wybierz obsługiwany przedział publikacji BZP.");
      if(!regional&&b.window!==undefined)throw new InputError("Przedział publikacji dotyczy tylko zadań regionalnych.");
      const scan=await runTenderScan({workspaceId,settings,mode:regional?"regional":"manual",...(regional&&isBzpProvince(province)&&isRegionalWindow(regionalWindow)&&{regionalProvince:province,regionalWindow})});
      const summary=object(scan.summary);
      const message=("deduplicated" in scan&&scan.deduplicated)?`Ten zakres ma już zapisany skan na dziś (${scan.status}). Wyświetlono poprzedni wynik, bez ponownego pobrania źródeł.`:scan.status==="skipped"?(summary.reason==="daily_window"?"Okno 19:58–20:59 jest zarezerwowane dla skanera dziennego.":summary.reason==="day_mismatch"?"Zmieniła się data w Polsce. Uruchom skan ponownie.":"Skan pominięty: odczekaj co najmniej 2 minuty od ostatniego skanu w tej przestrzeni."):scan.status==="ok"?`Skan ukończony: ${summary.confirmedInside??0} nowych w promieniu, ${summary.borderline??0} na granicy, ${summary.unknown??0} do weryfikacji. Zaktualizowane lokalizacje: ${summary.geolocationUpdated??0}.`:scan.status==="partial"?"Skan częściowy. Nie wszystkie źródła lub rekordy udało się sprawdzić.":"Nie udało się ukończyć skanu. Szczegóły są w historii profilu.";
      return reply({ok:scan.status!=="error",scan:{...scan,message:regional&&isBzpProvince(province)&&isRegionalWindow(regionalWindow)?`Uzupełnienie BZP (${REGIONAL_WINDOWS[regionalWindow].label}, zamawiający: ${BZP_PROVINCES[province]}). ${message}`:message}});
    }
    if(action==="reviewBkNotice"||action==="importBkNotice"){
      const profile=checked(await db.from("tender_settings").select("*").eq("workspace_id",workspaceId).maybeSingle<ScanSettings>())??defaults;
      let review:ReturnType<typeof reviewBkNotice>;
      try{review=reviewBkNotice(b.notice,profile);}catch(e){throw new InputError(e instanceof Error?e.message:"Nieprawidłowy rekord BK.");}
      // Canonical identity is stable across repeated manual imports. An existing
      // exact source card (including legacy manual entries) requires review, not overwrite.
      const current=()=>db.from("tender_cases").select("id").eq("workspace_id",workspaceId);
      const urls=[review.source.url,review.source.url+"/"];
      const found=await Promise.all([
        current().eq("source","manual").eq("external_id","bk:"+review.source.id).limit(2),
        current().in("source_url",urls).limit(2),current().in("procedure_url",urls).limit(2),
        current().eq("reference",review.reference).eq("buyer",review.buyer).limit(2)
      ]);
      const existing=[...new Set(found.flatMap(result=>(checked(result)??[]).map(row=>row.id)))];
      if(existing.length)return reply({error:"Identyfikator, adres lub numer i zamawiający występują w rejestrze. Sprawdź istniejące postępowanie, nie nadpisuj go.",existingId:existing.length===1?existing[0]:null},409);
      if(action==="reviewBkNotice")return reply({review});
      if(b.digest!==review.digest)throw new InputError("Dane lub profil zmieniły się od podglądu. Sprawdź ponownie.",409);
      const row=checked(await db.from("tender_cases").insert({...bkCaseFields(review),workspace_id:workspaceId,location_review_checked_at:new Date().toISOString()}).select("*").single());
      await insertEvent(db,workspaceId,row.id,user.id,"case_created",{origin:"bk_manual",source_url:review.source.url,obtained_on:review.obtainedOn,digest:review.digest});
      return reply({ok:true,tender:row},201);
    }
    if(action==="reviewPlatformNotice"||action==="importPlatformNotice"){
      const profile=checked(await db.from("tender_settings").select("*").eq("workspace_id",workspaceId).maybeSingle<ScanSettings>())??defaults;
      let review:ReturnType<typeof reviewPlatformNotice>;
      try{review=reviewPlatformNotice(b.notice,profile);}catch(e){throw new InputError(e instanceof Error?e.message:"Nieprawidłowy rekord platformy.");}
      const current=()=>db.from("tender_cases").select("id,source_url,procedure_url").eq("workspace_id",workspaceId);
      const patterns=platformIdentityPatterns(review.provider,review.platformId);
      const urls=await Promise.all(patterns.flatMap(pattern=>[current().ilike("source_url",pattern).limit(6),current().ilike("procedure_url",pattern).limit(6)]));
      // Never match a similar slug, only an exact canonical platform ID.
      const candidateRows=urls.flatMap(r=>checked(r)??[]);
      const exact= candidateRows.filter(row=>[row.source_url,row.procedure_url].some(link=>{const c=canonicalPlatformCard(link);return c?.provider===review.provider&&c.id===review.platformId;}));
      if(urls.some(x=>(checked(x)??[]).length===6))return reply({error:"Za dużo podobnych zapisów adresu. Wymagana ręczna weryfikacja duplikatów."},409);
      const found=await Promise.all([current().eq("source","manual").eq("external_id",review.source.id).limit(2),current().eq("reference",review.reference).eq("buyer",review.buyer).limit(2)]);
      const existing=[...new Set([...exact,...found.flatMap(result=>checked(result)??[])].map(row=>row.id))];
      if(existing.length)return reply({error:"Identyfikator, adres lub numer i zamawiający występują w rejestrze. Nie nadpisano istniejącej sprawy.",existingId:existing.length===1?existing[0]:null},409);
      if(action==="reviewPlatformNotice")return reply({review});
      if(b.digest!==review.digest)throw new InputError("Dane lub profil zmieniły się od podglądu. Sprawdź ponownie.",409);
      const row=checked(await db.from("tender_cases").insert({...platformCaseFields(review),workspace_id:workspaceId,location_review_checked_at:new Date().toISOString()}).select("*").single());
      await insertEvent(db,workspaceId,row.id,user.id,"case_created",{origin:"platform_manual",platform:review.provider,platform_id:review.platformId,source_url:review.source.url,obtained_on:review.obtainedOn,digest:review.digest});
      return reply({ok:true,tender:row},201);
    }
    if(action==="create"){
      const data=normalizePatch(b.tender);
      if(!data.title)throw new InputError("Wpisz nazwę postępowania.");
      const row=checked(await db.from("tender_cases").insert({...data,workspace_id:workspaceId,source:"manual",external_id:randomUUID(),status:"new"}).select("*").single());
      await insertEvent(db,workspaceId,row.id,user.id,"case_created");
      return reply({ok:true,tender:row},201);
    }
    if(!["update","document","recordClarification","previewClarificationSource","saveClarificationSource","resolveClarification","saveEstimate","draftQuestions","saveQuestion","approveQuestion","recordQuestionSent","freezeHypotheticalPrice","logMarketOpening","logMarketAward","verifyLocation","setTenderValue","setPlannedValue","setPlannedTenderValue","saveQualificationMatrix","savePreparationTask","assignPreparationTask","saveSwzDocumentTasks","changeCustomPreparation","freezeOfferPackage","saveSupplyRequest","recordSupplyReply","saveWorkSchedule"].includes(action))
      throw new InputError("Nieobsługiwana operacja.");
    const tenderId=uuid(b.tenderId,"przetarg");
    const tender=await findCase(db,workspaceId,tenderId);
    if(action==="changeCustomPreparation"){
      if(!["formal","detailed","priced"].includes(tender.status))throw new InputError("Zadania własne dostępne po pierwszej akceptacji.",409);
      if(b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      const at=new Date().toISOString(),changed=changeCustomTask(tender,b.operation,user.id,at,"custom:"+randomUUID());
      if(!changed)throw new InputError("Nieprawidłowe zadanie, cykl zależności, brak poprzednika, termin albo nieukończona zależność.",409);
      const assigned=changed.book.tasks.find(t=>t.id===changed.changedId)?.assignee;
      if(assigned&&["create","edit","status"].includes(String(object(b.operation).kind))){
        const member=checked(await db.from("workspace_members").select("user_id,role").eq("workspace_id",workspaceId).eq("user_id",assigned).maybeSingle());
        if(!member||member.user_id!==assigned||!["owner","admin","member"].includes(member.role)||!await hasDomainAccess({workspaceId,userId:assigned,domain:"investments",level:"write"}))throw new InputError("Przypisana osoba nie ma aktualnego dostępu do edycji przetargów.",403);
      }
      const row=checked(await db.from("tender_cases").update({formal_checklist:{...object(tender.formal_checklist),[CUSTOM_PREP_KEY]:changed.book}}).eq("workspace_id",workspaceId).eq("id",tenderId).eq("updated_at",tender.updated_at).select("*").maybeSingle());
      if(!row)throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"custom_preparation_changed",{task:changed.changedId,operation:object(b.operation).kind,count:changed.book.tasks.length});
      return reply({ok:true,tender:row});
    }
    if(action==="saveWorkSchedule"){
      if(!["detailed","priced","submitted"].includes(tender.status))throw new InputError("Harmonogram robót wymaga zatwierdzonej analizy szczegółowej.",409);
      if(b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      const book=readWorkBook(tender.formal_checklist);
      if(!book||book.plans.length>=WORK_PLAN_LIMIT)throw new InputError("Nieprawidłowa historia lub limit 5 planów. Nie nadpisano danych.",409);
      const docs=await db.from("tender_documents").select("id,version,created_at",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("created_at",{ascending:false}).limit(75);
      if(docs.error)throw docs.error;
      const key=docs.count!==null&&docs.count===(docs.data??[]).length&&docs.count<75?projectDocumentKey(docs.data??[]):null;
      const latest=checked(await db.from("tender_estimate_revisions").select("snapshot,revision").eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("revision",{ascending:false}).limit(1).maybeSingle());
      if(!key||!latest||(await pendingClarificationsForCase(db,workspaceId,tenderId)).length)throw new InputError("Wymagana aktualna zapisana rewizja i rozpatrzone wyjaśnienia.",409);
      const built=buildWorkPlan(b.review,{...latest.snapshot,revision:latest.revision},key,user.id,new Date().toISOString(),randomUUID());
      if(!built.ok)throw new InputError(built.error,409);
      if(duplicateWorkPlan(book,built.plan))throw new InputError("Ten sam harmonogram został już zapisany.",409);
      const row=checked(await db.from("tender_cases").update({formal_checklist:{...object(tender.formal_checklist),[WORK_SCHEDULE_KEY]:{schema:1,plans:[...book.plans,built.plan]}}}).eq("workspace_id",workspaceId).eq("id",tenderId).eq("updated_at",tender.updated_at).select("*").maybeSingle());
      if(!row)throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"work_schedule_saved",{planId:built.plan.id,revision:built.plan.revision,tasks:built.plan.tasks.length,days:built.result.totalDays,unassignedRows:built.result.unassignedRows});
      return reply({ok:true,tender:row},201);
    }
    if(action==="saveSupplyRequest"||action==="recordSupplyReply"){
      if(!(action==="saveSupplyRequest"?["detailed","priced"]:["detailed","priced","submitted"]).includes(tender.status))throw new InputError("Zapytania materiałowe wymagają zatwierdzonej analizy szczegółowej.",409);
      if(b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      const book=readSupplyBook(tender.formal_checklist);
      if(!book)throw new InputError("Nieprawidłowa historia zapytań. Nie nadpisano danych.",409);
      const at=new Date().toISOString();
      let next,detail:Bag;
      if(action==="saveSupplyRequest"){
        if(book.packs.length>=SUPPLY_PACK_LIMIT)throw new InputError("Osiągnięto limit 10 paczek. Zachowano historię.",409);
        const docs=await db.from("tender_documents").select("id,version,created_at",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("created_at",{ascending:false}).limit(75);
        if(docs.error)throw docs.error;
        const key=docs.count!==null&&docs.count===(docs.data??[]).length&&docs.count<75?projectDocumentKey(docs.data??[]):null;
        const latest=checked(await db.from("tender_estimate_revisions").select("snapshot,revision").eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("revision",{ascending:false}).limit(1).maybeSingle());
        if(!key||!latest||(await pendingClarificationsForCase(db,workspaceId,tenderId)).length)throw new InputError("Wymagana aktualna zapisana rewizja i rozpatrzone wyjaśnienia.",409);
        const pack=buildSupplyPack(b.review,{...latest.snapshot,revision:latest.revision},key,user.id,at,randomUUID());
        if(!pack||duplicateSupplyPack(book,pack))throw new InputError("Nieprawidłowy lub powtórzony zakres, ilości albo zmieniona rewizja.",409);
        next={...book,packs:[...book.packs,pack]};detail={packId:pack.id,revision:pack.revision,lines:pack.lines.length};
      }else{
        next=appendSupplyReply(book,b.packId,b.review,user.id,at,randomUUID(),localWarsawDate(new Date(at)));
        if(!next)throw new InputError("Nieprawidłowa lub powtórzona odpowiedź, data albo osiągnięty limit historii.",409);
        detail={packId:b.packId};
      }
      const row=checked(await db.from("tender_cases").update({formal_checklist:{...object(tender.formal_checklist),[SUPPLY_REQUEST_KEY]:next}}).eq("workspace_id",workspaceId).eq("id",tenderId).eq("updated_at",tender.updated_at).select("*").maybeSingle());
      if(!row)throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,action==="saveSupplyRequest"?"supply_request_drafted":"supply_reply_recorded",detail);
      return reply({ok:true,tender:row},201);
    }
    if(action==="freezeOfferPackage"){
      if(!["detailed","priced"].includes(tender.status)||!tender.offer_deadline||Date.parse(tender.offer_deadline)<=Date.now())throw new InputError("Wymagana analiza szczegółowa i aktualny przyszły termin ofert.",409);
      if(b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      const book=readSwzTaskBook(tender.formal_checklist),history=readFreezeHistory(tender.formal_checklist);
      if(!book||!history||history.length>=10)throw new InputError("Brak aktualnego wykazu SWZ lub osiągnięto limit 10 protokołów. Nie nadpisano historii.",409);
      const docs=await db.from("tender_documents").select("id,title,source_url,content_excerpt,version,created_at",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("created_at",{ascending:false}).limit(75);
      if(docs.error)throw docs.error;
      if(docs.count===null||docs.count!==(docs.data??[]).length||docs.count>=75||!swzBookCurrent(book,projectDocumentKey((docs.data??[]) as SwzDoc[]),tender.offer_deadline))throw new InputError("Niepełna lub zmieniona lista źródeł SWZ.",409);
      const latest=checked(await db.from("tender_estimate_revisions").select("snapshot,revision").eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("revision",{ascending:false}).limit(1).maybeSingle());
      if(!latest||validateEstimate({...latest.snapshot,scope_checks:latest.snapshot.scope_checks??{}}).some(issue=>issue.severity==="error")||(await pendingClarificationsForCase(db,workspaceId,tenderId)).length)throw new InputError("Wymagany aktualny kompletny kosztorys i rozpatrzone wyjaśnienia.",409);
      const record=buildFreezeRecord(b.review,book,latest.revision,user.id,new Date().toISOString());
      if(!record)throw new InputError("Niezgodna rewizja, manifest ZIP lub nieukończona lokalna kontrola dokumentów i podpisów.",409);
      if(history.some(r=>r.revision===record.revision&&r.bookRecordedAt===record.bookRecordedAt&&r.zip.sha256===record.zip.sha256&&r.offerAnchor===record.offerAnchor))throw new InputError("Ta paczka i rewizja są już zapisane. Porównaj plik z historią.",409);
      const row=checked(await db.from("tender_cases").update({formal_checklist:{...object(tender.formal_checklist),[PACKAGE_FREEZE_KEY]:[...history,record]}}).eq("workspace_id",workspaceId).eq("id",tenderId).eq("updated_at",tender.updated_at).select("*").maybeSingle());
      if(!row)throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"offer_package_frozen",{revision:record.revision,zip_sha256:record.zip.sha256,files:record.zip.members.length});
      return reply({ok:true,tender:row},201);
    }
    if(action==="saveSwzDocumentTasks"){
      if(!["formal","detailed","priced"].includes(tender.status))throw new InputError("Wykaz dokumentów dostępny po pierwszej akceptacji.",409);
      if(b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      const docs=await db.from("tender_documents").select("id,title,source_url,content_excerpt,version,created_at",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("created_at",{ascending:false}).limit(75);
      if(docs.error)throw docs.error;
      if(docs.count===null||docs.count!==(docs.data??[]).length||docs.count>=75)throw new InputError("Niepełna lista wersji dokumentów. Nie zapisano wykazu.",409);
      const book=buildSwzTaskBook(b.review,(docs.data??[]) as SwzDoc[],tender.offer_deadline,user.id,new Date().toISOString());
      if(!book)throw new InputError("Niepotwierdzony wykaz lub zmienione źródło, termin albo nieprawidłowe dane. Odśwież i sprawdź ponownie.",409);
      if((await pendingClarificationsForCase(db,workspaceId,tenderId)).length)throw new InputError("Najpierw rozpatrz zapisane wyjaśnienia zamawiającego.",409);
      const assignees=[...new Set(book.tasks.flatMap(t=>t.assignee?[t.assignee]:[]))];
      if(assignees.length){
        const members=checked(await db.from("workspace_members").select("user_id,role").eq("workspace_id",workspaceId).in("user_id",assignees).limit(assignees.length))??[];
        for(const id of assignees){const member=members.find(m=>m.user_id===id);
          if(!member||!["owner","admin","member"].includes(member.role)||!await hasDomainAccess({workspaceId,userId:id,domain:"investments",level:"write"}))throw new InputError("Przypisana osoba nie ma aktualnego dostępu do edycji przetargów w tej firmie.",403);
        }
      }
      const previous=readSwzTaskBook(tender.formal_checklist);
      if(Object.hasOwn(object(tender.formal_checklist),SWZ_TASK_KEY)&&!previous)throw new InputError("Zapisany wykaz wymaga naprawy. Nie nadpisano poprzedniej wersji.",409);
      const row=checked(await db.from("tender_cases").update({formal_checklist:{...object(tender.formal_checklist),[SWZ_TASK_KEY]:book}}).eq("workspace_id",workspaceId).eq("id",tenderId).eq("updated_at",tender.updated_at).select("*").maybeSingle());
      if(!row)throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"swz_document_tasks_reviewed",{previousCount:previous?.tasks.length??0,count:book.tasks.length,sourceSet:hash(book.documentKey),offerAnchor:book.offerAnchor});
      return reply({ok:true,tender:row});
    }
    if(action==="saveQualificationMatrix"){
      const rows=parseQualificationMatrix(b.rows);
      if(!rows)throw new InputError("Podaj wszystkie warunki, źródła i dowody wymagane przez macierz.");
      if(typeof b.caseVersion!=="string"||b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta postępowania zmieniła się. Odśwież przed zapisem.",409);
      const formal_checklist={...object(tender.formal_checklist),qualification_matrix:{rows,recorded_at:new Date().toISOString(),recorded_by:user.id}};
      const row=checked(await db.from("tender_cases").update({formal_checklist}).eq("workspace_id",workspaceId).eq("id",tenderId).eq("updated_at",tender.updated_at).select("*").maybeSingle());
      if(!row)throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"qualification_matrix_changed",{decisions:Object.fromEntries(Object.entries(rows).map(([key,value])=>[key,value.decision]))});
      return reply({ok:true,tender:row});
    }
    if(action==="assignPreparationTask"){
      if(b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      if(b.assignee!==null){
        if(!validAssignee(b.assignee))throw new InputError("Nieprawidłowy członek zespołu.");
        const member=checked(await db.from("workspace_members").select("user_id,role").eq("workspace_id",workspaceId).eq("user_id",b.assignee).maybeSingle());
        if(!member||member.user_id!==b.assignee||!["owner","admin","member"].includes(member.role)||!await hasDomainAccess({workspaceId,userId:b.assignee,domain:"investments",level:"write"}))throw new InputError("Członek nie ma aktualnego dostępu do edycji przetargów w tej firmie.",403);
      }
      const checklist=assignPreparation(tender,b.taskId,b.assignee,user.id,new Date().toISOString());
      if(!checklist)throw new InputError("Nieprawidłowe zadanie lub przypisanie.");
      const row=checked(await db.from("tender_cases").update({formal_checklist:invalidateCustomDependencies(tender,checklist,String(b.taskId),user.id,new Date().toISOString())}).eq("workspace_id",workspaceId).eq("id",tenderId).eq("updated_at",tender.updated_at).select("*").maybeSingle());
      if(!row)throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"preparation_task_assignment_changed",{task:b.taskId,assignee:b.assignee});
      return reply({ok:true,tender:row});
    }
    if(action==="savePreparationTask"){
      if(b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      const checklist=updatePreparation(tender,b.taskId,b.taskStatus);
      if(!checklist)throw new InputError("Nieprawidłowe zadanie lub status.");
      const row=checked(await db.from("tender_cases").update({formal_checklist:invalidateCustomDependencies(tender,checklist,String(b.taskId),user.id,new Date().toISOString())}).eq("workspace_id",workspaceId).eq("id",tenderId).eq("updated_at",tender.updated_at).select("*").maybeSingle());
      if(!row)throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"preparation_task_changed",{task:b.taskId,status:b.taskStatus});
      return reply({ok:true,tender:row});
    }
    if(action==="setPlannedValue"||action==="setPlannedTenderValue"){
      if(typeof b.caseVersion!=="string"||b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta postępowania zmieniła się. Odśwież przed zapisem.",409);
      const plan=b.plannedValue===null?null:parsePlannedValue(b.plannedValue,tender);
      if(b.plannedValue!==null&&!plan)throw new InputError("Potwierdź wszystkie dokładne pozycje planu BZP, jego numer i wersję, zgodność pełnego zakresu i tytułu, kwotę netto oraz oficjalny PDF z dowodem.");
      const updated=checked(await db.rpc("set_tender_planned_value",{p_workspace:workspaceId,p_tender:tenderId,p_actor:user.id,p_expected_updated_at:tender.updated_at,p_plan:plan?{...plan,case_title:tender.title}:null}));
      if(!updated)throw new InputError("Karta uległa zmianie. Odśwież ją i potwierdź ponownie.",409);
      return reply({ok:true,tender:updated,message:plan?"Zapisano orientacyjną wartość planowaną netto, nie budżet ani ofertę.":"Usunięto wartość planowaną."});
    }
    if(action==="setTenderValue"){
      if(typeof b.caseVersion!=="string"||b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta postępowania zmieniła się. Odśwież przed zapisem.",409);
      const value=b.value===null?null:parseTenderValue(b.value);
      if(b.value!==null&&!value)throw new InputError("Podaj potwierdzoną dodatnią wartość PLN, podstawę netto/brutto i źródło HTTPS z opisem dowodu. Budżet zamawiającego jest kwotą brutto.");
      if(value?.kind==="buyer_budget"&&(!tender.offer_deadline||!Number.isFinite(Date.parse(tender.offer_deadline))||Date.parse(tender.offer_deadline)>Date.now()))throw new InputError("Zapisuj budżet zamawiającego po potwierdzonym upływie terminu składania ofert.");
      const patch=value?{value_pln:value.amount_pln,value_basis:value.basis,value_kind:value.kind,value_source_url:value.source_url,value_evidence:value.evidence,value_recorded_at:new Date().toISOString()}:
        {value_pln:null,value_basis:null,value_kind:null,value_source_url:null,value_evidence:null,value_recorded_at:null,...EMPTY_PLANNED_VALUE};
      const previous=Object.fromEntries(Object.keys(patch).map(key=>[key,tender[key]??null]));
      const updated=checked(await db.from("tender_cases").update(patch).eq("workspace_id",workspaceId).eq("id",tenderId).eq("updated_at",tender.updated_at).select("*").maybeSingle());
      if(!updated)throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"tender_value_changed",{previous,current:patch});
      return reply({ok:true,tender:updated,message:value?"Zapisano potwierdzoną wartość zamówienia bez zmiany etapu.":"Usunięto oznaczenie wielkości; wartość pozostaje nieznana."});
    }
    if(action==="verifyLocation"){
      if(typeof b.caseVersion!=="string"||b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta postępowania zmieniła się. Odśwież przed zapisem.",409);
      const x=object(b.location);
      if(x.confirmed!==true)throw new InputError("Potwierdź, że współrzędne dotyczą miejsca robót zgodnego ze źródłem.");
      if(["multi_site","area"].includes(tender.location_review_status)||parseWorksiteSet(tender.worksite_set))throw new InputError("Postępowanie obejmuje kilka miejsc lub obszar. Pojedyncza pinezka nie zastąpi zakresu robót. Skoryguj opis miejsca tylko jeśli oficjalne źródło potwierdza jedno miejsce.",409);
      const work_location=requiredText(x.work_location,250,"Miejsce robót"),source_url=url(x.source_url);
      if(!source_url)throw new InputError("Wymagany jest odnośnik HTTPS do źródła lokalizacji.");
      const latitude=num(x.latitude,49,55,"szerokość geograficzna w Polsce"),longitude=num(x.longitude,14,25,"długość geograficzna w Polsce");
      const location_accuracy_km=num(x.accuracy_km??2,0,150,"niepewność lokalizacji");
      const settings=checked(await db.from("tender_settings").select("*").eq("workspace_id",workspaceId).maybeSingle<ScanSettings>())??defaults;
      const range=distanceKm(settings.center_lat,settings.center_lon,latitude,longitude),locationState=tenderScanDistance(range,settings.radius_km,location_accuracy_km);
      const updated=checked(await db.from("tender_cases").update({work_location,latitude,longitude,location_accuracy_km,distance_km:locationState==="inside"?range:null,location_review_status:"located",location_review_reason:"Miejsce robót potwierdzone ręcznie.",location_review_source:"ręczna weryfikacja użytkownika",location_review_checked_at:new Date().toISOString(),location_review_next_at:null,location_review_candidates:null,location_review_address:null,worksite_set:null,location_review_attempts:0}).eq("workspace_id",workspaceId).eq("id",tenderId).eq("updated_at",tender.updated_at).select("*").maybeSingle());
      if(!updated)throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"location_user_verified",{work_location,source_url,latitude,longitude,location_accuracy_km,location_state:locationState,previous:{work_location:tender.work_location,latitude:tender.latitude,longitude:tender.longitude}});
      return reply({ok:true,tender:updated,message:"Zapisano wskazane miejsce robót, bez zmiany etapu udziału."});
    }
    if(action==="freezeHypotheticalPrice"){
      if(!["detailed","priced"].includes(tender.status as string))throw new InputError("Cena hipotetyczna wymaga dopuszczonej analizy szczegółowej.",409);
      if(!tender.offer_deadline||Date.parse(tender.offer_deadline)<=Date.now())throw new InputError("Wzorzec ceny zapisuj tylko przed potwierdzonym terminem ofert.",409);
      const x=object(b.benchmark),revision=num(x.revision,1,1000000,"rewizja");
      if(!Number.isSafeInteger(revision))throw new InputError("Nieprawidłowa rewizja kosztorysu.");
      const [revisionResult,outcomes]=await Promise.all([
        db.from("tender_estimate_revisions").select("snapshot,revision").eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("revision",{ascending:false}).limit(1).maybeSingle(),
        db.from("tender_events").select("id").eq("workspace_id",workspaceId).eq("tender_id",tenderId).in("kind",["market_opening_logged","market_award_logged"]).limit(1),
      ]);
      if((checked(outcomes)??[]).length)throw new InputError("Zarejestrowano już wynik. Nie można ustalać ceny odniesienia po poznaniu ofert.",409);
      const current=checked(revisionResult);
      if(!current||current.revision!==revision)throw new InputError("Odśwież najnowszą wersję kosztorysu.",409);
      const cost=calculateEstimates(current.snapshot).variants.full.directCost;
      const benchmark=makeHypotheticalPrice({directCost:cost,overhead:num(x.overhead,0,100,"narzut"),profit:num(x.profit,0,100,"zysk"),vatRate:num(x.vatRate,0,100,"VAT"),source:"Wariant FULL · rewizja "+revision,estimateRevision:revision});
      if(!benchmark)throw new InputError("Niekompletny kosztorys FULL lub błędna kwota / procent.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"hypothetical_price_frozen",{...benchmark,offer_deadline:tender.offer_deadline,not_submitted:true});
      return reply({ok:true,message:"Zapisano niezmienną cenę hipotetyczną. Nie złożono oferty."},201);
    }
    if(action==="logMarketOpening"||action==="logMarketAward"){
      // Recording published outcomes is never a submission or an external action.
      const x=object(b.observation),sourceUrl=url(x.sourceUrl),publishedAt=timestamp(x.publishedAt);
      let inserted:boolean;
      if(!sourceUrl||!publishedAt||Date.parse(publishedAt)>Date.now())throw new InputError("Podaj adres źródła i faktyczną datę publikacji.");
      if(action==="logMarketOpening"){
        if(!tender.offer_deadline||Date.parse(publishedAt)<Date.parse(tender.offer_deadline))throw new InputError("Informacja z otwarcia musi być po terminie ofert.");
        if(!Array.isArray(x.offers)||x.offers.length>100)throw new InputError("Maksymalnie 100 ofert.");
        const budget=x.budgetGross===null?null:money(x.budgetGross);
        if(x.budgetGross!==null&&budget===null)throw new InputError("Podaj budżet brutto lub pozostaw nieznany.");
        const offers:MarketOffer[]=x.offers.map(value=>{const row=object(value),price=money(row.gross);if(price===null||price<=0)throw new InputError("Cena brutto musi być dodatnia i mieć maksymalnie dwa miejsca po przecinku.");return {bidder:requiredText(row.bidder,250,"Wykonawca"),gross:price/100};});
        let pdfEvidence:Bag|undefined;
        if(x.pdfEvidence!==undefined){const p=object(x.pdfEvidence),reference=requiredText(p.reference,250,"Numer postępowania PDF"),procedureUrl=url(p.procedureUrl),sha256=trim(p.sha256,64);if(!procedureUrl||typeof p.sha256!=="string"||p.sha256.length!==64||!/^[a-f0-9]{64}$/.test(sha256)||p.reviewed!==true||!matchesOpeningCase({reference,procedureUrl},tender))throw new InputError("Potwierdź zgodność PDF z tą sprawą oraz ręcznie zweryfikuj dane.");pdfEvidence={reference,procedureUrl,sha256,reviewed:true};}
        inserted=await insertMarketObservation(db,workspaceId,tenderId,user.id,"market_opening_logged",{sourceUrl,publishedAt,budgetGross:budget===null?null:budget/100,offers,...(pdfEvidence&&{pdfEvidence})});
      }else{
        if(x.outcome!=="selected"&&x.outcome!=="cancelled")throw new InputError("Wybierz wynik postępowania.");
        if(x.outcome==="selected"){
          if(!tender.offer_deadline||Date.parse(publishedAt)<Date.parse(tender.offer_deadline))throw new InputError("Wybór oferty musi być po terminie składania.");
          const price=money(x.gross);if(price===null||price<=0)throw new InputError("Podaj dodatnią cenę zwycięską brutto.");
          inserted=await insertMarketObservation(db,workspaceId,tenderId,user.id,"market_award_logged",{sourceUrl,publishedAt,outcome:x.outcome,bidder:requiredText(x.bidder,250,"Wykonawca"),gross:price/100,note:trim(x.note,3000)});
        }else inserted=await insertMarketObservation(db,workspaceId,tenderId,user.id,"market_award_logged",{sourceUrl,publishedAt,outcome:x.outcome,note:requiredText(x.note,3000,"Uzasadnienie unieważnienia")});
      }
      return reply({ok:true,message:inserted?"Zapisano nową obserwację rynku; cena odniesienia bez zmian.":"Ta sama obserwacja została już zapisana; nie utworzono duplikatu."},inserted?201:200);
    }
    if(action==="saveEstimate"){
      if(!questionDraftingAvailable(tender.status as TenderStatus))throw new InputError("Wycena wymaga zatwierdzenia analizy szczegółowej.",409);
      const data=object(b.estimate);
      const revision=num(data.revision??0,0,1000000,"wersja kosztorysu");
      if(!Number.isInteger(revision)||!Array.isArray(data.rows)||data.rows.length>750)throw new InputError("Nieprawidłowa wersja lub liczba pozycji kosztorysu.");
      const row=(r:unknown)=>{
        const x=object(r), keys=["id","label","reference","unit","quantity","source","applies_to","material","material_purchase_basis","cost_recipe","labor_hours","equipment","equipment_plan","dewatering_plan","transport","transport_plan","soil_balance","disposal","other","note","pricing_state","document_revision","price_reference","full_scope_note","shared_cost_basis","historical_deduction"];
        return Object.fromEntries(keys.filter(k=>k in x).map(k=>[k,x[k]]));
      };
      const snapshot={rows:data.rows.map(row),overhead:data.overhead,profit:data.profit,labor_rate:data.labor_rate,scope_checks:data.scope_checks??{},...(data.subcontractor_comparisons===undefined?{}:{subcontractor_comparisons:data.subcontractor_comparisons})};
      const issues=validateEstimate(snapshot);
      if(tender.status==="priced"&&issues.some(x=>x.severity==="error"))
        throw new InputError("Wróć do analizy szczegółowej, aby zapisać niekompletną rewizję.",409);
      if(issues.some(x=>x.severity==="error"&&x.code!=="empty_variant"&&x.code!=="pending_cost"&&x.code!=="unreconciled_scope"&&x.code!=="pending_scope_check"))
        throw new InputError("Uzupełnij brakujące lub błędne wartości w kosztorysie.");
      const latest=checked(await db.from("tender_estimate_revisions").select("revision").eq("workspace_id",workspaceId)
        .eq("tender_id",tenderId).order("revision",{ascending:false}).limit(1).maybeSingle());
      if((latest?.revision??0)!==revision)throw new InputError("Kosztorys ma nowszą wersję. Odśwież przed zapisem.",409);
      const saved=checked(await db.from("tender_estimate_revisions").insert({workspace_id:workspaceId,tender_id:tenderId,
        revision:revision+1,snapshot,author_id:user.id}).select("revision").single());
      if(!saved)throw new Error("Nie zapisano kosztorysu.");
      return reply({ok:true,revision:saved.revision,message:"Zapisano kosztorys – wersja "+saved.revision},201);
    }
    if(action==="previewClarificationSource"||action==="saveClarificationSource"){
      if(!["detailed","priced","submitted"].includes(tender.status))throw new InputError("Import odpowiedzi wymaga istniejącej analizy szczegółowej.",409);
      const source=parseClarificationSource(b.source,tender);
      if(!source)throw new InputError("Pakiet źródłowy, numer sprawy lub numerowane odpowiedzi są nieprawidłowe.");
      const caseVersion=typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString();
      const documents=checked(await db.from("tender_documents").select("id,version,source_url").eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("source_url",source.sourceUrl).order("id",{ascending:true}).limit(9))??[];
      if(!documents.length||documents.length>8)throw new InputError("Brak jednoznacznego zapisanego dokumentu z tym dokładnym adresem. Najpierw zweryfikuj źródło w dokumentach.",409);
      const existing=checked(await db.from("tender_events").select("id,detail").eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("kind","clarification_logged").order("id",{ascending:true}).limit(1001))??[];
      if(existing.length>1000)throw new InputError("Historia odpowiedzi przekracza bezpieczny zakres importu. Wymaga ręcznej kontroli.",409);
      const baseline=checked(await db.from("tender_estimate_revisions").select("revision").eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("revision",{ascending:false}).limit(1).maybeSingle());
      const plan=planClarificationSource(source,existing),revision=baseline?.revision??0;
      const digest=hash(JSON.stringify({workspaceId,tenderId,caseVersion,source,documents,plan,revision}));
      if(action==="previewClarificationSource")return reply({plan,digest,revision,documents:documents.length});
      if(b.confirmed!==true||b.digest!==digest)throw new InputError("Dane zmieniły się od podglądu. Ponownie sprawdź źródło i plan importu.",409);
      if(plan.some(item=>item.state==="conflict"))throw new InputError("Sprzeczny istniejący wpis. Nie zapisano żadnych odpowiedzi.",409);
      const fresh=source.items.filter(item=>plan.some(p=>p.number===item.number&&p.state==="new"));
      const events=fresh.map(item=>{
        const h=hash([workspaceId,tenderId,source.sourceSha256,item.number].join("|"));
        const id=h.slice(0,8)+"-"+h.slice(8,12)+"-5"+h.slice(13,16)+"-8"+h.slice(17,20)+"-"+h.slice(20,32);
        return {id,workspace_id:workspaceId,tender_id:tenderId,actor_id:user.id,kind:"clarification_logged",detail:{title:"Odpowiedź nr "+item.number+" · "+source.sourceFile+" ("+source.sourceDate+")",source_url:source.sourceUrl,excerpt:item.excerpt,impact:item.impact,baseline_revision:revision,source_question_number:item.number,source_sha256:source.sourceSha256,source_date:source.sourceDate,source_file:source.sourceFile,source_procedure_url:source.sourceProcedureUrl,source_documents:documents.map(doc=>({id:doc.id,version:doc.version}))}};
      });
      // One atomic insert; the deterministic event primary key prevents parallel
      // identical source/question imports. A concurrent duplicate rolls back the batch.
      if(events.length)checked(await db.from("tender_events").insert(events));
      return reply({ok:true,saved:events.length,existing:plan.length-events.length,message:"Zapisano "+events.length+" odpowiedzi do rozpatrzenia; istniejących "+(plan.length-events.length)+". Bez zmiany ceny lub etapu."},201);
    }
    if(action==="recordClarification"){
      const x=object(b.clarification);
      const baseline=checked(await db.from("tender_estimate_revisions").select("revision").eq("workspace_id",workspaceId)
        .eq("tender_id",tenderId).order("revision",{ascending:false}).limit(1).maybeSingle());
      await insertEvent(db,workspaceId,tenderId,user.id,"clarification_logged",
        {title:requiredText(x.title,250,"Tytuł"),source_url:url(x.source_url),excerpt:requiredText(x.excerpt,18000,"Odpowiedź"),
          impact:requiredText(x.impact,3000,"Wpływ na zakres lub wycenę"),baseline_revision:baseline?.revision??0});
      return reply({ok:true,message:"Zapisano odpowiedź do rozstrzygnięcia."},201);
    }
    if(action==="resolveClarification"){
      if(!questionDraftingAvailable(tender.status as TenderStatus))throw new InputError("Wymagana analiza szczegółowa.",409);
      const eventId=uuid(b.eventId,"zmiana"), resolution=requiredText(b.resolution,3000,"Decyzja o wpływie");
      const change=checked(await db.from("tender_events").select("id,created_at,detail").eq("workspace_id",workspaceId)
        .eq("tender_id",tenderId).eq("kind","clarification_logged").eq("id",eventId).maybeSingle());
      if(!change)throw new InputError("Nie znaleziono odpowiedzi w tym postępowaniu.",404);
      if(typeof b.affectsEstimate!=="boolean")throw new InputError("Wybierz, czy odpowiedź wpływa na wycenę.");
      const affectsEstimate=b.affectsEstimate;
      const latest=checked(await db.from("tender_estimate_revisions").select("revision,created_at").eq("workspace_id",workspaceId)
        .eq("tender_id",tenderId).order("revision",{ascending:false}).limit(1).maybeSingle());
      const baseline=object(change.detail).baseline_revision;
      const isAfter=latest&&(typeof baseline==="number"?latest.revision>baseline && Date.parse(latest.created_at)>=Date.parse(change.created_at):
        Date.parse(latest.created_at)>Date.parse(change.created_at));
      if(affectsEstimate&&(!latest||latest.revision!==b.revision||!isAfter))
        throw new InputError("Najpierw zapisz nowy kosztorys po tej odpowiedzi i odśwież kartę.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"clarification_resolved",
        {event_id:eventId,estimate_revision:affectsEstimate?latest?.revision:null,resolution});
      return reply({ok:true,message:"Zatwierdzono rozstrzygnięcie."});
    }
    if(action==="update"){
      // Latest browser forms carry the exact snapshot version they edited.
      // Retain compatibility for earlier callers, but never silently overwrite
      // changes when the client has sent a stale version.
      if(b.caseVersion!==undefined&&b.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta postępowania zmieniła się. Odśwież przed zapisem.",409);
      const x=object(b.patch), patch=normalizePatch(x);
      if("title" in patch&&patch.title!==tender.title&&tender.planned_value_pln!=null)Object.assign(patch,EMPTY_PLANNED_VALUE);
      if("work_location" in patch && (patch.work_location??null)!==(tender.work_location??null)){Object.assign(patch,{latitude:null,longitude:null,location_accuracy_km:null,distance_km:null,location_review_status:"pending",location_review_reason:"Zmieniono nazwę miejsca; oczekuje na ponowną weryfikację.",location_review_source:"ręczna edycja użytkownika",location_review_checked_at:null,location_review_next_at:null,location_review_candidates:null,location_review_address:null,worksite_set:null,location_review_attempts:0});}
      const existingChecklist=object(tender.formal_checklist);
      if(patch.formal_checklist){patch.formal_checklist={...object(patch.formal_checklist),...(existingChecklist.offer_record?{offer_record:existingChecklist.offer_record}:{}),...(existingChecklist.qualification_matrix?{qualification_matrix:existingChecklist.qualification_matrix}:{}),...(existingChecklist[PREPARATION_KEY]?{[PREPARATION_KEY]:existingChecklist[PREPARATION_KEY]}:{}),...(existingChecklist[SWZ_TASK_KEY]?{[SWZ_TASK_KEY]:existingChecklist[SWZ_TASK_KEY]}:{}),...(Object.hasOwn(existingChecklist,CUSTOM_PREP_KEY)?{[CUSTOM_PREP_KEY]:existingChecklist[CUSTOM_PREP_KEY]}:{}),...(Object.hasOwn(existingChecklist,PACKAGE_FREEZE_KEY)?{[PACKAGE_FREEZE_KEY]:existingChecklist[PACKAGE_FREEZE_KEY]}:{}),...(Object.hasOwn(existingChecklist,SUPPLY_REQUEST_KEY)?{[SUPPLY_REQUEST_KEY]:existingChecklist[SUPPLY_REQUEST_KEY]}:{}),...(Object.hasOwn(existingChecklist,WORK_SCHEDULE_KEY)?{[WORK_SCHEDULE_KEY]:existingChecklist[WORK_SCHEDULE_KEY]}:{}),...(Object.hasOwn(existingChecklist,ORGANIZATION_KEY)?{[ORGANIZATION_KEY]:existingChecklist[ORGANIZATION_KEY]}:{}),...(Object.hasOwn(existingChecklist,MARKET_RATE_KEY)?{[MARKET_RATE_KEY]:existingChecklist[MARKET_RATE_KEY]}:{}),...(Object.hasOwn(existingChecklist,MARKET_LOT_KEY)?{[MARKET_LOT_KEY]:existingChecklist[MARKET_LOT_KEY]}:{}),...(Object.hasOwn(existingChecklist,FUNNEL_KEY)?{[FUNNEL_KEY]:existingChecklist[FUNNEL_KEY]}:{}),...(Object.hasOwn(existingChecklist,RENEWAL_KEY)?{[RENEWAL_KEY]:existingChecklist[RENEWAL_KEY]}:{}),...(Object.hasOwn(existingChecklist,WADIUM_BOOK_KEY)?{[WADIUM_BOOK_KEY]:existingChecklist[WADIUM_BOOK_KEY]}:{})};}
      if("status" in x){
        const next=x.status as TenderStatus;
        if(tender.status==="archived"&&next!=="archived"&&hasRecordedTenderOffer(tender.formal_checklist))throw new InputError("Archiwum zawiera potwierdzenie złożonej oferty. Zachowaj historię; nie można ponownie uruchomić analizy tej sprawy.",409);
        if(!tenderStatuses.includes(next)||!canTransitionTender(tender.status as TenderStatus,next))throw new InputError("Niedozwolone przejście. Krańcowe decyzje wykonuj w kolejności z karty przetargu.",409);
        if((next==="priced"&&tender.status!=="priced")||(next==="submitted"&&tender.status!=="submitted")){
          const latest=checked(await db.from("tender_estimate_revisions").select("snapshot,revision").eq("workspace_id",workspaceId)
            .eq("tender_id",tenderId).order("revision",{ascending:false}).limit(1).maybeSingle());
          if(!latest||validateEstimate({...latest.snapshot,scope_checks:latest.snapshot.scope_checks??{}}).some(issue=>issue.severity==="error"))
            throw new InputError("Przed oznaczeniem jako wycenione zapisz komplet trzech wariantów kosztorysu.",409);
          if((await pendingClarificationsForCase(db,workspaceId,tenderId)).length)
            throw new InputError("Przed oznaczeniem jako wycenione rozpatrz zapisane odpowiedzi zamawiającego.",409);
          if(next==="submitted"){
            if(Object.keys(patch).length)throw new InputError("Najpierw zapisz zmiany karty, potem odnotuj złożenie oferty.",409);
            const record=object(b.offerRecord),review=parseOfferReview(record.review);
            if(!review)throw new InputError("Uzupełnij wszystkie kontrole przedofertowe wraz z dowodami lub uzasadnieniem.",400);
            if(record.revision!==latest.revision)throw new InputError("Zmieniono kosztorys. Sprawdź najnowszą rewizję i odśwież kartę.",409);
            if(record.caseVersion!==(typeof tender.updated_at==="string"?tender.updated_at:new Date(tender.updated_at).toISOString()))throw new InputError("Karta postępowania zmieniła się. Sprawdź aktualne dane.",409);
            const receipt=requiredText(record.receipt,1000,"Potwierdzenie złożenia poza aplikacją");
            const submittedAt=timestamp(record.submittedAt);
            if(!submittedAt||Date.parse(submittedAt)>Date.now())throw new InputError("Podaj faktyczny czas złożenia, nie datę przyszłą.");
            patch.formal_checklist={...existingChecklist,...object(patch.formal_checklist),offer_record:{review,revision:latest.revision,receipt,submitted_at:submittedAt,recorded_at:new Date().toISOString(),recorded_by:user.id}};
          }
        }
        patch.status=next;
      }
      if(Object.hasOwn(existingChecklist,CUSTOM_PREP_KEY)&&["offer_deadline","questions_deadline","site_visit_at"].some(k=>Object.hasOwn(patch,k)&&patch[k]!==tender[k])){
        const current=object(patch.formal_checklist??existingChecklist);
        patch.formal_checklist=invalidateCustomDependencies({...tender,...patch,formal_checklist:current},current,"",user.id,new Date().toISOString());
      }
      if(!Object.keys(patch).length)throw new InputError("Brak pól do zapisu.");
      const row=checked(await db.from("tender_cases").update(patch).eq("workspace_id",workspaceId).eq("id",tenderId).eq("updated_at",tender.updated_at).select("*").maybeSingle());
      if(!row)throw new InputError("Karta zmieniła się. Odśwież przed zapisem.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"case_changed",{from:tender.status,to:row.status,fields:Object.keys(patch),...(row.status==="submitted"&&tender.status!=="submitted"?{offer_record:object(row.formal_checklist).offer_record}:{})});
      return reply({ok:true,tender:row});
    }
    if(action==="document"){
      const x=object(b.document),title=requiredText(x.title,250,"Tytuł dokumentu"),excerpt=x.content_excerpt==null||x.content_excerpt===""?null:requiredText(x.content_excerpt,18000,"Wyciąg dokumentu"),src=url(x.source_url);
      if(!src&&!excerpt)throw new InputError("Podaj cytat z dokumentu lub bezpieczny link.");
      // First store fingerprint-like deduplication in the read path; revisions are append-only.
      // Same title is a series, never an update-in-place of previous evidence.
      const last=checked(await db.from("tender_documents").select("id,version,content_excerpt,source_url").eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("title",title).order("version",{ascending:false}).limit(1).maybeSingle());
      if(last?.content_excerpt===excerpt&&last?.source_url===src)return reply({ok:true,duplicate:true});
      const doc=checked(await db.from("tender_documents").insert({workspace_id:workspaceId,tender_id:tenderId,
        title,source_url:src,content_excerpt:excerpt,version:(last?.version??0)+1}).select("id,version").single());
      if(!doc)throw new Error("Nie zapisano wersji dokumentu.");
      await insertEvent(db,workspaceId,tenderId,user.id,"document_added",{document_id:doc.id,version:doc.version});
      return reply({ok:true,document:doc},201);
    }
    if(action==="draftQuestions"){
      if(!questionDraftingAvailable(tender.status as TenderStatus))throw new InputError("Najpierw zatwierdź drugi etap: analizę szczegółową.",409);
      const [sourceRead,questionRead]=await Promise.all([
        db.from("tender_documents").select("id,title,source_url,content_excerpt,version",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(150),
        db.from("tender_questions").select("dedupe_key",{count:"exact"}).eq("workspace_id",workspaceId).eq("tender_id",tenderId).order("id",{ascending:true}).limit(500),
      ]);
      const rows=checked(sourceRead)??[],previous=checked(questionRead)??[];
      if(sourceRead.count===null||sourceRead.count!==rows.length)throw new InputError("Lista wersji dokumentów jest niepełna (limit 150). Zapisz/wybierz aktualne fragmenty przed generowaniem.",409);
      if(questionRead.count===null||questionRead.count!==previous.length)throw new InputError("Lista wcześniej zapisanych pytań jest niepełna (limit 500). Nie generuję duplikatów.",409);
      let inference:InferenceReceipt|undefined,coverage:QuestionCoverage|undefined;
      const proposals=await draftTenderQuestions({title:tender.title,reference:tender.reference??undefined,notes:tender.notes??undefined,formal_checklist:tender.formal_checklist},rows,request.signal,r=>inference=r,r=>coverage=r,previous.map(q=>q.dedupe_key));
      const records=proposals.map(q=>({...q,workspace_id:workspaceId,tender_id:tenderId,status:"draft"}));
      const saved=records.length?checked(await db.from("tender_questions").upsert(records,{onConflict:"workspace_id,tender_id,dedupe_key",ignoreDuplicates:true}).select("id")):[];
      const used=coverage as QuestionCoverage|undefined;
      const incomplete=!used||used.omitted.length>0||used.groupLimited||used.resultLimited||inference?.status!==undefined&&inference.status!=="complete";
      await insertEvent(db,workspaceId,tenderId,user.id,"question_drafts_generated",{created:saved?.length??0,...(coverage?{coverage}:{}),...(inference?{inference}:{})});
      return reply({ok:true,created:saved?.length??0,inference,coverage,message:`${saved?.length??0} nowych szkiców. Odczyt lokalny: ${used?.localDocuments??"?"}/${used?.series??"?"} aktualnych serii. ${incomplete?"Analiza częściowa lub ograniczona; sprawdź raport pokrycia.":"Reguły objęły zapisane wyciągi; nie jest to dowód kompletności projektu."}${used?.resultLimited?" Uruchom ponownie, aby sprawdzić następne rozbieżności bez powtarzania zapisanych pytań.":""}`});
    }

    if(action==="saveQuestion"){
      if(!questionDraftingAvailable(tender.status as TenderStatus))throw new InputError("Szkice są dostępne po zatwierdzeniu analizy szczegółowej.",409);
      const x=object(b.question);
      const title=requiredText(x.title,250,"Temat pytania"),body=requiredText(x.body,10000,"Treść pytania"),evidence=trim(x.evidence,6000);
      if(x.id){
        const questionId=uuid(x.id,"pytanie"),version=num(x.version,1,1000000,"wersja");
        const row=checked(await db.from("tender_questions").update({title,body,evidence,version:version+1,status:"draft",approved_at:null,approved_by:null})
          .eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("id",questionId).eq("version",version).eq("status","draft").select("id,version").maybeSingle());
        if(!row)throw new InputError("Edytować można aktualną, roboczą wersję.",409);
        await insertEvent(db,workspaceId,tenderId,user.id,"question_edited",{question_id:row.id,version:row.version});
        return reply({ok:true,question:row});
      }
      const dedupe_key=`manual:${hash(body.toLocaleLowerCase("pl-PL").replace(/\s+/g," "))}`;
      const row=checked(await db.from("tender_questions").insert({workspace_id:workspaceId,tender_id:tenderId,title,body,evidence,dedupe_key}).select("id,version").single());
      if(!row)throw new Error("Nie zapisano pytania.");
      await insertEvent(db,workspaceId,tenderId,user.id,"question_created",{question_id:row.id,version:row.version});
      return reply({ok:true,question:row},201);
    }
    const questionId=uuid(b.questionId,"pytanie"),version=num(b.version,1,1000000,"wersja");
    if(!Number.isInteger(version))throw new InputError("Wersja musi być całkowita.");
    const now=new Date().toISOString();
    if(action==="approveQuestion"){
      if(!questionDraftingAvailable(tender.status as TenderStatus))throw new InputError("Zatwierdzanie pytań jest dostępne w analizie szczegółowej.",409);
      if(tender.questions_deadline&&Date.parse(tender.questions_deadline)<Date.now())throw new InputError("Zapisany termin pytań już minął. Zweryfikuj termin na oficjalnej karcie.",409);
      const draft=checked(await db.from("tender_questions").select("id,document_id,updated_at")
        .eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("id",questionId).eq("version",version).eq("status","draft").maybeSingle());
      if(!draft)throw new InputError("Można zatwierdzić wyłącznie aktualny szkic.",409);
      if(draft.document_id){
        const recent=checked(await db.from("tender_documents").select("id").eq("workspace_id",workspaceId).eq("tender_id",tenderId).gt("created_at",draft.updated_at).limit(1));
        if(recent?.length)throw new InputError("Po przygotowaniu szkicu dodano dokument. Sprawdź odwołania, zanim ponownie zapiszesz i zatwierdzisz pytanie.",409);
      }
      const approved=checked(await db.from("tender_questions").update({status:"approved",approved_at:now,approved_by:user.id})
        .eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("id",questionId).eq("version",version).eq("status","draft").select("id,version").maybeSingle());
      if(!approved)throw new InputError("Można zatwierdzić wyłącznie aktualny szkic.",409);
      await insertEvent(db,workspaceId,tenderId,user.id,"question_approved",{question_id:questionId,version});
      return reply({ok:true,question:approved,sent:false});
    }
    const receipt=requiredText(b.receipt,1200,"Potwierdzenie ręcznej wysyłki");
    const sent=checked(await db.from("tender_questions").update({status:"sent",sent_at:now,receipt}).eq("workspace_id",workspaceId)
      .eq("tender_id",tenderId).eq("id",questionId).eq("version",version).eq("status","approved").select("id,version").maybeSingle());
    if(!sent)throw new InputError("Zapis ręcznej wysyłki wymaga zatwierdzonej wersji.",409);
    await insertEvent(db,workspaceId,tenderId,user.id,"question_sent_reported",{question_id:questionId,version});
    return reply({ok:true,question:sent,reportedByUser:true});
  }catch(e){return recover(e);}
}
