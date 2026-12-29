"use client";
import {readSwzTaskBook,swzBookCurrent} from "@/lib/tenders/swz-document-tasks";
import {readFreezeHistory,freezeCurrent} from "@/lib/tenders/offer-package-freeze";
import TenderRoadAccess from "./TenderRoadAccess";
import TenderIntentAssistant from "./TenderIntentAssistant";
import TenderDiscussions,{TenderMentionInbox} from "./TenderDiscussions";
import TenderKanban from "./TenderKanban";
import TenderCaseHistory,{type HistoryInfo} from "./TenderCaseHistory";
import TenderDocumentFacts,{type ScopeObservation} from "./TenderDocumentFacts";
import TenderScanCoverageStrip from "./TenderScanCoverageStrip";
import TenderScanActivity,{useTenderScanActivity} from "./TenderScanActivity";
import TenderActivityMark from "./TenderActivityMark";
import TenderQuickDecisions from "./TenderQuickDecisions";
import TenderDeadlineBadge from "./TenderDeadlineBadge";
import {localDate,dateForApi,deadlineFormPatch} from "../../lib/tenders/deadline-form";
import {BULK_CASE_LIMIT,bulkEligible,selectBulkRows,makeBulkPlan,executeBulkPlan,BulkRequestError,type BulkTarget,type BulkSelection,type BulkOutcome} from "./tender-bulk-cases";
import {hasQuickCaseVersion,quickDecisionAllowed,type QuickDecisionCase,type QuickDecisionState,type QuickTarget} from "./tender-quick-decision";
import {displayedRequiredFacts,factsFromProjection,updateFactProjection,type CaseFacts,type FactProjection} from "@/lib/tenders/required-facts";
import type {QuestionCoverage} from "@/lib/tenders/questions";
import {formatApprovedQuestion,questionPackets,MAX_QUESTION_PACKET} from "@/lib/tenders/question-packet";
import TenderRequiredFacts,{TenderRequiredFactRow,TenderRequiredFactSummary} from "./TenderRequiredFacts";
import {useContext} from "react";
import {DraftFormContext,DraftExitContext} from "./tender-draft-context";

import { useCallback, useMemo, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode, type KeyboardEvent as ReactKeyboardEvent } from "react";
import styles from "./TenderLoop.module.css";
import {Map as MapIcon, ListChecks, CalendarDays, SlidersHorizontal, FolderOpen, Search, Eye, Layers, CalendarClock, Columns3, MessageCircle} from "lucide-react";
import workspaceStyles from "./TenderWorkspace.module.css";
import {resolveTenderShortcut,tenderNavShortcut,TENDER_SEARCH_SHORTCUT} from "./tender-keyboard";
import {MAIN_VIEW_DEFAULTS,parseMainViewMemory,readViewMemory,saveViewMemory,viewMemoryKey} from "./tender-view-memory";
import { WORKSPACE_VIEWS, TENDER_DETAIL_VIEWS, DEADLINE_LABELS, canEstimate, approveDraftExit, tenderDecisionActions, tenderReviewAction, type WorkspaceView, type TenderDetailView } from "./tender-workspace-view";
import TenderEstimate from "./TenderEstimate";
import TenderRenderPager from "./TenderRenderPager";
import {DOCUMENT_PAGE_SIZE,renderPage,exactItemPage} from "@/lib/tenders/render-window";
import TenderRealizationReview from "./TenderRealizationReview";
import TenderRadiusMap,{type MapSession} from "./TenderRadiusMap";
import TenderRotationSettings from "./TenderRotationSettings";
import TenderDeferredReview from "./TenderDeferredReview";
import TenderSourceHealth from "./TenderSourceHealth";
import TenderSourceHistory from "./TenderSourceHistory";
import TenderDailyBrief,{ScanBriefDetails} from "./TenderDailyBrief";
import TenderNoticeFormalEvidence,{TenderNoticePlanEvidence} from "./TenderNoticeFormalEvidence";
import TenderWadiumFilter,{TenderWadiumProof,type NoWadiumEvidence} from "./TenderWadiumFilter";
import {latestDailyRun} from "@/lib/tenders/daily-brief";
import {readQualificationMatrix} from "@/lib/tenders/qualification-matrix";
import {positivePln,VALUE_KIND_LABELS,valueBasisLabel,valueThresholds} from "@/lib/tenders/value";
import TenderFreeAi from "./TenderFreeAi";
import TenderLocalAi from "./TenderLocalAi";
import TenderAiQuality from "./TenderAiQuality";
import TenderDecisionLearning from "./TenderDecisionLearning";
import TenderSemanticSearch from "./TenderSemanticSearch";
import {SEMANTIC_MAX_ITEMS} from "@/lib/tenders/local-semantic";
import {mergeAiKeywordDraft} from "@/lib/tenders/ai-keywords";
import TenderOpenNexusCoverage from "./TenderOpenNexusCoverage";
import TenderOpenNexusCandidates from "./TenderOpenNexusCandidates";
import TenderLocalBipCoverage from "./TenderLocalBipCoverage";
import TenderPersonalProfiles from "./TenderPersonalProfiles";
import TenderBkManual from "./TenderBkManual";
import {TenderExclusions,TenderExclusionAction,useTenderExclusions,type ExclusionView} from "./TenderExclusions";
import {toExclusionQuery,exclusionReason} from "@/lib/tenders/exclusions";
import TenderFavoriteFilters from "./TenderFavoriteFilters";
import {normalizeCpvFilter,WADIUM_FILTERS,type WadiumFilter,type FavoriteCriteria} from "@/lib/tenders/saved-filters";
import TenderPlannedInvestments from "./TenderPlannedInvestments";
import {readForecastResponse} from "./tender-forecast-response";
import {planPeriodElapsed} from "@/lib/tenders/plan-forecast-period";
import type {ForecastRow} from "@/lib/tenders/plan-forecast-view";
import TenderMarketComparison from "./TenderMarketComparison";
import TenderMarketUnitRates from "./TenderMarketUnitRates";
import TenderMarketLots from "./TenderMarketLots";
import TenderContractRenewal,{TenderRenewalRadar} from "./TenderContractRenewal";
import TenderIfcModel from "./TenderIfcModel";
import TenderWadiumRegister,{TenderWadiumPortfolio} from "./TenderWadiumRegister";
import TenderDecisionBrief from "./TenderDecisionBrief";
import TenderDocumentDiff from "./TenderDocumentDiff";
import TenderDocumentPreview from "./TenderDocumentPreview";
import TenderImportantChanges from "./TenderImportantChanges";
import TenderContextFeedback,{tenderFeedbackAnchor,type FeedbackMeta} from "./TenderContextFeedback";
import {tenderFeedbackContext} from "../../lib/tenders/context-feedback";
import changeStyles from "./TenderImportantChanges.module.css";
import {documentChangeSignals} from "../../lib/tenders/important-changes";
import TenderPdfCompare from "./TenderPdfCompare";
import TenderPdfTakeoff from "./TenderPdfTakeoff";
import type {DrawingBatch} from "@/lib/tenders/drawing-batch-index";
import {collectLocalDocumentPassages} from "@/lib/tenders/local-document-semantic";
import {drawingLabelKey} from "@/lib/tenders/drawing-ocr-layout";
import {projectDocumentKey,excerptLinkSource,type DrawingLinkSource} from "@/lib/tenders/reviewed-project-links";
import {useReviewedProjectLinks,type ProjectLinkController} from "./useReviewedProjectLinks";
import {ReviewedProjectMap,ReviewedDocumentRows,type RowNavigation} from "./TenderReviewedProjectLinks";
import {navAtRevision,type CrossRowNavigation} from "../../lib/tenders/project-navigation";
import {upsertDrawingEvidence,type DrawingPageEvidence} from "@/lib/tenders/drawing-estimate-links";
import TenderTechnicalContradictions from "./TenderTechnicalContradictions";
import TenderTechnicalParameters from "./TenderTechnicalParameters";
import TenderTradeDependencies from "./TenderTradeDependencies";
import TenderPageAnnotations from "./TenderPageAnnotations";
import type {QuestionSnapshot} from "@/lib/tenders/page-annotations";
import TenderContractRisk from "./TenderContractRisk";
import TenderDocumentInventory from "./TenderDocumentInventory";
import TenderAnalysisCompleteness from "./TenderAnalysisCompleteness";
import TenderQuestionReview,{questionAnchor} from "./TenderQuestionReview";
import TenderSubcontractScope from "./TenderSubcontractScope";
import TenderOfficialNotice from "./TenderOfficialNotice";
import TenderTedRecovery from "./TenderTedRecovery";
import TenderUnmatchedUpdates from "./TenderUnmatchedUpdates";
import TenderBzpRecovery from "./TenderBzpRecovery";
import TenderFileIntake from "./TenderFileIntake";
import TenderPackageIntake from "./TenderPackageIntake";
import TenderScanOcr from "./TenderScanOcr";
import TenderLocalOcr from "./TenderLocalOcr";
import TenderOcrQueue from "./TenderOcrQueue";
import TenderDocumentChat from "./TenderDocumentChat";
import TenderLocalDocumentSearch from "./TenderLocalDocumentSearch";
import TenderCompare from "./TenderCompare";
import TenderBuyerHistory from "./TenderBuyerHistory";
import TenderOrganizations from "./TenderOrganizations";
import TenderAgendaExport from "./TenderAgendaExport";
import TenderFitScore from "./TenderFitScore";
import {quickIndustryHints,tenderPreference} from "@/lib/tenders/preference-agent";
import {FIT_FIELDS,fitChoice,fitChecklistPatch,type FitField} from "@/lib/tenders/fit-score";
import TenderClarificationImpact from "./TenderClarificationImpact";
import TenderClarificationSourceImport from "./TenderClarificationSourceImport";
import {appendImpactLinks} from "@/lib/tenders/clarification-impact";
import TenderCompanyEvidence from "./TenderCompanyEvidence";
import TenderQualificationMatrix from "./TenderQualificationMatrix";
import TenderReferenceMatching from "./TenderReferenceMatching";
import TenderFormDraft from "./TenderFormDraft";
import TenderLocalOriginals from "./TenderLocalOriginals";
import TenderPfuPreflight from "./TenderPfuPreflight";
import {originalScope} from "@/lib/tenders/local-originals";
import TenderMarketPortfolio from "./TenderMarketPortfolio";
import TenderBidFunnelCase,{TenderBidFunnelReport} from "./TenderBidFunnel";
import TenderPublicAccess from "./TenderPublicAccess";
import TenderResultWatch from "./TenderResultWatch";
import TenderBuyerWatch from "./TenderBuyerWatch";
import TenderCompetitorWatch from "./TenderCompetitorWatch";
import TenderPlatformMessages from "./TenderPlatformMessages";
import TenderReissue from "./TenderReissue";
import TenderPreparationTasks from "./TenderPreparationTasks";
import TenderSwzDocumentTasks from "./TenderSwzDocumentTasks";
import TenderOfferPackageAudit from "./TenderOfferPackageAudit";
import TenderChangeFeed from "./TenderChangeFeed";
import intelligenceStyles from "./TenderIntelligence.module.css";
import { FORMAL_FIELDS } from "@/lib/tenders/decision-brief";
import { TenderValueSettings,TenderValueEditor } from "./TenderValue";
import TenderPlannedValueEditor from "./TenderPlannedValueEditor";
import type { TenderValue,StoredValueThresholds } from "@/lib/tenders/value";
import type { PlannedTenderValue } from "@/lib/tenders/planned-value";
import { geoReviewCounts,geoReviewLabel,type GeoReviewFields } from "./tender-geo-review-view";
import { defaultIndustries, industryChoices, type Industry } from "@/lib/tenders/industries";
import { deadlineInfo, formatTenderDeadline, offerChecks } from "@/lib/tenders/offer-review";
import {isWagrowiecCenter,WAGROWIEC_MAX_SCAN_RADIUS} from "@/lib/tenders/wagrowiec-source-scope";
import { MAX_RADIUS_KM,distanceKm } from "@/lib/tenders/policy";
import { BZP_PROVINCES,REGIONAL_WINDOWS,DEFAULT_REGIONAL_WINDOW,type BzpProvince,type RegionalWindow } from "@/lib/tenders/bzp-regions";

import {PHASES, type Phase, LOCATION_LABELS, type LocationFilter, type LocationBucket, tenderLocation as currentLocation, matchesLocation, worksiteSummary, tenderMapSites, pointLocation, mapPhaseLabel, type WorksiteFields} from "./tender-loop-view";
import {buildReadQuery,globalSearchFilters,readCursor,exactLocationCount,assertPaginated,currentQueryData,DEADLINE_FILTERS,type DeadlineFilter,type ReadFilters,type IndexCounts,type IndexPage,type PageCursor} from "./tender-paged-index";
import {buildAgendaQuery,assertAgenda,agendaGroups,agendaRowKey,AGENDA_LABELS,type AgendaFilters,type AgendaKind,type AgendaPeriod,type AgendaRow,type AgendaCounts,type AgendaPage} from "./tender-agenda-view";
type Tender = {
  id: string; title: string; external_id?: string | null; reference?: string | null; buyer?: string | null; work_location?: string | null;
  latitude?: number | null; longitude?: number | null; distance_km?: number | null; location_accuracy_km?: number | null; source?: string | null;
  source_url?: string | null; procedure_url?: string | null; revision_key?:string|null; source_revision_published_at?:string|null; status: Phase; offer_deadline?: string | null;
  questions_deadline?: string | null; site_visit_at?: string | null; wadium?: number | string | null;
  original_cpv_codes?:unknown; wadium_no_evidence?:NoWadiumEvidence|null; search_reason?: string | null; exclusion_reason?:string|null; notes?: string | null; formal_checklist?: unknown; updated_at?: string | null;
} & TenderValue & PlannedTenderValue & GeoReviewFields & WorksiteFields;
type Settings = { enabled: boolean; radius_km: number; center_lat: number | null; center_lon: number | null; area_label: string; keywords: string[]; sources: string[]; industries: Industry[] } & StoredValueThresholds;
type Run = { run_key?:string; id?: string; status?: string; started_at?: string; finished_at?: string; created_at?: string; error?: string | null; message?: string | null; details?: unknown; summary?: unknown };
type Question = { id: string; title?: string | null; body: string; evidence?: unknown; status: string; version: number; receipt?: unknown; created_at?: string | null; document_id?: string | null };
type Revision = { id: string; title: string; source_url?: string | null; content_excerpt?: string | null; version?: number | string | null; created_at?: string | null };
type Index = { tenders: Tender[]; settings?: Partial<Settings> | null; runs?: Run[]; counts:IndexCounts; index:IndexPage };
type ReadResult={key:string;workspaceId:string;data:Index};
type AgendaResult={deadlines:AgendaRow[];counts:AgendaCounts;agenda:AgendaPage;settings?:Partial<Settings>|null};
type AgendaRead={key:string;workspaceId:string;data:AgendaResult};
function useDebounced<T,>(value:T,delay:number){const [stable,setStable]=useState(value);useEffect(()=>{const timer=window.setTimeout(()=>setStable(value),delay);return ()=>window.clearTimeout(timer);},[value,delay]);return stable;}
type TenderEvent = {id: string; kind: string; created_at?: string; detail?: {coverage?:QuestionCoverage;title?: string; source_url?: string; old_deadline?: string; new_deadline?: string; excerpt?:string; impact?:string; resolution?:string; event_id?:string; estimate_revision?:number|null; baseline_revision?:number}};
type Detail = { history?:{documents:HistoryInfo;questions:HistoryInfo;events:HistoryInfo}; tender: Tender; documents: Revision[]; questions: Question[]; events?: TenderEvent[]; pendingClarifications?: TenderEvent[]; estimates?: {revision?:number} };

const VIEW_ICONS={overview:MapIcon,cases:ListChecks,kanban:Columns3,mentions:MessageCircle,deadlines:CalendarDays,plans:CalendarClock,scanner:SlidersHorizontal,detail:FolderOpen};
const DEFAULTS: Settings = { enabled: false, radius_km: 40, center_lat: 52.808, center_lon: 17.199, area_label: "Wągrowiec", keywords: [], sources: ["bzp"], industries: [...defaultIndustries] };
const TZ = "Europe/Warsaw";
const COMPACT_MEDIA="(max-width:720px)";
const subscribeCompact=(callback:()=>void)=>{const media=window.matchMedia(COMPACT_MEDIA);media.addEventListener("change",callback);return()=>media.removeEventListener("change",callback);};
const isCompact=()=>window.matchMedia(COMPACT_MEDIA).matches;
const serverCompact=()=>false;
function displayDate(value?: string | null) {
  if (!value) return "Nie ustalono";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("pl-PL", { dateStyle: "medium", timeStyle: "short", timeZone: TZ });
}
function parseURL(value?: string | null) {
  try {
    if (!value) return null;
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
function sourceLink(value: string | null | undefined, text: string) {
  const href = parseURL(value);
  return href && <a className={styles.button} href={href} target="_blank" rel="noopener noreferrer">{text} ↗</a>;
}
function formString(data: FormData, key: string) { return String(data.get(key) ?? "").trim(); }
function lines(value: string) { return value.split(/[\r\n,]+/).map((v) => v.trim()).filter(Boolean); }
function asObject(value:unknown):Record<string,unknown>|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;}
function stripText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(stripText).filter(Boolean).join("\n");
  if (value && typeof value === "object") return Object.entries(value).map(([k, v]) => `${k}: ${stripText(v)}`).join("\n");
  return value == null ? "" : String(value);
}
function formatQuestion(question: Question) { return formatApprovedQuestion(question); }
function Field({ label, children, full }: { label: string; children: ReactNode; full?: boolean }) {
  return <label className={styles.field + (full ? " " + styles.full : "")}>{label}{children}</label>;
}
function Fact({ title, children }: { title: string; children: ReactNode }) { return <div><dt>{title}</dt><dd>{children || "Nie ustalono"}</dd></div>; }
type Mutate = (action: string, extra?: Record<string, unknown>, message?: string) => Promise<boolean>;

function Profile({ workspaceId, profile, runs, canWrite, busy, mutate }: { workspaceId:string;profile: Settings; runs: Run[]; canWrite: boolean; busy: boolean; mutate: Mutate }) {
  const profileKey = JSON.stringify(profile);
  const last = runs[0];
  const [radius,setRadius]=useState(Math.max(1,Math.min(MAX_RADIUS_KM,Math.round(profile.radius_km))));
  const [lat,setLat]=useState(String(profile.center_lat??"")), [lon,setLon]=useState(String(profile.center_lon??""));
  const [area,setArea]=useState(profile.area_label);
  const radiusMax=isWagrowiecCenter({center_lat:lat.trim()?Number(lat):NaN,center_lon:lon.trim()?Number(lon):NaN,radius_km:radius})?WAGROWIEC_MAX_SCAN_RADIUS:MAX_RADIUS_KM;
  const cappedRadius=Math.min(radius,radiusMax);
  const [keywordsDraft,setKeywordsDraft]=useState(profile.keywords.join("\n")),[keywordNotice,setKeywordNotice]=useState("");
  return <section className={styles.panel}>
    <div className={workspaceStyles.viewHead}><div><h2>Profil monitorowania</h2><p>{profile.enabled ? "Włączony" : "Wyłączony"} · {profile.area_label} + {profile.radius_km} km</p></div></div>
    <div className={styles.stack}>
      <p className={styles.muted}>Skan skonfigurowanych źródeł, nie całego rynku. Terminy i miejsce robót sprawdź w ogłoszeniu.</p>
      <details className={styles.auditGroup}><summary>Zakres i ograniczenia skanowania</summary>      <p className={styles.muted}>Wyniki obejmują skonfigurowane i obsługiwane źródła, nie cały rynek. Część postępowań może nie mieć potwierdzonego miejsca robót lub terminu. Skan obejmuje ostatnie 36 godzin publikacji (BZP: roboty i usługi; TED: ogłoszenia i zmiany w zasięgu prefiltra miejsc wykonania). Osobne uzupełnienie BZP umożliwia przegląd publikacji do 60 dni wstecz, po jednym ograniczonym przedziale i województwie na skan. Punkty miejscowości z GUGiK są przybliżone, nie stanowią adresu budowy. Terminy zawsze sprawdź w oficjalnym postępowaniu.</p></details>
      {canWrite && <form key={profileKey} className={`${styles.grid} ${styles.fieldset}`} onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void mutate("settings", { settings: { enabled: data.has("enabled"), area_label: formString(data, "area"), radius_km: Number(data.get("radius")), center_lat: Number(data.get("lat")), center_lon: Number(data.get("lon")), keywords: lines(formString(data, "keywords")), sources: data.getAll("sources"), industries: data.getAll("industries") } }, "Profil zapisany. Nowy zakres obowiązuje od następnego skanu.");
      }}>
        <label className={`${styles.check} ${styles.full}`}><input name="enabled" type="checkbox" defaultChecked={profile.enabled} />Włącz profil monitorowania</label>
        <Field label="Obszar"><input name="area" required maxLength={100} value={area} onChange={event=>setArea(event.target.value)} /></Field>
        <input type="hidden" name="radius" value={cappedRadius}/>
        {profile.radius_km>radiusMax&&<p className={styles.notice+" "+styles.full}>Dotychczasowy promień przekracza {radiusMax} km. Po zapisaniu będzie wynosił {cappedRadius} km.</p>}
        <Field label="Szerokość geograficzna"><input name="lat" type="number" step="any" min={-90} max={90} required value={lat} onChange={event=>setLat(event.target.value)} /></Field>
        <Field label="Długość geograficzna"><input name="lon" type="number" step="any" min={-180} max={180} required value={lon} onChange={event=>setLon(event.target.value)} /></Field>
        <div className={styles.full}><TenderRadiusMap lat={lat.trim()?Number(lat):NaN} lon={lon.trim()?Number(lon):NaN} radius={cappedRadius} radiusMax={radiusMax} area={area} showTiles={true} onRadiusChange={setRadius}/></div>
        <fieldset className={`${styles.full} ${styles.profileChoices}`}><legend>Branże do wyszukiwania</legend>
          <div className={styles.grid}>{Object.entries(industryChoices).map(([id,label])=><label key={id} className={styles.check}><input name="industries" value={id} type="checkbox" defaultChecked={profile.industries.includes(id as Industry)} />{label}</label>)}</div>
          <small>Zaznacz wszystkie, które Cię interesują. Własne słowa kluczowe poszerzają wybór w pobranych robotach i usługach; nie zastępują weryfikacji zakresu.</small>
        </fieldset>
        <Field label="Dodatkowe słowa kluczowe (osobne wiersze lub przecinki)" full><textarea name="keywords" value={keywordsDraft} onChange={e=>{setKeywordsDraft(e.currentTarget.value);setKeywordNotice("");}} placeholder="np. konkretne roboty, urządzenia, technologie" /></Field>
        {keywordNotice&&<p role="status" className={styles.notice+" "+styles.full}>{keywordNotice}</p>}
        <fieldset className={`${styles.full} ${styles.profileChoices}`}><legend>Oficjalne źródła</legend><div className={styles.grid}>
          <label className={styles.check}><input name="sources" value="bzp" type="checkbox" defaultChecked={profile.sources.includes("bzp")} />BZP / e-Zamówienia</label>
          <label className={styles.check}><input name="sources" value="ted" type="checkbox" defaultChecked={profile.sources.includes("ted")} />TED (UE)</label>
        </div><small>Nie jest to komplet wszystkich platform. Sprawdź wynik ostatniego skanu.</small></fieldset>
        <div className={`${styles.actions} ${styles.full}`}><button disabled={busy} className={styles.primary}>Zapisz profil</button></div>
      </form>}
      {canWrite&&<TenderFreeAi key={`free-ai-${workspaceId}`} workspaceId={workspaceId} onUseKeywords={terms=>{const merged=mergeAiKeywordDraft(keywordsDraft,terms);setKeywordsDraft(merged.draft);setKeywordNotice(`Dodano ${merged.added.length}, pominięto ${merged.skipped} (powtórzenia lub limit). Sprawdź listę i kliknij Zapisz profil, jeśli chcesz zmienić zakres.`);}}/>}
      {!canWrite && <p className={styles.muted}>Źródła: {profile.sources.join(", ") || "nie skonfigurowano"} · Branże: {profile.industries.map(id=>industryChoices[id]).join(", ") || "tylko słowa kluczowe"}</p>}
      <div className={styles.stack}>
        <h3>Ostatnie skany</h3>
        {!last && <p className={styles.muted}>Brak uruchomień do pokazania.</p>}
        {runs.slice(0, 5).map((run, i) => <div key={run.id ?? i} className={styles.listItem}>
          <div className={styles.inline}><strong>{displayDate(run.finished_at ?? run.started_at ?? run.created_at)}</strong><span className={styles.chip}>{({ ok: "Zakończony", completed: "Zakończony", success: "Zakończony", partial: "Częściowy", failed: "Błąd", error: "Błąd", running: "W toku", skipped: "Pominięty" } as Record<string, string>)[run.status ?? ""] ?? (run.status || "Status nieznany")}</span></div>
          {(()=>{const review=(asObject(run.summary)?.deferredReview);const stats=asObject(review);return stats?<p className={styles.notice}>Kolejka do weryfikacji lokalizacji: <strong>{typeof stats.queued==="number"?stats.queued:"nieustalona"}</strong> · dodano {Number(stats.admitted??0)} · przywrócono {Number(stats.replayed??0)}{Number(stats.exhausted??0)>0?<> · bez automatycznych prób {Number(stats.exhausted)}</>:null}{Number(stats.overflow??0)>0?<> · poza limitem kolejki {Number(stats.overflow)}</>:null}{Number(stats.failed??0)>0?<> · błąd kolejki {Number(stats.failed)}</>:null}. Kandydaci nie mają potwierdzonej lokalizacji; po ponownym dopuszczeniu są widoczni w filtrze „Nieustalone / niepełne miejsce”.</p>:null;})()}
          <ScanBriefDetails run={run}/>{(run.error || run.message || run.details || run.summary) ? <details className={styles.diagnosticDetails}><summary>Szczegóły techniczne</summary><p className={styles.body}>{run.error || run.message || stripText(run.details ?? run.summary)}</p></details> : null}
        </div>)}
      </div>
    </div>
  </section>;
}

