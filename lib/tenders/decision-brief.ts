/** A read-only readiness summary based strictly on recorded case data. Missing
 * data is not a finding of noncompliance. Never makes a bid/no-bid decision. */
export const FORMAL_FIELDS = {scope:"Zakres i części",qualifications:"Kwalifikacje i referencje",documents:"Dokumenty i tryb złożenia",deadline:"Terminy i zmiany",site_visit:"Wizja lokalna",wadium:"Wadium i zabezpieczenia"} as const;
type Target="decision"|"documents"|"questions"|"estimate";
type Attention={id:string;level:"urgent"|"review"|"info";title:string;description:string;target:Target};
type BriefInput={status:string;formal_checklist?:unknown;offer_deadline?:string|null;questions_deadline?:string|null;site_visit_at?:string|null;location:"inside"|"outside"|"borderline"|"mixed"|"unknown";documentCount:number;pendingClarifications:number;questionStatuses:readonly string[];estimateRevision:number};
const day=86400000;
function timestamp(d:string|null|undefined){const t=d?Date.parse(d):NaN;return Number.isFinite(t)?t:null;}
export function tenderDecisionBrief(input:BriefInput,now:number){
 const checklist=input.formal_checklist&&typeof input.formal_checklist==="object"&&!Array.isArray(input.formal_checklist)?input.formal_checklist as Record<string,unknown>:{};
 const checked=(Object.keys(FORMAL_FIELDS) as (keyof typeof FORMAL_FIELDS)[]).filter(key=>checklist[key]===true);
 const unchecked=(Object.keys(FORMAL_FIELDS) as (keyof typeof FORMAL_FIELDS)[]).filter(key=>checklist[key]!==true);
 const closed=["submitted","archived","rejected"].includes(input.status),items:Attention[]=[];
 const add=(id:string,level:Attention["level"],title:string,description:string,target:Target)=>items.push({id,level,title,description,target});
 if(!closed){
  const offer=timestamp(input.offer_deadline);
  if(offer===null)add("deadline","review","Nie ustalono terminu ofert","Sprawdź oficjalne ogłoszenie i aktualne wyjaśnienia.","decision");
  else if(offer<=now)add("deadline","urgent","Zapisany termin ofert minął","Sprawdź, czy zamawiający nie zmienił terminu; nie oznacza to automatycznego odrzucenia.","documents");
  else if(offer-now<=3*day)add("deadline","urgent","Termin ofert za maks. 3 dni","Zweryfikuj kompletność oferty i aktualność dokumentacji.","decision");
  const pending=input.questionStatuses.filter(s=>["draft","proposed","manual","approved"].includes(s)).length;
  const question=timestamp(input.questions_deadline);
  if(pending&&question!==null&&question<=now)add("questions","urgent","Są pytania bez zapisu wysłania po terminie","Sprawdź aktualny termin i stan na platformie. Sam szkic ani zatwierdzenie nie oznacza wysłania.","questions");
  else if(pending&&question!==null&&question-now<=3*day)add("questions","urgent","Zbliża się termin zapisanych pytań",`Do sprawdzenia: ${pending} pytań bez zapisu wysłania.`,"questions");
  else if(pending)add("questions","review","Pytania do przejrzenia",`${pending} pytań bez zapisu wysłania; potwierdź termin na platformie.`,"questions");
  const visit=timestamp(input.site_visit_at);
  if(visit!==null&&visit>now&&visit-now<=3*day)add("visit","review","Zbliża się zapisana wizja lokalna","Sprawdź, czy udział lub wcześniejsze zgłoszenie są wymagane. Sama data nie potwierdza obowiązku.","decision");
  if(input.pendingClarifications>0)add("clarifications","urgent","Nierozliczone odpowiedzi zamawiającego",`Liczba zmian do rozliczenia: ${input.pendingClarifications}. Potwierdź wpływ na kosztorys.`,"documents");
  if(input.location==="unknown"||input.location==="borderline"||input.location==="mixed")add("location","review","Zweryfikuj rzeczywiste miejsce robót","Punkt, odległość lub zakres wielu miejsc nie daje pełnej pewności.","decision");
  else if(input.location==="outside")add("location","info","Poza zapisanym promieniem","Decyzja o starcie pozostaje po Twojej stronie.","decision");
  if(!input.documentCount)add("documents","review","Brak zapisanych wersji dokumentów","Dokumentacja może istnieć na platformie; nie została jeszcze zapisana w tej karcie.","documents");
  if(unchecked.length)add("formal","review","Analiza formalna nie jest odnotowana w całości",unchecked.map(k=>FORMAL_FIELDS[k]).join(" · "),"decision");
  if(["detailed","priced"].includes(input.status)&&!input.estimateRevision)add("estimate","review","Brak zapisanej rewizji kosztorysu","Po Bierz 2 przygotuj kosztorys wraz z zakresem uzupełniającym.","estimate");
 }
 const order={urgent:0,review:1,info:2};items.sort((a,b)=>order[a.level]-order[b.level]);
 return {closed,checked:checked.length,total:Object.keys(FORMAL_FIELDS).length,unchecked,items,urgent:items.filter(i=>i.level==="urgent").length,review:items.filter(i=>i.level==="review").length};
}
