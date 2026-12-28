import {deadlineTimestamp,formatTenderDeadline} from "./offer-review";
import type {CaseFacts} from "./required-facts";
import type {EstimateReadiness} from "./estimate-readiness";
/** A read-only readiness summary based strictly on recorded case data. Missing
 * data is not a finding of noncompliance. Never makes a bid/no-bid decision. */
export const FORMAL_FIELDS = {scope:"Zakres i części",qualifications:"Kwalifikacje i referencje",documents:"Dokumenty i tryb złożenia",deadline:"Terminy i zmiany",site_visit:"Wizja lokalna",wadium:"Wadium i zabezpieczenia"} as const;
type Target="decision"|"documents"|"questions"|"estimate";
type Attention={id:string;level:"urgent"|"review"|"info";title:string;description:string;target:Target;anchor?:string};
type History={read:number;total:number|null;partial:boolean};
type BriefInput={status:string;formal_checklist?:unknown;offer_deadline?:string|null;questions_deadline?:string|null;site_visit_at?:string|null;location:"inside"|"outside"|"borderline"|"mixed"|"unknown";documentCount:number;pendingClarifications:number|null;questionStatuses:readonly string[];estimateRevision:number;
 facts?:CaseFacts;history?:{documents:History;questions:History;events:History};excerptCount?:number;scopeState?:"pending"|"ready"|"unavailable";scopePartial?:boolean;
 evidence?:{book:"current"|"missing"|"stale"|"unknown";package:"current"|"missing"|"stale"|"unknown"};
 estimateReview?:{state:"pending"|"unavailable"|"current";data?:EstimateReadiness};latestDocumentAt?:string|null;sourceRevisionAt?:string|null};