function TenderForm({ tender, busy, onSubmit }: { tender?: Tender; busy: boolean; onSubmit: (data: Record<string, unknown>) => Promise<boolean> }) {
  const [formError, setFormError] = useState("");
  const clearDraft=useContext(DraftFormContext);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      setFormError("");
      const result = await onSubmit({
        title: formString(data, "title"),
        wadium: formString(data, "wadium") ? Number(data.get("wadium")) : null,
        ...Object.fromEntries(["reference", "buyer", "work_location", "source_url", "procedure_url", "notes"].map((key) => [key, formString(data, key) || null])),
        ...deadlineFormPatch(tender,key=>formString(data,key)),
        formal_checklist: {...Object.fromEntries(Object.keys(FORMAL_FIELDS).map((key) => [key, data.has(`check-${key}`)])),...fitChecklistPatch(data)},
      });
      if(result){clearDraft(form);if(!tender)form.reset();}
    } catch (error) { setFormError(error instanceof Error ? error.message : "Sprawdź dane formularza."); }
  }
  const checklist = (tender?.formal_checklist ?? {}) as Record<string, unknown>;
  return <form data-tender-draft={tender?"true":undefined} inert={busy} className={`${styles.grid} ${styles.fieldset}`} onSubmit={submit}>
    {formError && <p role="alert" className={`${styles.alert} ${styles.full}`}>{formError}</p>}
    <Field label="Nazwa postępowania" full><input name="title" defaultValue={tender?.title} maxLength={350} required /></Field>
    <Field label="Numer referencyjny"><input name="reference" defaultValue={tender?.reference ?? ""} maxLength={160} /></Field>
    <Field label="Zamawiający"><input name="buyer" defaultValue={tender?.buyer ?? ""} maxLength={250} /></Field>
    <Field label="Miejsce robót (nie adres zamawiającego)"><input name="work_location" defaultValue={tender?.work_location ?? ""} maxLength={250} /></Field>
    <div className={styles.field}><span>Źródło rekordu</span><strong>{tender?.source??"Ręcznie dodany"}</strong><small>Współrzędne wpisz po zapisaniu w sekcji potwierdzenia miejsca robót.</small></div>
    <Field label="Link do ogłoszenia"><input name="source_url" type="url" defaultValue={tender?.source_url ?? ""} /></Field>
    <Field label="Link do oficjalnej platformy postępowania"><input name="procedure_url" type="url" defaultValue={tender?.procedure_url ?? ""} /></Field>
    <Field label="Termin oferty (czas polski)"><input name="offer_deadline" type="datetime-local" defaultValue={localDate(tender?.offer_deadline)} /></Field>
    <Field label="Termin pytań (czas polski)"><input name="questions_deadline" type="datetime-local" defaultValue={localDate(tender?.questions_deadline)} /></Field>
    <Field label="Wizja lokalna (czas polski)"><input name="site_visit_at" type="datetime-local" defaultValue={localDate(tender?.site_visit_at)} /></Field>
    <Field label="Wadium (PLN, jeżeli podano)"><input name="wadium" type="number" min={0} step="0.01" defaultValue={tender?.wadium ?? ""} /></Field>
    <Field label="Notatki: warunki, wadium, ryzyka, wyjaśnienia" full><textarea name="notes" defaultValue={tender?.notes ?? ""} maxLength={8000} /></Field>
    <div className={`${styles.full} ${styles.grid}`}>
      <strong className={styles.full}>Sprawdzono w analizie formalnej</strong>
      {Object.entries(FORMAL_FIELDS).map(([key, name]) =>
        <label key={key} className={styles.check}><input name={`check-${key}`} type="checkbox" defaultChecked={checklist[key] === true} />{name}</label>
      )}
    </div>
    <div className={`${styles.full} ${styles.grid}`}>
      <strong className={styles.full}>Ocena dopasowania · decyzja ręczna po sprawdzeniu dokumentacji</strong>
      {(Object.entries(FIT_FIELDS) as [FitField,string][]).map(([field,label])=><Field key={field} label={label}><select name={field} defaultValue={fitChoice(checklist,field)}><option value="">Nieustalone</option><option value="yes">Tak · potwierdzono</option><option value="no">Nie · nie spełnia</option></select></Field>)}
      <p className={`${styles.full} ${styles.muted}`}>Zaznacz tylko po sprawdzeniu konkretnych warunków. Uzasadnienie zapisz w notatkach. Samo sprawdzenie wymogu nie oznacza dopasowania.</p>
    </div>
    <div className={`${styles.actions} ${styles.full}`}><button disabled={busy} className={styles.primary}>{tender ? "Zapisz dane i checklistę" : "Dodaj postępowanie"}</button></div>
  </form>;
}

function revealDocument(id:string){
 const target=document.getElementById("tender-document-"+id);
 const excerpt=target?.querySelector<HTMLDetailsElement>("details[data-document-excerpt]");if(excerpt)excerpt.open=true;
 target?.focus({preventScroll:true});target?.scrollIntoView({block:"start"});
}
function DocumentRevisions({ workspaceId, userId, detail, canWrite, busy, mutate, documentKey,onDrawingEvidence,projectMap,drawingTarget,drawingTargetSequence,onDrawing,onRow,onCrossRow,returnRow,onPdfDraftChange,onDocument,documentTarget,onQuestion,cachedLibrary,onLibraryChange,cachedPages }: { workspaceId:string; userId:string; detail: Detail; canWrite: boolean; busy: boolean; mutate: Mutate; documentKey:string;onDrawingEvidence:(page:DrawingPageEvidence)=>void;projectMap:ProjectLinkController;drawingTarget:DrawingLinkSource|null;drawingTargetSequence:number;onDrawing:(source:DrawingLinkSource)=>void;onRow:(id:string,variants:string[])=>void;onCrossRow:(nav:CrossRowNavigation)=>void;returnRow:CrossRowNavigation|null;onPdfDraftChange:(dirty:boolean)=>void;onDocument:(id:string)=>void;documentTarget:{id:string}|null;onQuestion:(q:QuestionSnapshot)=>void;cachedLibrary:DrawingBatch[];onLibraryChange:(library:DrawingBatch[])=>void;cachedPages:DrawingPageEvidence[] }) {
  const clearDraft=useContext(DraftFormContext);
  const [activePreview,setActivePreview]=useState<string|null>(null);
  const [comparisonTarget,setComparisonTarget]=useState<string|null>(null);
  const [comparisonSequence,setComparisonSequence]=useState(0);
  const [comparisonMounted,setComparisonMounted]=useState(false),[technicalMounted,setTechnicalMounted]=useState(false);
  const [documentWindow,setDocumentWindow]=useState<{page:number;target:typeof documentTarget}|null>(null);
  const automaticPage=documentTarget&&documentTarget!==documentWindow?.target?exactItemPage(detail.documents,documentTarget.id,DOCUMENT_PAGE_SIZE):null;
  const rendered=useMemo(()=>renderPage(detail.documents,automaticPage??documentWindow?.page??0,DOCUMENT_PAGE_SIZE),[detail.documents,automaticPage,documentWindow]);
  const focusedDocument=useRef<typeof documentTarget>(null);
  useEffect(()=>{
    if(!documentTarget||focusedDocument.current===documentTarget)return;
    const frame=requestAnimationFrame(()=>{if(document.getElementById("tender-document-"+documentTarget.id)){revealDocument(documentTarget.id);focusedDocument.current=documentTarget;}});
    return()=>cancelAnimationFrame(frame);
  },[documentTarget,rendered.page]);

  const changedDocuments=useMemo(()=>documentChangeSignals(detail.documents),[detail.documents]);
  const compareDocument=(id:string)=>{const panel=document.getElementById("tender-document-comparison") as HTMLDetailsElement|null;if(!panel)return;panel.open=true;setComparisonMounted(true);setComparisonTarget(id);setComparisonSequence(n=>n+1);requestAnimationFrame(()=>{const target=document.getElementById("tender-document-diff-"+id);target?.focus({preventScroll:true});target?.scrollIntoView({block:"start"});});};
  return <section className={`${styles.panel} ${styles.stack} ${styles.documentRevisionPanel}`} aria-label="Dokumenty i wersje">
    <h2>Dokumenty i wersje</h2>
    <p className={styles.muted}>Zapisane wyciągi i ich źródła. Sprawdź najnowszą wersję dokumentacji przed wyceną.</p>
    {detail.history?.documents.partial&&<p className={styles.notice} role="alert">Odczytano {detail.documents.length} z {detail.history.documents.total??"?"} wersji. Analizy oparte na tym widoku mogą być częściowe. Otwórz historię dokumentów.</p>}
    {!detail.documents.length && <p className={styles.muted}>Brak zapisanych wersji dokumentów.</p>}
    <TenderRenderPager label="Strony dokumentów" {...rendered} size={DOCUMENT_PAGE_SIZE} onPage={page=>{setActivePreview(null);setDocumentWindow({page,target:documentTarget});}}/>
    {rendered.items.map((doc) => <article key={doc.id} id={`tender-document-${doc.id}`} tabIndex={-1} className={`${styles.listItem} ${styles.stack}`}>
      <h3>{doc.title}</h3>
      <p className={styles.muted}>{doc.version != null ? `Wersja ${doc.version} · ` : ""}{displayDate(doc.created_at)}</p>
      <div>{sourceLink(doc.source_url, "Otwórz dokument źródłowy")}</div>
      <TenderDocumentPreview key={doc.id+":"+doc.version+":"+doc.created_at} doc={doc} active={activePreview} onActive={setActivePreview}/>
      {changedDocuments.has(doc.id)&&(()=>{const signal=changedDocuments.get(doc.id)!;return <div className={changeStyles.docBadge} data-state={signal.state}><small>v{signal.priorVersion} → v{signal.currentVersion} · {signal.state==="changed"?"Zapisane wyciągi nieidentyczne; sprawdź wpływ":signal.state==="same"?"Identyczne zapisane wyciągi":"Brak pełnego wyciągu do porównania"}</small><button type="button" className={styles.button} onClick={()=>compareDocument(doc.id)}>Porównaj zapisane wersje</button></div>;})()}
      {returnRow?.source?.kind==="stored_excerpt"&&returnRow.source.documentId===doc.id&&<div>{navAtRevision(returnRow,detail.estimates?.revision??0,documentKey)?<><small>{returnRow.proof==="candidate"?"Kandydat":"Zatwierdzone"} · znak {returnRow.source.offset+1}</small><blockquote className={styles.body}>{returnRow.source.quote}</blockquote><button type="button" className={styles.button} onClick={()=>onCrossRow(returnRow)}>← Wróć do pozycji kosztorysu</button></>:<small>Rewizja lub dokumenty zmieniły się; stare odwołanie nieaktualne.</small>}</div>}
      <ReviewedDocumentRows documentId={doc.id} map={projectMap} revision={detail.estimates?.revision??0} documentKey={documentKey} onRow={onRow} onCrossRow={onCrossRow}/>
    </article>)}
<TenderCaseHistory<Revision> workspaceId={workspaceId} tenderId={detail.tender.id} kind="documents" info={detail.history?.documents} refreshKey={String(detail.events?.[0]?.id??"")} render={doc=><><h3>{doc.title}</h3><small>Wersja {doc.version??"?"} · {displayDate(doc.created_at)}</small><div>{sourceLink(doc.source_url,"Otwórz źródło")}</div><TenderDocumentPreview key={doc.id+":"+doc.version+":"+doc.created_at} doc={doc} historical active={activePreview} onActive={setActivePreview}/></>}/>
<TenderCaseHistory<TenderEvent> workspaceId={workspaceId} tenderId={detail.tender.id} kind="events" info={detail.history?.events} refreshKey={String(detail.events?.[0]?.id??"")} render={e=><><b>{e.kind}</b><p>{displayDate(e.created_at)}</p>{e.detail?.title&&<p>{e.detail.title}</p>}{e.detail?.source_url&&sourceLink(e.detail.source_url,"Źródło")}{e.detail?.excerpt&&<p className={styles.body}>{e.detail.excerpt}</p>}{e.detail?.resolution&&<p>{e.detail.resolution}</p>}{e.detail?.new_deadline&&<p>Nowy zapisany termin: {displayDate(e.detail.new_deadline)}</p>}</>}/>
<ReviewedProjectMap map={projectMap} revision={detail.estimates?.revision??0} documentKey={documentKey} onDrawing={onDrawing} onRow={onRow} onCrossRow={onCrossRow} onDocument={onDocument}/>
    {canEstimate(detail.tender.status)&&<TenderPdfTakeoff key={`pdf-takeoff:${userId}:${workspaceId}:${detail.tender.id}:${documentKey}:${drawingTarget?.sha256??""}:${drawingTarget?.page??""}:${drawingTarget?drawingLabelKey(drawingTarget.label):""}:${drawingTargetSequence}`} workspaceId={workspaceId} tenderId={detail.tender.id} estimateRevision={detail.estimates?.revision??0} documentKey={documentKey} onDrawingEvidence={onDrawingEvidence} projectMap={projectMap} requested={drawingTarget} onCrossRow={onCrossRow} onPdfDraftChange={onPdfDraftChange} returnRow={returnRow?.source?.kind!==undefined&&returnRow.source.kind!=="stored_excerpt"?returnRow:null} cachedPages={cachedPages} cachedLibrary={cachedLibrary} onLibraryChange={onLibraryChange}/>}
    <details id="tender-document-comparison" className={styles.auditGroup} onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open)setComparisonMounted(true);}}><summary>Porównywanie i kompletność dokumentacji</summary>{comparisonMounted&&<div className={styles.stack}>
    <TenderDocumentInventory documents={detail.documents} history={detail.history?.documents} onDocument={onDocument} procedureSource={detail.tender.procedure_url??detail.tender.source_url}/>
    {["detailed","priced"].includes(detail.tender.status)&&<TenderAnalysisCompleteness key={`completeness:${userId}:${workspaceId}:${detail.tender.id}`} scope={originalScope(userId,workspaceId,detail.tender.id)} documentKey={documentKey} procedureSource={detail.tender.procedure_url??detail.tender.source_url} documents={detail.documents} drawingLibrary={cachedLibrary}/>}
    <TenderDocumentDiff key={"diff:"+detail.tender.id} documents={detail.documents} selected={comparisonTarget} focusSequence={comparisonSequence} onSelected={setComparisonTarget}/>
    {["detailed","priced"].includes(detail.tender.status)&&<TenderPdfCompare key={`pdf-compare:${userId}:${workspaceId}:${detail.tender.id}`}/>}
    </div>}</details>
    {canWrite&&<details className={styles.auditGroup}><summary>Dodawanie dokumentów i OCR</summary><div className={styles.stack}>
    {canWrite && <details>
      <summary>Dodaj wersję, zapis odpowiedzi lub korektę</summary>
      <form data-tender-draft="true" inert={busy} className={`${styles.grid} ${styles.fieldset} ${styles.listItem}`} onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const ok = await mutate("document", { tenderId: detail.tender.id, document: { title: formString(data, "title"), source_url: formString(data, "source_url") || null, content_excerpt: formString(data, "content_excerpt") || null } }, "Zapisano wersję dokumentu.");
        if (ok){clearDraft(form);form.reset();}
      }}>
        <Field label="Tytuł" full><input name="title" required maxLength={250} /></Field>
        <Field label="Adres źródłowy" full><input name="source_url" type="url" /></Field>
        <Field label="Wyciąg lub opis zmian" full><textarea name="content_excerpt" maxLength={18000} /></Field>
        <div className={styles.full}><button className={styles.primary} disabled={busy}>Zapisz wersję</button></div>
      </form>
    </details>}
    {canWrite&&detail.tender.source==="bzp"&&<TenderOfficialNotice key={"official:"+detail.tender.id} workspaceId={workspaceId} tenderId={detail.tender.id} busy={busy} onSave={document=>mutate("document",{tenderId:detail.tender.id,document},"Zapisano oficjalny wyciąg ogłoszenia BZP.")}/>}
    {canWrite&&<TenderFileIntake key={"file:"+detail.tender.id} workspaceId={workspaceId} tenderId={detail.tender.id} busy={busy} onSave={document=>mutate("document",{tenderId:detail.tender.id,document},"Zapisano lokalny wyciąg dokumentu.")}/>}
    {canWrite&&<TenderPackageIntake key={"package:"+detail.tender.id} workspaceId={workspaceId} tenderId={detail.tender.id} busy={busy} onSave={document=>mutate("document",{tenderId:detail.tender.id,document},"Zapisano wyciąg z paczki ZIP.")}/>}
    {canWrite&&<TenderLocalOcr key={"localocr:"+detail.tender.id} busy={busy} onSave={document=>mutate("document",{tenderId:detail.tender.id,document},"Zapisano zaakceptowany wyciąg OCR lokalny.")}/>}
    {canWrite&&["detailed","priced"].includes(detail.tender.status)&&<TenderOcrQueue key={`ocr-queue:${userId}:${workspaceId}:${detail.tender.id}`} scope={originalScope(userId,workspaceId,detail.tender.id)} busy={busy} onSave={document=>mutate("document",{tenderId:detail.tender.id,document},"Zapisano zaakceptowaną stronę OCR.")}/>}
    {canWrite&&<TenderScanOcr key={"ocr:"+detail.tender.id} workspaceId={workspaceId} tenderId={detail.tender.id} busy={busy} onSave={document=>mutate("document",{tenderId:detail.tender.id,document},"Zapisano zaakceptowany wyciąg OCR.")}/>}
    </div></details>}
    <details className={styles.auditGroup} onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open)setTechnicalMounted(true);}}><summary>Kontrola projektu, branż i warunki umowy</summary>{technicalMounted&&<div className={styles.stack}>
    <TenderTechnicalContradictions key={"technical:"+detail.tender.id} documents={detail.documents} history={detail.history?.documents} onDocument={onDocument}/>
    {["detailed","priced"].includes(detail.tender.status)&&<TenderTechnicalParameters key={"parameter-dictionary:"+detail.tender.id} documents={detail.documents} onDocument={onDocument}/>}
    {["detailed","priced"].includes(detail.tender.status)&&<TenderTradeDependencies key={"trade-dependencies:"+detail.tender.id} workspaceId={workspaceId} tenderId={detail.tender.id} revision={detail.estimates?.revision??0} documentKey={documentKey} documents={detail.documents} links={projectMap.list} onDocument={onDocument} onRow={onRow}/>}

    <TenderContractRisk documents={detail.documents} history={detail.history?.documents} onDocument={onDocument}/>
    </div>}</details>
    {["detailed","priced"].includes(detail.tender.status)&&<TenderPageAnnotations key={`${userId}:${workspaceId}:${detail.tender.id}`} scope={originalScope(userId,workspaceId,detail.tender.id)} workspaceId={workspaceId} tenderId={detail.tender.id} revision={detail.estimates?.revision??0} documentKey={documentKey} documents={detail.documents} questions={detail.questions} onDocument={onDocument} onRow={onRow} onQuestion={onQuestion}/>}
  </section>;
}

function QuestionForm({ question, tenderId, busy, mutate }: { question?: Question; tenderId: string; busy: boolean; mutate: Mutate }) {
  const clearDraft=useContext(DraftFormContext);
  return <form data-tender-draft="true" inert={busy} className={`${styles.grid} ${styles.fieldset}`} onSubmit={async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const ok = await mutate("saveQuestion", { tenderId, question: { ...(question ? { id: question.id, version: question.version } : {}), title: formString(data, "title"), body: formString(data, "body"), evidence: formString(data, "evidence") } }, "Zapisano roboczą wersję pytania.");
    if(ok){clearDraft(form);if(!question)form.reset();}
  }}>
    <Field label="Tytuł pytania" full><input name="title" required maxLength={220} defaultValue={question?.title ?? ""} /></Field>
    <Field label="Treść pytania do zamawiającego" full><textarea name="body" required maxLength={10000} defaultValue={question?.body ?? ""} /></Field>
    <Field label="Podstawa: dokument, strona, rysunek, poz. przedmiaru" full><textarea name="evidence" maxLength={6000} defaultValue={stripText(question?.evidence)} /></Field>
    <div className={styles.full}><button className={styles.primary} disabled={busy}>Zapisz szkic</button></div>
  </form>;
}

