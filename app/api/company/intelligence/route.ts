import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/auth";
import { hasDomainAccess } from "@/lib/authorization";
import { getProjectForUser } from "@/lib/data/projects";
import { getProjectProfile } from "@/lib/data/project-profile";
import { getWorkspaceForUser } from "@/lib/data/workspace";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { assessCompleteness, auditLinks, estimateRisk, numeric, type Row } from "@/lib/intelligence/advanced";
import { measureOperation } from "@/lib/observability/measure-operation";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
type QueryResult={data:unknown;error:{message:string}|null};
async function allRows(load:(from:number,to:number)=>PromiseLike<QueryResult>):Promise<Row[]>{
  const rows:Row[]=[];
  for(let offset=0;offset<10000;offset+=500){
    const r=await load(offset,offset+499);
    if(r.error||!Array.isArray(r.data))throw new Error(r.error?.message??"Niepełna odpowiedź");
    rows.push(...r.data as Row[]);
    if(r.data.length<500)return rows;
  }
  throw new Error("Przekroczono limit pełnego audytu. Wynik nie został uznany za kompletny.");
}
async function byIds(ids:unknown[],load:(ids:string[],from:number,to:number)=>PromiseLike<QueryResult>){
  const values=[...new Set(ids.filter(Boolean).map(String))];
  const rows:Row[]=[];
  for(let i=0;i<values.length;i+=100)rows.push(...await allRows((a,b)=>load(values.slice(i,i+100),a,b)));
  return rows;
}
function obj(value:unknown):Row{return value&&typeof value==="object"&&!Array.isArray(value)?value as Row:{};}
export async function GET(request:Request){
  const user=await getRequestUser(request);
  if(!user)return reply({error:"Brak aktywnej sesji."},401);
  const params=new URL(request.url).searchParams;
  const workspaceId=params.get("workspaceId")??"", projectId=params.get("projectId")??"";
  if(!workspaceId)return reply({error:"Podaj firmę."},400);
  const workspace=await getWorkspaceForUser(user,workspaceId);
  if(!workspace)return reply({error:"Brak dostępu do firmy."},403);
  const db=createServiceSupabaseClient();
  try{
    if(!projectId){
      if(!await hasDomainAccess({workspaceId,userId:user.id,domain:"reports",level:"read",projectId:null}))return reply({error:"Brak dostępu do raportów firmy."},403);
      const days=Math.max(1,Math.min(365,Math.floor(Number(params.get("days"))||30)));
      const {data,error}=await db.rpc("get_ai_quality_metrics",{p_workspace_id:workspaceId,p_days:days});
      if(error)throw error;
      return reply({qualityMetrics:data,kind:"observed_production_events_not_benchmark",generatedAt:new Date().toISOString()});
    }
    const project=await getProjectForUser(user,projectId);
    if(!project||project.workspace_id!==workspaceId||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"read",projectId}))return reply({error:"Brak dostępu do inwestycji."},403);
    const [canFinance,canWarehouse]=await Promise.all([
      hasDomainAccess({workspaceId,userId:user.id,domain:"finance",level:"read",projectId}),
      hasDomainAccess({workspaceId,userId:user.id,domain:"warehouse",level:"read",projectId})
    ]);
    const result=await measureOperation("intelligence","project_diagnostics",workspaceId,async()=>{
      const [requirements,docs,evidence,protocols,projectRequirements,schedule,boq,allocations,requests,profile]=await Promise.all([
        allRows((a,b)=>db.from("closeout_requirements").select("id,category,title,required,status,document_id,due_at").eq("workspace_id",workspaceId).eq("project_id",projectId).order("id").range(a,b)),
        allRows((a,b)=>db.from("documents").select("id").eq("workspace_id",workspaceId).eq("project_id",projectId).is("deleted_at",null).order("id").range(a,b)),
        allRows((a,b)=>db.from("evidence_requirements").select("id,title,status,evidence_type,due_at").eq("workspace_id",workspaceId).eq("project_id",projectId).order("id").range(a,b)),
        allRows((a,b)=>db.from("protocol_requirements").select("id,title,status").eq("workspace_id",workspaceId).eq("project_id",projectId).order("id").range(a,b)),
        allRows((a,b)=>db.from("project_requirements").select("id,title,status,requirement_type,source_document_id").eq("workspace_id",workspaceId).eq("project_id",projectId).order("id").range(a,b)),
        allRows((a,b)=>db.from("schedule_activities").select("id,title,status,planned_finish,actual_finish,critical").eq("workspace_id",workspaceId).eq("project_id",projectId).order("id").range(a,b)),
        (canFinance||canWarehouse)?allRows((a,b)=>db.from("boq_items").select("id").eq("workspace_id",workspaceId).eq("project_id",projectId).order("id").range(a,b)):Promise.resolve([]),
        canFinance?allRows((a,b)=>db.from("financial_allocations").select("id,source_type,source_id,source_line_id,boq_item_id,status").eq("workspace_id",workspaceId).eq("project_id",projectId).eq("status","approved").order("id").range(a,b)):Promise.resolve([]),
        canWarehouse?allRows((a,b)=>db.from("material_requests").select("id,stock_item_id,boq_item_id").eq("project_id",projectId).eq("status","approved").order("id").range(a,b)):Promise.resolve([]),
        getProjectProfile(project)
      ]);
      const invoiceAlloc=allocations.filter(row=>row.source_type==="invoice");
      const [invoices,lines,stock]=await Promise.all([
        byIds(invoiceAlloc.map(row=>row.source_id),(ids,a,b)=>db.from("invoices").select("id,currency").eq("workspace_id",workspaceId).in("id",ids).order("id").range(a,b)),
        byIds(invoiceAlloc.map(row=>row.source_line_id),(ids,a,b)=>db.from("invoice_lines").select("id,invoice_id").eq("workspace_id",workspaceId).in("id",ids).order("id").range(a,b)),
        byIds(requests.map(row=>row.stock_item_id),(ids,a,b)=>db.from("stock_items").select("id").eq("workspace_id",workspaceId).in("id",ids).order("id").range(a,b))
      ]);
      const integrity=auditLinks(allocations,invoices,lines,boq,stock,requests,{finance:canFinance,warehouse:canWarehouse});
      const completeness=assessCompleteness(requirements,docs,evidence,protocols,projectRequirements);
      let budget=null,actual=null,committed=null,accepted=null,plannedValue=null,currencyVerified=false;
      if(canFinance){
        const [graph,budgetResult,nonPln]=await Promise.all([
          db.rpc("get_project_cost_graph",{p_workspace_id:workspaceId,p_project_id:projectId}),
          db.from("budgets").select("total_cost").eq("workspace_id",workspaceId).eq("project_id",projectId).in("status",["active","approved"]).order("version_number",{ascending:false}).limit(1).maybeSingle(),
          db.from("invoices").select("id",{count:"exact",head:true}).eq("workspace_id",workspaceId).or("currency.neq.PLN,currency.is.null")
        ]);
        if(graph.error||budgetResult.error||nonPln.error)throw new Error("Nie udało się zweryfikować podstaw prognozy.");
        const data=obj(graph.data);
        budget=numeric(budgetResult.data?.total_cost);actual=numeric(obj(data.costs).actualCost);committed=numeric(obj(data.commitments).committedCost);accepted=numeric(obj(data.progress).acceptedValue);plannedValue=numeric(obj(data.boq).plannedValue);
        currencyVerified=profile.currency==="PLN"&&nonPln.count===0&&integrity.findings.every(f=>f.severity!=="critical");
      }
      const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      return {integrity:{...integrity,financeChecked:canFinance,warehouseChecked:canWarehouse},completeness,risk:estimateRisk({budget,actual,committed,accepted,plannedValue,deadline:profile.completionDate||null,today,activities:schedule,currencyVerified}),generatedAt:new Date().toISOString(),readOnly:true};
    });
    return reply(result);
  }catch(error){console.error("Intelligence diagnostics failed",error instanceof Error?error.message:"DB_ERROR");return reply({error:"Nie udało się wykonać pełnej kontroli. Nie przedstawiono częściowych wyników jako kompletnych."},500);}
}