const day=86400000;
function missingDate(d:string|null|undefined){return formatTenderDeadline(d,"")===""?"Nie ustalono terminu ofert":"Zapisano datę bez potwierdzonej godziny ofert";}
export function tenderDecisionBrief(input:BriefInput,now:number){
 const checklist=input.formal_checklist&&typeof input.formal_checklist==="object"&&!Array.isArray(input.formal_checklist)?input.formal_checklist as Record<string,unknown>:{};
 const checked=(Object.keys(FORMAL_FIELDS) as (keyof typeof FORMAL_FIELDS)[]).filter(key=>checklist[key]===true);
 const unchecked=(Object.keys(FORMAL_FIELDS) as (keyof typeof FORMAL_FIELDS)[]).filter(key=>checklist[key]!==true);
 const closed=["submitted","archived","rejected"].includes(input.status),items:Attention[]=[];
 const add=(id:string,level:Attention["level"],title:string,description:string,target:Target,anchor?:string)=>items.push({id,level,title,description,target,...(anchor?{anchor}:{})});
 const detailed=["detailed","priced"].includes(input.status),formal=detailed||input.status==="formal";
 const estimate=input.estimateReview?.state==="current"&&input.estimateReview.data?.revision===input.estimateRevision?input.estimateReview.data:null;
 if(!closed){
  const offer=deadlineTimestamp(input.offer_deadline);
  if(offer===null)add("deadline","review",missingDate(input.offer_deadline),"Sprawdź oficjalne ogłoszenie i aktualne wyjaśnienia – bez potwierdzonej godziny nie oceniamy pilności.","decision","tender-formal-details");
  else if(offer<=now)add("deadline","urgent","Zapisany termin ofert minął","Sprawdź, czy zamawiający nie zmienił terminu; nie oznacza to automatycznego odrzucenia.","documents","tender-clarification-queue");
  else if(offer-now<=3*day)add("deadline","urgent","Termin ofert za maks. 3 dni","Zweryfikuj kompletność oferty i aktualność dokumentacji.","decision","tender-formal-details");
  else if(input.facts&&input.facts.date.state!=="known")add("deadline","review","Termin wymaga potwierdzenia źródła",input.facts.date.label,"decision","tender-required-fact-detail");
  const pending=input.questionStatuses.filter(s=>["draft","proposed","manual","approved"].includes(s)).length;
  const question=deadlineTimestamp(input.questions_deadline);
  const suffix=input.history?.questions.partial?" Pokazany licznik dotyczy odczytanej części.":"";
  if(pending&&question!==null&&question<=now)add("questions","urgent","Są pytania bez zapisu wysłania po terminie","Sprawdź aktualny termin i stan na platformie. Sam szkic ani zatwierdzenie nie oznacza wysłania."+suffix,"questions","tender-question-panel");
  else if(pending&&question!==null&&question-now<=3*day)add("questions","urgent","Zbliża się termin zapisanych pytań","Do sprawdzenia: "+pending+" pytań bez zapisu wysłania."+suffix,"questions","tender-question-panel");
  else if(pending)add("questions","review","Pytania do przejrzenia",pending+" pytań bez zapisu wysłania; potwierdź termin na platformie."+suffix,"questions","tender-question-panel");
  const visit=deadlineTimestamp(input.site_visit_at);
  if(visit!==null&&visit>now&&visit-now<=3*day)add("visit","review","Zbliża się zapisana wizja lokalna","Sprawdź, czy udział lub wcześniejsze zgłoszenie są wymagane. Sama data nie potwierdza obowiązku.","decision","tender-formal-details");
  else if(input.site_visit_at&&visit===null)add("visit","review","Termin wizji wymaga potwierdzenia","Zapis nie określa wiarygodnej godziny. Sprawdź źródło.","decision","tender-formal-details");
  if(input.pendingClarifications!==null&&input.pendingClarifications>0)add("clarifications","urgent","Nierozliczone odpowiedzi zamawiającego","Liczba zmian do rozliczenia: "+input.pendingClarifications+". Potwierdź wpływ na kosztorys.","documents","tender-clarification-queue");
  else if(input.pendingClarifications===null)add("clarifications","review","Nie potwierdzono kolejki odpowiedzi","Nie traktuj braku odczytu jak braku zmian.","documents","tender-clarification-queue");
  if(input.location==="unknown"||input.location==="borderline"||input.location==="mixed"||input.facts&&input.facts.location.state!=="known")add("location","review","Zweryfikuj rzeczywiste miejsce robót",input.facts?.location.state!=="known"&&input.facts?input.facts.location.label:"Punkt, odległość lub zakres wielu miejsc nie daje pełnej pewności.","decision","tender-required-fact-detail");
  else if(input.location==="outside")add("location","info","Poza zapisanym promieniem","Decyzja o starcie pozostaje po Twojej stronie.","decision","tender-formal-details");
  if(input.facts&&input.facts.amount.state!=="known")add("amount","review",input.facts.amount.kind==="plan"?"Kwota tylko z planu":"Kwota wymaga potwierdzenia",input.facts.amount.label+". Brak kwoty nie oznacza wartości zerowej.","decision","tender-required-fact-detail");
  if(!input.documentCount)add("documents","review","Brak zapisanych wersji dokumentów","Dokumentacja może istnieć na platformie; nie została jeszcze zapisana w tej karcie.","documents","tender-clarification-queue");
  else if(input.excerptCount!==undefined&&input.excerptCount<input.documentCount)add("documents","review","Nie wszystkie zapisane wersje mają wyciąg",input.excerptCount+"/"+input.documentCount+" wersji z tekstem. To nie jest pełna analiza oryginałów.","documents","tender-clarification-queue");
  if(input.history){
   for(const [key,name,target] of [["documents","dokumentów","documents"],["questions","pytań","questions"],["events","zdarzeń","documents"]] as const){
    const h=input.history[key];if(h.partial||h.total===null||h.read!==h.total)add("history-"+key,"review","Niepełny widok "+name,h.read+"/"+(h.total??"nieustalona liczba")+" zapisów. Sprawdź pełną historię; brak sygnału nie oznacza braku danych.",target,target==="questions"?"tender-question-panel":"tender-clarification-queue");
   }
  }
  if(formal&&input.scopeState&&(input.scopeState!=="ready"||input.scopePartial))add("scope","review","Zakres odczytu dokumentów niepotwierdzony",input.scopeState==="pending"?"Odczyt jest w toku.":input.scopePartial?"Agent odczytał część zapisanych fragmentów.":"Nie odczytano zakresu. Sprawdź dokumenty.","decision","tender-required-fact-detail");
  if(unchecked.length)add("formal","review","Analiza formalna nie jest odnotowana w całości",unchecked.map(k=>FORMAL_FIELDS[k]).join(" · "),"decision","tender-formal-details");
  if(detailed){
   if(!input.estimateRevision)add("estimate","review","Brak zapisanej rewizji kosztorysu","Po Bierz 2 przygotuj kosztorys wraz z zakresem uzupełniającym.","estimate","tender-estimate-header");
   else if(input.estimateReview){
    if(!estimate)add("estimate","review",input.estimateReview.state==="pending"?"Kontrola zapisanej wyceny w toku":"Nie potwierdzono aktualnej rewizji", "Rewizja "+input.estimateRevision+" istnieje, ale komplet trzech wariantów nie został jeszcze zweryfikowany.","estimate","tender-estimate-header");
    else if(estimate.status!=="ready")add("estimate",estimate.status==="incomplete"?"urgent":"review",estimate.status==="incomplete"?"Niekompletna zapisana wycena":"Uwagi do zapisanej wyceny","Rew. "+estimate.revision+" · "+estimate.errors+" błędów / "+estimate.warnings+" ostrzeżeń. Nie utożsamiaj częściowego subtotalu z ofertą.","estimate","tender-estimate-header");
    const at=deadlineTimestamp(estimate?.createdAt),latest=[deadlineTimestamp(input.latestDocumentAt),deadlineTimestamp(input.sourceRevisionAt)].filter((v):v is number=>v!==null);
    if(at!==null&&latest.some(v=>v>at))add("estimate-source","review","Źródła nowsze niż zapis wyceny","Sprawdź wpływ późniejszych rewizji dokumentacji lub ogłoszenia. Sam czas zapisu nie rozstrzyga zakresu.","documents","tender-clarification-queue");
   }
   if(input.evidence&&input.evidence.book!=="current")add("swz","review",input.evidence.book==="stale"?"Wykaz wymagań SWZ nieaktualny":"Nie potwierdzono wykazu SWZ","Potwierdź aktualną dokumentację, termin oraz listę wymaganych plików.","decision","tender-swz-tasks");
   if(input.evidence&&input.evidence.package!=="current")add("package","review",input.evidence.package==="stale"?"Paczka ofertowa wymaga ponownego sprawdzenia":"Nie potwierdzono paczki ofertowej","Sprawdź dokumenty, rewizję kosztorysu i termin. Nie oznacza złożenia oferty.","decision","tender-package-audit");
  }
 }
 const order={urgent:0,review:1,info:2};items.sort((a,b)=>order[a.level]-order[b.level]);
 return {closed,checked:checked.length,total:Object.keys(FORMAL_FIELDS).length,unchecked,items,estimate,urgent:items.filter(i=>i.level==="urgent").length,review:items.filter(i=>i.level==="review").length};
}