function Questions({ workspaceId,detail, canWrite, canApprove, busy, mutate }: { workspaceId:string;detail: Detail; canWrite: boolean; canApprove: boolean; busy: boolean; mutate: Mutate }) {
  const clearDraft=useContext(DraftFormContext);
  const [copy, setCopy] = useState<{ id: string; status: string } | null>(null);
  const tenderId = detail.tender.id;
  const phaseAllowsDrafting = ["detailed", "priced"].includes(detail.tender.status);
  const externalUrl = parseURL(detail.tender.procedure_url);
  const approvedQuestions = detail.questions.filter((q) => q.status === "approved");
  const coverage=detail.events?.find(e=>e.kind==="question_drafts_generated")?.detail?.coverage;
  const coverageValid=coverage&&[coverage.localDocuments,coverage.series,coverage.localChars,coverage.aiDocuments,coverage.aiChars].every(v=>Number.isSafeInteger(v)&&v>=0)&&Array.isArray(coverage.omitted)&&coverage.omitted.every(d=>d&&typeof d.title==="string"&&typeof d.reason==="string"&&Number.isSafeInteger(d.version));
  const partialQuestions=detail.history?.questions.partial===true;
  const packageReview=questionPackets(detail.questions,partialQuestions);
  return <section id="tender-question-panel" tabIndex={-1} className={`${styles.panel} ${styles.stack}`} aria-label="Pytania do zamawiającego">
    <div className={styles.toolbar}><h2>Pytania do zamawiającego</h2>
      {canWrite && phaseAllowsDrafting && <button className={styles.button} disabled={busy || !detail.documents.some((doc) => doc.content_excerpt?.trim())} onClick={() => void mutate("draftQuestions", { tenderId }, "Zapisano propozycje do przejrzenia. Niczego nie wysłano.")}>Zaproponuj pytania z dokumentów</button>}
    </div>
    <p className={styles.muted}>Termin pytań: {displayDate(detail.tender.questions_deadline)}. Szkice z aktualnych wyciągów mają osobne dowody. Terminy i obmiary są priorytetowe. Zatwierdzasz i wysyłasz samodzielnie.</p>
    <details><summary>Zakres i limity analizy</summary><p className={styles.muted}>Lokalnie do 75 aktualnych wyciągów, maks. 18 tys. znaków każdy. Wzbogacanie AI tylko jeśli włączone przez administratora: do 12 wyciągów / 24 tys. znaków / 1800 tokenów / 6 s. To nie jest pełna analiza projektu.</p></details>
    {coverageValid&&<details className={styles.auditGroup}><summary>Pokrycie ostatniej analizy · {coverage.localDocuments}/{coverage.series} aktualnych serii</summary><p>Reguły lokalne: {coverage.localChars.toLocaleString("pl-PL")} znaków. Do ewentualnego AI wybrano: {coverage.aiDocuments} wyciągów, {coverage.aiChars.toLocaleString("pl-PL")} znaków.</p>{(coverage.explicitDeadlineChanges??0)>0&&<p>Rozpoznane oznaczone zmiany terminu BZP: {coverage.explicitDeadlineChanges}. Jednoznaczna para przed/po nie jest sama w sobie nowym pytaniem; sprawdź obowiązującą rewizję.</p>}{(coverage.omitted.length>0||coverage.groupLimited||coverage.resultLimited)&&<p className={styles.notice}>Odczyt lub wynik częściowy. Nie oznacza braku innych rozbieżności.{coverage.resultLimited?" Uruchom ponownie, aby sprawdzić kolejne rozbieżności bez powtarzania zapisanych pytań.":""}</p>}{coverage.omitted.length>0&&<ul>{coverage.omitted.slice(0,75).map((d,i)=><li key={i}>{d.title} · v{d.version} · {d.reason}</li>)}</ul>}</details>}
    {partialQuestions&&<p role="alert" className={styles.notice}>Widok roboczy obejmuje {detail.questions.length}/{detail.history?.questions.total??"?"} pytań. Nie kopiuj częściowego pakietu; użyj pełnej historii.</p>}
    {canApprove && approvedQuestions.length > 0 && !partialQuestions&& <div className={styles.toolbar}>
      <p className={styles.muted}>Zatwierdzone: {approvedQuestions.length} pytań · {packageReview.packets.length} pakietów do 10 000 znaków. Bez obcinania treści.</p>
      {packageReview.packets.map((packet,i)=><div key={packet.start} className={styles.actions}><small>{packageReview.packets.length>1?`Pytania ${packet.start}–${packet.end} · `:""}{packet.text.length.toLocaleString("pl-PL")} / 10 000 znaków</small><button type="button" className={styles.button} onClick={async () => {
        try {
          await navigator.clipboard.writeText(packet.text);
          setCopy({ id: "packet", status: `Skopiowano pakiet ${i+1}. Niczego nie wysłano.` });
        } catch { setCopy({ id: "packet", status: "Schowek niedostępny. Skopiuj treść ręcznie." }); }
      }}>{packageReview.packets.length===1?"Kopiuj zatwierdzony pakiet":`Kopiuj pakiet ${i+1}`}</button></div>)}
      {packageReview.oversize.length>0&&<p className={styles.notice}>Pytania wymagające skrócenia: {packageReview.oversize.length}. Przekraczają limit po dodaniu numeracji; nie zostały obcięte ani dołączone do pakietu.</p>}
      {copy?.id === "packet" && <p role="status">{copy.status}</p>}
    </div>}
    {!phaseAllowsDrafting && <p className={styles.notice}>Propozycje i nowe szkice są dostępne po drugiej decyzji: „Bierz 2”.</p>}
    {canWrite && phaseAllowsDrafting && !detail.documents.some((doc) => doc.content_excerpt?.trim()) && <p className={styles.muted}>Aby wygenerować propozycje, dodaj najpierw wyciąg z dokumentu lub treść korekty.</p>}
    {!detail.questions.length && <p className={styles.muted}>Nie zapisano jeszcze pytań.</p>}
    <TenderQuestionReview questions={detail.questions} documents={detail.documents}/>
    {detail.questions.map((question) => {
      const editable = ["draft", "proposed", "manual"].includes(question.status);
      const approved = question.status === "approved";
      const sent = ["sent", "recorded"].includes(question.status);
      return <article id={questionAnchor(question)} key={`${question.id}:${question.version}`} className={`${styles.listItem} ${styles.stack}`}>
        <div className={styles.toolbar}>
          <h3>{question.title || "Pytanie bez tytułu"}</h3>
          <span className={styles.chip}>{approved ? "Zatwierdzone" : sent ? "Zapisano wysłanie" : editable ? "Szkic" : question.status} · wersja {question.version}</span>
        </div>
        <p className={styles.body}>{question.body}</p>
        {!!question.evidence && <p className={styles.body}><strong>Podstawa: </strong>{stripText(question.evidence)}</p>}
        {!!question.receipt && <p className={styles.body}><strong>Potwierdzenie z platformy: </strong>{stripText(question.receipt)}</p>}
        {canWrite && editable && phaseAllowsDrafting && <details><summary>Edytuj szkic</summary><QuestionForm question={question} tenderId={tenderId} busy={busy} mutate={mutate} /></details>}
        {canApprove && editable && phaseAllowsDrafting && <div><button className={styles.button} disabled={busy} onClick={() => void mutate("approveQuestion", { tenderId, questionId: question.id, version: question.version }, "Zatwierdzono tę wersję pytania. Niczego nie wysłano.")}>Zatwierdź wersję {question.version} (bez wysyłki)</button></div>}
        {canApprove && approved && <div className={styles.stack}>
          <div className={styles.actions}>
            <button type="button" className={styles.button} disabled={formatQuestion(question).length>MAX_QUESTION_PACKET} onClick={async () => {
              try {
                await navigator.clipboard.writeText(formatQuestion(question));
                setCopy({ id: question.id, status: "Skopiowano zatwierdzoną wersję." });
              } catch { setCopy({ id: question.id, status: "Kopiowanie automatyczne niedostępne. Zaznacz i skopiuj treść powyżej." }); }
            }}>Kopiuj zatwierdzone pytanie</button>
            {externalUrl && sourceLink(externalUrl, "Przejdź na zapisaną platformę")}
          </div>
          {formatQuestion(question).length>MAX_QUESTION_PACKET&&<small>Treść nie mieści się w limicie 10 000 znaków; wymaga skrócenia.</small>}
          {copy?.id === question.id && <p role="status">{copy.status}</p>}
          {!externalUrl && <p className={styles.notice}>Nie wpisano adresu używanej platformy. Sprawdź ogłoszenie i uzupełnij oficjalny adres.</p>}
          <details>
            <summary>Zarejestruj wysłanie wykonane na platformie</summary>
            <form data-tender-draft="true" inert={busy} className={`${styles.stack} ${styles.fieldset}`} onSubmit={async (event) => {
              event.preventDefault();
              const form=event.currentTarget,data = new FormData(form);
              if(await mutate("recordQuestionSent", { tenderId, questionId: question.id, version: question.version, receipt: formString(data, "receipt") }, "Zapisano zgłoszone przez Ciebie potwierdzenie."))clearDraft(form);
            }}>
              <Field label="Numer albo treść potwierdzenia z platformy"><textarea name="receipt" required maxLength={1200} /></Field>
              <label className={styles.check}><input type="checkbox" required />Potwierdzam, że samodzielnie wysłałem tę wersję na platformie.</label>
              <div><button className={styles.primary} disabled={busy}>Zapisz potwierdzenie</button></div>
            </form>
          </details>
        </div>}
      </article>;
    })}
    <TenderCaseHistory<Question> workspaceId={workspaceId} tenderId={tenderId} kind="questions" info={detail.history?.questions} refreshKey={String(detail.events?.[0]?.id??"")} render={q=><><h3>{q.title??"Pytanie"}</h3><p className={styles.body}>{q.body}</p><small>{q.status} · wersja {q.version}</small>{!!q.evidence&&<p>{stripText(q.evidence)}</p>}{canWrite&&q.status==="draft"&&phaseAllowsDrafting&&<details><summary>Edytuj szkic</summary><QuestionForm question={q} tenderId={tenderId} busy={busy} mutate={mutate}/></details>}{canApprove&&q.status==="draft"&&phaseAllowsDrafting&&<button type="button" className={styles.button} disabled={busy} onClick={()=>void mutate("approveQuestion",{tenderId,questionId:q.id,version:q.version},"Zatwierdzono tę wersję pytania. Niczego nie wysłano.")}>Zatwierdź wersję {q.version}</button>}{canApprove&&q.status==="approved"&&<button type="button" className={styles.button} disabled={formatQuestion(q).length>MAX_QUESTION_PACKET} onClick={async()=>{try{await navigator.clipboard.writeText(formatQuestion(q));setCopy({id:q.id,status:"Skopiowano zatwierdzoną wersję."});}catch{setCopy({id:q.id,status:"Skopiuj treść ręcznie."});}}}>Kopiuj zatwierdzone pytanie</button>}{canApprove&&q.status==="approved"&&<details><summary>Zarejestruj faktyczne wysłanie na platformie</summary><form data-tender-draft="true" inert={busy} className={styles.stack} onSubmit={async e=>{e.preventDefault();const f=e.currentTarget,d=new FormData(f);if(await mutate("recordQuestionSent",{tenderId,questionId:q.id,version:q.version,receipt:formString(d,"receipt")},"Odnotowano ręczne wysłanie."))clearDraft(f);}}><Field label="Potwierdzenie z platformy"><textarea name="receipt" maxLength={1200} required/></Field><label><input type="checkbox" required/> Potwierdzam, że wysłałem tę wersję na platformie.</label><button type="submit" disabled={busy} className={styles.button}>Zapisz potwierdzenie</button></form></details>}{copy?.id===q.id&&<p role="status">{copy.status}</p>}</>}/>
    {canWrite && phaseAllowsDrafting && <details><summary>Dodaj pytanie ręcznie</summary><QuestionForm tenderId={tenderId} busy={busy} mutate={mutate} /></details>}
  </section>;
}

function ClarificationQueue({ workspaceId, detail, busy, canResolve, mutate }: {workspaceId:string;detail:Detail;busy:boolean;canResolve:boolean;mutate:Mutate}) {
  const clearDraft=useContext(DraftFormContext);
  const events=detail.events??[];
  const resolutions=new Map(events.filter(event=>event.kind==="clarification_resolved").map(event=>[event.detail?.event_id,event]));
  const answers=events.filter(event=>event.kind==="clarification_logged");
  const pending=detail.pendingClarifications??answers.filter(event=>!resolutions.has(event.id));
  const pendingIds=new Set(pending.map(event=>event.id));
  const finished=answers.filter(event=>!pendingIds.has(event.id)&&resolutions.has(event.id));
  const latest=detail.estimates?.revision??0;
  if(!pending.length&&!finished.length)return <p className={styles.muted}>Brak odpowiedzi do rozpatrzenia i rozpatrzonych w ostatnich zdarzeniach.</p>;
  return <div className={styles.stack}>
    <p className={pending.length?styles.notice:styles.muted}><strong>Do rozpatrzenia: {pending.length}</strong>. Powiązanie odnotowuje decyzję, ale nie zmienia kwot kosztorysu.</p>
    {[...pending,...finished].map(answer=>{
      const resolved=pendingIds.has(answer.id)?undefined:resolutions.get(answer.id);
      const baseline=answer.detail?.baseline_revision;
      const linkable=latest>0&&(baseline===undefined||latest>baseline);
      return <details key={answer.id} className={styles.listItem}>
        <summary>{answer.detail?.title??"Odpowiedź"} · {resolved?"rozpatrzono":"oczekuje na decyzję"}</summary>
        <div className={styles.stack}>
          <small className={styles.muted}>{displayDate(answer.created_at)}</small>
          <p className={styles.body}><strong>Wpływ do sprawdzenia:</strong> {answer.detail?.impact}</p>
          <div className={styles.clarificationSource}>
            {sourceLink(answer.detail?.source_url,"Otwórz źródło odpowiedzi")}
            {baseline!==undefined&&<small className={styles.muted}>Wersja przy rejestracji: {baseline||"brak zapisanej wyceny"}.</small>}
          </div>
          {answer.detail?.excerpt&&<details className={styles.auditGroup}><summary>Pełna treść pytania i odpowiedzi</summary><p className={styles.body}>{answer.detail.excerpt}</p></details>}
          {resolved?<p className={styles.body}><strong>Decyzja:</strong> {resolved.detail?.resolution} · {resolved.detail?.estimate_revision ? "Powiązana wersja kosztorysu: "+resolved.detail.estimate_revision : "Bez zmiany wyceny"}</p>:
            canResolve?<form key={latest} data-tender-draft="true" inert={busy} className={styles.stack} onSubmit={async(event)=>{
              event.preventDefault();
              const form=event.currentTarget,data=new FormData(form);
              const choice=formString(data,"estimate_revision");
              const rawResolution=formString(data,"resolution").trim();
              const resolution=appendImpactLinks(rawResolution,data.getAll("impactPosition"));
              if(!resolution){window.alert("Skróć uzasadnienie lub zmniejsz liczbę wybranych pozycji do 3000 znaków.");return;}
              if(!rawResolution||(choice!=="none"&&(!linkable||choice!==String(latest))))return;
              if(await mutate("resolveClarification",{tenderId:detail.tender.id,eventId:answer.id,resolution,affectsEstimate:choice!=="none",revision:choice==="none"?undefined:Number(choice)},"Zapisano decyzję o wpływie odpowiedzi."))clearDraft(form);
            }}>
              <TenderClarificationImpact key={answer.id+":"+latest} workspaceId={workspaceId} tenderId={detail.tender.id} excerpt={answer.detail?.excerpt} latest={latest} canSelect/>
              <Field label="Decyzja i uzasadnienie"><textarea name="resolution" maxLength={3000} required placeholder="Co sprawdzono i co zmieniono?"/></Field>
              <Field label="Powiązanie z wyceną"><select defaultValue="" name="estimate_revision" required>
                <option value="" disabled>Wybierz po sprawdzeniu odpowiedzi</option>
                <option value="none">Bez zmiany wyceny</option>
                {linkable&&<option value={latest}>Powiąż z zapisaną wersją {latest}</option>}
              </select></Field>
              <small className={styles.muted}>{linkable?"Jeśli odpowiedź zmienia zakres lub kwoty, powiąż ją dopiero po sprawdzeniu rewizji.":"Aby powiązać zmianę kwot, zapisz nową wersję kosztorysu po rejestracji tej odpowiedzi."}</small>
              <button type="submit" className={styles.button} disabled={busy}>Zapisz decyzję</button>
            </form>:<TenderClarificationImpact key={answer.id+":"+latest} workspaceId={workspaceId} tenderId={detail.tender.id} excerpt={answer.detail?.excerpt} latest={latest} canSelect={false}/>}
        </div>
      </details>;
    })}
  </div>;
}

function OfferReviewPanel({detail,busy,canApprove,mutate}:{detail:Detail;busy:boolean;canApprove:boolean;mutate:Mutate}){
  const clearDraft=useContext(DraftFormContext);
  const tender=detail.tender,record=(tender.formal_checklist as Record<string,unknown>|null)?.offer_record as {revision?:number;receipt?:string;submitted_at?:string;review?:Record<string,{decision:string;note:string}>}|undefined;
  const revision=detail.estimates?.revision??0;
  if(record&&tender.status!=="priced")return <section className={styles.panel} aria-label="Odnotowane złożenie oferty">
    <h3>Odnotowane złożenie poza aplikacją</h3><p className={styles.notice}>Rewizja {record.revision} · {displayDate(record.submitted_at)}</p><p className={styles.body}>{record.receipt}</p>
    <ul>{Object.entries(offerChecks).map(([key,title])=><li key={key}><strong>{title}</strong>: {record.review?.[key]?.note??"Brak zapisu"}</li>)}</ul>
  </section>;
  if(tender.status!=="priced")return null;
  return <details className={styles.panel}><summary>Kontrola przedofertowa i potwierdzenie złożenia</summary>
    <form data-tender-draft="true" inert={busy} className={styles.stack} onSubmit={async e=>{
      e.preventDefault();const form=e.currentTarget,d=new FormData(form);
      const dateInput=form.elements.namedItem("submittedAt") as HTMLInputElement;
      let submittedAt:string|null;
      try{submittedAt=dateForApi(formString(d,"submittedAt"));}catch(error){dateInput.setCustomValidity(error instanceof Error?error.message:"Sprawdź datę.");dateInput.reportValidity();return;}
      const review=Object.fromEntries(Object.keys(offerChecks).map(key=>[key,{decision:formString(d,key),note:formString(d,key+"-note")}]));
      if(await mutate("update",{tenderId:tender.id,patch:{status:"submitted"},offerRecord:{review,revision,caseVersion:tender.updated_at,receipt:formString(d,"receipt"),submittedAt}},"Odnotowano złożenie oferty poza aplikacją."))clearDraft(form);
    }}>
      {record&&<p className={styles.muted}>Poprzedni zapis: rewizja {record.revision}, {displayDate(record.submitted_at)}.</p>}
      <p className={styles.notice}>Rewizja {revision||"nie zapisana"}. Ta lista służy wyłącznie do ręcznej kontroli. Aplikacja nie składa oferty.</p>
      {Object.entries(offerChecks).map(([key,title])=><div key={key} className={styles.reviewCard}>
        <Field label={title}><select name={key} required disabled={!canApprove||busy} defaultValue=""><option value="">Do sprawdzenia</option><option value="checked">Sprawdzone</option>{key==="security"&&<option value="not_applicable">Nie dotyczy</option>}</select></Field>
        <Field label="Dowód / dokument lub uzasadnienie"><input name={key+"-note"} maxLength={1000} required disabled={!canApprove||busy}/></Field>
      </div>)}
      <Field label="Faktyczna data i godzina złożenia (czas polski)"><input name="submittedAt" type="datetime-local" onChange={e=>e.currentTarget.setCustomValidity("")} required disabled={!canApprove||busy}/></Field>
      <Field label="Numer lub treść potwierdzenia z platformy"><textarea name="receipt" maxLength={1000} required disabled={!canApprove||busy}/></Field>
      <button className={styles.primary} disabled={busy||!canApprove||!revision||!!detail.pendingClarifications?.length}>Zapisz potwierdzenie już złożonej oferty</button>
    </form>
  </details>;
}

