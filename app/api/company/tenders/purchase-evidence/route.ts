import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {purchaseEvidence,PURCHASE_LIMIT} from "@/lib/tenders/purchase-evidence";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(request:Request){try{
 const q=new URL(request.url).searchParams,workspaceId=q.get("workspaceId")??"",tenderId=q.get("tenderId")??"",label=q.get("label")??"",unit=q.get("unit")??"";
 if(!uuid.test(workspaceId)||!uuid.test(tenderId)||label.trim()!==label||label.length<3||label.length>250||unit.trim()!==unit||!unit||unit.length>30)return reply({error:"Podaj dokładny opis materiału i jednostkę."},400);
 const user=await getRequestUser(request);if(!user)return reply({error:"Brak sesji."},401);
 if(!await getWorkspaceRoleForUser(user,workspaceId))return reply({error:"Brak dostępu."},403);
 // Cross-project purchase evidence requires company-wide grants independently in all three domains.
 for(const domain of ["investments","warehouse","finance"] as const)if(!await hasDomainAccess({workspaceId,userId:user.id,domain,level:"read",projectId:null}))return reply({error:"Wymagany dostęp firmowy do inwestycji, magazynu i finansów."},403);
 const db=createServiceSupabaseClient();
 const tender=await db.from("tender_cases").select("id").eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
 if(tender.error)throw tender.error;if(!tender.data)return reply({error:"Nie znaleziono przetargu."},404);
 const items=await db.from("stock_items").select("id,name,unit,item_type,active").eq("workspace_id",workspaceId).eq("name",label).eq("unit",unit).eq("item_type","material").eq("active",true).limit(2);
 if(items.error)throw items.error;if(items.data?.length!==1)return reply({samples:[],reason:items.data?.length?"ambiguous":"unmatched",limit:PURCHASE_LIMIT});
 const item=items.data[0];
 const obs=await db.from("price_observations").select("id,stock_item_id,source_type,source_id,observed_at,quantity,unit,unit_price_net,currency,price_stage,canonical_purchase").eq("workspace_id",workspaceId).eq("stock_item_id",item.id).eq("unit",unit).eq("source_type","invoice_line").eq("price_stage","invoiced").eq("canonical_purchase",true).order("observed_at",{ascending:false}).order("id").limit(PURCHASE_LIMIT);
 if(obs.error)throw obs.error;if(!obs.data?.length)return reply({samples:[],reason:"no_evidence",limit:PURCHASE_LIMIT});
 const lines=await db.from("invoice_lines").select("id,invoice_id,line_number,line_type,description,quantity,unit,unit_price,net_amount,stock_item_id").eq("workspace_id",workspaceId).in("id",obs.data.map(o=>o.source_id)).limit(PURCHASE_LIMIT);
 if(lines.error)throw lines.error;if(!lines.data?.length)return reply({samples:[],reason:"no_evidence",limit:PURCHASE_LIMIT});
 const invoices=await db.from("invoices").select("id,invoice_number,direction,issue_date,currency,status").eq("workspace_id",workspaceId).in("id",[...new Set(lines.data.map(l=>l.invoice_id))]).limit(PURCHASE_LIMIT);
 if(invoices.error)throw invoices.error;
 return reply({samples:purchaseEvidence(item,label,unit,obs.data,lines.data,invoices.data??[]),reason:"checked",limit:PURCHASE_LIMIT});
 }catch{return reply({error:"Nie udało się sprawdzić dowodów zakupu."},500);}}
