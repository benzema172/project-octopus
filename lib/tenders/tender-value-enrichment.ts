import "server-only";
import type { createServiceSupabaseClient } from "@/lib/supabase/service";
import { tedValuePatch } from "./ted-value";
import type { TenderValue } from "./value";
export type TedValuedNotice={source:string;external_id:string;source_url:string;is_update?:boolean;official_value_pln?:number};
export function noticeValuePatch(n:TedValuedNotice,now:Date):TenderValue|null {
  return n.source==="ted"&&!n.is_update?tedValuePatch(n.official_value_pln,n.source_url,now):null;
}
type Db=ReturnType<typeof createServiceSupabaseClient>;
/** Enrich exact stored originals only if no verified amount and no user's edit/clear.
 * Optimistic timestamp lease avoids racing a concurrent user's decision. */
export async function enrichStoredTenderValues(db:Db,workspaceId:string,notices:readonly TedValuedNotice[],now:Date){
  const patches=new Map<string,TenderValue>();
  for(const n of notices){const patch=noticeValuePatch(n,now);if(patch)patches.set(n.external_id,patch);}
  let valueUpdated=0;
  const ids=[...patches.keys()];
  for(let i=0;i<ids.length;i+=40){
    const result=await db.from("tender_cases").select("id,external_id,updated_at").eq("workspace_id",workspaceId).eq("source","ted").is("value_pln",null).in("external_id",ids.slice(i,i+40));
    if(result.error)throw result.error;
    const rows=result.data??[];if(!rows.length)continue;
    const events=await db.from("tender_events").select("tender_id").eq("workspace_id",workspaceId).eq("kind","tender_value_changed").in("tender_id",rows.map(r=>r.id));
    if(events.error)throw events.error;
    const edited=new Set((events.data??[]).map(r=>r.tender_id));
    for(const row of rows){const patch=patches.get(row.external_id);if(!patch||edited.has(row.id)||!row.updated_at)continue;
      const changed=await db.from("tender_cases").update(patch).eq("workspace_id",workspaceId).eq("id",row.id).eq("updated_at",row.updated_at).is("value_pln",null).select("id").maybeSingle();
      if(changed.error)throw changed.error;
      if(!changed.data)continue;
      const audit=await db.from("tender_events").insert({workspace_id:workspaceId,tender_id:row.id,kind:"source_value_added",detail:patch});
      if(audit.error)throw audit.error;
      valueUpdated++;
    }
  }
  return valueUpdated;
}