function WorksiteDetails({tender,profile}:{tender:Tender;profile:Settings}){
  const summary=worksiteSummary(tender);
  if(!summary)return null;
  const sites=tenderMapSites(tender);
  return <section className={styles.reviewCard} aria-label="Miejsca realizacji postępowania">
    <div className={styles.toolbar}><h3>Miejsca robót ({summary.known}{summary.expected!=null?`/${summary.expected}`:""})</h3><span className={styles.worksiteBadge} data-complete={summary.complete}>{summary.complete?"Pełny zestaw":"Niepełny zestaw"}</span></div>
    <p className={styles.muted}>{currentLocation(tender,profile).label}. Każde miejsce ma własny punkt; nie uśredniamy współrzędnych.</p>
    {sites.map(site=>{const range=pointLocation(site,profile);return <div className={styles.worksiteRow} data-location={range.bucket} key={site.key}><div><b>{site.label}</b><small>{range.label}</small></div><div><small>{site.registry??"Rejestr nieustalony"}{site.source?` · ${site.source}`:""}</small><small>Dokładność ±{site.location_accuracy_km} km</small></div></div>})}
    {summary.unresolved.length>0&&<div className={styles.notice}><b>Do ustalenia ({summary.unresolved.length})</b><ul>{summary.unresolved.map((label,i)=><li key={i}>{label}</li>)}</ul></div>}
    {!summary.complete&&<p className={styles.muted}>Nie można zakwalifikować całego postępowania jako wewnątrz lub poza promieniem, dopóki zestaw nie będzie kompletny.</p>}
  </section>;
}
function LocationVerification({tender,profile,busy,mutate}:{tender:Tender;profile:Settings;busy:boolean;mutate:Mutate}) {
  const [formError,setFormError]=useState("");
  const clearDraft=useContext(DraftFormContext);
  const location=currentLocation(tender,profile);
  const submit=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    const form=event.currentTarget,fields=new FormData(form);
    const work_location=String(fields.get("work_location")??"").trim();
    const source_url=String(fields.get("source_url")??"").trim();
    const latitude=Number(fields.get("latitude")),longitude=Number(fields.get("longitude"));
    const accuracy_km=Number(fields.get("accuracy_km"));
    if(!work_location||!parseURL(source_url)||!source_url.startsWith("https://")||!fields.get("latitude")||!fields.get("longitude")||!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<49||latitude>55||longitude<14||longitude>25||!Number.isFinite(accuracy_km)||accuracy_km<0||!fields.get("confirmation")){
      setFormError("Podaj miejsce, prawidłowe współrzędne, HTTPS źródło dokumentacji i potwierdź zgodność z miejscem robót.");return;
    }
    setFormError("");
    if(await mutate("verifyLocation",{tenderId:tender.id,caseVersion:tender.updated_at,location:{work_location,latitude,longitude,source_url,accuracy_km,confirmed:true}},"Zapisano potwierdzoną lokalizację robót i przeliczono odległość."))clearDraft(form);
  };
  return <details className={styles.reviewCard} open={location.bucket==="unknown"||location.bucket==="borderline"}>
    <summary>Weryfikacja geograficzna · {LOCATION_LABELS[location.bucket]}</summary>
    <p className={styles.muted}>Podaj faktyczne miejsce wykonywania robót zgodnie z dokumentacją; nie siedzibę zamawiającego. Zapis aktualizuje mapę i kolejki lokalizacji, nie etap udziału.</p>
    <form data-tender-draft="true" inert={busy} className={styles.grid} onSubmit={submit}>
      <Field label="Miejsce / adres wykonywania robót" full><input name="work_location" required defaultValue={tender.work_location??""}/></Field>
      <Field label="Szerokość geograficzna (N)"><input name="latitude" type="number" step="any" min="49" max="55" required defaultValue={tender.latitude??""}/></Field>
      <Field label="Długość geograficzna (E)"><input name="longitude" type="number" step="any" min="14" max="25" required defaultValue={tender.longitude??""}/></Field>
      <Field label="Dokładność / niepewność (km)"><input name="accuracy_km" type="number" step="any" min="0" max="150" required defaultValue={tender.location_accuracy_km??2}/></Field>
      <Field label="Link HTTPS do dokumentu / ogłoszenia potwierdzającego adres"><input name="source_url" type="url" required defaultValue={tender.procedure_url??tender.source_url??""}/></Field>
      <label className={`${styles.full} ${styles.check}`}><input name="confirmation" type="checkbox" required/> Potwierdzam, że współrzędne odpowiadają faktycznemu miejscu robót wskazanemu w źródle.</label>
      {formError&&<p role="alert" className={`${styles.full} ${styles.alert}`}>{formError}</p>}
      <div className={styles.full}><button className={styles.primary} type="submit" disabled={busy}>Potwierdź miejsce i zapisz</button></div>
    </form>
  </details>;
}
function TenderDetail({ detectedFacts,initialView,workspaceId, userId, detail, profile, canWrite, canApprove, canSettings, busy, mutate, onEstimateSaved, now,onDraftChange,onDraftDiscardRegister,onPdfDraftChange,confirmExit,onFeedbackClear,onSelect,onOrganizationSaved }: { detectedFacts?:CaseFacts;onOrganizationSaved:()=>void;initialView?:TenderDetailView;onSelect:(id:string)=>void; now:number;onDraftChange:(dirty:boolean)=>void;onDraftDiscardRegister:(fn:(()=>void)|null)=>void;onPdfDraftChange:(dirty:boolean)=>void;confirmExit:()=>boolean;onFeedbackClear:()=>void; workspaceId:string; userId:string; detail: Detail; profile:Settings; onEstimateSaved:(revision:number)=>void; canWrite: boolean; canApprove: boolean; canSettings:boolean; busy: boolean; mutate: Mutate }) {
  const clearDraft=useContext(DraftFormContext);
  const { tender } = detail;
  const [view,setView]=useState<TenderDetailView>(initialView??"decision");
  const [drawingPages,setDrawingPages]=useState<DrawingPageEvidence[]>([]),[drawingLibrary,setDrawingLibrary]=useState<DrawingBatch[]>([]);
  const documentKey=useMemo(()=>projectDocumentKey(detail.documents)??"unknown:"+JSON.stringify(detail.documents.map(d=>[d.id,d.version,d.created_at])),[detail.documents]);
  const [scopeObservation,setScopeObservation]=useState<ScopeObservation|null>(null);
  const currentScope=scopeObservation?.documentKey===documentKey?scopeObservation:null;
  const [drawingTargetSequence,setDrawingTargetSequence]=useState(0);
  const [drawingTarget,setDrawingTarget]=useState<DrawingLinkSource|null>(null),[estimateTarget,setEstimateTarget]=useState<RowNavigation|null>(null),[crossReturn,setCrossReturn]=useState<CrossRowNavigation|null>(null),[navigationIssue,setNavigationIssue]=useState("");
  const projectMap=useReviewedProjectLinks(workspaceId,tender.id,documentKey,detail.estimates?.revision??0,view==="documents"||view==="estimate",canWrite&&["detailed","priced"].includes(tender.status));
  const onDrawingEvidence=useCallback((page:DrawingPageEvidence)=>setDrawingPages(old=>upsertDrawingEvidence(old,page)),[]);
  const [documentTarget,setDocumentTarget]=useState<{id:string}|null>(null);
  const openDrawing=(source:DrawingLinkSource,origin?:CrossRowNavigation)=>{if(origin&&!navAtRevision(origin,detail.estimates?.revision??0,documentKey)){setNavigationIssue("Rewizja lub dokumenty zmieniły się. Sprawdź aktualne powiązanie.");return;}if(!confirmExit())return;if(view!=="documents")onFeedbackClear();setNavigationIssue("");setCrossReturn(origin??null);setDocumentTarget(null);setDrawingTarget(source);setDrawingTargetSequence(n=>n+1);setView("documents");if(view==="documents"&&drawingTarget?.sha256===source.sha256&&drawingTarget.page===source.page){const node=document.getElementById("tender-pdf-takeoff");node?.scrollIntoView({block:"start"});}};
  useEffect(()=>{if(view==="documents"&&drawingTarget)document.getElementById("tender-pdf-takeoff")?.scrollIntoView({block:"start"});},[view,drawingTarget]);
  const openRow=(id:string,variants:string[])=>{if(!confirmExit())return;if(view!=="estimate")onFeedbackClear();setNavigationIssue("");setCrossReturn(null);setEstimateTarget({id,variants});setView("estimate");};
  const openCrossRow=(nav:CrossRowNavigation)=>{if(!navAtRevision(nav,detail.estimates?.revision??0,documentKey)||!canEstimate(tender.status)){setNavigationIssue("Odniesienie nie dotyczy bieżącej rewizji kosztorysu. Odśwież kartę.");return;}if(!confirmExit())return;if(view!=="estimate")onFeedbackClear();setNavigationIssue("");setCrossReturn(null);setEstimateTarget({id:nav.id,variants:nav.variants,cross:nav});setView("estimate");};
  const openDocument=(id:string,origin?:CrossRowNavigation)=>{if(origin&&!navAtRevision(origin,detail.estimates?.revision??0,documentKey)){setNavigationIssue("Rewizja lub dokumenty zmieniły się. Sprawdź aktualne powiązanie.");return;}if(!detail.documents.some(d=>d.id===id)){setNavigationIssue("Nie ma tej wersji dokumentu w aktualnym odczycie.");return;}if((view!=="documents"||drawingTarget)&&!confirmExit())return;if(view!=="documents")onFeedbackClear();setNavigationIssue("");setCrossReturn(origin??null);setDrawingTarget(null);setDocumentTarget({id});if(view!=="documents")setView("documents");};
  const openCrossSource=(nav:CrossRowNavigation)=>{if(!nav.source)return;if(nav.source.kind==="stored_excerpt"){const source=nav.source;if(!collectLocalDocumentPassages(detail.documents).passages.some(p=>JSON.stringify(excerptLinkSource(p))===JSON.stringify(source))){setNavigationIssue("Cytat zmienił się lub nie jest dostępny w aktualnej wersji dokumentu.");return;}openDocument(source.documentId,nav);}else openDrawing(nav.source,nav);};
  const annotationQuestionTarget=useRef<string|null>(null);
  const openAnnotationQuestion=(q:QuestionSnapshot)=>{if(!confirmExit())return;const match=detail.questions.find(x=>x.id===q.id&&x.version===q.version&&x.body===q.body&&(x.title??null)===(q.title??null));if(!match)return;if(view!=="questions")onFeedbackClear();annotationQuestionTarget.current=questionAnchor(match);setView("questions");};
  useEffect(()=>{if(view!=="questions"||!annotationQuestionTarget.current)return;const id=annotationQuestionTarget.current;annotationQuestionTarget.current=null;document.getElementById(id)?.scrollIntoView({block:"start"});},[view]);
  const change = (status: Phase) => void mutate("update", { tenderId: tender.id, caseVersion:tender.updated_at, patch: { status } }, `Zapisano etap: ${PHASES[status].toLowerCase()}.`);
  const actions=tenderDecisionActions(tender.status,tender.formal_checklist).filter(([to])=>!["detailed","submitted"].includes(to)||canApprove);
  const navigateDetail=(next:TenderDetailView)=>{if(next===view)return true;if(!confirmExit())return false;onFeedbackClear();if(next==="estimate")setEstimateTarget(null);if(next==="documents"){setDrawingTarget(null);setDocumentTarget(null);}setCrossReturn(null);setNavigationIssue("");setView(next);return true;};
  const briefFocus=useRef<{view:TenderDetailView;anchor:string}|null>(null);
  const focusBriefAnchor=(anchor:string)=>{const node=document.getElementById(anchor);if(node){node.focus({preventScroll:true});node.scrollIntoView({block:"start"});}};
  useEffect(()=>{const target=briefFocus.current;if(!target||view!==target.view)return;briefFocus.current=null;focusBriefAnchor(target.anchor);},[view]);
  const navigateBrief=(target:TenderDetailView,anchor="tender-formal-details")=>{if(target===view){focusBriefAnchor(anchor);return;}if(navigateDetail(target))briefFocus.current={view:target,anchor};};
  const book=readSwzTaskBook(tender.formal_checklist),packageHistory=readFreezeHistory(tender.formal_checklist),pendingCount=detail.pendingClarifications?.length??null;
  const documentsComplete=detail.history?.documents.partial===false&&detail.history.documents.total===detail.documents.length;
  const bookCurrent=documentsComplete&&swzBookCurrent(book,projectDocumentKey(detail.documents),tender.offer_deadline)&&pendingCount===0;
  const packageCurrent=bookCurrent&&packageHistory?.some(record=>freezeCurrent(record,book,detail.estimates?.revision??0,0,now));
  const evidence={book:bookCurrent?"current":!documentsComplete||pendingCount===null?"unknown":book?"stale":"missing",package:packageCurrent?"current":packageHistory===null||!documentsComplete||pendingCount===null?"unknown":packageHistory?.length?"stale":"missing"} as const;
  const latestDocAt=detail.documents.reduce<string|null>((latest,d)=>d.created_at&&Number.isFinite(Date.parse(d.created_at))&&(!latest||Date.parse(d.created_at)>Date.parse(latest))?d.created_at:latest,null);
  const checklist = (tender.formal_checklist ?? {}) as Record<string, unknown>;
  const reviewAction=tenderReviewAction(tender.status,detail.estimates?.revision??0,pendingCount);
  const secondaryActions=reviewAction?actions:actions.slice(1);
  const verified = Object.entries(FORMAL_FIELDS).filter(([key]) => checklist[key] === true).map(([, label]) => label);
  return <div className={styles.stack}>
    {navigationIssue&&<p role="alert" className={styles.notice}>{navigationIssue}</p>}
    <section className={`${styles.panel} ${workspaceStyles.detailSummary}`} aria-label="Wybrane postępowanie">
      <div className={styles.toolbar}><h2>{tender.title}</h2><span className={styles.chip} data-phase={tender.status}>{PHASES[tender.status] ?? tender.status}</span></div>
      <div className={workspaceStyles.detailContext}><span>{tender.reference || "Brak numeru"}</span><span>{tender.worksite_set?currentLocation(tender,profile).label:tender.work_location||"Nieustalone miejsce robót"}</span><span>Oferty: {formatTenderDeadline(tender.offer_deadline)}</span><TenderDeadlineBadge date={tender.offer_deadline} now={now} status={tender.status}/></div>
      {view==="decision"&&canWrite&&<div className={workspaceStyles.nextDecision} aria-label="Następna decyzja">
        <div><small>{reviewAction||actions.length?"Następny krok":"Decyzje dotyczące sprawy"}</small><strong>{reviewAction?reviewAction.context:tender.status==="new"||tender.status==="observed"?"Najpierw analiza formalna":tender.status==="formal"?"Sprawdź wymagania przed analizą szczegółową":"Zarządzaj etapem postępowania"}</strong>{!reviewAction&&<span>Formalnie: {verified.length}/{Object.keys(FORMAL_FIELDS).length}{pendingCount!==null?` · ${pendingCount} zmian do rozpatrzenia`:" · kolejka odpowiedzi niepotwierdzona"}</span>}</div>
        <div className={workspaceStyles.decisionButtons}>
          {reviewAction?<button type="button" className={styles.primary} onClick={()=>navigateBrief(reviewAction.view,reviewAction.anchor)}>{reviewAction.label}</button>:actions[0]&&<button type="button" className={styles.primary} disabled={busy} onClick={()=>change(actions[0][0])}>{actions[0][1]}</button>}
          <button type="button" className={styles.button} onClick={()=>focusBriefAnchor("tender-formal-details")}>Dane formalne ↓</button>
          {(secondaryActions.length>0||tender.status!=="archived")&&<details className={workspaceStyles.otherDecisions}><summary>Inne decyzje</summary><div className={styles.actions}>
            {secondaryActions.map(([to,label])=><button type="button" key={to} className={styles.button} disabled={busy||(to==="priced"&&(!(detail.estimates?.revision)||pendingCount!==0))} onClick={()=>change(to)}>{label}</button>)}
            {!["archived","rejected","submitted"].includes(tender.status)&&<button type="button" className={styles.button} disabled={busy} onClick={()=>change("rejected")}>Odrzuć</button>}
            {tender.status!=="archived"&&<button type="button" className={styles.button} disabled={busy} onClick={()=>change("archived")}>Archiwizuj</button>}
          </div></details>}
        </div>
      </div>}
      <TenderRequiredFactSummary tender={tender} detected={detectedFacts}/>
      <div className={styles.actions}>
        {sourceLink(tender.source_url, "Ogłoszenie źródłowe")}
        {sourceLink(tender.procedure_url, "Otwórz platformę postępowania")}
      </div>
    </section>
    <nav className={workspaceStyles.detailNavigation} aria-label="Zakładki wybranego przetargu">
      {(Object.entries(TENDER_DETAIL_VIEWS) as [TenderDetailView,string][]).map(([key,label])=><button type="button" key={key} aria-current={view===key?"page":undefined} onClick={()=>navigateDetail(key)}>{label}{key==="documents"&&detail.pendingClarifications?.length?` (${detail.pendingClarifications.length})`:key==="questions"&&detail.questions.length?` (${detail.questions.length})`:""}</button>)}
    </nav>
    {view==="decision"&&<>
    <TenderDecisionBrief workspaceId={workspaceId} tenderId={tender.id} caseVersion={tender.updated_at??""} input={{status:tender.status,formal_checklist:tender.formal_checklist,offer_deadline:tender.offer_deadline,questions_deadline:tender.questions_deadline,site_visit_at:tender.site_visit_at,location:currentLocation(tender,profile).bucket,documentCount:detail.documents.length,pendingClarifications:pendingCount,questionStatuses:detail.questions.map(q=>q.status),estimateRevision:detail.estimates?.revision??0,facts:displayedRequiredFacts(tender,detectedFacts),history:detail.history,excerptCount:detail.documents.filter(d=>d.content_excerpt?.trim()).length,scopeState:currentScope?.state??(detail.documents.length?"pending":"unavailable"),scopePartial:currentScope?.scope?.coverage.partial,evidence,latestDocumentAt:latestDocAt,sourceRevisionAt:tender.source_revision_published_at}} now={now} onNavigate={navigateBrief}/>
    <section id="tender-required-fact-detail" tabIndex={-1} className={styles.panel}><TenderRequiredFactRow tender={tender} detected={detectedFacts}/><TenderDocumentFacts workspaceId={workspaceId} tenderId={tender.id} documentKey={documentKey} count={detail.documents.length} visibleDocumentIds={detail.documents.map(d=>d.id)} onDocument={openDocument} onScopeEvidence={setScopeObservation}/></section>
    <TenderNoticeFormalEvidence events={detail.events??[]} changed={Boolean(tender.revision_key||detail.pendingClarifications?.length||(detail.events??[]).some(e=>e.kind==="source_change"||(e.kind==="clarification_received"||e.kind==="clarification_logged")))}/>
    <TenderNoticePlanEvidence events={detail.events??[]} changed={Boolean(tender.revision_key||detail.pendingClarifications?.length||(detail.events??[]).some(e=>e.kind==="source_change"||(e.kind==="clarification_received"||e.kind==="clarification_logged")))}/>
    <section className={`${styles.panel} ${styles.stack}`} id="tender-formal-details" tabIndex={-1} aria-label="Szczegóły postępowania">
      <h3>Status udziału i dane formalne</h3>
      <dl className={styles.facts}>
        <Fact title="Numer referencyjny">{tender.reference}</Fact><Fact title="Zamawiający">{tender.buyer}</Fact>
        <Fact title="Miejsce robót">{tender.worksite_set?tenderMapSites(tender).map(site=>site.label).join(" · "):tender.work_location}</Fact><Fact title="Odległość od środka profilu">{currentLocation(tender,profile).label}</Fact>
        <Fact title="Źródło">{tender.source}</Fact><Fact title="Wadium">{tender.wadium != null ? new Intl.NumberFormat("pl-PL", { style: "currency", currency: "PLN" }).format(Number(tender.wadium)) : null}</Fact>
        <Fact title="Termin ofert · czas polski">{formatTenderDeadline(tender.offer_deadline)} <TenderDeadlineBadge date={tender.offer_deadline} now={now} status={tender.status}/></Fact>
        <Fact title="Termin pytań · czas polski">{formatTenderDeadline(tender.questions_deadline)}</Fact>
        <Fact title="Wizja lokalna · czas polski">{formatTenderDeadline(tender.site_visit_at)}</Fact>
        <Fact title="Ostatnia aktualizacja rekordu">{displayDate(tender.updated_at)}</Fact>
      </dl>
      <WorksiteDetails tender={tender} profile={profile}/>
      <TenderRoadAccess key={`road-${tender.id}-${tender.updated_at??""}-${profile.radius_km}`} cases={[tender]} profile={profile}/>
      {tender.notes && <p className={styles.body}>{tender.notes}</p>}
      <p className={styles.muted}><strong>Sprawdzenia formalne: </strong>{verified.length ? verified.join(", ") : "Nie odnotowano."}</p>
      {["new","observed"].includes(tender.status)&&<TenderPfuPreflight key={`pfu-${workspaceId}-${tender.id}`} documents={detail.documents} canWrite={canWrite} busy={busy} onSave={document=>mutate("document",{tenderId:tender.id,document},"Zapisano sprawdzone cytaty PFU bez zmiany etapu.")} onDocument={openDocument}/>}
      <p className={styles.phase}>Nowe → Bierz 1 (analiza formalna) → Bierz 2 (analiza szczegółowa) → wycena. Obserwacja nie wydaje zgody na analizę.</p>
      <GeoReviewHint tender={tender}/>
      {tender.location_review_checked_at&&<p className={styles.muted}>Ostatnia weryfikacja miejsca: {displayDate(tender.location_review_checked_at)}{tender.location_review_source?` · ${tender.location_review_source}`:""}</p>}
      {canWrite&&!tender.worksite_set&&<LocationVerification key={tender.updated_at??tender.id} tender={tender} profile={profile} busy={busy} mutate={mutate}/>}
      <TenderValueEditor key={`value-${tender.updated_at??tender.id}`} tender={tender} settings={profile} canEdit={canWrite} busy={busy} onSave={value=>mutate("setTenderValue",{tenderId:tender.id,caseVersion:tender.updated_at,value},"Zapisano wartość.")}/>
      <TenderPlannedValueEditor key={`planned-${tender.updated_at??tender.id}`} tender={tender} canEdit={canWrite} busy={busy} onSave={plannedValue=>mutate("setPlannedTenderValue",{tenderId:tender.id,caseVersion:tender.updated_at,plannedValue},"Zapisano wartość planowaną.")}/>
      {canWrite && <details id="tender-formal-editor"><summary>Edytuj dane i checklistę formalną</summary><TenderForm key={tender.updated_at ?? tender.id} tender={tender} busy={busy} onSubmit={(patch) => mutate("update", { tenderId: tender.id, caseVersion:tender.updated_at, patch }, "Dane postępowania zapisane.")} /></details>}
    </section>
    <TenderFitScore input={{title:tender.title,formal_checklist:tender.formal_checklist,industries:profile.industries,keywords:profile.keywords,radiusKm:profile.radius_km,areaLabel:profile.area_label,originalCpvCodes:tender.original_cpv_codes,source:tender.source,sourceRevisionPublishedAt:tender.source_revision_published_at,sourceUrl:tender.source_url,scope:currentScope?.scope,scopeState:currentScope?.state??(detail.documents.length?"pending":"unavailable"),reviewStale:Boolean(detail.pendingClarifications?.length),location:currentLocation(tender,profile),locationVerified:tender.worksite_set!=null?Boolean(worksiteSummary(tender)?.complete):tender.location_review_status==="located"&&Boolean(tender.location_review_source)&&typeof tender.location_accuracy_km==="number"&&Number.isFinite(tender.location_accuracy_km)&&tender.location_accuracy_km>=0}} visibleDocumentIds={detail.documents.map(d=>d.id)} onDocument={openDocument} onEdit={canWrite?()=>{const editor=document.getElementById("tender-formal-editor") as HTMLDetailsElement|null;if(editor){editor.open=true;editor.scrollIntoView({block:"start"});}}:undefined}/>
    <TenderPreparationTasks onCustomChange={operation=>mutate("changeCustomPreparation",{tenderId:tender.id,caseVersion:tender.updated_at,operation},"Zapisano zadanie własne.")} key={"TenderPreparationTasks:"+(workspaceId+":"+tender.id)} workspaceId={workspaceId} tenderId={tender.id} onAssign={(taskId,assignee)=>mutate("assignPreparationTask",{tenderId:tender.id,caseVersion:tender.updated_at,taskId,assignee},"Zapisano odpowiedzialność za zadanie.")} tender={tender} busy={busy} canWrite={canWrite} onSave={(taskId,taskStatus)=>mutate("savePreparationTask",{tenderId:tender.id,caseVersion:tender.updated_at,taskId,taskStatus},"Zapisano zadanie przygotowania oferty.")}/>
    {["formal","detailed","priced","submitted","archived"].includes(tender.status)&&<TenderSwzDocumentTasks key={workspaceId+":"+tender.id+":"+tender.updated_at+":"+documentKey+":"+(detail.pendingClarifications?.length??0)} workspaceId={workspaceId} tenderId={tender.id} documents={detail.documents} checklist={tender.formal_checklist} deadline={tender.offer_deadline} pending={detail.pendingClarifications?.length??0} canWrite={canWrite&&["formal","detailed","priced"].includes(tender.status)} busy={busy} onDocument={openDocument} onSave={review=>mutate("saveSwzDocumentTasks",{tenderId:tender.id,caseVersion:tender.updated_at,review},"Zapisano ręcznie zweryfikowany wykaz dokumentów SWZ.")}/>}
    {["formal","detailed","priced","submitted","archived"].includes(tender.status)&&<TenderOfferPackageAudit key={workspaceId+":"+tender.id+":"+tender.updated_at+":"+detail.estimates?.revision+":"+documentKey+":"+(detail.pendingClarifications?.length??0)} checklist={tender.formal_checklist} documentKey={documentKey} deadline={tender.offer_deadline} pending={detail.pendingClarifications?.length??0} onDocument={openDocument} allowReview={["formal","detailed","priced"].includes(tender.status)} revision={detail.estimates?.revision??0} canFreeze={canApprove&&["detailed","priced"].includes(tender.status)} busy={busy} now={now} onFreeze={review=>mutate("freezeOfferPackage",{tenderId:tender.id,caseVersion:tender.updated_at,review},"Zapisano protokół paczki, bez podpisywania i wysyłania.")}/>}
    {["submitted","archived"].includes(tender.status)&&<TenderRealizationReview key={"TenderRealizationReview:"+(workspaceId+":"+tender.id+":"+tender.updated_at)} workspaceId={workspaceId} tenderId={tender.id} checklist={tender.formal_checklist} now={now}/>}
      <TenderBidFunnelCase key={"bid-funnel-"+tender.id} workspaceId={workspaceId} tenderId={tender.id} version={tender.updated_at??""} canWrite={canWrite} busy={busy} onSaved={onOrganizationSaved}/>
    <TenderWadiumRegister key={"wadium-register:"+workspaceId+":"+tender.id} workspaceId={workspaceId} tenderId={tender.id} version={tender.updated_at??""} canWrite={canWrite} busy={busy} onSaved={onOrganizationSaved}/><TenderQualificationMatrix key={`matrix-${tender.id}-${tender.updated_at??""}`} checklist={tender.formal_checklist} wadium={tender.wadium} canWrite={canWrite} busy={busy} formal={currentScope?.formal??null} formalState={currentScope?.formalState??(detail.documents.length?"pending":"unavailable")} visibleDocumentIds={detail.documents.map(d=>d.id)} onDocument={openDocument} pendingClarifications={detail.pendingClarifications?.length??0} onSave={rows=>mutate("saveQualificationMatrix",{tenderId:tender.id,caseVersion:tender.updated_at,rows},"Zapisano macierz kwalifikacji.")}/>
    {canSettings&&["formal","detailed","priced"].includes(tender.status)&&<TenderReferenceMatching key={"TenderReferenceMatching:"+(workspaceId+":"+tender.id+":"+tender.updated_at)} workspaceId={workspaceId} checklist={tender.formal_checklist} documentKey={documentKey} pending={detail.pendingClarifications?.length??0}/>}
    {canApprove&&["detailed","priced"].includes(tender.status)&&<TenderFormDraft key={`form-draft-${workspaceId}-${tender.id}-${tender.updated_at??""}-${detail.pendingClarifications?.length??0}`} tender={{...tender,pending:detail.pendingClarifications?.length??0}}/>}
    <TenderSubcontractScope input={{documents:detail.documents,notes:tender.notes}}/>
    <TenderReissue key={"TenderReissue:"+(workspaceId+":"+tender.id+":"+tender.updated_at)} workspaceId={workspaceId} tender={tender} canWrite={canWrite} onSelect={onSelect}/>
    <TenderOrganizations key={"TenderOrganizations:"+(workspaceId+":"+tender.id)} workspaceId={workspaceId} tenderId={tender.id} version={tender.updated_at??""} canWrite={canWrite} busy={busy} onSaved={onOrganizationSaved} onSelect={onSelect}/>
    <TenderBuyerHistory key={tender.id+":"+(tender.updated_at??"")} workspaceId={workspaceId} tenderId={tender.id} buyer={tender.buyer}/>
    <OfferReviewPanel key={tender.id+":"+detail.estimates?.revision+":"+tender.updated_at} detail={detail} busy={busy} canApprove={canApprove} mutate={mutate}/>
    </>}
    {view==="documents"&&<>
    <TenderImportantChanges events={detail.events??[]} pending={detail.pendingClarifications} offerDeadline={tender.offer_deadline} partial={detail.history?.events.partial}/>
    <section id="tender-clarification-queue" tabIndex={-1} className={styles.panel} aria-label="Odpowiedzi zamawiającego">
      <h3>Odpowiedzi zamawiającego i wpływ na kosztorys</h3>
      <ClarificationQueue key={"ClarificationQueue:"+(tender.id)} workspaceId={workspaceId} detail={detail} busy={busy} canResolve={canApprove&&["detailed","priced"].includes(tender.status)} mutate={mutate} />
      {canWrite&&<details><summary>Dodaj odpowiedź zamawiającego</summary>
        <form data-tender-draft="true" inert={busy} className={styles.stack} onSubmit={async(e)=>{
          e.preventDefault();const form=e.currentTarget,d=new FormData(form);
          if(await mutate("recordClarification",{tenderId:tender.id,clarification:{title:formString(d,"title"),
            source_url:formString(d,"source")||null,excerpt:formString(d,"excerpt"),impact:formString(d,"impact")}})){clearDraft(form);form.reset();}
        }}>
          <Field label="Tytuł"><input name="title" maxLength={250} required/></Field>
          <Field label="Link do źródła"><input name="source" type="url"/></Field>
          <Field label="Treść odpowiedzi"><textarea name="excerpt" maxLength={18000} required/></Field>
          <Field label="Wpływ na zakres lub wycenę"><textarea name="impact" maxLength={3000} required/></Field>
          <button className={styles.button} disabled={busy}>Zapisz odpowiedź</button>
        </form></details>}
      {canWrite&&["detailed","priced","submitted"].includes(tender.status)&&<TenderClarificationSourceImport key={workspaceId+":"+tender.id} workspaceId={workspaceId} tender={tender} busy={busy} mutate={mutate}/>}
    </section>
    <TenderPlatformMessages key={workspaceId+":"+userId+":"+tender.id+":"+tender.updated_at} workspaceId={workspaceId} tender={tender} canWrite={canWrite}/>
    <DocumentRevisions workspaceId={workspaceId} userId={userId} detail={detail} canWrite={canWrite} busy={busy} mutate={mutate} documentKey={documentKey} onDrawingEvidence={onDrawingEvidence} projectMap={projectMap} drawingTarget={drawingTarget} drawingTargetSequence={drawingTargetSequence} onDrawing={openDrawing} onRow={openRow} onCrossRow={openCrossRow} returnRow={crossReturn} onPdfDraftChange={onPdfDraftChange} onDocument={openDocument} documentTarget={documentTarget} onQuestion={openAnnotationQuestion} cachedLibrary={drawingLibrary} cachedPages={drawingPages} onLibraryChange={setDrawingLibrary} />
    <details className={styles.auditGroup}><summary>Podgląd IFC i wyszukiwanie</summary><div className={styles.stack}>
    <TenderIfcModel key={workspaceId+":"+userId+":"+tender.id+":"+documentKey} tenderId={tender.id}/><TenderLocalDocumentSearch key={`${workspaceId}:${tender.id}:${detail.documents.map(d=>d.id+":"+d.version+":"+d.created_at).join("|")}`} documents={detail.documents} onDocument={openDocument}/>
    <TenderDocumentChat key={"TenderDocumentChat:"+(tender.id)} workspaceId={workspaceId} tenderId={tender.id} canWrite={canWrite}/>

    </div></details>
    {canWrite&&["detailed","priced"].includes(tender.status)&&<TenderLocalOriginals key={`${userId}:${workspaceId}:${tender.id}`} scope={originalScope(userId,workspaceId,tender.id)}/>}
    </>}
    {view==="questions"&&<Questions workspaceId={workspaceId} key={"Questions:"+(tender.id)} detail={detail} canWrite={canWrite} canApprove={canApprove} busy={busy} mutate={mutate} />}
    {view==="estimate"&&(canEstimate(tender.status)?<TenderEstimate workspaceId={workspaceId} userId={userId} tenderId={tender.id} caseExternalId={tender.external_id} caseProcedureUrl={tender.procedure_url}
      key={tender.id} supply={{checklist:tender.formal_checklist,revision:detail.estimates?.revision??0,pending:detail.pendingClarifications?.length??0,busy,now,canReply:canWrite&&["detailed","priced","submitted"].includes(tender.status),canPlan:canWrite&&["detailed","priced","submitted"].includes(tender.status),onPlan:review=>mutate("saveWorkSchedule",{tenderId:tender.id,caseVersion:tender.updated_at,review},"Zapisano harmonogram robót, bez zmiany terminów i kosztorysu."),onSave:review=>mutate("saveSupplyRequest",{tenderId:tender.id,caseVersion:tender.updated_at,review},"Zapisano szkic bez wysyłki."),onReply:(packId,review)=>mutate("recordSupplyReply",{tenderId:tender.id,caseVersion:tender.updated_at,packId,review},"Zapisano odpowiedź bez zmiany kosztorysu.")}} canWrite={canWrite&&["detailed","priced"].includes(tender.status)} onSaved={onEstimateSaved} onDraftChange={onDraftChange} onDraftDiscardRegister={onDraftDiscardRegister} drawingPages={drawingPages} documentKey={documentKey} documents={detail.documents} documentHistory={detail.history?.documents} onDocument={openDocument} projectMap={projectMap} targetRow={estimateTarget} onDrawing={openDrawing} onCrossSource={openCrossSource}/>:<section className={`${styles.panel} ${styles.stack}`}><h3>Kosztorys po decyzji Bierz 2</h3><p className={styles.muted}>Najpierw potwierdź dopuszczenie do analizy formalnej i szczegółowej w zakładce Status i decyzja. Samo obserwowanie przetargu nie uruchamia wyceny.</p><div><button type="button" className={styles.button} onClick={()=>setView("decision")}>Przejdź do statusu i decyzji</button></div></section>)}
    {view==="discussions"&&<TenderDiscussions key={"TenderDiscussions:"+(workspaceId+":"+userId+":"+tender.id)} workspaceId={workspaceId} tenderId={tender.id} canWrite={canWrite}/>}
    {view==="market"&&<><TenderMarketComparison key={"TenderMarketComparison:"+(tender.id)} workspaceId={workspaceId} tenderId={tender.id} revision={detail.estimates?.revision??0} canFreeze={canApprove&&["detailed","priced"].includes(tender.status)&&["urgent","future"].includes(deadlineInfo(tender.offer_deadline,now).state)} canWrite={canWrite} busy={busy} mutate={mutate}/><TenderContractRenewal key={"renewal:"+workspaceId+":"+tender.id} workspaceId={workspaceId} tenderId={tender.id} version={tender.updated_at??""} canWrite={canWrite} busy={busy} onSaved={onOrganizationSaved}/><TenderMarketLots key={"lot:"+workspaceId+":"+tender.id} workspaceId={workspaceId} tenderId={tender.id} version={tender.updated_at??""} canWrite={canWrite} busy={busy} onSaved={onOrganizationSaved}/><TenderMarketUnitRates key={"TenderMarketUnitRates:"+(workspaceId+":"+tender.id)} workspaceId={workspaceId} tenderId={tender.id} version={tender.updated_at??""} canWrite={canWrite} busy={busy} onSaved={onOrganizationSaved} onSelect={onSelect}/></>}
  </div>;
}

