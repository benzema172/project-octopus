/** A claim is evidence of a recent start, not a heartbeat or a percentage.
 * Tender scan functions are configured with 150 s max duration; leave 30 s
 * margin before a still-open record ceases to be evidence of current activity. */
export const SCAN_CLAIM_FRESH_MS=180_000;
export const SCAN_ACTIVE_POLL_MS=45_000;
export const SCAN_IDLE_POLL_MS=90_000;
export type ScanClaim={run_key?:unknown;status?:unknown;created_at?:unknown;finished_at?:unknown};
const statuses=["ok","partial","error","skipped","cancelled"] as const;
type FinishedStatus=(typeof statuses)[number];
export type ScanActivity={checkedAt:string;state:"running"|"idle"|"unconfirmed";mode:string|null;startedAt:string|null;last:{status:FinishedStatus;mode:string;at:string}|null};
const time=(x:unknown)=>typeof x==="string"&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
const date=(x:number)=>new Date(x).toISOString();
const mode=(key:unknown)=>{const part=typeof key==="string"?key.split(":")[0]:"";return ({daily:"dzienny",manual:"ręczny",regional:"regionalny",winter:"zimowy",summer:"letni",repair:"uzupełniający"} as Record<string,string>)[part]??"źródeł";};
export function summarizeScanActivity(rows:readonly ScanClaim[],now:number):ScanActivity{
 const candidates=rows.flatMap(row=>{const started=time(row.created_at),finished=time(row.finished_at);return started!==null&&started<=now? [{row,started,finished}]:[];}).sort((a,b)=>b.started-a.started);
 const closed=candidates.filter(r=>r.finished!==null&&r.finished>=r.started&&r.finished<=now&&statuses.includes(r.row.status as FinishedStatus)).sort((a,b)=>b.finished!-a.finished!)[0];
 const recent=candidates.find(r=>r.row.status==="running"&&r.row.finished_at==null&&now-r.started<=SCAN_CLAIM_FRESH_MS);
 const latest=candidates[0],unclear=latest&&(!statuses.includes(latest.row.status as FinishedStatus)||latest.finished===null||latest.finished<latest.started||latest.finished>now);
 return {checkedAt:date(now),state:recent?"running":unclear?"unconfirmed":"idle",mode:recent?mode(recent.row.run_key):unclear?mode(latest.row.run_key):null,startedAt:recent?date(recent.started):unclear?date(latest.started):null,last:closed?{status:closed.row.status as FinishedStatus,mode:mode(closed.row.run_key),at:date(closed.finished!)}:null};
}
export function readScanActivity(raw:unknown):ScanActivity|null{
 if(!raw||typeof raw!=="object")return null;
 const x=raw as ScanActivity;
 if(time(x.checkedAt)===null||!["running","idle","unconfirmed"].includes(x.state))return null;
 if(x.state!=="idle"&&(time(x.startedAt)===null||typeof x.mode!=="string"))return null;
 if(x.last!==null&&(!x.last||!statuses.includes(x.last.status)||time(x.last.at)===null||typeof x.last.mode!=="string"))return null;
 return x;
}
