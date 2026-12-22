import {createHash} from "node:crypto";
import {parseIndexQuery,TenderIndexInputError,type IndexQuery} from "./tender-index";
export const AGENDA_KINDS=["all","offer","questions","visit"] as const;
type AgendaKind=typeof AGENDA_KINDS[number];
type AgendaPeriod="upcoming"|"past";
type AgendaQuery=Omit<IndexQuery,"format"|"afterCreated"|"afterId"|"fingerprint">&{period:AgendaPeriod;kind:AgendaKind;days:number;from:string;to:string;afterAt:string|null;afterId:string|null;afterKind:Exclude<AgendaKind,"all">|null;fingerprint:string};
export type AgendaItem={tenderId:string;title:string;status:string;kind:Exclude<AgendaKind,"all">;at:string;location_bucket:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso=(s:unknown):s is string=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(s)&&Number.isFinite(Date.parse(s));
export function parseAgendaQuery(params:URLSearchParams,workspaceId:string,profile:Parameters<typeof parseIndexQuery>[2],now=new Date()):AgendaQuery{
 for(const key of ["format","cursor","period","days","kind","deadline"]){if(params.getAll(key).length>1)throw new TenderIndexInputError("Powtórzony parametr terminarza.");}
 if(params.has("deadline"))throw new TenderIndexInputError("W terminarzu użyj okresu, nie filtra składania ofert.");
 const rawPeriod=params.get("period")??"upcoming",rawKind=params.get("kind")??"all",rawDays=params.get("days")??"30";
 if(rawPeriod!=="upcoming"&&rawPeriod!=="past")throw new TenderIndexInputError("Nieprawidłowy okres terminarza.");
 if(!(AGENDA_KINDS as readonly string[]).includes(rawKind))throw new TenderIndexInputError("Nieprawidłowy rodzaj terminu.");
 if(!/^\d{1,2}$/.test(rawDays)||Number(rawDays)<1||Number(rawDays)>90)throw new TenderIndexInputError("Wybierz zakres od 1 do 90 dni.");
 const p=new URLSearchParams(params);p.set("format","index");p.set("deadline","all");p.delete("cursor");p.set("limit",params.get("limit")??"30");
 // Check repeated limit before replacing it.
 if(params.getAll("limit").length>1)throw new TenderIndexInputError("Powtórzony parametr terminarza.");
 const b=parseIndexQuery(p,workspaceId,profile,now),period=rawPeriod,kind=rawKind as AgendaKind,days=Number(rawDays);
 const fingerprint=createHash("sha256").update(JSON.stringify([b.fingerprint,period,kind,days,"agenda"])).digest("hex");
 let asOf=b.asOf,afterAt:string|null=null,afterId:string|null=null,afterKind:AgendaQuery["afterKind"]=null;
 const cursor=params.get("cursor");
 if(cursor!==null){
  try{
   if(cursor.length>650||!/^[A-Za-z0-9_-]+$/.test(cursor))throw new Error();
   const c=JSON.parse(Buffer.from(cursor,"base64url").toString("utf8"));
   if(c.v!==1||c.scope!==fingerprint||!iso(c.asOf)||!iso(c.at)||!uuid.test(c.id)||!["offer","questions","visit"].includes(c.kind)||Date.parse(c.asOf)>now.getTime()+1000||now.getTime()-Date.parse(c.asOf)>3600000)throw new Error();
   asOf=c.asOf;afterAt=c.at;afterId=c.id;afterKind=c.kind;
  }catch{throw new TenderIndexInputError("Filtry lub dane strony uległy zmianie. Zacznij terminarz od początku.");}
 }
 const anchor=Date.parse(asOf),from=period==="upcoming"?asOf:new Date(anchor-days*86400000).toISOString(),to=period==="upcoming"?new Date(anchor+days*86400000).toISOString():asOf;
 if(afterAt&&(Date.parse(afterAt)<Date.parse(from)||Date.parse(afterAt)>Date.parse(to)))throw new TenderIndexInputError("Termin kursora jest poza wybranym okresem.");
 return {...b,period,kind,days,asOf,from,to,afterAt,afterId,afterKind,fingerprint};
}
export function agendaCursor(q:AgendaQuery,row:AgendaItem){return Buffer.from(JSON.stringify({v:1,scope:q.fingerprint,asOf:q.asOf,at:row.at,id:row.tenderId,kind:row.kind}),"utf8").toString("base64url");}
export function agendaRpcArgs(q:AgendaQuery){
 return {p_workspace:q.workspaceId,p_phase:q.phase,p_location:q.location,p_query:q.q,p_lat:q.lat,p_lon:q.lon,p_radius:q.radius,p_as_of:q.asOf,p_from:q.from,p_to:q.to,p_kind:q.kind,p_past:q.period==="past",p_limit:q.limit,p_after_at:q.afterAt,p_after_id:q.afterId,p_after_kind:q.afterKind};
}
