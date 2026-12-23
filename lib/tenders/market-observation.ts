import {createHash} from "node:crypto";
/** Canonical immutable key; first seen / notification timestamps are not revision inputs. */
export function marketObservationRevision(kind:"market_opening_logged"|"market_award_logged",detail:Record<string,unknown>){
 const offers=Array.isArray(detail.offers)?detail.offers.map(o=>({bidder:o.bidder,gross:o.gross})).sort((a,b)=>a.bidder.localeCompare(b.bidder,"pl")||a.gross-b.gross):undefined;
 const canonical={kind,sourceUrl:detail.sourceUrl,publishedAt:detail.publishedAt,budgetGross:detail.budgetGross,offers,outcome:detail.outcome,bidder:detail.bidder,gross:detail.gross,note:detail.note,pdfEvidence:detail.pdfEvidence};
 return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
export function marketObservationId(workspace:string,tender:string,kind:string,revision:string){
 const h=createHash("sha256").update(JSON.stringify([workspace,tender,kind,revision])).digest("hex");
 // Deterministic SHA-256 namespace, UUIDv8 (custom); primary key protects concurrent retries.
 return `${h.slice(0,8)}-${h.slice(8,12)}-8${h.slice(13,16)}-${((parseInt(h[16],16)&3)|8).toString(16)}${h.slice(17,20)}-${h.slice(20,32)}`;
}

const plain=(s:string)=>s.trim().replace(/\s+/gu," ");
export function matchesOpeningCase(preview:{reference:string;procedureUrl:string},tender:{reference?:string|null;procedure_url?:string|null;source_url?:string|null}){
 if(!/^https:\/\/platformazakupowa\.pl\/transakcja\/[1-9]\d{0,14}$/.test(preview.procedureUrl))return false;
 const sameRef=Boolean(tender.reference&&plain(tender.reference).toUpperCase()===plain(preview.reference).toUpperCase());
 const official=[tender.procedure_url,tender.source_url].filter((x):x is string=>typeof x==="string"&&/^https:\/\/platformazakupowa\.pl\/transakcja\/[1-9]\d{0,14}\/?$/.test(x)).map(x=>x.replace(/\/$/,""));
 return official.length?official.every(x=>x===preview.procedureUrl):sameRef;
}