function GeoReviewHint({tender}:{tender:Tender}){
  if((tender.latitude!=null&&tender.longitude!=null)||!tender.location_review_status||tender.location_review_status==="located")return null;
  return <p className={styles.muted}><strong>{geoReviewLabel(tender.location_review_status)}</strong>{tender.location_review_reason?` · ${tender.location_review_reason}`:""}</p>;
}
function TenderQuickFacts({tender}:{tender:Tender}){
  const names=quickIndustryHints({title:tender.title,source:tender.source,sourceUrl:tender.source_url,sourceRevisionPublishedAt:tender.source_revision_published_at,originalCpvCodes:tender.original_cpv_codes}),matrix=readQualificationMatrix(tender.formal_checklist);
  const reference=matrix.rows.references,permissions=matrix.rows.permissions;
  const wadium=tender.wadium!==null&&tender.wadium!==undefined&&String(tender.wadium).trim()!==""&&Number.isFinite(Number(tender.wadium))&&Number(tender.wadium)>=0?Number(tender.wadium):null;
  const value=tender.value_tier?positivePln(tender.value_pln):null;
  const money=(n:number)=>n.toLocaleString("pl-PL",{style:"currency",currency:"PLN",maximumFractionDigits:2});
  const formal=(row:typeof reference)=>row.requirement&&row.source?row.requirement:"Nie ustalono";
  return <dl className={styles.quickFacts}>
    <Fact title="Branża · wskazówka">{names.length?names.map(n=>n.label+" ("+n.basis+")").join(", "):"Nie ustalono"}</Fact>
    <Fact title="Wadium · zapis w karcie">{wadium===null?"Nie ustalono":wadium===0?"0 zł · sprawdź podstawę":money(wadium)}</Fact>
    <Fact title="Wizja lokalna">{tender.site_visit_at?formatTenderDeadline(tender.site_visit_at):"Nie ustalono"}</Fact>
    <Fact title="Referencje">{formal(reference)}{reference.requirement&&reference.source&&<small>Źródło: {reference.source}</small>}</Fact>
    <Fact title="Uprawnienia">{formal(permissions)}{permissions.requirement&&permissions.source&&<small>Źródło: {permissions.source}</small>}</Fact>
    <Fact title="Wartość">{value!==null&&tender.value_kind&&tender.value_basis?<>{money(value)} {valueBasisLabel(tender.value_basis)}<small>{VALUE_KIND_LABELS[tender.value_kind]} {sourceLink(tender.value_source_url,"Źródło")}</small></>:tender.planned_value_tier&&positivePln(tender.planned_value_pln)!==null?<>{money(positivePln(tender.planned_value_pln)!)} netto<small>Plan, nie budżet {sourceLink(tender.planned_value_source_url,"Źródło")}</small></>:"Nie ustalono"}</Fact>
  </dl>;
}
function TenderPreferenceHint({tender,profile}:{tender:Tender;profile:Settings}){
 if(tender.status!=="new"&&tender.status!=="observed")return tender.search_reason?<small className={styles.muted}>Dopasowanie: {tender.search_reason}</small>:null;
 const pref=tenderPreference({title:tender.title,industries:profile.industries,keywords:profile.keywords,location:{bucket:"unknown",label:""},locationVerified:false,source:tender.source,sourceRevisionPublishedAt:tender.source_revision_published_at,sourceUrl:tender.source_url,originalCpvCodes:tender.original_cpv_codes});
 const hints=pref.signals.filter(s=>s.title||s.cpv),label=hints.slice(0,2).map(s=>s.label).join(", ");
 if(!label&&!pref.titleKeywords)return tender.search_reason?<small className={styles.muted}>Dopasowanie: {tender.search_reason}</small>:null;
 return <small className={styles.muted} aria-label="Wstępny sygnał profilu">Profil: {label||"fraza kluczowa"}{hints.length>2?" + "+(hints.length-2):""} · {hints.some(s=>s.cpv)?hints.some(s=>s.title)?"tytuł / CPV":"CPV":"tytuł"}{tender.search_reason?<> · {tender.search_reason}</>:null}</small>;
}
function TenderCards({tenders,profile,selected,busy,canWrite,canApprove,onSelect,onQuickChange,quickDecision,onQuickRefresh,compareIds,onCompare,exclusionControls,factsById,bulkControl,now}: {tenders:Tender[];now:number;factsById?:ReadonlyMap<string,CaseFacts>;bulkControl?:(row:Tender)=>React.ReactNode;exclusionControls?:(tender:Tender)=>React.ReactNode;compareIds?:readonly string[];onCompare?:(id:string)=>void;profile:Settings;selected:string;busy:boolean;canWrite:boolean;canApprove:boolean;onSelect:(id:string)=>void;onQuickChange:(tender:QuickDecisionCase,status:QuickTarget)=>void;quickDecision:QuickDecisionState|null;onQuickRefresh:()=>void}) {
  return <div className={styles.cardGrid}>{tenders.map(tender=><article className={styles.tenderCard} data-phase={tender.status} data-selected={selected===tender.id} key={tender.id}>
    <button type="button" className={styles.cardTitle} onClick={()=>onSelect(tender.id)}>{tender.title}</button>
    <div className={styles.toolbar}><span className={styles.chip} data-phase={tender.status}>{PHASES[tender.status]??tender.status}</span>{!["submitted","archived","rejected"].includes(tender.status)&&<TenderDeadlineBadge date={tender.offer_deadline} now={now} status={tender.status}/>}</div>
    <TenderPreferenceHint tender={tender} profile={profile}/><small>{[tender.reference,tender.worksite_set?null:tender.work_location].filter(Boolean).join(" · ")||(tender.worksite_set?"Brak numeru":"Brak numeru lub miejsca robót")}</small>
    <small>{currentLocation(tender,profile).label}</small>{tender.worksite_set&&<div className={styles.worksiteCardSummary}><span className={styles.worksiteBadge} data-complete={worksiteSummary(tender)?.complete}>{worksiteSummary(tender)?.complete?"Pełny zestaw":"Niepełny zestaw"}</span><small>{tenderMapSites(tender).slice(0,3).map(site=>site.label).join(" · ")}{tenderMapSites(tender).length>3?` + ${tenderMapSites(tender).length-3}`:""}</small></div>}<GeoReviewHint tender={tender}/>
    <small>Oferty: <b>{formatTenderDeadline(tender.offer_deadline)}</b>{tender.source?` · ${tender.source.toUpperCase()}`:""}{tender.value_tier?` · ${tender.value_tier}`:""}</small>
    <TenderRequiredFactSummary tender={tender} detected={factsById?.get(tender.id)}/>
    {positivePln(tender.wadium)!==null?<small>Wadium: <b>{Number(tender.wadium).toLocaleString("pl-PL",{style:"currency",currency:"PLN"})}</b></small>:tender.wadium===0||tender.wadium==="0"?<small>Wadium: 0 zł w karcie · sprawdź podstawę</small>:tender.wadium_no_evidence?<small>Wadium: sprawdź dowód formalny</small>:null}
    {bulkControl?bulkControl(tender):<TenderQuickDecisions row={tender} canWrite={canWrite} canApprove={canApprove} busy={busy} decision={quickDecision} onChange={onQuickChange} onOpen={onSelect} onRefresh={onQuickRefresh}>{onCompare&&compareIds&&<label className={intelligenceStyles.compareCheck}><input type="checkbox" checked={compareIds.includes(tender.id)} disabled={compareIds.length>=3&&!compareIds.includes(tender.id)} onChange={()=>onCompare(tender.id)} aria-label={`Porównaj: ${tender.title}`}/>Porównaj</label>}</TenderQuickDecisions>}
    <details className={styles.quickFactDisclosure}><summary>Najważniejsze dane formalne</summary><TenderRequiredFactRow tender={tender} detected={factsById?.get(tender.id)}/><TenderQuickFacts tender={tender}/><TenderWadiumProof evidence={tender.wadium_no_evidence}/><small className={styles.muted}>Brak danych nie oznacza braku wymogu. Informacje z karty zweryfikuj w aktualnym źródle.</small>{sourceLink(tender.procedure_url??tender.source_url,"Oficjalne postępowanie")}</details>
    {!bulkControl&&exclusionControls?.(tender)}

  </article>)}</div>;
}
function ComparableTenderCards({now,onBulk,...props}:Parameters<typeof TenderCards>[0]&{now:number;onBulk:(selected:BulkSelection[],target:BulkTarget)=>void}){
  const [ids,setIds]=useState<string[]>([]),[bulkMode,setBulkMode]=useState(false),[choices,setChoices]=useState<BulkSelection[]>([]),[showSelected,setShowSelected]=useState(false),[target,setTarget]=useState<BulkTarget|null>(null);
  const rows=ids.map(id=>props.tenders.find(t=>t.id===id)).filter((t):t is Tender=>!!t);
  const toggle=(id:string)=>setIds(list=>list.includes(id)?list.filter(v=>v!==id):list.length<3?[...list,id]:list);
  const eligible=props.tenders.filter(r=>bulkEligible(r,props.canWrite)),plan=target?makeBulkPlan(props.tenders,choices,target,props.canWrite):null;
  const clear=()=>{setChoices([]);setShowSelected(false);setTarget(null);};
  const anyObserve=!!makeBulkPlan(props.tenders,choices,"observed",props.canWrite),anyReject=!!makeBulkPlan(props.tenders,choices,"rejected",props.canWrite);
  const changeChoice=(row:Tender)=>{if(!bulkEligible(row,props.canWrite)||props.busy)return;setTarget(null);setChoices(list=>list.some(v=>v.id===row.id)?list.filter(v=>v.id!==row.id):list.length<BULK_CASE_LIMIT?[...list,{id:row.id,version:row.updated_at}]:list);};
  const selectionControl=(row:Tender)=>bulkEligible(row,props.canWrite)?<label className={styles.bulkCheck}><input type="checkbox" checked={choices.some(v=>v.id===row.id)} disabled={props.busy||choices.length>=BULK_CASE_LIMIT&&!choices.some(v=>v.id===row.id)} onChange={()=>changeChoice(row)} aria-label={"Zaznacz do decyzji: "+row.title}/> Zaznacz</label>:<small className={styles.muted}>Ta sprawa wymaga indywidualnej decyzji.</small>;
  return <div className={styles.stack}>
    {!bulkMode&&<TenderCompare rows={rows} profile={props.profile} now={now} onOpen={props.onSelect} onReset={()=>setIds([])}/>}
    {props.canWrite&&(!!eligible.length||bulkMode)&&<div className={styles.bulkToolbar}><button type="button" className={styles.button} aria-pressed={bulkMode} disabled={props.busy} onClick={()=>{setBulkMode(v=>!v);clear();}}>{bulkMode?"Zakończ zaznaczanie":"Zaznacz kilka"}</button>{bulkMode&&<><strong>{choices.length}/{BULK_CASE_LIMIT} zaznaczonych</strong><small>Wyłącznie nowe lub obserwowane z tej strony; bez uruchamiania analiz.</small><div className={styles.actions}><button type="button" className={styles.button} disabled={props.busy||!eligible.length} onClick={()=>{setChoices(selectBulkRows(props.tenders,props.canWrite));setTarget(null);}}>{eligible.length>BULK_CASE_LIMIT?"Zaznacz pierwsze 20":"Zaznacz dostępne na stronie"}</button><button type="button" className={styles.button} disabled={props.busy||!choices.length} onClick={clear}>Wyczyść wybór</button><button type="button" className={styles.button} disabled={props.busy||!choices.length&&!showSelected} aria-pressed={showSelected} onClick={()=>setShowSelected(v=>!v)}>{showSelected?"Pokaż całą stronę":"Tylko zaznaczone"}</button></div><div className={styles.actions}><button type="button" className={styles.button} disabled={props.busy||!anyObserve} onClick={()=>setTarget("observed")}>Przygotuj obserwację</button><button type="button" className={styles.button} disabled={props.busy||!anyReject} onClick={()=>setTarget("rejected")}>Przygotuj odrzucenie</button></div>{choices.length>0&&anyReject&&!anyObserve&&<small>Obserwację zbiorczą można nadać wyłącznie nowym sprawom.</small>}{target&&<div className={styles.bulkPreview} role="region" aria-label="Potwierdzenie decyzji zbiorczej">{plan?<><strong>{target==="observed"?"Obserwuj":"Odrzuć"}: {plan.length} postępowań</strong><ul>{plan.map(row=><li key={row.id}>{row.title}</li>)}</ul><small>Zmieni wyłącznie etap wskazanych spraw. Nie rozpoczyna analizy ani nie wysyła niczego na platformy.</small><div className={styles.actions}><button type="button" className={styles.primary} disabled={props.busy} onClick={()=>onBulk(choices,target)}>Potwierdź {plan.length} zmian</button><button type="button" className={styles.button} disabled={props.busy} onClick={()=>setTarget(null)}>Anuluj</button></div></>:<p role="alert">Lista lub wybór zmieniły się. Wybierz aktualne sprawy ponownie.</p>}</div>}</>}</div>}
    <TenderCards {...props} now={now} tenders={bulkMode&&showSelected?props.tenders.filter(t=>choices.some(c=>c.id===t.id)):props.tenders} compareIds={bulkMode?undefined:ids} onCompare={bulkMode?undefined:toggle} bulkControl={bulkMode?selectionControl:undefined}/>
  </div>;
}
function ServerPageControls({count,total,page,hasNext,pending,onPrevious,onNext,onFirst,unit="dopasowanych postępowań"}:{count:number;total:number;page:number;hasNext:boolean;pending:boolean;onPrevious:()=>void;onNext:()=>void;onFirst:()=>void;unit?:string}){
  return <div className={workspaceStyles.pagination}><span>Strona {page} · {count} z {total} {unit}</span><div className={styles.actions}><button type="button" className={styles.button} disabled={pending||page<=1} onClick={onFirst}>Pierwsza</button><button type="button" className={styles.button} disabled={pending||page<=1} onClick={onPrevious}>← Poprzednia</button><button type="button" className={styles.primary} disabled={pending||!hasNext} onClick={onNext}>Następna →</button></div></div>;
}
function PhaseSelect({value,onChange}:{value:string;onChange:(value:string)=>void}) {
  return <Field label="Etap / status udziału"><select value={value} onChange={event=>onChange(event.target.value)}>
    <option value="active">Aktywne (w tym nowe i obserwowane)</option><option value="participating">Analiza, wycena lub oferta złożona</option><option value="notParticipating">Bez aktywnego udziału</option><option value="all">Wszystkie</option>
    {Object.entries(PHASES).map(([key,label])=><option key={key} value={key}>{label}</option>)}
  </select></Field>;
}
function DeadlineSelect({value,onChange,counts}:{value:DeadlineFilter;onChange:(value:DeadlineFilter)=>void;counts?:IndexCounts["deadlineCounts"]}){
 return <Field label="Termin ofert"><select value={value} onChange={event=>onChange(event.target.value as DeadlineFilter)}>{Object.entries(DEADLINE_FILTERS).map(([key,label])=><option key={key} value={key}>{label}{counts&&key!=="all"?` (${counts[key as DeadlineFilter]??0})`:""}</option>)}</select></Field>;
}
function AgendaRows({rows,onSelect,reference}:{rows:AgendaRow[];onSelect:(id:string)=>void;reference:number}){
 return <div className={styles.agendaGroups}>{agendaGroups(rows).map(group=><section className={styles.agendaGroup} key={group.key} aria-label={group.label}>
    <h3>{group.label}</h3>
    <div className={workspaceStyles.deadlineList}>{group.rows.map(item=><article className={workspaceStyles.deadlineRow} key={agendaRowKey(item)}>
      <time dateTime={item.at}>{new Date(item.at).toLocaleTimeString("pl-PL",{timeZone:TZ,hour:"2-digit",minute:"2-digit"})}<small>{DEADLINE_LABELS[item.kind]}</small></time>
      <div><b>{item.title}</b><div className={styles.agendaBadges}><span className={styles.chip} data-phase={item.status}>{PHASES[item.status]??item.status}</span><span className={styles.agendaRange} data-location={item.location_bucket}>{LOCATION_LABELS[item.location_bucket]??"Lokalizacja nieustalona"}</span></div></div>
      <div><TenderDeadlineBadge date={item.at} now={reference} status={item.status}/></div>
      <button type="button" className={styles.button} onClick={()=>onSelect(item.tenderId)}>Otwórz kartę</button>
    </article>)}</div>
  </section>)}</div>;
}

