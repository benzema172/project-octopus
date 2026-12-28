"use client";
import {describeHistoricalDeduction} from "@/lib/tenders/historical-deduction";
import {useCallback,useEffect,useLayoutEffect,useMemo,useReducer,useRef,useState,type KeyboardEvent,type MouseEvent} from "react";
import {calculateEstimates,exportEstimateCsv,type EstimateInput,type EstimateRow,type EstimateVariant} from "@/lib/tenders/estimates";
import {parseScopeCsv,scopeTemplateHeader} from "@/lib/tenders/scope-import";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
import { compareEstimateRevisions } from "@/lib/tenders/estimate-review";
import {reviewScope} from "@/lib/tenders/scope-review";
import TenderScopeReview from "./TenderScopeReview";
import {reviewMissingCosts} from "@/lib/tenders/missing-cost-review";
import TenderPriceCredibility from "./TenderPriceCredibility";
import TenderPhysicalCostEvidence from "./TenderPhysicalCostEvidence";
import TenderQuantityEvidence from "./TenderQuantityEvidence";
import TenderTechnologyEvidence from "./TenderTechnologyEvidence";
import TenderMissingCostReview,{estimateRowAnchor} from "./TenderMissingCostReview";
import TenderSubcontractComparison from "./TenderSubcontractComparison";
import TenderSubcontractScope from "./TenderSubcontractScope";
import TenderRateHistory from "./TenderRateHistory";
import TenderRatePeek from "./TenderRatePeek";
import TenderEstimateProjectPeek from "./TenderEstimateProjectPeek";
import type {ProjectLinkController} from "./useReviewedProjectLinks";
import type {RowNavigation} from "./TenderReviewedProjectLinks";
import type {DrawingLinkSource} from "@/lib/tenders/reviewed-project-links";
import {drawingEstimateIndex,type DrawingPageEvidence} from "@/lib/tenders/drawing-estimate-links";
import {navMatchesEstimate,type CrossRowNavigation} from "../../lib/tenders/project-navigation";
import {resolveEstimateVariantTarget} from "../../lib/tenders/variant-focus";
import {collectLocalDocumentPassages} from "@/lib/tenders/local-document-semantic";
import type {ChatDocument} from "@/lib/tenders/document-chat";
import TenderPublicTariffs from "./TenderPublicTariffs";
import TenderRateArchive from "./TenderRateArchive";
import TenderLicensedRms from "./TenderLicensedRms";
import TenderPurchaseEvidence from "./TenderPurchaseEvidence";
import {materialPurchaseBasisMatches,describeMaterialPurchaseBasis} from "@/lib/tenders/material-purchase-basis";
import TenderOfferSimulator from "./TenderOfferSimulator";
import TenderHistoricalEstimateImport from "./TenderHistoricalEstimateImport";
import TenderWorkbookScope from "./TenderWorkbookScope";
import TenderPdfScope from "./TenderPdfScope";
import TenderEstimateCompletion from "./TenderEstimateCompletion";
import TenderEstimateCostStructure from "./TenderEstimateCostStructure";
import TenderEstimateBulkEdit from "./TenderEstimateBulkEdit";
import TenderContextFeedback,{type FeedbackMeta} from "./TenderContextFeedback";
import bulkStyles from "./TenderEstimateBulkEdit.module.css";
import {bulkEstimateBlock} from "../../lib/tenders/bulk-estimate-edit";
import TenderRenderPager from "./TenderRenderPager";
import {ESTIMATE_PAGE_SIZE,renderPage,exactItemPage} from "@/lib/tenders/render-window";
import {useEstimateAutosave} from "./useEstimateAutosave";
import {canonicalDraft,type LocalEstimateDraft} from "@/lib/tenders/estimate-autosave";
import {emptyDraftHistory,estimateDraftHistoryReducer,estimateHistoryShortcut,ESTIMATE_UNDO_LIMIT,type DraftUpdate} from "../../lib/tenders/estimate-draft-history";
import TenderCostRecipe from "./TenderCostRecipe";
import TenderSupplyRequests from "./TenderSupplyRequests";
import TenderMaterialDemand from "./TenderMaterialDemand";
import TenderWorkSchedule from "./TenderWorkSchedule";
import TenderCashFlow from "./TenderCashFlow";
import TenderCostSensitivity from "./TenderCostSensitivity";
import TenderTechnicalAlternatives from "./TenderTechnicalAlternatives";
import {costRecipeMatches,describeCostRecipe} from "@/lib/tenders/cost-recipe";
import TenderEquipmentPlan from "./TenderEquipmentPlan";
import TenderDewateringPlan from "./TenderDewateringPlan";
import {dewateringPlanMatches,describeDewateringPlan} from "@/lib/tenders/dewatering-plan";
import TenderTransportPlan from "./TenderTransportPlan";
import TenderSoilBalance from "./TenderSoilBalance";
import {soilBalanceMatches,describeSoilBalance} from "@/lib/tenders/soil-balance";
import {transportPlanMatches,describeTransportPlan} from "@/lib/tenders/transport-plan";
import {equipmentPlanMatches,describeEquipmentPlan} from "@/lib/tenders/equipment-plan";

const V=[["boq","Według przedmiaru"],["design","Według projektu"],["full","Pełny zakres"]] as const;
const VARIANT_SHORT={boq:"Przedmiar",design:"Projekt",full:"FULL"} as const;
const S={boq:"Przedmiar",design:"Projekt",added:"Uzupełnienie"};
const COST=[["material","Materiał (zł)"],["labor_hours","Robocizna (r-g)"],["equipment","Sprzęt (zł)"],["transport","Transport (zł)"],["disposal","Wywóz i utylizacja (zł)"],["other","Inne (zł)"]] as const;
const emptyCosts={material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,pricing_state:"pending" as const};
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
const display=(n:number|null|undefined)=>n==null?"Brak wyceny":money.format(n);
const signed=(n:number|null)=>n==null?"Nieustalone":(n>0?"+":"")+money.format(n);
const quantity=(n:number|null,u:string|null)=>n==null?"—":n.toLocaleString("pl-PL")+(u?" "+u:"");
type Props={supply?:{checklist:unknown;revision:number;pending:number;busy:boolean;now:number;canReply:boolean;canPlan:boolean;onPlan:(review:unknown)=>Promise<boolean>;onSave:(review:unknown)=>Promise<boolean>;onReply:(id:string,review:unknown)=>Promise<boolean>};workspaceId:string;userId:string;tenderId:string;caseExternalId?:string|null;caseProcedureUrl?:string|null;canWrite:boolean;drawingPages?:DrawingPageEvidence[];documentKey?:string;projectMap?:ProjectLinkController;targetRow?:RowNavigation|null;onDrawing?:(source:DrawingLinkSource)=>void;onCrossSource?:(nav:CrossRowNavigation)=>void;documents?:readonly ChatDocument[];documentHistory?:{total:number|null;partial:boolean};onDocument?:(id:string)=>void;onSaved?:(revision:number)=>void;onDraftChange?:(dirty:boolean)=>void;onDraftDiscardRegister?:(fn:(()=>void)|null)=>void};

