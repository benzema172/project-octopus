import type { Phase } from "./tender-loop-view";
import {canTransitionTender,hasRecordedTenderOffer} from "../../lib/tenders/policy";

export const WORKSPACE_VIEWS = {
  overview: { label: "Przegląd i mapa", description: "Gdzie są inwestycje" },
  cases: { label: "Postępowania", description: "Wybór i decyzje" },
  kanban: { label: "Kanban ofert", description: "Portfel według etapów" },
  mentions: { label: "Wzmianki", description: "Powiadomienia wewnętrzne" },
  deadlines: { label: "Terminy", description: "Oferty, pytania, wizje" },
  plans: { label: "Planowane inwestycje", description: "Radar przyszłych zamówień" },
  scanner: { label: "Skaner i ustawienia", description: "Źródła i promień" },
  detail: { label: "Karta przetargu", description: "Wybrane postępowanie" },
} as const;
export type WorkspaceView = keyof typeof WORKSPACE_VIEWS;
export const TENDER_DETAIL_VIEWS = {
  decision: "Status i decyzja",
  documents: "Zmiany i dokumenty",
  questions: "Pytania",
  estimate: "Kosztorys",
  market: "Porównanie ofert",
  discussions: "Uzgodnienia",
} as const;
export type TenderDetailView = keyof typeof TENDER_DETAIL_VIEWS;
export const isOpenTender = (status: Phase) => !["rejected", "archived"].includes(status);
export const canEstimate = (status: Phase) => ["detailed", "priced", "submitted", "archived"].includes(status);
export const DEADLINE_LABELS = { offer: "Składanie ofert", questions: "Termin pytań", visit: "Wizja lokalna" } as const;
type DeadlineKind = keyof typeof DEADLINE_LABELS;
type DeadlineTender = { id: string; title: string; status: Phase; offer_deadline?: string|null; questions_deadline?: string|null; site_visit_at?: string|null };
export type TenderDeadline = { tenderId: string; title: string; status: Phase; kind: DeadlineKind; at: string; timestamp: number };
export function deadlineAgenda<T extends DeadlineTender>(tenders: readonly T[], now: number, includeClosed = false) {
  const upcoming: TenderDeadline[] = [], later: TenderDeadline[] = [], past: TenderDeadline[] = [], undated: T[] = [];
  for (const tender of tenders) {
    if (!includeClosed && !isOpenTender(tender.status)) continue;
    const fields = [ ["offer", tender.offer_deadline], ["questions", tender.questions_deadline], ["visit", tender.site_visit_at] ] as const;
    for (const [kind, at] of fields) {
      const timestamp = at ? Date.parse(at) : NaN;
      if (!Number.isFinite(timestamp) || !at) { if (kind === "offer") undated.push(tender); continue; }
      const record = {tenderId: tender.id, title: tender.title, status: tender.status, kind, at, timestamp};
      (timestamp <= now ? past : timestamp - now <= 7 * 86400000 ? upcoming : later).push(record);
    }
  }
  const asc = (a: TenderDeadline, b: TenderDeadline) => a.timestamp - b.timestamp || a.tenderId.localeCompare(b.tenderId) || a.kind.localeCompare(b.kind);
  return { upcoming: upcoming.sort(asc), later: later.sort(asc), past: past.sort((a,b) => -asc(a,b)), undated };
}
export function compareOfferDeadline(a: DeadlineTender, b: DeadlineTender, now: number) {
  const at = a.offer_deadline ? Date.parse(a.offer_deadline) : NaN, bt = b.offer_deadline ? Date.parse(b.offer_deadline) : NaN;
  const rank = (time: number) => !Number.isFinite(time) ? 1 : time > now ? 0 : 2;
  return rank(at) - rank(bt) || (Number.isFinite(at) && Number.isFinite(bt) ? (at > now ? at - bt : bt - at) : 0) || a.title.localeCompare(b.title, "pl");
}

export const DRAFT_EXIT_MESSAGE="Masz niezapisane zmiany. Opuścić zakładkę i je odrzucić?";
export function approveDraftExit(dirty:boolean,confirmExit:(message:string)=>boolean){
 return !dirty||confirmExit(DRAFT_EXIT_MESSAGE);
}
/** Restore mistaken decisions without skipping either approval stage or
 * reopening the historical state of a recorded submitted offer. */
export function tenderDecisionActions(status:Phase,checklist:unknown){
 const candidates:Partial<Record<Phase,[Phase,string][]>>={
  new:[["formal","Bierz 1 · dopuszczam analizę formalną"],["observed","Tylko obserwuj"]],
  observed:[["formal","Bierz 1 · wróć do analizy formalnej"]],
  formal:[["detailed","Bierz 2 · dopuszczam analizę szczegółową"],["observed","Tylko obserwuj"]],
  detailed:[["priced","Oznacz jako wycenione"],["formal","Wróć do analizy formalnej"],["observed","Tylko obserwuj"]],
  priced:[["detailed","Wróć do analizy szczegółowej"]],
  rejected:[["formal","Przywróć do analizy formalnej"],["observed","Przywróć do obserwacji"]],
  archived:hasRecordedTenderOffer(checklist)?[]:[["observed","Przywróć do obserwacji"]],
 };
 return (candidates[status]??[]).filter(([to])=>canTransitionTender(status,to));
}

/** Review actions are navigation, never an implicit change in the case phase.
 * The existing explicit transition actions and server guards remain authoritative. */
export function tenderReviewAction(status:Phase,revision:number,pending:number|null):{view:TenderDetailView;anchor:string;label:string;context:string}|null{
 if(!["detailed","priced"].includes(status))return null;
 if(pending!==null&&pending>0)return {view:"documents",anchor:"tender-clarification-queue",label:"Sprawdź odpowiedzi ("+pending+")",context:"Odpowiedzi wymagają rozpatrzenia przed zmianą etapu."};
 return {view:"estimate",anchor:"tender-estimate-header",label:revision>0?"Sprawdź kosztorys":"Otwórz kosztorys",context:revision>0?"Zapisana rewizja "+revision+" · sprawdź komplet trzech wariantów.":"Brak zapisanej wyceny · przygotuj trzy warianty."};
}