export function TenderLoop({ workspaceId, userId, canWrite, canApprove, canSettings }: { workspaceId: string; userId:string; canWrite: boolean; canApprove: boolean; canSettings: boolean }) {
  const [indexResult,setIndexResult]=useState<ReadResult|null>(null);
  const [mapResult,setMapResult]=useState<ReadResult|null>(null);
  const [metadata,setMetadata]=useState<{workspaceId:string;settings?:Partial<Settings>|null;runs:Run[]}|null>(null);
  const [paging,setPaging]=useState<PageCursor|null>(null);
  const [indexError,setIndexError]=useState<{key:string;message:string}|null>(null);
  const [mapError,setMapError]=useState<{key:string;message:string}|null>(null);
  const [agendaResult,setAgendaResult]=useState<AgendaRead|null>(null);
  const [agendaError,setAgendaError]=useState<{key:string;message:string}|null>(null);
  const [agendaPaging,setAgendaPaging]=useState<PageCursor|null>(null);
  const viewPrefsKey=viewMemoryKey("main",workspaceId,userId);
  const [restoredViewKey,setRestoredViewKey]=useState<string|null>(null);
  const preferencesReady=restoredViewKey===viewPrefsKey;
  const [agendaPeriod,setAgendaPeriod]=useState<AgendaPeriod>("upcoming");
  const [agendaDays,setAgendaDays]=useState(30);
  const [agendaKind,setAgendaKind]=useState<AgendaKind>("all");
  const [detail, setDetail] = useState<Detail | null>(null);
  const draftDirty=useRef(false),pdfDirty=useRef(false);
  const draftDiscard=useRef<(()=>void)|null>(null);
  const onDraftDiscardRegister=useCallback((fn:(()=>void)|null)=>{draftDiscard.current=fn;},[]);
  const dirtyForms=useRef(new Set<HTMLFormElement>());
  const clearFormDraft=useCallback((form:HTMLFormElement)=>{dirtyForms.current.delete(form);},[]);
  useEffect(()=>{const unload=(e:BeforeUnloadEvent)=>{if(draftDirty.current||pdfDirty.current||dirtyForms.current.size){e.preventDefault();e.returnValue="";}};window.addEventListener("beforeunload",unload);return()=>window.removeEventListener("beforeunload",unload);},[]);
  const onDraftChange=useCallback((value:boolean)=>{draftDirty.current=value;},[]);
  const onPdfDraftChange=useCallback((value:boolean)=>{pdfDirty.current=value;},[]);
  const confirmExit=useCallback(()=>{const ok=approveDraftExit(draftDirty.current||pdfDirty.current||dirtyForms.current.size>0,message=>window.confirm(pdfDirty.current?"Masz niezapisane lokalne pomiary rysunku lub inne zmiany. Pobierz dowód JSON i obraz przed wyjściem. Odrzucić zmiany?":message));if(ok){if(draftDirty.current)draftDiscard.current?.();draftDirty.current=false;pdfDirty.current=false;dirtyForms.current.clear();}return ok;},[]);
  const [selected, setSelected] = useState("");
  const [view,setView]=useState<WorkspaceView>("overview");
  const [returnView,setReturnView]=useState<Exclude<WorkspaceView,"detail">>("overview");
  const [filter, setFilter] = useState("active");
  const [locationFilter, setLocationFilter] = useState<LocationFilter>("local");
  const [deadlineFilter,setDeadlineFilter]=useState<DeadlineFilter>("open");
  const [cpv,setCpv]=useState(""),[cpvInput,setCpvInput]=useState(""),[cpvError,setCpvError]=useState("");
  const [wadiumFilter,setWadiumFilter]=useState<WadiumFilter>("all");
  const exclusion=useTenderExclusions(workspaceId,userId);
  const exclusionScope=workspaceId+":"+userId;
  const [exclusionView,setExclusionView]=useState<{scope:string;mode:ExclusionView}>({scope:exclusionScope,mode:"visible"});
  const exclusionMode=exclusionView.scope===exclusionScope?exclusionView.mode:"visible";
  const setExclusionMode=(mode:ExclusionView)=>setExclusionView({scope:exclusionScope,mode});
  const exclusionQuery=exclusionMode==="all"?null:toExclusionQuery(exclusion.state,exclusionMode);
  const [previewRadius,setPreviewRadius]=useState<number|null>(null);
  const [mapSession,setMapSession]=useState<{workspaceId:string;session:MapSession}|null>(null);
  const rememberMap=useCallback((session:MapSession)=>setMapSession({workspaceId,session}),[workspaceId]);
  const [mapFiltersOpen,setMapFiltersOpen]=useState(false);
  const compact=useSyncExternalStore(subscribeCompact,isCompact,serverCompact);
  const [locationDisclosure,setLocationDisclosure]=useState<boolean|null>(null),[caseDisclosure,setCaseDisclosure]=useState<boolean|null>(null);
  const locationOpen=locationDisclosure??!compact,caseFiltersOpen=caseDisclosure??!compact;
  const [phrase, setPhrase] = useState("");
  const [searchDraft,setSearchDraft]=useState<{scope:string;value:string}|null>(null);
  const [mobileSearchOpen,setMobileSearchOpen]=useState(false);
  const searchScope=workspaceId+":"+userId;
  const scopedSearch=view==="overview"||view==="cases"||view==="deadlines";
  const centralPhrase=scopedSearch?phrase:searchDraft?.scope===searchScope?searchDraft.value:phrase;
  const [busy, setBusy] = useState(false);
  const [quickDecision,setQuickDecision]=useState<QuickDecisionState|null>(null);
  const quickLock=useRef(false),bulkLock=useRef(false);
  const [bulkResult,setBulkResult]=useState<{scope:string;target:BulkTarget;rows:BulkOutcome[]}|null>(null);
  const [localScan,setLocalScan]=useState<string|null>(null);
  const [error,setErrorText]=useState(""),[errorMeta,setErrorMeta]=useState<FeedbackMeta|null>(null);
  const [notice,setNoticeText]=useState(""),[noticeMeta,setNoticeMeta]=useState<FeedbackMeta|null>(null);
  const setError=useCallback((message:string,meta?:FeedbackMeta)=>{setErrorText(message);setErrorMeta(meta??null);},[]);
  const setNotice=useCallback((message:string,meta?:FeedbackMeta)=>{setNoticeText(message);setNoticeMeta(meta??null);},[]);
  const lastFeedbackAnchor=useRef<{anchor:HTMLElement|null}|null>(null);
  const captureFeedback=(target:EventTarget|null)=>{const entry={anchor:tenderFeedbackAnchor(target,styles.actions)};lastFeedbackAnchor.current=entry;queueMicrotask(()=>{if(lastFeedbackAnchor.current===entry)lastFeedbackAnchor.current=null;});};
  const consumeFeedbackAnchor=()=>{const last=lastFeedbackAnchor.current;lastFeedbackAnchor.current=null;return last?last.anchor:tenderFeedbackAnchor(document.activeElement,styles.actions);};

  const [reload, setReload] = useState(0);
  const [factProjection,setFactProjection]=useState<FactProjection|null>(null);
  const onFactRead=useCallback((generation:number,page:number,rows:CaseFacts[])=>setFactProjection(previous=>updateFactProjection(previous,`${workspaceId}:${generation}`,page,rows)),[workspaceId]);
  const factsById=factsFromProjection(factProjection,`${workspaceId}:${reload}`);
  const [showPlanLayer,setShowPlanLayer]=useState(false),[showElapsedPlans,setShowElapsedPlans]=useState(false);
  const [planLayerData,setPlanLayerData]=useState<{workspaceId:string;key:string;data:ForecastRow[]}|null>(null);
  const [planLayerError,setPlanLayerError]=useState<{key:string;message:string}|null>(null);
  const [planLayerGeneration,setPlanLayerGeneration]=useState(0);
  const planLayerKey=`${workspaceId}:${reload}:${planLayerGeneration}`;
  useEffect(()=>{
    if(preferencesReady||!exclusion.ready)return;
    function restore(){const saved=readViewMemory(viewPrefsKey,parseMainViewMemory)??MAIN_VIEW_DEFAULTS;const c=saved.criteria;
      setSelected("");setDetail(null);setView(saved.view);setReturnView(saved.view);setPaging(null);setAgendaPaging(null);setFilter(c.phase);setLocationFilter(c.location);setDeadlineFilter(c.deadline);setPhrase(c.q);setPreviewRadius(c.radius);setCpv(c.cpv);setCpvInput(c.cpv);setCpvError("");setWadiumFilter(c.wadium);
      setExclusionView({scope:exclusionScope,mode:saved.exclusions==="hidden"&&!exclusion.state.rules.length&&!exclusion.state.hidden.length?"visible":saved.exclusions});
      setAgendaPeriod(saved.agenda.period);setAgendaDays(saved.agenda.days);setAgendaKind(saved.agenda.kind);setShowPlanLayer(saved.planLayer);setShowElapsedPlans(saved.elapsedPlans);setMapFiltersOpen(saved.mapFiltersOpen);setMapSession(null);setRestoredViewKey(viewPrefsKey);}
    restore();
  },[preferencesReady,viewPrefsKey,exclusion.ready,exclusionScope,exclusion.state.rules.length,exclusion.state.hidden.length]);
  useEffect(()=>{if(!preferencesReady)return;saveViewMemory(viewPrefsKey,{view:view==="detail"?returnView:view,criteria:{phase:filter,deadline:deadlineFilter,location:locationFilter,q:phrase,radius:previewRadius,cpv,wadium:wadiumFilter},exclusions:exclusionMode,agenda:{period:agendaPeriod,days:agendaDays,kind:agendaKind},planLayer:showPlanLayer,elapsedPlans:showElapsedPlans,mapFiltersOpen},parseMainViewMemory);},[preferencesReady,viewPrefsKey,view,returnView,filter,deadlineFilter,locationFilter,phrase,previewRadius,cpv,wadiumFilter,exclusionMode,agendaPeriod,agendaDays,agendaKind,showPlanLayer,showElapsedPlans,mapFiltersOpen]);

  useEffect(()=>{
    if(!preferencesReady||!showPlanLayer||view!=="overview"||planLayerData?.key===planLayerKey)return;
    const controller=new AbortController();
    fetch("/api/company/tenders/plan-forecast?workspaceId="+encodeURIComponent(workspaceId),{signal:controller.signal,cache:"no-store"}).then(async r=>{
      const body=await r.json();if(!r.ok)throw Error(body?.error??"Błąd odczytu planów");
      const data=readForecastResponse(body);
      if(!controller.signal.aborted){setPlanLayerData({workspaceId,key:planLayerKey,data:data.rows});setPlanLayerError(null);}
    }).catch(e=>{if(!controller.signal.aborted)setPlanLayerError({key:planLayerKey,message:e.message??"Błąd odczytu planów"});});
    return()=>controller.abort();
  },[preferencesReady,showPlanLayer,view,workspaceId,planLayerKey,planLayerData?.key]);
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),60000);return ()=>window.clearInterval(timer);},[]);
  const navRef=useRef<HTMLElement>(null);
  const centralSearchRef=useRef<HTMLFormElement>(null);
  const centralSearchInput=useRef<HTMLInputElement>(null);
  const focusOpenedSearch=useRef(false);
  useEffect(()=>{if(mobileSearchOpen&&focusOpenedSearch.current){focusOpenedSearch.current=false;centralSearchInput.current?.focus();centralSearchInput.current?.select();}},[mobileSearchOpen]);
  const firstView=useRef(true);
  useEffect(()=>{if(firstView.current){firstView.current=false;return;}if(window.matchMedia("(max-width:720px)").matches){(view==="detail"?navRef.current:centralSearchRef.current??navRef.current)?.scrollIntoView({block:"start",behavior:"auto"});return;}navRef.current?.querySelector("[aria-current=page]")?.scrollIntoView({block:"nearest",inline:"nearest",behavior:"auto"});},[view]);
  const base = `/api/company/tenders?workspaceId=${encodeURIComponent(workspaceId)}`;
  const api = useCallback(async <T,>(url: string, init?: RequestInit): Promise<T> => {
    const response = await fetch(url, { cache: "no-store", ...init });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const fallback = response.status === 401 ? "Zaloguj się ponownie, aby otworzyć przetargi." : response.status === 403 ? "Nie masz uprawnień do tej operacji w przestrzeni firmy." : "Nie udało się wykonać operacji.";
      throw new Error(typeof data?.error === "string" ? data.error : fallback);
    }
    if (!data || typeof data !== "object") throw new Error("Serwer nie zwrócił danych przetargów.");
    return data as T;
  }, []);
  const stablePhrase=useDebounced(phrase,250),stableRadius=useDebounced(previewRadius,250);
  const agendaView=view==="deadlines"||(view==="detail"&&returnView==="deadlines");
  const kanbanView=view==="kanban"||(view==="detail"&&returnView==="kanban");
  const filters:ReadFilters={phase:filter,location:locationFilter,deadline:deadlineFilter,q:stablePhrase,radius:stableRadius,cpv,wadium:wadiumFilter,exclusions:exclusionQuery};
  const pageSize=30;
  const criteria=buildReadQuery("index",filters,pageSize);
  const pagingKey=`${workspaceId}:${reload}:${criteria}`;
  const pageState=readCursor(paging,pagingKey,now);
  const indexQuery=buildReadQuery("index",filters,pageSize,pageState.cursor);
  const indexKey=`${workspaceId}:${reload}:${indexQuery}`;
  const mapQuery=buildReadQuery("map",filters,250);
  const mapKey=`${workspaceId}:${reload}:${mapQuery}`;
  const rawPending=stableRadius!==previewRadius||stablePhrase!==phrase;
  const agendaFilters:AgendaFilters={phase:filter,location:locationFilter,q:stablePhrase,radius:stableRadius,period:agendaPeriod,days:agendaDays,kind:agendaKind};
  const agendaPagingKey=`${workspaceId}:${reload}:${buildAgendaQuery(agendaFilters)}`;
  const agendaPageState=readCursor(agendaPaging,agendaPagingKey,now);
  const agendaQuery=buildAgendaQuery(agendaFilters,30,agendaPageState.cursor);
  const agendaKey=`${workspaceId}:${reload}:${agendaQuery}`;
  const agendaData=agendaResult?.workspaceId===workspaceId?agendaResult.data:null;
  const agendaReady=agendaResult?.key===agendaKey&&!rawPending;
  const index=indexResult?.workspaceId===workspaceId?indexResult.data:null;
  const mapData=mapResult?.workspaceId===workspaceId?mapResult.data:null;
  const indexReady=indexResult?.key===indexKey&&!rawPending;
  const mapReady=mapResult?.key===mapKey&&!rawPending;
  const activeMetadata=metadata?.workspaceId===workspaceId?metadata:null;
  const scannerRunning=localScan===workspaceId;
  const indexBootstrap=(agendaView||kanbanView)&&!activeMetadata;
  const scanActivity=useTenderScanActivity(workspaceId,preferencesReady&&(view==="overview"||view==="scanner"),reload,scannerRunning);
  useEffect(()=>{
    // Debounce search/radius and cancel superseded reads before another one starts.
    if(!preferencesReady||rawPending||(agendaView||kanbanView)&&!indexBootstrap)return;
    const controller=new AbortController();
    api<Index>(`${base}&${indexQuery}`,{signal:controller.signal}).then(data=>{
      if(controller.signal.aborted)return;
      assertPaginated(data,"index");
      setIndexResult({workspaceId,key:indexKey,data});
      setIndexError(null);
      setMetadata(previous=>({workspaceId,settings:data.settings??(previous?.workspaceId===workspaceId?previous.settings:null),runs:data.runs??(previous?.workspaceId===workspaceId?previous.runs:[])}));
    }).catch(err=>{if(!controller.signal.aborted)setIndexError({key:indexKey,message:err instanceof Error?err.message:"Nie udało się odczytać indeksu."});});
    return()=>controller.abort();
  },[api,base,indexQuery,indexKey,workspaceId,preferencesReady,rawPending,agendaView,kanbanView,indexBootstrap]);
  useEffect(()=>{
    if(!preferencesReady||view!=="overview"||rawPending)return;
    const controller=new AbortController();
    api<Index>(`${base}&${mapQuery}`,{signal:controller.signal}).then(data=>{
      if(controller.signal.aborted)return;
      assertPaginated(data,"map");setMapResult({workspaceId,key:mapKey,data});setMapError(null);
    }).catch(err=>{if(!controller.signal.aborted)setMapError({key:mapKey,message:err instanceof Error?err.message:"Nie udało się odczytać mapy."});});
    return()=>controller.abort();
  },[api,base,mapQuery,mapKey,workspaceId,view,preferencesReady,rawPending]);
  useEffect(()=>{
    if(!preferencesReady||view!=="deadlines"||rawPending)return;
    const controller=new AbortController();
    api<AgendaResult>(`${base}&${agendaQuery}`,{signal:controller.signal}).then(data=>{
      if(controller.signal.aborted)return;
      assertAgenda(data);setAgendaResult({workspaceId,key:agendaKey,data});setAgendaError(null);
      setMetadata(previous=>({workspaceId,settings:data.settings??(previous?.workspaceId===workspaceId?previous.settings:null),runs:previous?.workspaceId===workspaceId?previous.runs:[]}));
    }).catch(err=>{if(!controller.signal.aborted)setAgendaError({key:agendaKey,message:err instanceof Error?err.message:"Nie udało się odczytać terminarza."});});
    return()=>controller.abort();
  },[api,base,agendaQuery,agendaKey,workspaceId,preferencesReady,rawPending,view]);
  useEffect(() => {
    if (!selected||view!=="detail") return;
    const controller = new AbortController();
    api<Detail>(`${base}&tenderId=${encodeURIComponent(selected)}`, { signal: controller.signal }).then(data=>{if(!controller.signal.aborted)setDetail(data);}).catch((err) => {
      if (!controller.signal.aborted) setError(err.message,{context:"Odczyt karty postępowania"});
    });
    return () => controller.abort();
  }, [api, base, selected, reload, view,setError]);
  const selectTender=(id:string)=>{
    if(view==="detail"&&id!==selected&&!confirmExit())return;
    setError("");if(view!=="detail"||id!==selected)setNotice("");if(view!=="detail")setReturnView(view);
    setMobileSearchOpen(false);setSelected(id);setView("detail");
  };
  const navigate=(next:WorkspaceView)=>{if(next!==view&&view==="detail"&&!confirmExit())return false;setError("");if(next!==view)setNotice("");setMobileSearchOpen(false);setView(next);return true;};
  const handleTenderKeys=(event:ReactKeyboardEvent<HTMLElement>)=>{
    const target=event.target;
    const blockedTarget=!(target instanceof Element)||!!target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="listbox"],[role="spinbutton"],[role="slider"],[role="dialog"],dialog,[aria-modal="true"]');
    const action=resolveTenderShortcut({code:event.code,altKey:event.altKey,shiftKey:event.shiftKey,ctrlKey:event.ctrlKey,metaKey:event.metaKey,repeat:event.repeat,isComposing:event.nativeEvent.isComposing,defaultPrevented:event.defaultPrevented,altGraph:event.getModifierState("AltGraph"),blockedTarget});
    if(!action||!activeMetadata&&!index)return;
    event.preventDefault();
    if(action.type==="navigate"){if(navigate(action.view)){const nav=navRef.current,button=nav?.querySelector<HTMLButtonElement>(`[data-tender-view="${action.view}"]`);(button?.getClientRects().length?button:nav)?.focus({preventScroll:true});}return;}
    const input=centralSearchInput.current;if(!input)return;
    if(!input.getClientRects().length){focusOpenedSearch.current=true;setMobileSearchOpen(true);}else{input.focus();input.select();}
  };
  const mutate: Mutate = async (action, extra = {}, message = "") => {
    if (busy || bulkLock.current || (!canWrite && !canApprove && !canSettings)) return false;
    const caseId=typeof extra.tenderId==="string"?extra.tenderId:null;
    const caseTitle=caseId?(detail?.tender.id===caseId?detail.tender.title:index?.tenders.find(t=>t.id===caseId)?.title):null;
    const feedback:FeedbackMeta={context:tenderFeedbackContext(action,caseTitle),anchor:consumeFeedbackAnchor()};
    const scanAction=action==="scan"||action==="regionalScan";
    if(scanAction)setLocalScan(workspaceId);
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api<{ ok?:boolean; tender?: Tender; settings?: Partial<Settings>; scan?: { message?: string;status?:string }; message?: string }>("/api/company/tenders", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspaceId, action, ...extra }),
      });
      if (action === "create" && result.tender?.id) selectTender(result.tender.id);
      if(action==="settings"&&result.settings){const nextSettings=result.settings;setMetadata(current=>current?.workspaceId===workspaceId?{...current,settings:{...current.settings,...nextSettings}}:current);setPreviewRadius(null);}
      setPaging(null);setAgendaPaging(null);
      setReload((count) => count + 1);
      if(result.ok===false||result.scan?.status==="error"){setError(result.scan?.message??result.message??"Operacja nie została potwierdzona.",feedback);return false;}
      const outcome:FeedbackMeta=action==="create"&&result.tender?{context:tenderFeedbackContext(action,result.tender.title),anchor:feedback.anchor}:result.scan?.status==="partial"?{...feedback,tone:"review"}:feedback;
      setNotice(result.scan?.message ?? result.message ?? message,outcome);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operacja nie powiodła się.",feedback);
      return false;
    } finally { if(scanAction)setLocalScan(current=>current===workspaceId?null:current);setBusy(false); }
  };
  const profile: Settings={...DEFAULTS,...(activeMetadata?.settings??{}),keywords:activeMetadata?.settings?.keywords??[],sources:activeMetadata?.settings?.sources??DEFAULTS.sources,industries:activeMetadata?.settings?.industries??DEFAULTS.industries};
  const radiusMax=isWagrowiecCenter({center_lat:profile.center_lat??NaN,center_lon:profile.center_lon??NaN,radius_km:profile.radius_km})?WAGROWIEC_MAX_SCAN_RADIUS:MAX_RADIUS_KM;
  const effectiveProfile={...profile,radius_km:Math.max(1,Math.min(radiusMax,Math.round(previewRadius??Number(profile.radius_km))))};
  const currentPlanLayer=currentQueryData(planLayerData,workspaceId,planLayerKey,false);
  const currentPlanError=planLayerError?.key===planLayerKey?planLayerError.message:null;
  const planLayerRows=currentPlanLayer??[];
  const visiblePlans=showPlanLayer?planLayerRows.filter(r=>r.change!=="withdrawn"&&!r.publishedNotice&&(showElapsedPlans||!planPeriodElapsed(r,new Date(now)))&&r.industries.some(i=>profile.industries.includes(i))):[];
  const mapPlans=visiblePlans.flatMap(r=>r.location&&profile.center_lat!==null&&profile.center_lon!==null&&distanceKm(profile.center_lat,profile.center_lon,r.location.lat,r.location.lon)<=effectiveProfile.radius_km+r.location.accuracy?[{id:r.family+":"+r.position,title:r.title,lat:r.location.lat,lon:r.location.lon,location:r.location.name,period:r.period,planYear:r.planYear,amountNet:r.amountNet,source:r.source,older:r.older,elapsed:planPeriodElapsed(r,new Date(now))}]:[]);
  const radiusChanged=effectiveProfile.radius_km!==Number(profile.radius_km);
  const countsData=indexReady?index?.counts:undefined;
  const mapCounts=countsData?.locationCounts;
  const counts=countsData?.phaseCounts;
  const exactCount=(location:LocationFilter)=>exactLocationCount(countsData,location);
  const tenderRows=indexReady?index?.tenders??[]:[];
  // Never claim page/map-derived subset counts are global. The server now supplies exact subset facets.
  const subsetFallback=countsData&&!countsData.worksiteSubsetCounts;
  const visible=subsetFallback&&(locationFilter==="partial"||locationFilter==="multi")?tenderRows.filter(tender=>matchesLocation(tender,effectiveProfile,locationFilter)):tenderRows;
  // Only display points for the current confirmed query. A failed or pending
  // request must never leave clickable pins from an older scope under new filters.
  const mapTenders=currentQueryData(mapResult,workspaceId,mapKey,rawPending)?.tenders;
  const sizeThresholds=valueThresholds(effectiveProfile);
  // Pure display projection: tentative plan values carry ~ and never
  // change server-side filters, sorting, saved amounts, or case identity.
  const mapFactDisplay=mapTenders?.map(t=>{const f=factsById.get(t.id)?.amount,val=positivePln(f?.amount);return f?.kind==="plan"&&val!==null&&t.value_pln==null&&t.planned_value_pln==null?{...t,candidate_plan_pln:val,candidate_plan_tier:val<=sizeThresholds.value_low_max_pln?"$" as const:val<=sizeThresholds.value_mid_max_pln?"$$" as const:"$$$" as const}:t;});
  const partialCount=countsData?.worksiteSubsetCounts?.partial,multiCount=countsData?.worksiteSubsetCounts?.multi;
  const unknownBreakdown=geoReviewCounts(mapReady?(mapTenders??[]).filter(tender=>tenderMapSites(tender).length===0):[]);
  const currentIndexError=!rawPending&&indexError?.key===indexKey?indexError.message:null;
  const currentMapError=!rawPending&&mapError?.key===mapKey?mapError.message:null;
  const pendingIndex=!indexReady&&!currentIndexError;
  const pendingMap=!mapReady&&!currentMapError;
  const resetFilters=()=>{setPaging(null);setAgendaPaging(null);setFilter("active");setLocationFilter("local");setDeadlineFilter("open");setPhrase("");setPreviewRadius(null);setCpv("");setCpvInput("");setCpvError("");setWadiumFilter("all");setExclusionMode("visible");};
  const changePhase=(phase:string)=>{setPaging(null);setAgendaPaging(null);setExclusionMode("visible");setFilter(phase);};
  const changeLocation=(location:LocationFilter)=>{setPaging(null);setAgendaPaging(null);setLocationFilter(location);};
  const changeDeadline=(deadline:DeadlineFilter)=>{setPaging(null);setDeadlineFilter(deadline);};
  const advancedLabel=(exclusionQuery?" · "+(exclusionMode==="hidden"?"Ukryte":"Wykluczenia aktywne"):"")+(cpv?" · CPV "+(cpv==="unknown"?"nieustalone":cpv):"")+(wadiumFilter!=="all"?" · wadium "+WADIUM_FILTERS[wadiumFilter]:"");
  const currentFavorite:FavoriteCriteria={phase:filter,deadline:deadlineFilter,location:locationFilter,q:phrase,radius:previewRadius,cpv,wadium:wadiumFilter};
  const applyFavorite=(v:FavoriteCriteria)=>{setPaging(null);setAgendaPaging(null);setFilter(v.phase);setDeadlineFilter(v.deadline);setLocationFilter(v.location);setPhrase(v.q);setPreviewRadius(v.radius===null?null:Math.min(radiusMax,v.radius));setCpv(v.cpv);setCpvInput(v.cpv);setCpvError("");setWadiumFilter(v.wadium);};
  const changePhrase=(value:string)=>{setPaging(null);setAgendaPaging(null);setPhrase(value.slice(0,100));};
  const changeCentralPhrase=(value:string)=>{if(scopedSearch)changePhrase(value);else setSearchDraft({scope:searchScope,value:value.slice(0,100)});};
  const submitGlobalSearch=(event:FormEvent)=>{event.preventDefault();const next=globalSearchFilters(centralPhrase,previewRadius);if(!next||!navigate("cases"))return;setPaging(null);setAgendaPaging(null);setFilter(next.phase);setLocationFilter(next.location);setDeadlineFilter(next.deadline);setPhrase(next.q);setCpv("");setCpvInput("");setCpvError("");setWadiumFilter("all");setExclusionMode("all");setSearchDraft(null);};
  const changeRadius=(km:number)=>{setPaging(null);setAgendaPaging(null);setPreviewRadius(Math.max(1,Math.min(radiusMax,Math.round(km))));};
  const nextPage=()=>{if(indexReady&&index?.index.nextCursor)setPaging({key:pagingKey,cursors:[...pageState.cursors,index.index.nextCursor],startedAt:Date.parse(index.index.asOf)||Date.now()});};
  const previousPage=()=>setPaging(pageState.cursors.length>1?{key:pagingKey,cursors:pageState.cursors.slice(0,-1),startedAt:paging?.startedAt??Date.now()}:null);
  const pageControls=indexReady&&index?<ServerPageControls count={visible.length} total={index.counts.total} page={pageState.page} hasNext={!!index.index.nextCursor} pending={pendingIndex} onPrevious={previousPage} onNext={nextPage} onFirst={()=>setPaging(null)}/>:null;
  const agendaCounts=agendaReady?agendaData?.counts:undefined;
  const currentAgendaError=!rawPending&&agendaError?.key===agendaKey?agendaError.message:null;
  const agendaPending=!agendaReady&&!currentAgendaError;
  const nextAgenda=()=>{if(agendaReady&&agendaData?.agenda.nextCursor)setAgendaPaging({key:agendaPagingKey,cursors:[...agendaPageState.cursors,agendaData.agenda.nextCursor],startedAt:Date.parse(agendaData.agenda.asOf)||Date.now()});};
  const previousAgenda=()=>setAgendaPaging(agendaPageState.cursors.length>1?{key:agendaPagingKey,cursors:agendaPageState.cursors.slice(0,-1),startedAt:agendaPaging?.startedAt??Date.now()}:null);
  const changeAgendaPeriod=(period:AgendaPeriod)=>{setAgendaPaging(null);setAgendaPeriod(period);};
  const changeAgendaKind=(kind:AgendaKind)=>{setAgendaPaging(null);setAgendaKind(kind);};
  const openUrgentAgenda=()=>{if(!navigate("deadlines"))return;setAgendaPaging(null);setAgendaPeriod("upcoming");setAgendaDays(3);setAgendaKind("all");};
  const changeAgendaDays=(days:number)=>{setAgendaPaging(null);setAgendaDays(Math.max(1,Math.min(90,Math.round(days))));};
  const agendaControls=agendaReady&&agendaData?<ServerPageControls unit="terminów" count={agendaData.deadlines.length} total={agendaData.counts.total} page={agendaPageState.page} hasNext={!!agendaData.agenda.nextCursor} pending={agendaPending} onPrevious={previousAgenda} onNext={nextAgenda} onFirst={()=>setAgendaPaging(null)}/>:null;
  const facetNumber=(value:number|null|undefined)=>value??"…";
  const sharedFilters=<div className={styles.filters}>

    <PhaseSelect value={filter} onChange={changePhase}/>
    <DeadlineSelect value={deadlineFilter} onChange={changeDeadline} counts={countsData?.deadlineCounts}/>
    <Field label="Lokalizacja"><select value={locationFilter} onChange={event=>changeLocation(event.target.value as LocationFilter)}>{Object.entries(LOCATION_LABELS).map(([key,label])=><option key={key} value={key}>{label}{countsData&&exactCount(key as LocationFilter)!=null?` (${exactCount(key as LocationFilter)})`:""}</option>)}</select></Field>
    <div className={styles.field}><span>CPV z pierwotnego ogłoszenia</span><form className={styles.searchControl} onSubmit={e=>{e.preventDefault();const v=normalizeCpvFilter(cpvInput);if(v===null){setCpvError("Podaj 2–8 cyfr lub pełny kod z cyfrą kontrolną.");return;}setCpvError("");setPaging(null);setCpv(v);setCpvInput(v);}}><input aria-label="Kod CPV" value={cpvInput} maxLength={10} placeholder="np. 45 lub 45231300" onChange={e=>setCpvInput(e.target.value)}/><button type="submit" className={styles.button}>Filtruj</button><button type="button" className={styles.button} aria-label="Wyczyść filtr CPV" onClick={()=>{setPaging(null);setCpv("");setCpvInput("");setCpvError("");}}>×</button></form>{cpvError&&<small role="alert">{cpvError}</small>}<button type="button" className={styles.button} onClick={()=>{setPaging(null);setCpv("unknown");setCpvInput("unknown");setCpvError("");}}>Nieustalone CPV</button><small>Aktywny: {cpv==="unknown"?"Nieustalone":cpv||"Dowolny"}; starsze rekordy i sprawy po zmianie bez potwierdzenia CPV są nieustalone.</small></div>
    <TenderWadiumFilter value={wadiumFilter} onChange={v=>{setPaging(null);setWadiumFilter(v);}}/>
    <div className={styles.full}><TenderFavoriteFilters key={workspaceId+":"+userId} workspaceId={workspaceId} current={currentFavorite} onApply={applyFavorite}/></div>
    <div className={styles.full}><TenderExclusions key={workspaceId+":"+userId} {...exclusion} mode={exclusionMode==="all"?"all":exclusionQuery?exclusionMode:"visible"} count={countsData?.excludedTotal} onMode={mode=>{setPaging(null);setExclusionMode(mode);}}/></div>
    <div className={styles.filterTools}><TenderIntentAssistant key={phrase} workspaceId={workspaceId} phrase={phrase} canWrite={canWrite} onSelect={changePhrase}/><small>Wyszukiwanie w ogłoszeniach i do 40 zapisanych wyciągach, nie w całych dokumentach.</small></div>
  </div>;
  const pageStatus=currentIndexError?<div role="alert" className={styles.alert}><p>{currentIndexError}</p><button type="button" className={styles.button} onClick={()=>{setPaging(null);setReload(value=>value+1);}}>Wróć do pierwszej strony i odśwież</button></div>:pendingIndex?<p role="status" className={styles.notice}>Aktualizuję wyniki i liczniki… <TenderActivityMark label="Odczyt wyników i liczników" detail="Oczekiwanie na dane serwera."/></p>:null;
  const quickChange=(tender:QuickDecisionCase,status:QuickTarget)=>{
    if(busy||quickLock.current||!hasQuickCaseVersion(tender)||!quickDecisionAllowed(tender,status,canWrite)||quickDecision?.id===tender.id&&quickDecision.version===tender.updated_at&&quickDecision.state!=="working")return;
    quickLock.current=true;const operation={id:tender.id,version:tender.updated_at,target:status};setQuickDecision({...operation,state:"working"});
    void mutate("update",{tenderId:tender.id,caseVersion:tender.updated_at,patch:{status}},`Zapisano: ${PHASES[status].toLowerCase()} · ${tender.title}`).then(ok=>{setQuickDecision({...operation,state:ok?"complete":"failed"});}).finally(()=>{quickLock.current=false;});
  };
  const bulkChange=(choices:BulkSelection[],target:BulkTarget)=>{
    if(busy||quickLock.current||!indexReady||view!=="cases")return;
    const plan=makeBulkPlan(visible,choices,target,canWrite);
    if(!plan){setError("Lista zmieniła się. Wybierz aktualne postępowania ponownie.",{context:"Decyzje zbiorcze",anchor:consumeFeedbackAnchor()});return;}
    const feedback:FeedbackMeta={context:"Decyzje zbiorcze",anchor:consumeFeedbackAnchor()};
    quickLock.current=true;bulkLock.current=true;setBusy(true);setError("");setNotice("");setBulkResult(null);
    const scope=workspaceId+":"+userId;
    void executeBulkPlan(plan,target,async(row,next)=>{
      const response=await fetch("/api/company/tenders",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,action:"update",tenderId:row.id,caseVersion:row.updated_at,patch:{status:next}})});
      const data=await response.json().catch(()=>null);
      if(!response.ok)throw new BulkRequestError(typeof data?.error==="string"?data.error:"Nie potwierdzono operacji.",response.status!==409&&response.status!==400);
      return data;
    }).then(rows=>{setBulkResult({scope,target,rows});const done=rows.filter(r=>r.state==="confirmed").length;setNotice(`Potwierdzono ${done}/${rows.length} zmian etapu. ${done<rows.length?"Sprawdź szczegóły i odśwież przed kolejną decyzją.":""}`,done<rows.length?{...feedback,tone:"review"}:feedback);setPaging(null);setAgendaPaging(null);setReload(n=>n+1);}).finally(()=>{quickLock.current=false;bulkLock.current=false;setBusy(false);});
  };
  const refreshQuickDecision=()=>{setQuickDecision(null);setError("");setReload(n=>n+1);};
  const cardProps={factsById,profile:effectiveProfile,selected,busy,canWrite,canApprove,onSelect:selectTender,onQuickChange:quickChange,quickDecision,onQuickRefresh:refreshQuickDecision,exclusionControls:(tender:Tender)=>tender.status==="new"?<TenderExclusionAction id={tender.id} title={tender.title} hidden={!!tender.exclusion_reason} reason={exclusionReason(exclusion.state,tender.exclusion_reason)} state={exclusion.state} save={(state,action)=>{const ok=exclusion.save(state,action);if(ok){setPaging(null);if(exclusionMode==="all")setExclusionMode("visible");}return ok;}}/>:null};
  const openCases=(phase:string,location:LocationFilter)=>{setPaging(null);setExclusionMode("visible");setFilter(phase);setLocationFilter(location);navigate("cases");};
  const lastDaily=latestDailyRun(activeMetadata?.runs??[]);
  const viewCounts:Partial<Record<WorkspaceView,number>>={cases:index?.counts.workspaceTotal,...(agendaCounts?{deadlines:agendaCounts.total}:{})};
  return <DraftExitContext.Provider value={confirmExit}><DraftFormContext.Provider value={clearFormDraft}><main data-detail={view==="detail"} className={`co-page ${styles.shell}`} onKeyDown={handleTenderKeys} onClickCapture={e=>captureFeedback(e.target)} onSubmitCapture={e=>captureFeedback(e.target)} onChangeCapture={e=>{const target=e.target;if(target instanceof HTMLElement){const form=target.closest<HTMLFormElement>("form[data-tender-draft=true]");if(form)dirtyForms.current.add(form);}}}>
    <header className={`co-page-heading ${styles.centralSearchHeader}`}><div><p className="co-kicker">TenderLoop</p><h1>Przetargi</h1><p>Monitoring ogłoszeń, dwie decyzje o analizie i ręczne przekazanie pytań.</p></div>{view==="detail"&&<button type="button" className={`${styles.button} ${styles.centralSearchToggle}`} aria-expanded={mobileSearchOpen} aria-controls="tender-central-search" onClick={()=>setMobileSearchOpen(open=>!open)}><Search size={16} aria-hidden="true"/> Szukaj</button>}</header>
    {error&&<TenderContextFeedback message={error} tone="error" meta={errorMeta??{context:"Dane TenderLoop"}} onDismiss={()=>setError("")} onRefresh={()=>{setError("");setQuickDecision(null);setReload(count=>count+1);}}/>}
    {notice&&<TenderContextFeedback message={notice} tone={noticeMeta?.tone??"success"} meta={noticeMeta??{context:"TenderLoop"}} onDismiss={()=>setNotice("")}/>}
    {!activeMetadata&&!index&&<>{pageStatus??<p role="status" className={styles.panel}>Wczytuję postępowania…</p>}</>}
    {(activeMetadata||index) && <>
      {!canWrite && !canApprove && !canSettings && <p className={styles.notice}>Masz dostęp tylko do odczytu. Zmiany i zatwierdzenia wykonuje uprawniona osoba.</p>}

      <form id="tender-central-search" ref={centralSearchRef} data-detail={view==="detail"} data-mobile-open={mobileSearchOpen} className={styles.centralSearch} role="search" aria-label="Centralne wyszukiwanie postępowań" onSubmit={submitGlobalSearch}>
        <div className={styles.centralSearchField}><Search size={16} aria-hidden="true"/><input ref={centralSearchInput} type="search" aria-keyshortcuts={TENDER_SEARCH_SHORTCUT} aria-label="Szukaj w tytule, numerze, miejscu lub wyciągach" aria-describedby="tender-search-scope" maxLength={100} value={centralPhrase} onChange={event=>changeCentralPhrase(event.target.value)} placeholder="Szukaj przetargu…"/>{centralPhrase&&<button type="button" className={styles.button} onClick={()=>changeCentralPhrase("")} aria-label="Wyczyść wyszukiwanie">×</button>}</div>
        <button type="submit" className={styles.button} disabled={!centralPhrase.trim()} aria-label="Szukaj w całym rejestrze postępowań" title="Wszystkie etapy, terminy i miejsca, także ukryte">Cały rejestr →</button>
        <small id="tender-search-scope">{scopedSearch?"Filtruj widok. Cały rejestr: także ukryte i archiwum.":"Szukaj również w archiwum i ukrytych postępowaniach."}<span className={styles.shortcutHint}> · Alt+Shift+F: szukaj; Alt+Shift+1–7: zakładki.</span></small>
      </form>
      <nav ref={navRef} tabIndex={-1} className={workspaceStyles.navigation} data-selected={!!selected} aria-label="Nawigacja po TenderLoop">
        <label className={workspaceStyles.mobileNav}><span>Zakładka TenderLoop</span><select aria-label="Zakładka TenderLoop" value={view} onChange={e=>{const target=e.target.value as WorkspaceView;if(!navigate(target))e.target.value=view;}}>{(Object.entries(WORKSPACE_VIEWS) as [WorkspaceView,{label:string;description:string}][]).filter(([key])=>key!=="detail"||!!selected).map(([key,item])=><option key={key} value={key}>{item.label}{viewCounts[key]!==undefined?` (${viewCounts[key]})`:""}</option>)}</select></label>
        {(Object.entries(WORKSPACE_VIEWS) as [WorkspaceView,{label:string;description:string}][]).filter(([key])=>key!=="detail"||!!selected).map(([key,item])=><button type="button" className={workspaceStyles.navButton} key={key} data-tender-view={key} aria-keyshortcuts={tenderNavShortcut(key)} title={tenderNavShortcut(key)} aria-current={view===key?"page":undefined} onClick={()=>navigate(key)}><span className={workspaceStyles.navIcon}>{(()=>{const Icon=VIEW_ICONS[key];return <Icon size={19} aria-hidden="true"/>;})()}</span><span><strong>{item.label}</strong><small>{item.description}</small></span>{viewCounts[key]!==undefined&&<b className={workspaceStyles.navCount}>{viewCounts[key]}</b>}</button>)}
      </nav>
      <div className={workspaceStyles.view} aria-label={WORKSPACE_VIEWS[view].label}>
        {view==="overview"&&<>
          {lastDaily&&<TenderScanCoverageStrip run={lastDaily} onSources={()=>navigate("scanner")} activity={<TenderScanActivity read={scanActivity} localRunning={scannerRunning}/>}/>}
          <section className={styles.mapFilterBar} aria-label="Zakres mapy">
            <details className={styles.mapFilterDisclosure} open={mapFiltersOpen} onToggle={e=>{if(e.target===e.currentTarget)setMapFiltersOpen(e.currentTarget.open);}}><summary><span><SlidersHorizontal size={16} aria-hidden="true"/> Filtry wyszukiwania</span><small>{mapPhaseLabel(filter)} · {DEADLINE_FILTERS[deadlineFilter]} · {LOCATION_LABELS[locationFilter]}{phrase.trim()?` · „${phrase.trim()}”`:""}{advancedLabel}</small></summary>{sharedFilters}<div className={styles.toolbar}><small className={styles.muted}>Filtry obejmują cały rejestr, nie tylko bieżącą stronę.</small><button type="button" className={styles.button} onClick={resetFilters}>Przywróć lokalne / aktywne / otwarte</button></div></details>
            <button type="button" className={styles.button} disabled={busy} onClick={()=>{setPaging(null);setReload(value=>value+1);}}>Odśwież</button>{!lastDaily&&<TenderScanActivity read={scanActivity} localRunning={scannerRunning}/>}
            {pageStatus}
          </section>
          <div className={styles.mapDashboard}>
            <div className={styles.stack}>
              {currentMapError&&<div className={styles.alert} role="alert">{currentMapError} <button type="button" className={styles.button} onClick={()=>{setPaging(null);setReload(value=>value+1);}}>Ponów mapę</button></div>}
              <TenderRadiusMap key={workspaceId} session={mapSession?.workspaceId===workspaceId?mapSession.session:undefined} onSessionChange={rememberMap} lat={profile.center_lat??NaN} lon={profile.center_lon??NaN} radius={effectiveProfile.radius_km} radiusMax={radiusMax} area={profile.area_label} showTiles={true} plans={showPlanLayer?mapPlans:undefined} tenders={mapFactDisplay} selected={selected} onSelect={selectTender} onRadiusChange={changeRadius} radiusProfile={{saved:Number(profile.radius_km),canSave:canSettings,saving:busy,onSave:()=>void mutate("settings",{settings:{...profile,radius_km:effectiveProfile.radius_km}},"Promień skanera zapisany. Obowiązuje od następnego skanu."),onReset:()=>{setPaging(null);setPreviewRadius(null);}}} updating={pendingMap} dataset={mapReady&&mapData?{matching:mapData.counts.total,mappable:mapData.counts.mapTotal,truncated:mapData.index.truncated||mapData.index.hasMore}:undefined}/>
            </div>
            <section className={`${styles.panel} ${styles.locationPanel}`} aria-label="Przegląd lokalizacji"><details open={locationOpen} className={styles.compactLocation} data-density="location" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open!==locationOpen)setLocationDisclosure(e.currentTarget.open);}}><summary tabIndex={0} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setLocationDisclosure(!locationOpen);}}}><b>Obszar i lokalizacje</b><small>{LOCATION_LABELS[locationFilter]} ({facetNumber(exactCount(locationFilter))}) · nieustalone: {facetNumber(exactCount("unknown"))}</small></summary><div className={styles.locationDisclosureBody}><p className={styles.muted}>Kliknięcie filtruje całą listę i mapę. Każde postępowanie liczymy tylko raz; liczniki uwzględniają filtry całego zbioru.</p>
              <button type="button" className={styles.locationTile} data-location="inside" aria-pressed={locationFilter==="local"} onClick={()=>changeLocation("local")}><span><b>Lokalne łącznie</b><small>W promieniu, graniczne i mieszane</small></span><strong>{facetNumber(exactCount("local"))}</strong></button>
              {(["inside","mixed","borderline","unknown","outside"] as LocationBucket[]).map(bucket=><button key={bucket} type="button" className={styles.locationTile} data-location={bucket} aria-pressed={locationFilter===bucket} onClick={()=>changeLocation(bucket)}><span><b>{LOCATION_LABELS[bucket]}</b><small>{{inside:"Wszystkie miejsca i pełny zestaw",mixed:"Część w zasięgu, część poza nim",borderline:"Sprawdź dokładność miejsc",unknown:"Brak punktów lub niepełny zestaw",outside:"Wszystkie miejsca poza zasięgiem"}[bucket]}</small></span><strong>{mapCounts?mapCounts[bucket]??0:"…"}</strong></button>)}
              <button type="button" className={styles.button} aria-pressed={locationFilter==="all"} onClick={()=>changeLocation("all")}>Wszystkie miejsca ({facetNumber(exactCount("all"))})</button>
              <div className={styles.worksiteFilters}><small>Warstwy mapy</small><label className={styles.planLayerToggle}><input type="checkbox" checked={showPlanLayer} onChange={event=>{setShowPlanLayer(event.target.checked);setPlanLayerGeneration(n=>n+1);setPlanLayerError(null);}}/><span><b>Planowane inwestycje</b><small>Szare znaczniki · niedzielny skan</small></span></label>{showPlanLayer&&<label className={styles.planLayerToggle}><input type="checkbox" checked={showElapsedPlans} onChange={event=>setShowElapsedPlans(event.target.checked)}/><small>Pokaż również plany, których okres minął</small></label>}{showPlanLayer&&<small>{currentPlanError||(!currentPlanLayer?"Wczytuję zapisane plany…":`${mapPlans.length} w promieniu lub na granicy · ${visiblePlans.filter(r=>!r.location).length} bez ustalonego miejsca`)}</small>}<button type="button" className={styles.button} onClick={()=>navigate("plans")}>Otwórz planowane inwestycje →</button></div>
              <div className={styles.worksiteFilters}><small>Filtry dodatkowe (podzbiory, nie nowe postępowania)</small><button type="button" className={styles.button} aria-pressed={locationFilter==="partial"} onClick={()=>changeLocation("partial")}>Niepełne zestawy ({facetNumber(partialCount)})</button><button type="button" className={styles.button} aria-pressed={locationFilter==="multi"} onClick={()=>changeLocation("multi")}>Wiele miejsc ({facetNumber(multiCount)})</button>{subsetFallback&&<small>Serwer nie zwrócił liczników podzbiorów. Nie szacujemy ich z wczytanej strony.</small>}</div>
              {unknownBreakdown.length>0&&<div className={styles.stack}><h3>Brak pinezki w wczytanym zbiorze</h3><div className={styles.actions}>{unknownBreakdown.map(([label,count])=><span className={styles.chip} key={label}>{label}: {count}</span>)}</div></div>}
              <p className={styles.muted}>Brak punktu na mapie nie oznacza, że przetarg jest poza zasięgiem.</p></div></details>
            </section>
          </div>
          <div className={workspaceStyles.briefStats} aria-label="Skróty do postępowań i terminów">
            <button type="button" className={workspaceStyles.briefTile} data-color="new" onClick={()=>openCases("new",locationFilter)}><Search size={20} aria-hidden="true"/><small>Nowe do decyzji</small><strong>{facetNumber(counts?.new??(counts?0:null))}</strong></button>
            <button type="button" className={workspaceStyles.briefTile} data-color="observed" onClick={()=>openCases("observed",locationFilter)}><Eye size={20} aria-hidden="true"/><small>Obserwowane</small><strong>{facetNumber(counts?.observed??(counts?0:null))}</strong></button>
            <button type="button" className={workspaceStyles.briefTile} data-color="analysis" onClick={()=>openCases("participating",locationFilter)}><Layers size={20} aria-hidden="true"/><small>Udział / analiza</small><strong>{counts?(counts.formal??0)+(counts.detailed??0)+(counts.priced??0)+(counts.submitted??0):"…"}</strong></button>
            <button type="button" className={workspaceStyles.briefTile} data-color="deadline" onClick={()=>{changeDeadline("open");navigate("cases");}}><CalendarClock size={20} aria-hidden="true"/><small>Trwa przyjmowanie ofert</small><strong>{countsData?countsData.deadlineCounts.open??0:"…"}</strong></button>
          </div>
          <TenderRequiredFacts workspaceId={workspaceId} generation={reload} onSelect={selectTender} onRead={onFactRead}/>
          <section className={`${styles.panel} ${styles.stack}`} aria-label="Krótka lista pod mapą"><div className={workspaceStyles.viewHead}><div><h2>{locationFilter==="local"?"Lokalne postępowania":LOCATION_LABELS[locationFilter]} ({facetNumber(countsData?.total)})</h2><p>Do 6 postępowań według kolejności zapisania, najnowsze najpierw.</p></div><div className={styles.actions}><button type="button" className={styles.primary} onClick={()=>{setPaging(null);navigate("cases");}}>Pełna lista ({facetNumber(countsData?.total)}) →</button><button type="button" className={styles.button} onClick={openUrgentAgenda}>Terminy do 72 godz. →</button></div></div>
            {indexReady?visible.length?<TenderCards {...cardProps} now={now} tenders={visible.slice(0,6)}/>:<div className={styles.emptyState}><h3>Brak przetargów w tej kategorii</h3><p>Wybierz inną kategorię lokalizacji, inny termin albo etap.</p>{(mapCounts?.unknown??0)>0&&<button type="button" className={styles.button} onClick={()=>changeLocation("unknown")}>Sprawdź nieustalone miejsca ({mapCounts?.unknown})</button>}</div>:pageStatus}
          </section>
          <TenderDailyBrief runs={activeMetadata?.runs??[]} onSelect={selectTender} onScanner={()=>navigate("scanner")}/><TenderOpenNexusCandidates key={`overview-csv-${workspaceId}`} workspaceId={workspaceId} refreshToken={reload} industries={profile.industries} onSelect={selectTender}/>
          <TenderResultWatch key={workspaceId+"-result-watch"} workspaceId={workspaceId} refreshToken={reload} onSelect={selectTender} canWrite={canWrite}/><TenderBuyerWatch key={workspaceId+":"+userId+":buyer-watch"} workspaceId={workspaceId} refreshToken={reload} onSelect={selectTender}/><TenderCompetitorWatch key={workspaceId+":"+userId+":competitor-watch"} workspaceId={workspaceId} refreshToken={reload} onSelect={selectTender}/><TenderChangeFeed key={workspaceId+":"+userId} workspaceId={workspaceId} userId={userId} refreshToken={reload} onSelect={selectTender}/><details className={styles.panel}><summary>Analiza historyczna · oferty, ceny i rozstrzygnięcia</summary><div className={styles.overviewInsights}><TenderBidFunnelReport key={`bid-funnel-${workspaceId}`} workspaceId={workspaceId} refreshToken={reload} onSelect={selectTender}/><TenderMarketPortfolio key={`market-portfolio-${workspaceId}`} workspaceId={workspaceId} refreshToken={reload} onSelect={selectTender}/></div></details>
        </>}
        {view==="cases"&&<>
          <section className={`${styles.panel} ${styles.stack}`} aria-label="Lista postępowań">
            <div className={workspaceStyles.viewHead}><div><h2>{locationFilter==="local"?"Lokalne postępowania":LOCATION_LABELS[locationFilter]} ({facetNumber(countsData?.total)})</h2><p>Cały rejestr · najnowsze zapisane najpierw.</p></div><div className={styles.actions}><button type="button" className={styles.button} onClick={()=>{setPaging(null);navigate("overview");}}>← Mapa</button><button type="button" className={styles.button} onClick={resetFilters}>Wyczyść filtry</button></div></div>
            <details className={styles.compactFilters} data-density="case-filters" open={caseFiltersOpen} onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open!==caseFiltersOpen)setCaseDisclosure(e.currentTarget.open);}}><summary tabIndex={0} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setCaseDisclosure(!caseFiltersOpen);}}}><b>Filtry i etapy</b><small>{mapPhaseLabel(filter)} · {DEADLINE_FILTERS[deadlineFilter]} · {LOCATION_LABELS[locationFilter]}{advancedLabel}</small></summary>
          <div className={styles.overviewStats} aria-label="Podsumowanie etapów postępowań">
            {Object.entries(PHASES).map(([phase,label])=><button type="button" className={styles.stageStat} data-phase={phase} key={phase} aria-pressed={filter===phase} onClick={()=>changePhase(filter===phase?"active":phase)}><small>{label}</small><strong>{counts?counts[phase as Phase]??0:"…"}</strong></button>)}
          </div>
            {sharedFilters}
          <TenderPersonalProfiles key={"profiles-"+workspaceId} workspaceId={workspaceId} refreshToken={reload} onSelect={selectTender}/>
            </details>
            {radiusChanged&&<p className={styles.notice}>Filtr lokalizacji korzysta z podglądu {effectiveProfile.radius_km} km, nie zapisanego promienia skanera ({profile.radius_km} km).</p>}
            {locationFilter==="unknown"&&<p className={styles.notice}>Kolejka do weryfikacji: brak potwierdzonego miejsca robót lub niepełny zestaw miejsc.</p>}
            {subsetFallback&&(locationFilter==="partial"||locationFilter==="multi")&&<p className={styles.notice}>Starsza odpowiedź serwera: dodatkowy podzbiór zweryfikowano jedynie na bieżącej stronie; licznik globalny nie jest potwierdzony.</p>}
            {pageStatus}
            {bulkResult?.scope===workspaceId+":"+userId&&<details className={styles.bulkPreview} open={bulkResult.rows.some(r=>r.state!=="confirmed")||undefined}><summary>Wynik decyzji zbiorczej · {bulkResult.rows.filter(r=>r.state==="confirmed").length}/{bulkResult.rows.length} potwierdzonych</summary><ul>{bulkResult.rows.map(r=><li key={r.id}><b>{r.title}</b> · {r.state==="confirmed"?PHASES[bulkResult.target]:r.state==="not_attempted"?"Nie wykonano":"Nie potwierdzono"}{r.reason?" — "+r.reason:""}</li>)}</ul><button type="button" className={styles.button} onClick={()=>setBulkResult(null)}>Zamknij wynik</button></details>}
            {indexReady&&visible.length>0&&<ComparableTenderCards key={indexKey} now={now} {...cardProps} tenders={visible} onBulk={bulkChange}/>}
            {indexReady&&!visible.length&&<div className={styles.emptyState}><h3>Brak postępowań na tej stronie</h3><p>Zmień filtry lub przejdź do następnej strony, jeżeli jest dostępna.</p></div>}
            {pageControls}
            {indexReady&&<TenderDecisionLearning key={pagingKey+":learning"} workspaceId={workspaceId} onSelect={selectTender} readPage={async(cursor,signal)=>{const data=await api<Index>(`${base}&${buildReadQuery("index",{...filters,phase:"new"},SEMANTIC_MAX_ITEMS,cursor)}`,{signal});assertPaginated(data,"index");return {cases:data.tenders,total:data.counts.total,asOf:data.index.asOf,nextCursor:data.index.nextCursor,hasMore:data.index.hasMore};}}/>}
            {indexReady&&<TenderSemanticSearch key={pagingKey+":semantic"} hasTextFilter={!!stablePhrase.trim()} readPage={async(cursor,signal,includeText)=>{const data=await api<Index>(`${base}&${buildReadQuery("index",{...filters,q:includeText?filters.q:""},SEMANTIC_MAX_ITEMS,cursor)}`,{signal});assertPaginated(data,"index");if((locationFilter==="partial"||locationFilter==="multi")&&!data.counts.worksiteSubsetCounts)throw Error("Serwer nie potwierdził podzbioru lokalizacji. Odśwież aplikację.");return {cases:data.tenders,total:data.counts.total,asOf:data.index.asOf,nextCursor:data.index.nextCursor,hasMore:data.index.hasMore};}} onSelect={selectTender}/>}
            {indexReady&&visible.length>0&&<TenderRoadAccess key={`road-${indexKey}`} cases={visible} profile={effectiveProfile} onSelect={selectTender}/>}
          </section>
          {canWrite&&<details className={styles.panel}><summary>Dodawanie postępowań i import ze źródeł</summary><div className={styles.stack}>
          {canWrite&&<TenderBkManual key={"bk-"+workspaceId} workspaceId={workspaceId} onSelect={selectTender} onSaved={()=>setReload(n=>n+1)}/>}
          {canWrite&&<TenderBkManual mode="platform" key={workspaceId+":platform"} workspaceId={workspaceId} onSelect={selectTender} onSaved={()=>setReload(n=>n+1)}/>}
          {canWrite && <details className={styles.panel}><summary>Dodaj postępowanie ręcznie</summary><TenderForm busy={busy} onSubmit={(tender) => mutate("create", { tender }, "Dodano postępowanie.")} /></details>}
          </div></details>}
        </>}
        {view==="mentions"&&<TenderMentionInbox key={workspaceId+":"+userId} workspaceId={workspaceId} onSelect={selectTender}/>}
        {kanbanView&&<div hidden={view!=="kanban"}><TenderKanban key={workspaceId+":"+userId} workspaceId={workspaceId} userId={userId} refreshToken={reload} active={view==="kanban"} now={now} onSelect={selectTender} canWrite={canWrite} canApprove={canApprove} busy={busy} quickDecision={quickDecision} onQuickChange={quickChange} onQuickRefresh={refreshQuickDecision}/></div>}
        {view==="deadlines"&&<>
          <section className={`${styles.panel} ${styles.stack}`} aria-label="Filtry terminarza">
            <div className={workspaceStyles.viewHead}><div><h2>Terminarz postępowań</h2><p>Zapisane terminy w wybranym oknie 1–90 dób od odczytu, niezależnie od CPV, wadium i osobistych wykluczeń listy. Czas polski; pilne do 24 godz., bliskie do 72 godz.</p></div><div className={styles.actions}><button type="button" className={styles.button} onClick={()=>{setAgendaPaging(null);setReload(value=>value+1);}}>Odśwież</button><button type="button" className={styles.button} onClick={()=>{resetFilters();changeAgendaPeriod("upcoming");changeAgendaDays(30);changeAgendaKind("all");}}>Przywróć ustawienia terminarza</button></div></div>
            <div className={styles.agendaFilters}>
              <PhaseSelect value={filter} onChange={changePhase}/>
              <Field label="Lokalizacja"><select value={locationFilter} onChange={event=>changeLocation(event.target.value as LocationFilter)}>{Object.entries(LOCATION_LABELS).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field>
              <Field label="Liczba dni"><select value={agendaDays} onChange={event=>changeAgendaDays(Number(event.target.value))}>{[1,3,7,14,30,60,90].map(days=><option key={days} value={days}>{days===1?"24 godziny":days===3?"72 godziny · bliskie":days+" dni"}</option>)}</select></Field>
            </div>
            <div className={styles.agendaPeriod} aria-label="Okres terminarza"><button type="button" className={styles.agendaPeriodButton} aria-pressed={agendaPeriod==="upcoming"} onClick={()=>changeAgendaPeriod("upcoming")}>Nadchodzące</button><button type="button" className={styles.agendaPeriodButton} aria-pressed={agendaPeriod==="past"} onClick={()=>changeAgendaPeriod("past")}>Minione</button></div>
            <div className={styles.toolbar}><small className={styles.muted}>Promień: {effectiveProfile.radius_km} km {radiusChanged?"(podgląd)":"(zapisany)"}. Filtr terminu ofert, CPV i wadium z rejestru nie ogranicza tego terminarza.</small><button type="button" className={styles.button} onClick={()=>navigate("overview")}>Zmień promień na mapie</button></div>
          </section>
          <div className={styles.agendaKinds} aria-label="Rodzaj terminu">{(Object.entries(AGENDA_LABELS) as [AgendaKind,string][]).map(([kind,label])=><button type="button" key={kind} data-kind={kind} aria-pressed={agendaKind===kind} onClick={()=>changeAgendaKind(kind)}><span>{label}</span><strong>{agendaCounts?(kind==="all"?Object.values(agendaCounts.kindCounts).reduce((sum,n)=>sum+n,0):agendaCounts.kindCounts[kind]??0):"…"}</strong></button>)}</div>
          <section className={`${styles.panel} ${styles.stack}`} aria-label="Terminy z całego rejestru">
            <div className={workspaceStyles.viewHead}><div><h2>{agendaPeriod==="upcoming"?"Nadchodzące terminy":"Minione terminy"} {agendaDays} dni</h2>{agendaReady&&agendaData?<p>{agendaData.counts.total} terminów · {agendaData.counts.caseTotal} postępowań · od {displayDate(agendaData.agenda.from)} do {displayDate(agendaData.agenda.to)}</p>:<p>Liczniki obejmują cały dopasowany rejestr, niezależnie od strony.</p>}</div><button type="button" className={styles.button} onClick={()=>{setPaging(null);setDeadlineFilter("unknown");navigate("cases");}}>Postępowania bez terminu ofert</button></div>
            {currentAgendaError&&<div className={styles.alert} role="alert">{currentAgendaError} <button type="button" className={styles.button} onClick={()=>{setAgendaPaging(null);setReload(value=>value+1);}}>Wróć do pierwszej strony i odśwież</button></div>}
            {agendaPending&&<p className={styles.notice} role="status">Aktualizuję terminarz i dokładne liczniki…</p>}
            {agendaReady&&agendaData&&<>{agendaData.deadlines.length?<><TenderAgendaExport key={agendaKey} rows={agendaData.deadlines} page={agendaPageState.page} total={agendaData.counts.total} asOf={agendaData.agenda.asOf}/><AgendaRows rows={agendaData.deadlines} onSelect={selectTender} reference={Date.parse(agendaData.agenda.asOf)}/>{agendaControls}</>:<div className={styles.emptyState}><h3>Brak terminów w wybranym zakresie</h3><p>Zwiększ liczbę dni lub wybierz inne filtry. Nieustalone daty nie są wpisywane do terminarza.</p></div>}</>}
            <small className={styles.muted}>Terminy bez ustalonej daty nie występują w terminarzu. Poszczególne rodzaje dat jednego postępowania pozostają osobnymi pozycjami.</small>
          </section>
          <TenderWadiumPortfolio key={"wadium-portfolio:"+workspaceId} workspaceId={workspaceId} onSelect={selectTender}/>
        </>}
        {view==="plans"&&<><TenderPlannedInvestments workspaceId={workspaceId} userId={userId} canWrite={canWrite} profile={effectiveProfile} key={`planned-investments-${workspaceId}`}/><TenderRenewalRadar key={"renewal-radar:"+workspaceId+":"+userId} workspaceId={workspaceId} userId={userId} industries={profile.industries} onSelect={selectTender}/></>}
        {view==="scanner"&&<>
          <section className={`${styles.panel} ${styles.stack}`}><div className={workspaceStyles.viewHead}><div><h2>Skanowanie źródeł <TenderScanActivity read={scanActivity} localRunning={scannerRunning}/></h2><p>Skaner: {profile.enabled?"włączony":"wyłączony"} · {profile.sources.join(", ").toUpperCase()||"brak źródeł"} · {profile.radius_km} km</p></div><div className={styles.actions}>
            {canWrite && <button className={styles.primary} disabled={busy || !profile.enabled} type="button" onClick={() => void mutate("scan", {}, "Zakończono skan. Zakres i wynik znajdziesz w historii profilu.")}>{scannerRunning ? "Skanowanie…" : "Sprawdź źródła teraz"}</button>}
            <button className={styles.button} disabled={busy} type="button" onClick={() => { setError(""); setReload((count) => count + 1); }}>Odśwież</button>
          </div></div></section>
          <TenderSourceHealth enabled={profile.enabled} sources={profile.sources} runs={activeMetadata?.runs??[]}/>
          <Profile key={workspaceId+JSON.stringify(profile)} workspaceId={workspaceId} profile={profile} runs={activeMetadata?.runs??[]} canWrite={canSettings} busy={busy} mutate={mutate} />
          <details className={styles.auditGroup}><summary>Pokrycie źródeł, historia i harmonogramy</summary><div className={styles.stack}>
          <TenderLocalBipCoverage workspaceId={workspaceId} radius={effectiveProfile.radius_km} refreshToken={reload} key={`local-bip-${workspaceId}`}/>
          <TenderSourceHistory key={`source-history-${workspaceId}`} workspaceId={workspaceId} refreshToken={reload}/>
          <TenderOpenNexusCoverage key={`csv-coverage-${workspaceId}`} workspaceId={workspaceId} refreshToken={reload}/>
          <TenderOpenNexusCandidates key={`csv-candidates-${workspaceId}`} workspaceId={workspaceId} refreshToken={reload} industries={profile.industries} onSelect={selectTender}/>
          <TenderDeferredReview key={`deferred-${workspaceId}`} workspaceId={workspaceId} refreshToken={reload}/>
          <TenderRotationSettings key={`rotation-${workspaceId}`} workspaceId={workspaceId} areaLabel={profile.area_label} canEdit={canSettings} busy={busy} refreshToken={reload}/>
          </div></details>
          <details className={styles.auditGroup}><summary>Odzyskiwanie ogłoszeń i nieprzypisane zmiany</summary><div className={styles.stack}>
          {canWrite&&profile.enabled&&profile.sources.includes("bzp")&&<details className={styles.panel}><summary>Uzupełnij starsze ogłoszenia BZP (do 60 dni)</summary><div className={styles.stack}>
            <p className={styles.muted}>Uzupełnienie obejmuje publikacje z jednego wybranego przedziału według województwa siedziby zamawiającego, z przyszłym terminem ofert znanym z ogłoszenia lub znalezionej rewizji. Do promienia kwalifikuje się wyłącznie niezależnie ustalone miejsce robót. Skan dla Wągrowca korzysta z lokalnego prefiltra źródeł; ręczne uzupełnienie to osobny przedział wybranego województwa.</p>
            <form className={styles.toolbar} onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);const p=String(form.get("province")) as BzpProvince;const window=String(form.get("window")) as RegionalWindow;void mutate("regionalScan",{province:p,window},"Skan regionalny zakończony.");}}>
              <Field label="Województwo zamawiającego"><select name="province" defaultValue={profile.area_label.toLocaleLowerCase("pl").includes("wągrow")?"PL30":""} required><option value="" disabled>Wybierz województwo</option>{Object.entries(BZP_PROVINCES).map(([code,name])=><option key={code} value={code}>{name}</option>)}</select></Field>
              <Field label="Wiek publikacji (jedno okno)"><select name="window" defaultValue={DEFAULT_REGIONAL_WINDOW} required><option value={DEFAULT_REGIONAL_WINDOW}>{REGIONAL_WINDOWS.recent.label}</option>{(["15-30","31-60"] as const).map(group=><optgroup key={group} label={group.replace("-","–")+" dni temu"}>{Object.entries(REGIONAL_WINDOWS).filter(([,item])=>item.group===group).map(([key,item])=><option key={key} value={key}>{item.label}</option>)}</optgroup>)}</select></Field>
              <button type="submit" className={styles.primary} disabled={busy}>Uzupełnij wybrany przedział</button>
            </form>
            <p className={styles.muted}>Między skanami obowiązuje wspólna przerwa co najmniej 2 minut dla tej przestrzeni. Dany przedział i województwo uruchamia się najwyżej raz danego dnia. Wyszukuj kolejne przedziały oddzielnie tego samego dnia; pierwsze starsze okno celowo pokrywa się częściowo z ostatnimi 14 dniami, by uniknąć luk. Nowsze zmiany terminów poza badanym przedziałem mogą wymagać kolejnego skanu; sprawdzaj aktualny termin na oficjalnej karcie zamawiającego. Nie jest to komplet wszystkich platform.</p>
          </div></details>}
          <TenderUnmatchedUpdates key={`unmatched-${workspaceId}`} runs={activeMetadata?.runs??[]} canBzpRecovery={canWrite&&profile.enabled&&profile.sources.includes("bzp")} canTedRecovery={canWrite&&profile.enabled&&profile.sources.includes("ted")}/>
          {canWrite&&profile.enabled&&profile.sources.includes("bzp")&&<TenderBzpRecovery key={workspaceId+"-bzp-recovery"} workspaceId={workspaceId} onSelect={selectTender} onSaved={()=>setReload(n=>n+1)}/>}
          {canWrite&&profile.enabled&&profile.sources.includes("ted")&&<TenderTedRecovery key={"ted-recovery-"+workspaceId} workspaceId={workspaceId} onSelect={selectTender} onSaved={()=>setReload(n=>n+1)}/>}
          </div></details>
          <TenderValueSettings settings={profile} canEdit={canSettings} busy={busy} onSave={thresholds=>mutate("valueThresholds",{thresholds},"Zapisano progi.")}/>
          {canSettings&&<details className={styles.auditGroup}><summary>Ustawienia zaawansowane: firma i modele AI</summary><div className={styles.stack}>
          {canSettings&&<TenderCompanyEvidence key={"company-evidence-"+workspaceId} workspaceId={workspaceId}/>}

          {canSettings&&<TenderLocalAi key={`local-ai-${workspaceId}`}/>}
          {canSettings&&<TenderAiQuality key={`ai-quality-${workspaceId}-${userId}`} workspaceId={workspaceId} userId={userId}/>}
          </div></details>}
          {canSettings&&<TenderPublicAccess key={"public-access-"+workspaceId} workspaceId={workspaceId}/>}
        </>}
        {view==="detail"&&selected&&<section className={styles.detailPane} aria-label="Karta wybranego postępowania"><div className={styles.toolbar+" "+styles.detailToolbar}><div className={styles.actions}><button type="button" className={styles.button} aria-label={"Wróć: "+WORKSPACE_VIEWS[returnView].label} onClick={()=>navigate(returnView)}><span className={styles.controlFull}>← {WORKSPACE_VIEWS[returnView].label}</span><span className={styles.controlCompact} aria-hidden="true">← {returnView==="overview"?"Mapa":returnView==="cases"?"Lista":returnView==="plans"?"Plany":returnView==="scanner"?"Skaner":returnView==="kanban"?"Kanban":WORKSPACE_VIEWS[returnView].label}</span></button>{returnView!=="overview"&&<button type="button" className={styles.button} onClick={()=>navigate("overview")}>Mapa</button>}</div><button type="button" className={styles.button} aria-label="Zamknij kartę" onClick={()=>{if(navigate(returnView)){setSelected("");setDetail(null);}}}><span className={styles.controlFull}>Zamknij kartę</span><span className={styles.controlCompact} aria-hidden="true">Zamknij</span></button></div>{detail?.tender.id===selected?<TenderDetail detectedFacts={factsById.get(selected)} onOrganizationSaved={()=>setReload(n=>n+1)} initialView={returnView==="mentions"?"discussions":"decision"} onSelect={selectTender} now={now} key={selected} workspaceId={workspaceId} userId={userId} detail={detail} profile={effectiveProfile} onDraftChange={onDraftChange} onDraftDiscardRegister={onDraftDiscardRegister} onPdfDraftChange={onPdfDraftChange} confirmExit={confirmExit} onFeedbackClear={()=>{setNotice("");setError("");}} onEstimateSaved={(revision)=>setDetail(current=>current?.tender.id===detail.tender.id?{...current,estimates:{revision}}:current)} canWrite={canWrite} canApprove={canApprove} canSettings={canSettings} busy={busy} mutate={mutate}/>:!error&&<p className={styles.panel} role="status">Wczytuję szczegóły… <TenderActivityMark label="Odczyt szczegółów postępowania"/></p>}</section>}
      </div>
    </>}
  </main></DraftFormContext.Provider></DraftExitContext.Provider>;
}
