import "server-only";
import type {createServiceSupabaseClient} from "@/lib/supabase/service";
import type {TenderFeedNotice} from "./scanner";
type Notice=Pick<TenderFeedNotice,"source"|"external_id"|"source_url"|"title"|"is_update">;
type Candidate={external_id:string;title:string;source_url:string};
type Db=ReturnType<typeof createServiceSupabaseClient>;
const canonical=/^https:\/\/ezamowienia\.gov\.pl\/mo-client-board\/bzp\/notice-details\/id\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const original=/^\d{4}\/BZP \d{8}\/01$/;
export const legacyBzpUrl=(id:string)=>"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/"+encodeURIComponent(id);
export function canonicalSourceCandidates(notices:readonly Notice[]):Candidate[]{
 const byId=new Map<string,Candidate|null>();
 const byUrl=new Map<string,string|null>();
 for(const n of notices){
  if(n.source!=="bzp"||n.is_update||!original.test(n.external_id)||!canonical.test(n.source_url)||!n.title.trim())continue;
  const item={external_id:n.external_id,title:n.title.trim().slice(0,350),source_url:n.source_url};
  const known=byId.get(item.external_id);
  if(known!==undefined&&(known===null||known.title!==item.title||known.source_url!==item.source_url))byId.set(item.external_id,null);
  else byId.set(item.external_id,item);
  const urlKey=item.source_url.toLowerCase(),prior=byUrl.get(urlKey);
  if(prior!==undefined&&prior!==item.external_id)byUrl.set(urlKey,null);else byUrl.set(urlKey,item.external_id);
 }
 return [...byId.values()].filter((n):n is Candidate=>n!==null&&byUrl.get(n.source_url.toLowerCase())===n.external_id);
}
/** No external requests. One local SQL transaction per bounded batch ensures
 * both the source-only compare-and-swap and its audit event succeed together. */
export async function enrichStoredSourceLinks(db:Db,workspaceId:string,notices:readonly Notice[]){
 const candidates=canonicalSourceCandidates(notices);
 let sourceLinksUpdated=0;
 for(let i=0;i<candidates.length;i+=200){
  const result=await db.rpc("verify_tender_source_links",{p_workspace_id:workspaceId,p_candidates:candidates.slice(i,i+200)});
  if(result.error||!Number.isInteger(result.data)||result.data<0)throw result.error??new Error("Nie zweryfikowano adresów źródłowych.");
  sourceLinksUpdated+=Number(result.data);
 }
 return sourceLinksUpdated;
}
