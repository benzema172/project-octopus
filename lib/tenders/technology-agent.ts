import {documentInventory} from "./document-inventory";
import {amountContextLines} from "./amount-context";
import {collectLocalDocumentPassages,localDocumentPageAt} from "./local-document-semantic";
import {chatDocumentLink,type ChatDocument,CHAT_MAX_DOCUMENT_CHARS} from "./document-chat";
import type {EstimateRow,EstimateLine} from "./estimates";
const norm=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
// These are two separate direct-cost components. Do not equate transport
// of building materials or a generic landfill mention with disposal of spoil.
const spoilHaul=/\b(?:transport\w*|wywoz\w*|przewoz\w*|zalad\w*)\s+(?:(?:nadmiar\w*|wydobyt\w*)\s+)?(?:urobk\w*|grunt\w*|ziemi\w*|gruz\w*)\b/u;
const spoilDisposal=/\b(?:utylizac\w*|zagospodarowan\w*|skladowan\w*|odbior\w*)\s+(?:(?:nadmiar\w*|wydobyt\w*)\s+)?(?:urobk\w*|grunt\w*|ziemi\w*|gruz\w*)\b|\b(?:transport\w*|wywoz\w*|przewoz\w*)\s+(?:urobk\w*|grunt\w*|ziemi\w*|gruz\w*)\b[^;.!?]{0,100}\b(?:wraz z|z)\s+(?:utylizac\w*|zagospodarowan\w*)\b/u;
const excavationRow=/\b(?:wykop\w*|korytowan\w*|robot\w* ziemn\w*)\b/u;
const rules=[
 ["earth_support","Szalowanie / obudowa wykopów",/\b(?:szalun\w*|obudow\w* systemow\w*|systemow\w* boks\w* (?:do )?wykop\w*|umocnien\w* (?:scian\w* )?wykop\w*|zabezpieczen\w* (?:scian\w* )?wykop\w*|obudow\w* wykop\w*)\b/u,"Zgodnie z głębokością i warunkami gruntu uwzględnij wykonanie, użytkowanie i demontaż."],
 ["dewatering","Odwodnienie tymczasowe",/\b(?:odwodn\w* wykop|odwadn\w* wykop\w*|odwodnieni\w* (?:czasowe|tymczasowe|wykop\w*)|iglofiltr\w*|pompowan\w* wod\w*)\b/u,"Sprawdź warunki wodne, sposób odwodnienia i czas pracy urządzeń."],
 ["spoil_haul","Załadunek / transport urobku",spoilHaul,"Sprawdź bilans gruntu, załadunek, odległość i liczbę kursów; nie zastępuj kosztu przewozu urobku transportem dostaw."],
 ["spoil_disposal","Zagospodarowanie / utylizacja urobku",spoilDisposal,"Rozdziel grunt z odzysku od urobku do legalnego odbiorcy; zweryfikuj opłatę za przyjęcie niezależnie od transportu."],
 ["backfill","Podsypka, obsypka i zasypka",/\b(?:podsypk\w*|obsypk\w*|zasypk\w*)\b/u,"Rozdziel materiały, warstwy i wykonanie od właściwych robót instalacyjnych."],
 ["compaction","Zagęszczenie i badania podłoża",/\b(?:badani\w* (?:stopnia |wskaznika )?zageszc\w*|zageszc\w* (?:grunt\w*|zasyp\w*|podloz\w*|warstw\w*)|proba plyta|plyt\w* dynamiczn\w*)\b/u,"Ujmij pracę urządzeń oraz wymagane badania i protokoły."],
 ["pressure","Próby szczelności / ciśnieniowe",/\b(?:prob\w* (?:szczelnosc\w*|cisnieniow\w*|hydraulicz\w*)|badani\w* szczelnosc\w*)\b/u,"Zweryfikuj urządzenia, media, czas i protokoły prób."],
 ["flush","Płukanie / dezynfekcja instalacji",/\b(?:plukani\w*|plukac|dezynfekcj\w*|dezynfekow\w*)\b/u,"Sprawdź wymaganą wodę, środki i sposób zagospodarowania wody po próbie."],
 ["camera","Inspekcja kamerą / CCTV",/\b(?:cctv|kamerowan\w*|inspekcj\w* (?:telewizyjn\w*|kamera|kanal\w*))\b/u,"Sprawdź długość inspekcji, czyszczenie i raport wyników."],
 ["survey","Geodezja / inwentaryzacja",/\b(?:geodez\w*|wytyczeni\w* (?:geodezyjn\w*|tras\w*)|inwentaryzacj\w* powykonawcz\w*)\b/u,"Wytyczenie, pomiary i dokumentacja powykonawcza powinny mieć rozpoznane źródło kosztu."],
 ["electric_test","Pomiary elektryczne i protokoły",/\b(?:pomiar\w* (?:elektrycz\w*|rezystancj\w*|izolacj\w*|uziemien\w*)|badani\w* instalacj\w* elektrycz\w*)\b/u,"Uwzględnij specjalistę, urządzenia pomiarowe i protokoły."],
 ["commission","Rozruch / uruchomienie",/\b(?:rozruch\w*|uruchomieni\w* (?:urzadzen\w*|instalacj\w*|system\w*|pomp\w*|automatyki))\b/u,"Ustal zakres uruchomienia, testów funkcjonalnych i wsparcia dostawcy."],
 ["firestop","Przejścia i uszczelnienia ppoż.",/\b(?:uszczeln\w* (?:ogniochron\w*|ppoz\w*|przeciwpozar\w*)|zabezpieczen\w* (?:ogniochron\w*|ppoz\w*|przeciwpozar\w*)|przepust\w* o klasie ei)\b/u,"Sprawdź wymaganą klasę, typ rozwiązania i odpowiedzialną branżę."],
 ["restore","Odtworzenia po robotach",/\b(?:odtworzen\w* (?:nawierzchni\w*|jezdn\w*|chodnik\w*|teren\w*|przegrod\w*)|przywroceni\w* terenu|uporzadkowan\w* terenu)\b/u,"Ustal granice, warstwy i wspólne rozliczenie branż."],
 ["traffic","Tymczasowa organizacja ruchu",/\b(?:tymczasow\w* organizacj\w* ruch\w*|czasow\w* organizacj\w* ruch\w*|oznakowan\w* (?:czasow\w*|tymczasow\w*)|wygrodzeni\w* rob\w*)\b/u,"Ujmij projekt, uzgodnienia, oznakowanie, obsługę i demontaż według wymagań."],
 ["collision","Ochrona istniejących sieci",/\b(?:zabezpieczen\w* (?:istniejac\w* )?(?:sieci|kabli|rurociag\w*|uzbrojen\w*)|reczn\w* wykop\w* w poblizu|nadzor\w* gestor\w*)\b/u,"Sprawdź uzgodnienia, nadzór i dokładne miejsca kolizji."],
] as const;
type TechKey=typeof rules[number][0];
const action=/\b(?:nalezy|wymaga\w*|musi|musza|powin\w*|wykon\w*|przeprowadz\w*|zapewni\w*|zabezpiecz\w*|zastosow\w*|montaz\w*|uwzgledni\w*|podlega\w*)\b/u;
const conditional=/\b(?:jezeli|jesli|w razie|w przypadku|w miare potrzeb|ewentualn\w*|w zaleznosci|o ile|moze|dopuszcza\w*|opcjonaln\w*|lub|albo)\b/u;
const negative=/\b(?:nie wymaga\w*|nie (?:jest|sa) wymagane|nie (?:jest|sa) konieczn\w*|nie nalezy|nie wykon\w*|nie przewiduje\w*|nie obejmuje|bez koniecznosci|poza zakresem|nie dotyczy)\b/u;
const exclude=/\b(?:referencj\w*|wykaz robot|warunki udzialu|przyklad\w*|przed zmiana|dotychczas\w*|historyczn\w*)\b/u;
export type TechEvidence={id:string;documentId:string;title:string;version:number;page:number|null;offset:number;quote:string;sourceUrl:string|null;priceScopeHeader?:{offset:number;quote:string;page:number};strength:"explicit"|"price_scope"|"conditional"|"negative"|"mention"};
export type TechRowClue={id:string;label:string;state:"priced"|"pending"|"zero"|"component_missing";source:EstimateRow["source"];lineCost:number|null;quantity:number;unit:string};
export type TechReview={key:TechKey;label:string;guidance:string;evidence:TechEvidence[];evidenceCount:number;rows:TechRowClue[];rowCount:number;state:"candidate"|"pending"|"no_match"|"context_only"|"no_estimate"};
export function reviewTechnologicalWorks(documents:readonly ChatDocument[],rows:readonly EstimateRow[],priced:readonly EstimateLine[],history?:{total:number|null;partial:boolean}){
 const inv=documentInventory(documents,history),selected=inv.packages.flatMap(p=>p.latest&&p.type&&["project","st","opz","clarifications"].includes(p.type)?[{...p.latest,version:p.max!,kind:p.type}]:[]),pass=collectLocalDocumentPassages(selected);
 const found=new Map<TechKey,TechEvidence[]>(rules.map(([k])=>[k,[]])),seen=new Set<string>();let clipped=false;
 for(const d of selected.slice(0,75)){if(!d.content_excerpt?.trim())continue;const raw=d.content_excerpt.slice(0,CHAT_MAX_DOCUMENT_CHARS);
  let priceHeader:number|null=null,priceHeaderQuote="",priceLines=0;
  for(const l of amountContextLines(raw)){if(!l.amountEligible||(d.kind==="clarifications"&&!l.answerBlock)||l.quote.length>500||l.quote.length<10||l.text.includes("?")){if(l.quote.length>500)clipped=true;priceHeader=null;priceLines=0;continue;}const n=norm(l.text);if(exclude.test(n)){priceHeader=null;priceLines=0;continue;}
   // Explicit specification price-scope lists can require a cost allowance even
   // when the bullet lacks a verb. Do not equate allowance with unconditional work.
   if(d.kind==="st"&&/^cena (?:ryczaltowa |jednostkowa )?(?:wykonania|robot) [^:]{1,140} obejmuje(?: miedzy innymi| m\.in\.| w szczegolnosci)?\s*:\s*$/u.test(n)&&!negative.test(n)&&!conditional.test(n)){priceHeader=l.offset;priceHeaderQuote=l.quote;priceLines=0;continue;}
   const bullet=/^[•–—-]\s+\S/u.test(l.quote);
   if(!bullet){priceHeader=null;priceLines=0;}else priceLines++;
   const range=priceHeader!==null&&priceLines<=12?raw.slice(priceHeader,l.offset+l.quote.length):null;
   const sameList=range!==null&&!negative.test(n)&&!range.includes("\n[Strona")&&!range.includes("\nPDF strona");
   const contiguous=sameList&&range!.length<=500;
   // Long, bounded lists retain two exact citations rather than truncating or
   // joining non-contiguous text. Require verified same-page native provenance.
   const headerPage=priceHeader!==null&&range!==null&&range.length>500&&range.length<=1800?localDocumentPageAt(d,priceHeader,priceHeaderQuote):null;
   const split=sameList&&range!.length>500&&headerPage!==null&&localDocumentPageAt(d,l.offset,l.quote)===headerPage;
   const priceScope=contiguous||split;
   if(range!==null&&range.length>500&&!split)clipped=true;
   for(const [key,,pattern] of rules){if(!pattern.test(n))continue;const old=found.get(key)!;if(old.length>=36){clipped=true;continue;}const k=d.id+":"+key+":"+l.quote;if(seen.has(k))continue;seen.add(k);
    const quote=contiguous?range!:l.quote,offset=contiguous?priceHeader!:l.offset;
    old.push({id:d.id+":"+l.offset+":"+key,documentId:d.id,title:d.title,version:d.version,page:localDocumentPageAt(d,offset,quote),offset,quote,sourceUrl:chatDocumentLink(d.source_url),...(split?{priceScopeHeader:{offset:priceHeader!,quote:priceHeaderQuote,page:headerPage!}}:{}),strength:negative.test(n)?"negative":priceScope?"price_scope":conditional.test(n)?"conditional":action.test(n)?"explicit":"mention"});
   }
  }
 }
 const full=rows.filter(r=>r.applies_to.includes("full")&&!r.historical_deduction),pricedIndex=new Map(priced.map(x=>[x.row.id,x]));
 const items:TechReview[]=rules.flatMap(([key,label,pattern,guidance])=>{const evidence=found.get(key)!;if(!evidence.length)return [];const strong=evidence.some(e=>e.strength==="explicit"||e.strength==="price_scope"),clues:TechRowClue[]=full.filter(r=>pattern.test(norm(r.label))).map(r=>{const lineCost=pricedIndex.get(r.id)?.lineCost??null;
   // A bundled excavation or haul+disposal row with positive total does not
   // prove that both direct-cost components have been priced.
   const n=norm(r.label),component=key==="spoil_haul"?"transport":key==="spoil_disposal"?"disposal":null;
   const bundled=component!==null&&(excavationRow.test(n)||(spoilHaul.test(n)&&spoilDisposal.test(n)));
   const componentMissing=bundled&&component!==null&&!(Number.isFinite(r[component])&&r[component]>0);
   return {id:r.id,label:r.label,source:r.source,quantity:r.quantity,unit:r.unit,lineCost,state:r.pricing_state==="pending"||lineCost===null?"pending":lineCost<=0?"zero":componentMissing?"component_missing":"priced"};});
  const state:TechReview["state"]=!strong?"context_only":!full.length?"no_estimate":clues.some(r=>r.state==="priced")?"candidate":clues.length?"pending":"no_match";
  const sorted=[...evidence].sort((a,b)=>({explicit:0,price_scope:1,conditional:2,negative:3,mention:4}[a.strength]-{explicit:0,price_scope:1,conditional:2,negative:3,mention:4}[b.strength]));
  return [{key,label,guidance,evidence:sorted.slice(0,5),evidenceCount:evidence.length,rows:clues.slice(0,8),rowCount:clues.length,state}];});
 items.sort((a,b)=>({no_match:0,pending:1,no_estimate:2,context_only:3,candidate:4}[a.state]-{no_match:0,pending:1,no_estimate:2,context_only:3,candidate:4}[b.state]));
 return {items,readable:selected.filter(d=>d.content_excerpt?.trim()).length,series:selected.length,fullRows:full.length,partial:inv.partial||pass.coverage.truncated>0||pass.coverage.passageLimitReached||pass.coverage.documentLimitReached||selected.length>75||clipped||items.some(x=>x.evidenceCount>x.evidence.length||x.rowCount>x.rows.length)||!selected.length};
}
