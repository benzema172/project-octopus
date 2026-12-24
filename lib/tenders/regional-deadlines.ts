/** A historical new case is admitted only by a real future deadline in the selected
 * source slice. An amendment must link to the original by exact prior notice ID
 * (or the same BZP notice-number revision family) or an unambiguous procedure ref.
 * This does not claim that amendments outside the selected interval were searched. */
export type RegionalDeadlineNotice={source:string;external_id:string;reference:string|null;published_at?:string|null;offer_deadline?:string|null;historical_offer_deadline?:string|null;deadline_basis_published_at?:string|null;previous_offer_deadline?:string|null;deadline_evidence_invalid?:boolean;is_update?:boolean;prior_external_id?:string;revision_key?:string|null};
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
/** Exact before/after fields are necessary when a BZP revision changes
 * a date. An already-current after-value can be recorded without rollback.
 * Legacy test/stored records without a before value are not evidence of a change. */
export function bzpTransitionConflict(current:string|null|undefined,update:RegionalDeadlineNotice){
 if(update.source!=="bzp")return false;
 if(update.deadline_evidence_invalid)return true;
 const after=deadlineInstant(update.offer_deadline);
 if(after===undefined)return false;
 const before=deadlineInstant(update.previous_offer_deadline),basis=deadlineInstant(current);
 return basis===undefined||(basis!==after&&(before===undefined||basis!==before));
}
export function regionalDeadlineEvidence(notices:readonly RegionalDeadlineNotice[]) {
  const bases=notices.filter(n=>!n.is_update);
  const byId=new Map<string,RegionalDeadlineNotice>();
  const byRef=new Map<string,RegionalDeadlineNotice|null>();
  for(const n of bases){
    byId.set(key(n),n);const k=ref(n);if(k)byRef.set(k,byRef.has(k)?null:n);
  }
  const results=new Map<string,RegionalDeadlineEvidence>();
  const bzpGroups=new Map<string,{base:RegionalDeadlineNotice;updates:RegionalDeadlineNotice[]}>();
  for(const n of notices.filter(n=>n.is_update)){
    const prior=n.prior_external_id?.trim(),k=ref(n);
    const candidate=(prior?byId.get(key({source:n.source,external_id:prior})):undefined)??(k?byRef.get(k):undefined);
    if(!candidate||!regionalRevisionMatches(candidate,n)||k&&byRef.get(k)&&byRef.get(k)!==candidate)continue;
    const published=deadlineInstant(n.published_at),due=deadlineInstant(n.offer_deadline),basePublished=deadlineInstant(candidate.published_at);
    const basisPub=deadlineInstant(candidate.deadline_basis_published_at);
    if(basisPub!==undefined&&published!==undefined&&published<basisPub)continue;
    if(candidate.source==="bzp"&&published!==undefined&&basePublished!==undefined&&published>=basePublished&&(due!==undefined||n.deadline_evidence_invalid)){
      const id=key(candidate),group=bzpGroups.get(id)??{base:candidate,updates:[]};group.updates.push(n);bzpGroups.set(id,group);continue;
    }
    if(published===undefined||due===undefined||basePublished===undefined||published<basePublished)continue;
    const id=key(candidate),old=results.get(id),revision=n.revision_key??n.external_id;
    if(!old||published>old.published)results.set(id,{due:new Date(due).toISOString(),published,revision});
    else if(published===old.published&&old.due!==new Date(due).toISOString())results.set(id,{...old,ambiguous:true});
  }
  for(const [id,{base,updates}] of bzpGroups){
    const ordered=updates.sort((a,b)=>deadlineInstant(a.published_at)!-deadlineInstant(b.published_at)!);
    let current=base.offer_deadline,latest:RegionalDeadlineEvidence|undefined;
    // In a fresh BZP snapshot the API may already reflect a later revision.
    // Anchor at the newest exact matching after-value, ignoring historical
    // transitions before it; never apply an unordered same-instant group.
    const conflicts=conflictingRevisionInstants(ordered,n=>({id, published_at:n.published_at,offer_deadline:n.offer_deadline}));
    let anchor=-1;const historical=deadlineInstant(base.historical_offer_deadline),snapshot=deadlineInstant(current);
    if(historical!==undefined&&snapshot!==undefined&&historical!==snapshot&&!base.deadline_basis_published_at)for(let i=0;i<ordered.length;i++){const n=ordered[i];if(!n.deadline_evidence_invalid&&deadlineInstant(current)!==undefined&&deadlineInstant(n.offer_deadline)===deadlineInstant(current)&&!conflicts.has(id+":"+deadlineInstant(n.published_at)))anchor=i;}
    const from=Math.max(0,anchor);
    for(const n of ordered.slice(from)){
      const published=deadlineInstant(n.published_at)!,after=deadlineInstant(n.offer_deadline),revision=n.revision_key??n.external_id;
      const conflict=conflicts.has(id+":"+published)||bzpTransitionConflict(current,n);
      if(conflict){
        if(!latest||!latest.ambiguous)latest={due:current??n.offer_deadline??"",published,revision,ambiguous:true};
        // Once a gap exists, later updates cannot silently clear it; a new
        // source snapshot or an independently verified exact chain is required.
        break;
      }
      if(after!==undefined){current=new Date(after).toISOString();latest={due:current,published,revision};}
    }
    if(latest)results.set(id,latest);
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