export default function TenderEstimate({workspaceId,userId,tenderId,caseExternalId,caseProcedureUrl,canWrite,onSaved,onDraftChange,onDraftDiscardRegister,drawingPages,documentKey,documents,documentHistory,onDocument,projectMap,targetRow,onDrawing,onCrossSource,supply}:Props){
  const [draftHistory,dispatchDraft]=useReducer(estimateDraftHistoryReducer,emptyDraftHistory);
  const draft=draftHistory.draft;
  const setDraft=useCallback((next:DraftUpdate)=>dispatchDraft({type:"edit",next}),[]);
  const resetDraft=useCallback((snapshot:EstimateInput|null)=>dispatchDraft({type:"reset",draft:snapshot}),[]);
  const [saved,setSaved]=useState<EstimateInput|null>(null);
  const [prior,setPrior]=useState<EstimateInput|null>(null);
  const [row,setRow]=useState<EstimateRow|null>(null);
  const [scope,setScope]=useState("");
  const [scopeSource,setScopeSource]=useState<""|"boq"|"design">("");
  const [preview,setPreview]=useState<ReturnType<typeof parseScopeCsv>|null>(null);
  const [importIndex,setImportIndex]=useState<number|null>(null);
  const [acceptCosts,setAcceptCosts]=useState(false);
  const [tab,setTabRaw]=useState<EstimateVariant>(()=>targetRow?(targetRow.variants.includes("full")?"full":targetRow.variants.includes("boq")?"boq":"design"):"full");
  const [bulkMode,setBulkMode]=useState<EstimateVariant|null>(null);
  const [bulkSelected,setBulkSelected]=useState<string[]>([]);
  const bulkActive=bulkMode===tab&&canWrite&&!row;
  const closeBulk=()=>{setBulkMode(null);setBulkSelected([]);};
  const setTab=(next:EstimateVariant)=>{if(next!==tab){closeBulk();setLocalFocus(null);setRowWindow({variant:next,page:0,externalKey:targetKey,jumpKey:variantJump?.sequence??0});}setTabRaw(next);};
  const selectedVariantRow=useRef<string|null>(null);
  const [variantJump,setVariantJump]=useState<{id:string;variant:EstimateVariant;sequence:number}|null>(null);
  const jumpSequence=useRef(0);
  const consumedVariantJump=useRef<typeof variantJump>(null);
  const [rowWindow,setRowWindow]=useState<{variant:EstimateVariant;page:number;externalKey:string;jumpKey:number}|null>(null);
  const [localFocus,setLocalFocus]=useState<{id:string;variant:EstimateVariant}|null>(null);
  const priorLocalFocus=useRef<typeof localFocus>(null);
  const [reload,setReload]=useState(0);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [conflict,setConflict]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNoticeText]=useState(""),[noticeMeta,setNoticeMeta]=useState<FeedbackMeta|null>(null);
  const setNotice=(message:string,meta?:FeedbackMeta)=>{setNoticeText(message);setNoticeMeta(meta??null);};
  const endpoint="/api/company/tenders";
  const query=new URLSearchParams({workspaceId,tenderId}).toString();
  const dirty=draft!==saved;
  const unsaved=dirty||!!row||!!scope.trim()||saving;
  const localDirty=dirty||!!row||!!scope.trim();
  const localPayload=useMemo<LocalEstimateDraft|null>(()=>draft?{estimate:draft,row,scope,scopeSource,acceptCosts,tab}:null,[draft,row,scope,scopeSource,acceptCosts,tab]);
  const autosave=useEstimateAutosave({workspaceId,userId,tenderId,enabled:canWrite&&!loading,saved,payload:localPayload,dirty:localDirty});
  const {discardOwned}=autosave;
  useLayoutEffect(()=>{onDraftDiscardRegister?.(discardOwned);return()=>onDraftDiscardRegister?.(null);},[onDraftDiscardRegister,discardOwned]);
  function restoreLocal(value:LocalEstimateDraft){
    closeBulk();setVariantJump(null);if(!saved||canonicalDraft(value.estimate)!==canonicalDraft(saved))setDraft(value.estimate);setRow(value.row);setScope(value.scope);setScopeSource(value.scopeSource);setAcceptCosts(value.acceptCosts);setTab(value.tab);setPreview(null);setImportIndex(null);
  }
  function exportLocal(raw:string){
    const url=URL.createObjectURL(new Blob([raw],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="TenderLoop-szkic-lokalny.json";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  // Synchronously publish editor changes before another navigation click.
  useLayoutEffect(()=>{onDraftChange?.(unsaved);return()=>onDraftChange?.(false);},[unsaved,onDraftChange]);
  useEffect(()=>{if(!unsaved)return;const protect=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",protect);return()=>window.removeEventListener("beforeunload",protect);},[unsaved]);
  useEffect(()=>{
    const controller=new AbortController();
    fetch(`${endpoint}?${query}&format=estimate`,{signal:controller.signal,cache:"no-store"}).then(async response=>{
      const data=await response.json();
      if(!response.ok||!("estimates" in data)) throw new Error(data.error||"Nie udało się odczytać kosztorysu.");
      if(controller.signal.aborted)return;
      const snapshot:EstimateInput=data.estimates??{rows:[],overhead:0,profit:0,labor_rate:30,revision:0};
      setSaved(snapshot);resetDraft(snapshot);setPrior(data.previousEstimate??null);setConflict(false);
    }).catch((e:unknown)=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Błąd odczytu.");})
    .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[query,reload,resetDraft]);
  const passages=useMemo(()=>collectLocalDocumentPassages(documents??[]),[documents]);
  const scrolledTarget=useRef<RowNavigation|null>(null);
  const targetCross=targetRow?.cross,crossValid=useMemo(()=>!targetCross||!!saved&&navMatchesEstimate(targetCross,drawingEstimateIndex(saved),documentKey??""),[targetCross,saved,documentKey]);
  const rows=useMemo(()=>draft?.rows.filter(item=>item.applies_to.includes(tab))??[],[draft?.rows,tab]);
  const targetKey=targetRow?JSON.stringify(targetRow):"";
  const externalPage=targetRow&&crossValid&&rowWindow?.externalKey!==targetKey?exactItemPage(rows,targetRow.id,ESTIMATE_PAGE_SIZE):null;
  const jumpPage=variantJump&&variantJump.variant===tab&&rowWindow?.jumpKey!==variantJump.sequence?exactItemPage(rows,variantJump.id,ESTIMATE_PAGE_SIZE):null;
  const requestedPage=jumpPage??externalPage??(rowWindow?.variant===tab?rowWindow.page:0);
  const rendered=renderPage(rows,requestedPage,ESTIMATE_PAGE_SIZE);
  const selectRowPage=(page:number)=>{setRowWindow({variant:tab,page,externalKey:targetKey,jumpKey:variantJump?.sequence??0});setVariantJump(null);setLocalFocus(null);};
  const jumpToRow=(id:string)=>{const page=exactItemPage(rows,id,ESTIMATE_PAGE_SIZE);if(page===null)return;setRowWindow({variant:tab,page,externalKey:targetKey,jumpKey:variantJump?.sequence??0});setVariantJump(null);setLocalFocus({id,variant:tab});};
  function onRowAnchor(e:MouseEvent<HTMLElement>){
    const target=e.target;if(!(target instanceof Element))return;
    const link=target.closest<HTMLAnchorElement>('a[href^="#tender-estimate-row-"]');if(!link)return;
    const id=rows.find(item=>"#"+estimateRowAnchor(item.id)===link.getAttribute("href"))?.id;if(!id)return;
    e.preventDefault();jumpToRow(id);
  }
  useEffect(()=>{
    if(loading||!localFocus||localFocus.variant!==tab||priorLocalFocus.current===localFocus)return;
    const frame=requestAnimationFrame(()=>{const target=document.getElementById(estimateRowAnchor(localFocus.id));if(target){target.focus({preventScroll:true});target.scrollIntoView({block:"start"});priorLocalFocus.current=localFocus;}});
    return()=>cancelAnimationFrame(frame);
  },[loading,localFocus,tab,rendered.page]);
  const mobileOverview=useRef(false);
  useEffect(()=>{if(loading||!draft||targetRow||mobileOverview.current||!window.matchMedia("(max-width:720px)").matches)return;const frame=requestAnimationFrame(()=>{const section=document.querySelector('section[aria-label="Kosztorys przetargu"]');if(section){section.scrollIntoView({block:"start",behavior:"auto"});mobileOverview.current=true;}});return()=>cancelAnimationFrame(frame);},[loading,draft,targetRow]);
  useEffect(()=>{if(!loading&&draft&&targetRow&&crossValid&&scrolledTarget.current!==targetRow){const e=document.getElementById(estimateRowAnchor(targetRow.id));if(e){e.focus({preventScroll:true});e.scrollIntoView({block:"start"});scrolledTarget.current=targetRow;}}},[loading,draft,targetRow,crossValid,rendered.page]);
  const variantTarget=variantJump&&variantJump.variant===tab?resolveEstimateVariantTarget(draft?.rows??[],tab,variantJump.id):{state:"none" as const};
  const variantTargetId=variantTarget.state==="present"?variantTarget.id:null;
  const rememberVariantRow=(id:string)=>{selectedVariantRow.current=id;};
  const switchVariant=(next:EstimateVariant,explicit?:string)=>{
    if(next===tab||loading||saving)return;
    const preferred=explicit??(row?(draft?.rows.some(r=>r.id===row.id)?row.id:null):selectedVariantRow.current);
    if(preferred){selectedVariantRow.current=preferred;setVariantJump({id:preferred,variant:next,sequence:++jumpSequence.current});}else setVariantJump(null);
    setTab(next);
  };
  useEffect(()=>{
    if(loading||row||!variantJump||variantJump.variant!==tab||!variantTargetId||consumedVariantJump.current===variantJump)return;
    const frame=requestAnimationFrame(()=>{if(selectedVariantRow.current!==variantJump.id){consumedVariantJump.current=variantJump;return;}const target=document.getElementById(estimateRowAnchor(variantTargetId));if(target){target.focus({preventScroll:true});target.scrollIntoView({block:"start",inline:"nearest"});consumedVariantJump.current=variantJump;}});
    return()=>cancelAnimationFrame(frame);
  },[loading,row,variantJump,tab,variantTargetId,rendered.page]);
  const editingRowId=row?.id;
  useEffect(()=>{if(editingRowId){const editor=document.getElementById("tender-estimate-row-editor");editor?.focus({preventScroll:true});editor?.scrollIntoView({block:"start"});}},[editingRowId]);
  const working=useMemo(()=>draft?{...draft,scope_checks:draft.scope_checks??{}}:null,[draft]);
  const result=useMemo(()=>working?calculateEstimates(working):null,[working]);
  const comparisonBase=dirty?saved:prior;
  const comparison=useMemo(()=>working&&comparisonBase&&(comparisonBase.revision??0)>0?compareEstimateRevisions(comparisonBase,working):null,[working,comparisonBase]);
  const scopeChecks=useMemo(()=>reviewScope(draft?.rows??[],result?.variants.full.rows??[],draft?.scope_checks),[draft,result]);
  const missingCosts=useMemo(()=>reviewMissingCosts(draft?.rows??[],result?.variants.full.rows??[]),[draft,result]);
  const linkedSoils=row?[row,...(draft?.rows??[]).filter(r=>r.id!==row.id)].flatMap(r=>r.soil_balance?.exportMode==="transport_plan"&&r.soil_balance.exportRowId===row.id&&soilBalanceMatches(r.soil_balance,r.quantity,r.unit.trim())?[r.soil_balance]:[]):[];
  const view=result?.variants[tab];
  const bulkSelectedSet=useMemo(()=>new Set(bulkSelected),[bulkSelected]);
  const bulkBlocks=useMemo(()=>bulkActive?new Map(rows.map(item=>[item.id,bulkEstimateBlock(item)])):new Map<string,string|null>(),[rows,bulkActive]);
  const unresolvedScope=useMemo(()=>draft?.rows.filter(item=>!item.applies_to.includes("full")&&!item.full_scope_note?.trim())??[],[draft?.rows]);
  const lineCosts=useMemo(()=>new Map(view?.rows.map(line=>[line.row.id,line.lineCost])),[view]);
  const unitCosts=useMemo(()=>new Map(view?.rows.map(line=>[line.row.id,line.unitCost])),[view]);
  const changes=comparison?.[tab];
  const [costStructureOpen,setCostStructureOpen]=useState(false);
  const [compareMounted,setCompareMounted]=useState(false);
  const [changePage,setChangePage]=useState(0),[unresolvedPage,setUnresolvedPage]=useState(0),[previewPage,setPreviewPage]=useState(0);
  const changeWindow=useMemo(()=>renderPage(changes?.rows??[],changePage,ESTIMATE_PAGE_SIZE),[changes?.rows,changePage]);
  const unresolvedWindow=useMemo(()=>renderPage(unresolvedScope,unresolvedPage,ESTIMATE_PAGE_SIZE),[unresolvedScope,unresolvedPage]);
  const previewWindow=useMemo(()=>renderPage(preview?.rows??[],previewPage,ESTIMATE_PAGE_SIZE),[preview?.rows,previewPage]);

  async function save(){
    if(!working||!dirty||saving||conflict||row||!canWrite)return;
    setSaving(true);setError("");setNotice("");
    let revision:number|undefined;
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({workspaceId,tenderId,action:"saveEstimate",estimate:working})});
      const data=await response.json();
      if(response.status===409){if(!data.error||/nowszą wersję|konflikt wersji/i.test(data.error))setConflict(true);throw new Error(data.error||"Konflikt wersji. Pobierz robocze CSV przed ponownym wczytaniem.");}
      if(!response.ok)throw new Error(data.error||"Nie udało się zapisać.");
      if(!Number.isSafeInteger(data.revision)){setConflict(true);throw new Error("Serwer nie zwrócił rewizji. Wczytaj zapisaną wersję.");}
      revision=data.revision;
      const next={...working,revision};
      discardOwned();setPrior(saved&&(saved.revision??0)>0?saved:null);setSaved(next);resetDraft(next);setNotice("Kosztorys zapisany.",{context:"Zapisana rewizja "+revision,anchor:document.getElementById("tender-estimate-header")});
    }catch(e){setError(e instanceof Error?e.message:"Błąd zapisu.");}
    finally{setSaving(false);}
    if(revision!==undefined)onSaved?.(revision);
  }
  function csv(){
    if(!working||!rows.length)return;
    const url=URL.createObjectURL(new Blob([exportEstimateCsv(working,tab)],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download=`TenderLoop-${tab}-${dirty?"roboczy":"zapisany"}.csv`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const historyEnabled=canWrite&&!loading&&!saving&&!row&&!bulkActive;
  const canUndo=historyEnabled&&draftHistory.past.length>0,canRedo=historyEnabled&&draftHistory.future.length>0;
  function changeHistory(action:"undo"|"redo"){
    if(action==="undo"?!canUndo:!canRedo)return false;
    setVariantJump(null);dispatchDraft({type:action});setNotice(action==="undo"?"Cofnięto zmianę roboczą.":"Ponowiono zmianę roboczą.",{context:"Wersja robocza · historia zmian",anchor:document.getElementById("tender-estimate-header")});return true;
  }
  function historyKey(event:KeyboardEvent<HTMLElement>){
    const target=event.target;
    if(!(target instanceof Element)||!event.currentTarget.contains(target))return;
    const action=estimateHistoryShortcut({key:event.key,ctrlKey:event.ctrlKey,metaKey:event.metaKey,altKey:event.altKey,shiftKey:event.shiftKey,repeat:event.repeat,isComposing:event.nativeEvent.isComposing,defaultPrevented:event.defaultPrevented,editable:!!target.closest("input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=combobox]")});
    if(action&&changeHistory(action)){event.preventDefault();event.stopPropagation();}
  }
  return <section className={`${base.shell} ${base.panel}`} aria-label="Kosztorys przetargu" aria-busy={loading||saving} onKeyDown={historyKey} onClickCapture={onRowAnchor}>
    {!loading&&targetCross&&!crossValid&&<p role="alert" className={base.notice}>Powiązanie dotyczy innej rewizji, innego zestawu dokumentów lub zmienionej pozycji. Nie otwarto jej jako aktualnej.</p>}
    <div id="tender-estimate-header" tabIndex={-1} className={base.toolbar+" "+s.compactHeader}><div><h2>Kosztorys</h2><p className={s.estimateIntro}>Trzy warianty · koszty bezpośrednie netto · narzut i zysk osobno.</p></div>
      <div className={base.actions}>
        <button type="button" className={base.button} aria-label="Wczytaj ponownie" disabled={loading||saving} onClick={()=>{if(unsaved&&!window.confirm("Odrzucić niezapisane zmiany?"))return;discardOwned();closeBulk();setLoading(true);setRow(null);setScope("");setScopeSource("");setPreview(null);setImportIndex(null);setAcceptCosts(false);setError("");setNotice("");setReload(n=>n+1);}}><span className={base.controlFull}>Wczytaj ponownie</span><span className={base.controlCompact} aria-hidden="true">Odśwież</span></button>
        {canWrite&&(draftHistory.past.length>0||draftHistory.future.length>0)&&<div role="group" aria-label="Historia zmian roboczych" className={s.historyActions} title={"Do "+ESTIMATE_UNDO_LIMIT+" ostatnich zmian tylko w tej sesji"}><button type="button" className={base.button} aria-label="Cofnij zmianę roboczą" aria-keyshortcuts="Control+z Meta+z" disabled={!canUndo} onClick={()=>changeHistory("undo")}>↶ Cofnij</button><button type="button" className={base.button} aria-label="Ponów zmianę roboczą" aria-keyshortcuts="Control+Shift+z Meta+Shift+z Control+y" disabled={!canRedo} onClick={()=>changeHistory("redo")}>↷ Ponów</button></div>}
        {canWrite&&<button type="button" className={base.primary} aria-label="Zapisz kosztorys" disabled={loading||saving||!dirty||!!row||conflict} onClick={save}><span className={base.controlFull}>Zapisz kosztorys</span><span className={base.controlCompact} aria-hidden="true">Zapisz</span></button>}
      </div>
    </div>
    {canWrite&&autosave.state.phase!=="idle"&&<div className={s.localDraft} data-draft-state={autosave.state.phase} aria-label="Lokalny zapis szkicu">
      <span role="status">{autosave.state.phase==="saved"?"✓ Szkic lokalny · "+new Date(autosave.state.at??0).toLocaleTimeString("pl-PL",{hour:"2-digit",minute:"2-digit"}):autosave.state.phase==="pending"?"Zapis lokalny…":autosave.state.phase==="error"?autosave.state.message:autosave.state.candidate?.matching?"Znaleziono lokalny szkic z tej rewizji.":"Lokalny szkic z innej rewizji. Nie można go przywrócić automatycznie."}</span>
      {autosave.state.phase==="candidate"&&autosave.state.candidate&&<><small>{new Date(autosave.state.candidate.record.updatedAt).toLocaleString("pl-PL")}{!autosave.state.candidate.payload?" · Szkic zawiera niekompletne dane lub nie można go odczytać.":localDirty?" · Najpierw zapisz bieżące zmiany.":""}</small><div className={base.actions}>
        <button type="button" className={base.button} disabled={!autosave.state.candidate.matching||!autosave.state.candidate.payload||localDirty||saving} onClick={()=>void autosave.restore(restoreLocal)}>Przywróć szkic</button>
        {autosave.state.candidate.raw!==null&&<button type="button" className={base.button} onClick={()=>exportLocal(autosave.state.candidate!.raw!)}>Pobierz szkic JSON</button>}
        <button type="button" className={base.button} onClick={()=>{if(window.confirm("Usunąć lokalny szkic tej wyceny?"))autosave.discardCandidate();}}>Usuń szkic</button>
      </div></>}
      <small>Wyłącznie w tej przeglądarce. Nie jest zapisem na serwerze.</small>
    </div>}
    {error&&<TenderContextFeedback message={error+(conflict?" Niezapisane pozycje możesz pobrać w CSV.":"")} tone="error" meta={{context:conflict?"Konflikt rewizji kosztorysu":"Kosztorys · odczyt lub zapis"}} onDismiss={conflict?undefined:()=>setError("")}/>}
    {notice&&<TenderContextFeedback message={notice} tone="success" meta={noticeMeta??{context:"Wersja robocza kosztorysu"}} onDismiss={()=>setNotice("")}/>}
    {loading&&<p role="status">Wczytywanie kosztorysu…</p>}
    {!loading&&draft&&<><div className={s.variantGrid} role="group" aria-label="Wariant kosztorysu">{V.map(([key,label])=><button type="button" key={key} className={s.variant} data-variant={key} aria-pressed={tab===key} disabled={saving} onClick={()=>switchVariant(key)}><strong>{label}</strong><span className={s.cardTotal}>{display(result?.variants[key].directCost)}</span><small>{draft.rows.filter(item=>item.applies_to.includes(key)).length} poz. · <span className={s.pendingFullLabel}>{result?.variants[key].pendingRows.length??0} bez potwierdzonej ceny</span><span className={s.pendingShortLabel}>{result?.variants[key].pendingRows.length??0} do wyceny</span></small><span className={s.cardOffer}>Oferta netto: {display(result?.variants[key].total)}</span></button>)}</div>
    {variantTarget.state!=="none"&&<p className={s.variantStatus} role="status">{variantTarget.state==="present"?<>Pozycja zachowana: <strong>{variantTarget.label}</strong>. {row&&"Edycja pozostaje otwarta."}</>:variantTarget.state==="absent"?<>Pozycja <strong>{variantTarget.label}</strong> nie należy do wybranego wariantu. {row&&"Edycja pozostaje otwarta. "}Wróć do wariantu, który ją zawiera.</>:<>Nie ma już jednoznacznej pozycji w roboczej wycenie. Nie przeniesiono fokusu do innej pozycji.</>}</p>}
    <details className={s.editor}><summary><strong>Stawka, narzut, zysk i symulacja oferty</strong><small> · {draft.labor_rate.toLocaleString("pl-PL")} zł/r-g · narzut {draft.overhead}% · zysk {draft.profit}%</small></summary><div className={s.groupBody}>
<div className={s.grid}>{([["labor_rate","Stawka robocizny (zł/r-g)"],["overhead","Narzut (%)"],["profit","Zysk (%)"]] as const).map(([k,label])=><label key={k} className={base.field}>{label}<input type="number" step="any" min={0} value={draft[k]} disabled={!canWrite||saving} onChange={event=>{const n=Number(event.target.value);if(Number.isFinite(n)&&n>=0)setDraft({...draft,[k]:n,scope_checks:k==="labor_rate"&&n!==draft.labor_rate?{}:draft.scope_checks});}}/></label>)}</div>
    <p className={base.muted}>Narzut od kosztu bezpośredniego, zysk od kosztu bezpośredniego powiększonego o narzut.</p>
    {result&&<TenderOfferSimulator key={`simulator-${tenderId}`} result={result} estimateOverhead={draft.overhead} estimateProfit={draft.profit} dirty={dirty}/>}
    </div></details>
    {working&&<TenderEstimateCompletion input={working} dirty={dirty} editable={canWrite&&!saving&&!row} onChange={setDraft} onEdit={id=>{const selected=draft.rows.find(item=>item.id===id);if(!selected)return;setTab(V.find(([key])=>selected.applies_to.includes(key))?.[0]??"full");setAcceptCosts(selected.pricing_state==="confirmed");setRow(selected);}}/>}
    {view&&<><div className={base.summary}>{([["Koszt bezpośredni",view.directCost],["Narzut",view.overheadAmount],["Zysk",view.profitAmount],["Suma netto",view.total]] as const).map(([label,n])=><div key={label}><small>{label}</small><strong>{display(n)}</strong></div>)}</div>
      {(view.issues.length>0||view.rows.some(line=>line.lineCost===0))&&<div className={base.notice}><strong>{view.total==null?"Niepełny wariant":"Wycena wymaga sprawdzenia"}</strong>{view.total==null&&view.pricedSubtotal>0&&<p>Poprawnie wycenione pozycje: {display(view.pricedSubtotal)}. To nie jest suma wariantu.</p>}{view.rows.some(line=>line.lineCost===0)&&<p>Sprawdź, czy pozycje z kosztem 0 zł są zamierzone.</p>}{view.issues.length>0&&<ul>{view.issues.slice(0,8).map((issue,i)=><li key={i}>{issue.message}</li>)}{view.issues.length>8&&<li>Pełna lista w CSV.</li>}</ul>}</div>}
      {view.pendingRows.length>0&&<div className={s.pendingNotice} role="status"><strong>{view.pendingRows.length} pozycji do uzupełnienia</strong><p>Nie wliczono ich do sumy; zapisz roboczy zakres, a następnie potwierdź wszystkie składniki cen. Dopiero wtedy powstanie pełna wycena.</p></div>}
      {result&&<details className={s.editor} open={costStructureOpen} onToggle={e=>{if(e.target===e.currentTarget)setCostStructureOpen(e.currentTarget.open);}}><summary>Struktura kosztów bezpośrednich {view.directCost===null?"· tylko wycenione pozycje":""}</summary>{costStructureOpen&&<TenderEstimateCostStructure result={result} variant={tab} laborRate={draft.labor_rate} rows={rows}/>}</details>}
      {changes&&<details className={s.editor} onToggle={e=>{if(e.currentTarget.open)setCompareMounted(true);}}><summary><strong>Porównaj z rewizją {comparisonBase?.revision} · {changes.rows.length} zmienionych pozycji</strong></summary>{compareMounted&&<><p className={base.muted}>{dirty?"Wersja robocza względem ostatnio zapisanej.":"Dwie ostatnie zapisane rewizje."} Nieporównywalne ceny pozostają nieustalone. Stawka r-g: {comparisonBase?.labor_rate} → {draft.labor_rate} zł; narzut {comparisonBase?.overhead} → {draft.overhead}%; zysk {comparisonBase?.profit} → {draft.profit}%.</p><div className={s.grid}><div className={s.costTile}><small>Zmiana kosztów bezpośrednich</small><strong>{signed(changes.directDelta)}</strong></div><div className={s.costTile}><small>Zmiana oferty netto</small><strong>{signed(changes.offerDelta)}</strong></div></div>{changes.rows.length>0&&<><TenderRenderPager label="Strony różnic rewizji" {...changeWindow} size={ESTIMATE_PAGE_SIZE} onPage={setChangePage}/><div className={s.wrap} tabIndex={0} role="region" aria-label="Różnice pozycji między rewizjami"><table className={s.table}><thead><tr><th>Pozycja</th><th>Zmiana</th><th>Obmiar przed → po</th><th>Netto/j.m. przed → po</th><th>Wartość przed → po</th><th>Różnica</th></tr></thead><tbody>{changeWindow.items.map(item=><tr key={item.id}><th scope="row">{item.label}</th><td><span className={s.changeChip} data-kind={item.kind}>{item.kind}</span><small>{item.changes.join(" · ")}</small></td><td>{quantity(item.beforeQuantity,item.beforeUnit)} → {quantity(item.afterQuantity,item.afterUnit)}</td><td>{display(item.beforeUnitCost)} → {display(item.afterUnitCost)}</td><td>{display(item.beforeCost)} → {display(item.afterCost)}</td><td>{signed(item.delta)}</td></tr>)}</tbody></table></div></>}</>}</details>}</>}
    {tab==="full"&&unresolvedScope.length>0&&<details className={s.pendingNotice} open><summary><strong>{unresolvedScope.length} pozycji bez rozstrzygnięcia w pełnym zakresie</strong></summary><p>Każda pozycja z projektu lub przedmiaru musi być ujęta albo uzasadniona (np. zastąpiona innym obmiarem, aby nie dublować robót). Nie dodajemy jej automatycznie podwójnie.</p><TenderRenderPager label="Strony nierozstrzygniętego zakresu" {...unresolvedWindow} size={ESTIMATE_PAGE_SIZE} onPage={setUnresolvedPage}/>{unresolvedWindow.items.map(item=><div key={item.id} className={base.toolbar}><span><span className={s[item.source]}>{S[item.source]}</span> {item.label} · {item.quantity} {item.unit}</span>{canWrite&&<button type="button" className={base.button} disabled={!!row||saving||bulkActive||!!item.historical_deduction} onClick={()=>{setAcceptCosts(item.pricing_state==="confirmed"||(item.pricing_state===undefined&&COST.some(([k])=>item[k]>0)));setRow(item);}}>Rozstrzygnij</button>}</div>)}</details>}
    {tab==="full"&&(saved?.revision??0)>0&&saved?.scope_checks===undefined&&<p className={base.muted}>Ta wcześniejsza rewizja nie zawierała kontroli kompletności. Zapisane pliki zachowują historię; nowa wycena musi przejść kontrolę.</p>}
    {tab==="full"&&<TenderSubcontractScope input={{rows:draft.rows}}/>}
    {tab==="full"&&<TenderScopeReview checks={scopeChecks} priced={result?.variants.full.rows??[]} editable={canWrite&&!saving} onSave={(key,decision)=>setDraft({...draft,scope_checks:{...draft.scope_checks,[key]:decision}})}/>}
    {tab==="full"&&<TenderMissingCostReview {...missingCosts}><TenderTechnologyEvidence documents={documents??[]} history={documentHistory} rows={draft.rows} priced={result?.variants.full.rows??[]} onDocument={onDocument} navigationDisabled={!!row||saving}/><TenderQuantityEvidence documents={documents??[]} history={documentHistory} rows={draft.rows} onDocument={onDocument} navigationDisabled={!!row||saving}/><TenderPhysicalCostEvidence rows={draft.rows} priced={result?.variants.full.rows??[]} disabled={!!row||saving}/><TenderPriceCredibility rows={draft.rows} priced={result?.variants.full.rows??[]} disabled={!!row||saving}/></TenderMissingCostReview>}
    <div id="tender-estimate-worklist-toolbar" className={base.toolbar}><div className={base.actions}>
      {canWrite&&<button type="button" className={base.button} disabled={!!row||saving||bulkActive} onClick={()=>{const source=tab==="full"?"added":tab;setAcceptCosts(false);setRow({id:crypto.randomUUID(),label:"",unit:"",quantity:0,source,applies_to:[tab],...emptyCosts});}}>Dodaj pozycję</button>}
      {canWrite&&<button type="button" className={base.button} aria-pressed={bulkActive} disabled={!!row||saving||!rows.length} onClick={()=>{if(bulkActive)closeBulk();else {setBulkMode(tab);setBulkSelected([]);}}}>Edycja zbiorcza</button>}
      <button type="button" className={base.button} disabled={!rows.length} onClick={csv}>Pobierz CSV do Excela</button>
      {(saved?.revision??0)>0&&<a className={base.button} href={`${endpoint}?${query}&format=xlsx`} download>Pobierz XLSX (zapisana wersja)</a>}</div><small>{dirty?"Niezapisane zmiany":saved?.revision?`Zapisana wersja: ${saved.revision}`:"Brak zapisanej wersji"}</small></div>
    {bulkActive&&<TenderEstimateBulkEdit draft={draft} variant={tab} rows={rows} selected={bulkSelected} disabled={saving} onSelect={setBulkSelected} onClose={closeBulk} onApply={(before,next)=>{if(!canWrite||saving||row||!bulkActive||draft!==before)return false;setDraft(current=>current===before?next:current);setNotice("Zastosowano edycję zbiorczą do wersji roboczej. Zapisz kosztorys oddzielnie.",{context:"Wersja robocza · edycja zbiorcza",anchor:document.getElementById("tender-estimate-worklist-toolbar")});closeBulk();return true;}}/>}
    {row&&canWrite&&<form id="tender-estimate-row-editor" tabIndex={-1} aria-label="Edycja pozycji kosztorysu" className={s.editor} onSubmit={event=>{event.preventDefault();if(!row.label.trim()||!row.unit.trim()||!row.applies_to.length||(row.cost_recipe&&!costRecipeMatches(row.cost_recipe,{...row,label:row.label.trim(),unit:row.unit.trim()}))||(row.material_purchase_basis&&!materialPurchaseBasisMatches(row.material_purchase_basis,{...row,label:row.label.trim(),unit:row.unit.trim()}))||(row.equipment_plan&&!equipmentPlanMatches(row.equipment_plan,row.quantity,row.unit.trim(),row.equipment))||(row.transport_plan&&!transportPlanMatches(row.transport_plan,row.quantity,row.unit.trim(),row.transport,row.disposal))||(row.soil_balance&&!soilBalanceMatches(row.soil_balance,row.quantity,row.unit.trim()))||(row.dewatering_plan&&!dewateringPlanMatches(row.dewatering_plan,row.quantity,row.unit.trim(),row.equipment,row.labor_hours,row.other)))return;const next:EstimateRow={...row,label:row.label.trim(),unit:row.unit.trim(),pricing_state:acceptCosts?"confirmed":"pending",full_scope_note:row.applies_to.includes("full")?null:row.full_scope_note?.trim()||null};const old=draft.rows.find(item=>item.id===row.id);const fullChanged=(next.applies_to.includes("full")||old?.applies_to.includes("full"))&&JSON.stringify(old)!==JSON.stringify(next);const nextRows=old?draft.rows.map(item=>item.id===row.id?next:item):[...draft.rows,next];setDraft({...draft,scope_checks:fullChanged?{}:draft.scope_checks,rows:nextRows});const nextVariant=next.applies_to.includes(tab)?tab:V.find(([key])=>next.applies_to.includes(key))?.[0]??"full";if(nextVariant!==tab)setTab(nextVariant);const nextPage=exactItemPage(nextRows.filter(item=>item.applies_to.includes(nextVariant)),next.id,ESTIMATE_PAGE_SIZE);if(nextPage!==null){setRowWindow({variant:nextVariant,page:nextPage,externalKey:targetKey,jumpKey:variantJump?.sequence??0});setVariantJump(null);setLocalFocus({id:next.id,variant:nextVariant});}if(importIndex!==null){if(preview?.rows.length===1){setPreview(null);setScope("");setScopeSource("");}else setPreview(current=>current?{...current,rows:current.rows.filter((_,index)=>index!==importIndex)}:null);}setImportIndex(null);setAcceptCosts(false);setRow(null);setNotice("");}}>
      <h3>Pozycja kosztorysu</h3><div className={base.grid}>
      {([["label","Nazwa"],["unit","Jednostka"],["reference","Odwołanie: dokument, pozycja, rysunek, strona"],["document_revision","Wersja / data dokumentu"],["price_reference","Źródło i data ceny (np. oferta dostawcy)"],["note","Uwagi i założenia"]] as const).map(([key,label])=><label className={base.field} key={key}>{label}<input required={key==="label"||key==="unit"} value={row[key]??""} onChange={e=>{setAcceptCosts(false);setRow({...row,[key]:e.target.value});}}/></label>)}
      <label className={base.field}>Źródło<select value={row.source} onChange={e=>{setAcceptCosts(false);const source=e.target.value as EstimateRow["source"];setRow({...row,source,applies_to:[source==="added"?"full":source]});}}>{Object.entries(S).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label className={base.field}>Ilość<input required type="number" min="0.000001" step="any" value={row.quantity} onChange={e=>{setAcceptCosts(false);setRow({...row,quantity:e.target.valueAsNumber});}}/></label></div>
      {row.source==="added"&&<label className={base.field}>Uzasadnienie wspólnego kosztu bezpośredniego w wariantach porównawczych (opcjonalne)<input maxLength={1000} value={row.shared_cost_basis??""} onChange={e=>{setAcceptCosts(false);setRow({...row,shared_cost_basis:e.target.value});}}/></label>}
      <fieldset><legend>Uwzględnij w wariantach</legend>{V.map(([key,label])=><label key={key}><input type="checkbox" disabled={row.source==="added"&&key!=="full"&&!row.shared_cost_basis?.trim()} checked={row.applies_to.includes(key)} onChange={e=>setRow({...row,applies_to:e.target.checked?[...row.applies_to,key]:row.applies_to.filter(x=>x!==key)})}/> {label} </label>)}</fieldset>
      {!row.applies_to.includes("full")&&<label className={base.field}>Dlaczego pozycja nie jest w pełnym zakresie? (np. zastąpiona pozycją P-12)<input value={row.full_scope_note??""} onChange={e=>setRow({...row,full_scope_note:e.target.value})}/></label>}
      {!row.cost_recipe&&<TenderPurchaseEvidence key={"purchase|"+row.id+"|"+row.label+"|"+row.unit} workspaceId={workspaceId} tenderId={tenderId} row={row} onApply={material_purchase_basis=>{setAcceptCosts(false);setRow({...row,material:material_purchase_basis.unitPriceNet,material_purchase_basis});}} onRemove={()=>{setAcceptCosts(false);setRow({...row,material_purchase_basis:undefined});}}/>}
      {!row.cost_recipe&&<TenderRateHistory key={row.id+"|"+row.label+"|"+row.unit} workspaceId={workspaceId} tenderId={tenderId} label={row.label} unit={row.unit} onSelect={rate=>{setAcceptCosts(false);setRow({...row,material:rate.material,material_purchase_basis:undefined,labor_hours:rate.labor_hours,equipment:rate.equipment,equipment_plan:undefined,dewatering_plan:undefined,transport:rate.transport,transport_plan:undefined,disposal:rate.disposal,other:rate.other,pricing_state:"pending",price_reference:`Historia firmy: ${rate.tenderTitle??rate.tenderId}, rew. ${rate.revision}, ${new Date(rate.savedAt).toLocaleDateString("pl-PL")}; ${rate.source}`});}}/>}
      {!row.dewatering_plan&&!row.material_purchase_basis&&<TenderCostRecipe key={"recipe|"+row.id} row={row} rows={draft.rows} laborRate={draft.labor_rate} onApply={(cost_recipe,material,labor_hours)=>{setAcceptCosts(false);setRow({...row,cost_recipe,material,labor_hours});}} onRemove={()=>{setAcceptCosts(false);setRow({...row,cost_recipe:undefined});}}/>}
      {!row.dewatering_plan&&<TenderEquipmentPlan key={row.id} row={row} onApply={(equipment_plan,equipment)=>{setAcceptCosts(false);setRow({...row,equipment_plan,equipment});}} onRemove={()=>{setAcceptCosts(false);setRow({...row,equipment_plan:undefined});}}/>}
      {!row.cost_recipe&&<TenderDewateringPlan key={"dewatering|"+row.id} row={row} laborRate={draft.labor_rate} onApply={(dewatering_plan,equipment,labor_hours,other)=>{setAcceptCosts(false);setRow({...row,dewatering_plan,equipment,labor_hours,other,equipment_plan:undefined});}} onRemove={()=>{setAcceptCosts(false);setRow({...row,dewatering_plan:undefined});}}/>}
      <TenderSoilBalance key={"soil|"+row.id} row={row} rows={draft.rows} onApply={soil_balance=>{setAcceptCosts(false);setRow({...row,soil_balance});}} onRemove={()=>{setAcceptCosts(false);setRow({...row,soil_balance:undefined});}}/>
      <TenderTransportPlan key={"transport|"+row.id} row={row} soilBalance={linkedSoils.length===1?linkedSoils[0]:undefined} onApply={(transport_plan,transport,disposal)=>{setAcceptCosts(false);setRow({...row,transport_plan,transport,disposal});}} onRemove={()=>{setAcceptCosts(false);setRow({...row,transport_plan:undefined});}}/>
      <fieldset><legend>Koszty bezpośrednie na jednostkę pozycji</legend><div className={s.grid}>{COST.map(([k,label])=><label className={base.field} key={k}>{label}<input type="number" min="0" step="any" required disabled={!!row.cost_recipe&&(k==="material"||k==="labor_hours")||k==="equipment"&&!!row.equipment_plan||!!row.dewatering_plan&&(k==="equipment"||k==="labor_hours"||k==="other")||(k==="transport"||k==="disposal")&&!!row.transport_plan} value={row[k]} onChange={e=>{setAcceptCosts(false);setRow({...row,[k]:e.target.valueAsNumber});}}/></label>)}</div></fieldset>
      <p className={base.muted}>Robocizna = r-g × stawka. Sprzęt obejmuje także najem i pracę pomp, transport nie obejmuje opłaty za odbiór urobku; inne obejmuje udokumentowane pozostałe koszty. Nie licz tych samych usług dwukrotnie.</p>
      <label className={s.confirmCosts}><input type="checkbox" checked={acceptCosts} onChange={event=>setAcceptCosts(event.target.checked)} /> Potwierdzam komplet kosztów: każda cena i każde 0 są zamierzone. Bez potwierdzenia pozycja pozostaje w zakresie, ale nie jest wyceniona.</label>
      <div className={base.actions}><button type="submit" className={base.primary} disabled={!row.applies_to.length||!!row.cost_recipe&&!costRecipeMatches(row.cost_recipe,{...row,label:row.label.trim(),unit:row.unit.trim()})||!!row.material_purchase_basis&&!materialPurchaseBasisMatches(row.material_purchase_basis,{...row,label:row.label.trim(),unit:row.unit.trim()})||!!row.equipment_plan&&!equipmentPlanMatches(row.equipment_plan,row.quantity,row.unit.trim(),row.equipment)||!!row.transport_plan&&!transportPlanMatches(row.transport_plan,row.quantity,row.unit.trim(),row.transport,row.disposal)||!!row.soil_balance&&!soilBalanceMatches(row.soil_balance,row.quantity,row.unit.trim())||!!row.dewatering_plan&&!dewateringPlanMatches(row.dewatering_plan,row.quantity,row.unit.trim(),row.equipment,row.labor_hours,row.other)}>{acceptCosts?"Potwierdź cenę":"Zapisz zakres bez ceny"}</button><button type="button" className={base.button} onClick={()=>{setRow(null);setImportIndex(null);setAcceptCosts(false);}}>Anuluj</button></div>
    </form>}
    <div className={s.legend} aria-label="Legenda pochodzenia pozycji"><strong>Pozycje wybranego wariantu</strong><span className={s.boq}>Przedmiar</span><span className={s.design}>Projekt / dokumentacja</span><span className={s.added}>Uzupełnienia własne</span></div>
    <TenderRenderPager label="Strony pozycji kosztorysu" {...rendered} size={ESTIMATE_PAGE_SIZE} onPage={selectRowPage} disabled={saving}/>
    {!rows.length?<p className={base.muted}>Nie ma pozycji w tym wariancie.</p>:<div className={s.wrap} tabIndex={0} role="region" aria-label="Pozycje wybranego wariantu"><table className={s.table} aria-rowcount={rows.length+1}><thead><tr><th>Pozycja / odwołanie</th><th>Źródło</th><th>Ilość</th><th>Netto pozycji</th>{canWrite&&<th>Akcje</th>}</tr></thead><tbody>{rendered.items.map((item,index)=><tr key={item.id} aria-rowindex={rendered.start+index+2} data-origin={item.source} id={estimateRowAnchor(item.id)} tabIndex={-1} onFocusCapture={()=>rememberVariantRow(item.id)}><th scope="row">{bulkActive&&<label className={bulkStyles.selectRow} data-blocked={!!bulkBlocks.get(item.id)}><input type="checkbox" aria-label={"Zaznacz do edycji zbiorczej: "+item.label} checked={bulkSelectedSet.has(item.id)} disabled={saving||!!bulkBlocks.get(item.id)} onChange={e=>{const checked=e.target.checked;setBulkSelected(old=>checked?[...new Set([...old,item.id])]:old.filter(id=>id!==item.id));}}/><small>{bulkBlocks.get(item.id)?"Tylko edycja indywidualna":"Zaznacz"}</small></label>}<span className={s.mobileOrigin}><span className={s[item.source]}>{S[item.source]}</span></span><TenderRatePeek key={workspaceId+":"+tenderId+":"+item.id+":"+item.label+":"+item.unit} workspaceId={workspaceId} tenderId={tenderId} row={item} currentLaborRate={draft.labor_rate} currentUnitCost={unitCosts.get(item.id)??null} catalogueRevision={saved?.revision??0}/><div className={s.variantLinks} aria-label={"Warianty pozycji: "+item.label}>{V.filter(([k])=>item.applies_to.includes(k)).map(([k,label])=>k===tab?<span key={k} aria-label={"Bieżący wariant: "+label} className={s.currentVariant}>{VARIANT_SHORT[k]}</span>:<button key={k} type="button" className={base.button} aria-label={"Pokaż pozycję "+item.label+" w wariancie "+label} onClick={()=>switchVariant(k,item.id)} disabled={saving}>{VARIANT_SHORT[k]} ↗</button>)}</div><TenderEstimateProjectPeek row={{id:item.id,label:item.label,unit:item.unit,quantity:item.quantity,reference:item.reference??null,documentRevision:item.document_revision??null,origin:item.source,variants:item.applies_to,unitCost:null,lineCost:null}} revision={saved?.revision??0} pages={drawingPages??[]} documentKey={documentKey??""} documents={passages} dirty={dirty||!!row} onDocument={onDocument} projectMap={projectMap} onDrawing={onDrawing} onCrossSource={onCrossSource}/>{targetCross&&crossValid&&item.id===targetCross.id&&targetCross.source&&onCrossSource&&<div className={base.actions}><button type="button" className={base.button} onClick={()=>onCrossSource(targetCross)}>← Wróć do {targetCross.source.kind==="stored_excerpt"?"dokumentu":"rysunku"}{targetCross.proof==="candidate"?" · kandydat":""}</button></div>}{item.historical_deduction&&<small className={s.deductionFlag}><strong>Korekta ujemna · źródłowa pozycja historyczna (bez edycji stawek)</strong></small>}{(item.historical_deduction||item.reference||item.note||item.document_revision||item.price_reference||item.material_purchase_basis||item.cost_recipe||item.equipment_plan||item.transport_plan||item.soil_balance||item.dewatering_plan)&&<small>{[item.reference,item.document_revision,item.price_reference,item.note,item.shared_cost_basis,describeHistoricalDeduction(item.historical_deduction),describeMaterialPurchaseBasis(item.material_purchase_basis),describeCostRecipe(item.cost_recipe,draft.labor_rate),describeEquipmentPlan(item.equipment_plan),describeTransportPlan(item.transport_plan),describeSoilBalance(item.soil_balance),describeDewateringPlan(item.dewatering_plan,draft.labor_rate)].filter(Boolean).join(" · ")}</small>}</th><td><span className={s[item.source]}>{S[item.source]}</span></td><td>{item.quantity.toLocaleString("pl-PL")} {item.unit}</td><td>{lineCosts.has(item.id)?display(lineCosts.get(item.id)):<span className={s.priceMissing}>Do wyceny</span>}</td>{canWrite&&<td><div className={base.actions}><button type="button" className={base.button} disabled={!!row||saving||bulkActive||!!item.historical_deduction} onClick={()=>{setAcceptCosts(item.pricing_state==="confirmed"||(item.pricing_state===undefined&&COST.some(([k])=>item[k]>0)));setRow(item);}} aria-label={`Edytuj: ${item.label}`}>Edytuj</button><button type="button" className={base.button} disabled={!!row||saving||bulkActive} aria-label={`Usuń: ${item.label}`} onClick={()=>{if(window.confirm(item.historical_deduction?"Usunięcie korekty zwiększy koszt wszystkich przypisanych wariantów. Usunąć źródłową korektę?":"Usunąć pozycję ze wszystkich przypisanych wariantów?"))setDraft({...draft,scope_checks:item.applies_to.includes("full")?{}:draft.scope_checks,rows:draft.rows.filter(x=>x.id!==item.id)});}}>Usuń</button></div></td>}</tr>)}</tbody></table></div>}
    {canWrite&&<TenderHistoricalEstimateImport externalId={caseExternalId} procedureUrl={caseProcedureUrl} available={!loading&&!saving&&!dirty&&!row&&!draft.rows.length&&(saved?.revision??0)===0} onImport={estimate=>{if(loading||saving||dirty||row||draft.rows.length||(saved?.revision??0)!==0)return false;setDraft(estimate);setTab("full");setNotice("Wczytano trzy historyczne wyceny. Sumy są zgodne z pakietem; przed ofertą zweryfikuj zakres i ceny, następnie zapisz.");return true;}}/>}
    {canWrite&&<details id="tender-estimate-import" className={s.editor}><summary><strong>Import obmiarów (XLSX, PDF, CSV)</strong></summary><div className={s.groupBody}>
    {canWrite&&<TenderWorkbookScope key={`workbook-${tenderId}`} workspaceId={workspaceId} tenderId={tenderId} disabled={!!row||saving} remaining={750-draft.rows.length} onConfirm={(items,source)=>{if(row||saving||draft.rows.length+items.length>750||items.some(item=>draft.rows.some(old=>old.source===source&&old.reference===item.reference)))return false;setDraft({...draft,rows:[...draft.rows,...items.map(item=>({...item,id:crypto.randomUUID(),source,applies_to:[source],...emptyCosts}))]});setTab(source);setNotice("Dodano obmiary XLSX jako pozycje bez potwierdzonych cen.",{context:"Wersja robocza · import obmiarów",anchor:document.getElementById("tender-estimate-import")});return true;}}/>}
    {canWrite&&<TenderPdfScope key={`pdf-${tenderId}`} workspaceId={workspaceId} tenderId={tenderId} disabled={!!row||saving} remaining={750-draft.rows.length} onConfirm={(items,source)=>{if(row||saving||draft.rows.length+items.length>750||items.some(item=>draft.rows.some(old=>old.source===source&&old.reference===item.reference)))return false;setDraft({...draft,rows:[...draft.rows,...items.map(item=>({...item,id:crypto.randomUUID(),source,applies_to:[source],...emptyCosts}))]});setTab(source);setNotice("Dodano obmiary PDF jako pozycje bez potwierdzonych cen.",{context:"Wersja robocza · import obmiarów",anchor:document.getElementById("tender-estimate-import")});return true;}}/>}
    {canWrite&&<details className={s.editor}><summary>Wklej zakres z CSV</summary>
      <p className={base.muted}>Wklej tekst CSV rozdzielany średnikami, z nagłówkiem <code>{scopeTemplateHeader}</code>. Import przenosi zakres jako niepełną wycenę; żadna cena nie jest zgadywana.</p>
      <label className={base.field}>Źródło importu<select disabled={!!row||saving} value={scopeSource} onChange={event=>{setScopeSource(event.target.value as typeof scopeSource);setPreview(null);}}><option value="">Wybierz źródło</option><option value="boq">Przedmiar</option><option value="design">Projekt</option></select></label>
      <label className={base.field}>Treść CSV<textarea disabled={!!row||saving} value={scope} onChange={event=>{setScope(event.target.value);setPreview(null);}} /></label>
      <button type="button" className={base.button} disabled={!scopeSource||!scope.trim()||!!row||saving} onClick={()=>{setPreviewPage(0);setPreview(parseScopeCsv(scope));}}>Pokaż podgląd</button>
      {preview?.errors.length ? <ul role="alert">{preview.errors.map((message,i)=><li key={i}>{message}</li>)}</ul> : preview&&<><p>{preview.rows.length} pozycji do ręcznego uzupełnienia. Podgląd nie zmienia kosztorysu.</p>
      <button type="button" className={base.primary} disabled={!scopeSource||!!row||saving||draft.rows.length+preview.rows.length>750} onClick={()=>{if(!scopeSource||!preview.rows.length)return;setDraft({...draft,rows:[...draft.rows,...preview.rows.map(item=>({...item,id:crypto.randomUUID(),source:scopeSource,applies_to:[scopeSource],...emptyCosts}))]});setTab(scopeSource);setPreview(null);setScope("");setNotice("Dodano zakres jako pozycje bez potwierdzonych cen.",{context:"Wersja robocza · import obmiarów",anchor:document.getElementById("tender-estimate-import")});}}>Dodaj cały zakres bez cen</button><TenderRenderPager label="Strony importowanych pozycji" {...previewWindow} size={ESTIMATE_PAGE_SIZE} onPage={setPreviewPage}/>{previewWindow.items.map((item,i)=><div className={base.toolbar} key={previewWindow.start+i}><span>{item.label} · {item.quantity.toLocaleString("pl-PL")} {item.unit} · {item.reference}</span><button type="button" className={base.button} disabled={!scopeSource||!!row||saving} onClick={()=>{if(!scopeSource)return;setImportIndex(previewWindow.start+i);setAcceptCosts(false);setRow({...item,id:crypto.randomUUID(),source:scopeSource,applies_to:[scopeSource],...emptyCosts});}}>Uzupełnij koszty pozycji</button></div>)}</>}
    </details>}
    </div></details>}
    <section className={s.groupBody} aria-label="Historia i katalog cen">
    <TenderRateArchive key={"rates:"+workspaceId+":"+tenderId} workspaceId={workspaceId} canWrite={canWrite}/>
    <TenderPublicTariffs key={"tariffs:"+workspaceId+":"+tenderId} workspaceId={workspaceId} canWrite={canWrite}/>
    <TenderLicensedRms key={workspaceId+":"+userId} workspaceId={workspaceId} userId={userId}/>
    </section>
    {tab==="full"&&<details className={s.editor}><summary><strong>Harmonogram, logistyka, zakupy i analizy kosztów</strong></summary><div className={s.groupBody}>
    {tab==="full"&&saved&&supply&&<TenderWorkSchedule input={saved} checklist={supply.checklist} documentKey={documentKey&&!documentKey.startsWith("unknown:")?documentKey:null} revision={supply.revision} pending={supply.pending} current={!unsaved&&!conflict&&!error} canPlan={supply.canPlan} busy={supply.busy||saving} now={supply.now} onSave={supply.onPlan} onRow={jumpToRow}/>}
    {tab==="full"&&saved&&supply&&<TenderCostSensitivity input={saved} documentKey={documentKey&&!documentKey.startsWith("unknown:")?documentKey:null} revision={supply.revision} pending={supply.pending} current={!unsaved&&!conflict&&!error&&!supply.busy} now={supply.now} onRow={jumpToRow}/>}
    {tab==="full"&&saved&&supply&&<TenderTechnicalAlternatives input={saved} documentKey={documentKey&&!documentKey.startsWith("unknown:")?documentKey:null} revision={supply.revision} pending={supply.pending} current={!unsaved&&!conflict&&!error&&!supply.busy} now={supply.now} documents={documents??[]} onDocument={onDocument} onRow={jumpToRow}/>}
    {tab==="full"&&saved&&supply&&<TenderCashFlow input={saved} checklist={supply.checklist} documentKey={documentKey&&!documentKey.startsWith("unknown:")?documentKey:null} revision={supply.revision} pending={supply.pending} current={!unsaved&&!conflict&&!error&&!supply.busy} now={supply.now} onRow={jumpToRow}/>}
    {tab==="full"&&saved&&supply&&<TenderMaterialDemand input={saved} documentKey={documentKey&&!documentKey.startsWith("unknown:")?documentKey:null} current={saved.revision===supply.revision&&!supply.pending&&!unsaved&&!conflict&&!error&&!supply.busy} now={supply.now} onRow={jumpToRow}/>}
    {tab==="full"&&saved&&supply&&<TenderSupplyRequests input={saved} checklist={supply.checklist} documentKey={documentKey&&!documentKey.startsWith("unknown:")?documentKey:null} revision={supply.revision} pending={supply.pending} busy={supply.busy||saving} now={supply.now} canCreate={canWrite&&!unsaved&&!conflict&&!error} canReply={supply.canReply&&!unsaved} onSave={supply.onSave} onReply={supply.onReply}/>}
    {tab==="full"&&working&&result&&<TenderSubcontractComparison input={working} result={result} editable={canWrite&&!saving&&!row} onChange={subcontractor_comparisons=>setDraft({...draft,subcontractor_comparisons})}/>}
    </div></details>}
    </>}
  </section>;
}
