import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {localBipCatalog,type LocalBipRun} from "@/lib/tenders/local-bip-scan";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:Request){try{
 const u=await getRequestUser(req);if(!u)return reply({error:"Brak aktywnej sesji."},401);const workspaceId=new URL(req.url).searchParams.get("workspaceId")??"";
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(workspaceId)||!await getWorkspaceRoleForUser(u,workspaceId)||!await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level:"read",projectId:null}))return reply({error:"Brak dostępu."},403);
 const {data,error}=await createServiceSupabaseClient().from("tender_scan_runs").select("bip:summary->localBipIndexes").eq("workspace_id",workspaceId).like("run_key","daily:%").not("summary->localBipIndexes","is",null).order("finished_at",{ascending:false}).limit(2);
 if(error)return reply({error:"Nie odczytano zapisanych indeksów BIP."},500);const runs=(data??[]).flatMap(r=>r.bip?[r.bip as unknown as LocalBipRun]:[]);const latest=runs[0]??null,previous=runs[1]??null;
 const old=new Map((previous?.leads??[]).map(r=>[r.url,r.title]));
 return reply({catalog:localBipCatalog,latest,baseline:!previous,changedLinks:previous&&latest?latest.leads.filter(r=>old.get(r.url)!==r.title).map(r=>r.url):[]});
 }catch{return reply({error:"Nie udało się odczytać katalogu BIP."},500);}}
