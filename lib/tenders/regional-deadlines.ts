/** A historical new case is admitted only by a real future deadline in the selected
 * source slice. An amendment must link to the original by exact prior notice ID
 * (or the same BZP notice-number revision family) or an unambiguous procedure ref.
 * This does not claim that amendments outside the selected interval were searched. */
export type RegionalDeadlineNotice={source:string;external_id:string;reference:string|null;published_at?:string|null;offer_deadline?:string|null;is_update?:boolean;prior_external_id?:string;revision_key?:string|null};
export type RegionalDeadlineEvidence={due:string;published:number;revision:string;ambiguous?:boolean};
const key=(n:Pick<RegionalDeadlineNotice,"source"|"external_id">)=>`${n.source}:${n.external_id.trim()}`;
const ref=(n:Pick<RegionalDeadlineNotice,"source"|"reference">)=>n.reference?.trim()?`${n.source}:${n.reference.trim()}`:null;
const bzpFamily=(id:string)=>/^\d{4}\/BZP \d{8}\/\d{2}$/.test(id)?id.slice(0,-3):null;
export function deadlineInstant(value:string|null|undefined){const t=value?Date.parse(value):NaN;return Number.isFinite(t)?t:undefined;}
// Exact notice ID is strongest, but two conflicting procedure identifiers must
// not silently redirect an amendment. A fallback notice-number reference may
// legitimately differ from the official procedure identifier.
export function compatibleRevisionReference(original:RegionalDeadlineNotice,update:RegionalDeadlineNotice){
  const a=original.reference?.trim(),b=update.reference?.trim();
  if(!a||!b||a===b)return true;
  const fallback=original.source==="bzp"?bzpFamily(original.external_id.trim()):original.source==="ted"?original.external_id.trim():null;
  return Boolean(fallback&&(a===fallback||b===fallback));
}
export function regionalRevisionMatches(original:RegionalDeadlineNotice,update:RegionalDeadlineNotice){
  if(original.source!==update.source||!update.is_update||!compatibleRevisionReference(original,update))return false;
  const prior=update.prior_external_id?.trim();
  if(prior){
    if(prior===original.external_id.trim()||prior===original.revision_key?.trim())return true;
    const family=original.source==="bzp"?bzpFamily(prior):null;
    return !!family&&family===bzpFamily(original.external_id.trim())&&ref(original)!==null&&ref(original)===ref(update);
  }
  return ref(original)!==null&&ref(original)===ref(update);
}
export function regionalDeadlineEvidence(notices:readonly RegionalDeadlineNotice[]) {
  const bases=notices.filter(n=>!n.is_update);
  const byId=new Map<string,RegionalDeadlineNotice>();
  const byRef=new Map<string,RegionalDeadlineNotice|null>();
  for(const n of bases){
    byId.set(key(n),n);const k=ref(n);if(k)byRef.set(k,byRef.has(k)?null:n);
  }
  const results=new Map<string,RegionalDeadlineEvidence>();
  for(const n of notices.filter(n=>n.is_update)){
    const prior=n.prior_external_id?.trim(),k=ref(n);
    const candidate=(prior?byId.get(key({source:n.source,external_id:prior})):undefined)??(k?byRef.get(k):undefined);
    if(!candidate||!regionalRevisionMatches(candidate,n)||k&&byRef.get(k)&&byRef.get(k)!==candidate)continue;
    const published=deadlineInstant(n.published_at),due=deadlineInstant(n.offer_deadline),basePublished=deadlineInstant(candidate.published_at);
    if(published===undefined||due===undefined||basePublished===undefined||published<basePublished)continue;
    const id=key(candidate),old=results.get(id),revision=n.revision_key??n.external_id;
    if(!old||published>old.published)results.set(id,{due:new Date(due).toISOString(),published,revision});
    else if(published===old.published&&old.due!==new Date(due).toISOString())results.set(id,{...old,ambiguous:true});
  }
  return results;
}

/** Conflicting amendments at one publication instant cannot be ordered by
 * arrival, revision ID or time-zone spelling. The caller must not apply either. */
export function conflictingRevisionInstants<T>(notices:readonly T[],match:(n:T)=>{id:string;published_at?:string|null;offer_deadline?:string|null}|null){
 const first=new Map<string,number>(),conflicts=new Set<string>();
 for(const row of notices){const value=match(row);if(!value)continue;const published=deadlineInstant(value.published_at),due=deadlineInstant(value.offer_deadline);if(published===undefined||due===undefined)continue;
  const key=`${value.id}:${published}`,before=first.get(key);if(before!==undefined&&before!==due)conflicts.add(key);else first.set(key,due);
 }
 return conflicts;
}
