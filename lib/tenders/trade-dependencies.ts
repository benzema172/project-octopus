import {CHAT_DOCUMENT_LIMIT,chatDocumentVersion,type ChatDocument} from "./document-chat";
import {collectLocalDocumentPassages,type LocalDocumentPassage} from "./local-document-semantic";
import type {DrawingCostRow,DrawingEstimateIndex} from "./drawing-estimate-links";
import {currentProjectLinks,sameLinkRow,type ProjectLinkList} from "./reviewed-project-links";

export const INTERFACE_LIMIT=80, INTERFACE_ROW_LIMIT=8;
const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/gi,"l").toLowerCase();
const norm=(s:string)=>fold(s).replace(/\s+/gu," ").trim();
const device=/\b(?:pomp\w*|central\w*|wentylator\w*|wentylac\w*|sprezark\w*|urzadzen\w*|hydrofor\w*|agregat\w*|klimatyzat\w*|przepompown\w*|naped\w*)\b/;
const crossing=/\b(?:przejsc\w*|przepust\w*|otwor\w*|tulej\w*|przewiert\w*)\b/;
const structure=/\b(?:scian\w*|strop\w*|przegrod\w*|fundament\w*|dach\w*|konstrukcj\w*)\b/;
const service=/\b(?:instalac\w*|ruroc\w*|rur\w*|kana[łl]\w*|przewod\w*|kab[el]\w*)\b/;
const seal=/\b(?:uszczeln\w*|zabezpieczen\w*|obudow\w*|opask\w*|kolnierz\w*)\b/;
const fire=/\b(?:ppoz|przeciwpozar\w*|ogniochron\w*|ognioodporn\w*|ei\s*\d+)\b/;
const power=/\b(?:zasilan\w*|zasilaj\w*|zasilic|podlaczen\w* elektrycz\w*|obwod\w* zasil\w*)\b/;
const automation=/\b(?:automatyk\w*|sterowan\w*|sterownik\w*|bms|scada|akpia|sygnal\w*|monitoring)\b/;
const restoration=/\b(?:odtworz\w*|odbudow\w*|napraw\w*|przywroc\w*)\b/;
const surface=/\b(?:nawierzchni\w*|chodnik\w*|jezdni\w*|kostk\w*|tynk\w*|posadzk\w*|scian\w*|malowan\w*|teren\w*|zieleni\w*)\b/;
const earth=/\b(?:wykop\w*|robot\w* ziemn\w*|urob\w*|zasyp\w*|rurociag\w*)\b/;
const responsibility=/\b(?:po stronie|w zakresie branzy|w zakresie wykonawcy|odpowiada za|odpowiedzialnosc|obowiazek wykonawcy|nalezy do|dostarcza zamawiajacy|zapewnia zamawiajacy|nie obejmuje|poza zakresem|odrebn\w* opracowan\w*)\b/;
const qualifiers=/\b(?:nie|bez|wyklucz\w*|poza zakresem|opcjonaln\w*|jezeli|jesli|ewentualn\w*|w razie|lub|albo|wariant\w*)\b/;
const action=/\b(?:wykon\w*|nalezy|zapewn\w*|podlac\w*|przewid\w*|dostarcz\w*|odtworz\w*|uzgodn\w*|wymag\w*|uwzgledn\w*|obowiazek|odpowiada|po stronie|w zakresie|nie obejmuje|poza zakresem)\b/;
type Rule={label:string;trades:string;source:(s:string)=>boolean;row:(s:string)=>boolean;check:string};
const rules={
 penetration:{label:"Przejścia i otwory",trades:"Instalacje ↔ konstrukcja / budowlana",source:(s:string)=>crossing.test(s)&&structure.test(s)&&service.test(s),row:(s:string)=>crossing.test(s)&&(structure.test(s)||service.test(s)),check:"Kto wykonuje otwory, tuleje, obróbkę i odtworzenie przegród?"},
 firestop:{label:"Uszczelnienia i zabezpieczenia ppoż.",trades:"Instalacje ↔ budowlana / ppoż.",source:(s:string)=>seal.test(s)&&fire.test(s)&&(crossing.test(s)||service.test(s)),row:(s:string)=>seal.test(s)&&fire.test(s),check:"Czy przejścia wymagają klasy odporności ogniowej i kto je uszczelnia?"},
 power:{label:"Zasilanie urządzeń",trades:"Sanitarna / technologiczna ↔ elektryczna",source:(s:string)=>power.test(s)&&device.test(s),row:(s:string)=>power.test(s)&&(device.test(s)||/\b(?:kabel|kablow\w*|przewod\w*|obwod\w*|rozdzielnic\w*)\b/.test(s)),check:"Kto doprowadza zasilanie, zabezpiecza obwód i podłącza urządzenie?"},
 control:{label:"Automatyka i sterowanie",trades:"Technologiczna / sanitarna ↔ elektryczna / automatyka",source:(s:string)=>automation.test(s)&&(device.test(s)||/\b(?:integrac\w*|bms|scada|akpia)\b/.test(s)),row:(s:string)=>automation.test(s)&&(!/\b(?:demontaz\w*|rozbiork\w*)\b/.test(s)),check:"Kto zapewnia sterownik, okablowanie, komunikację, integrację i uruchomienie?"},
 restoration:{label:"Odtworzenia po robotach",trades:"Sanitarna / elektryczna / ziemna ↔ budowlana / drogowa",source:(s:string)=>restoration.test(s)&&surface.test(s)&&(earth.test(s)||service.test(s)||/\b(?:po robotach|po pracach|po wykonaniu)\b/.test(s)),row:(s:string)=>restoration.test(s)&&surface.test(s),check:"Czy powierzchnie po robotach mają być odtworzone w całym wymaganym zakresie?"},
 responsibility:{label:"Granice odpowiedzialności",trades:"Wykonawcy / zamawiający · do ustalenia",source:(s:string)=>responsibility.test(s),row:()=>false,check:"Która strona ma zrealizować wskazane czynności i czy zakres jest objęty ofertą?"}
} satisfies Record<string,Rule>;
export type InterfaceKind=keyof typeof rules;
export type InterfaceEvidence={key:string;kind:InterfaceKind;label:string;trades:string;check:string;source:LocalDocumentPassage;qualified:boolean;explicitAction:boolean;explicitResponsibility:boolean;rows:{row:DrawingCostRow;reviewed:boolean}[];rowCount:number;reviewedCount:number};
const titleKey=(t:string)=>t.normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL");
function uniqueCurrent(docs:readonly ChatDocument[]){
 const limited=docs.slice(0,CHAT_DOCUMENT_LIMIT),ids=new Map<string,number>(),by=new Map<string,ChatDocument[]>();
 for(const d of limited){ids.set(d.id,(ids.get(d.id)??0)+1);if(!d.id||!d.title?.trim())continue;const key=titleKey(d.title),g=by.get(key)??[];g.push(d);by.set(key,g);}
 let ambiguous=0;const current:ChatDocument[]=[];
 for(const g of by.values()){
  const vs=g.map(d=>({d,v:chatDocumentVersion(d)}));
  if(vs.some(x=>x.v===null||ids.get(x.d.id)!==1)){ambiguous++;continue;}
  const max=Math.max(...vs.map(x=>x.v!)),latest=vs.filter(x=>x.v===max);
  if(latest.length!==1){ambiguous++;continue;}
  current.push(latest[0].d);
 }
 return {current,ambiguous,recordLimit:docs.length>=CHAT_DOCUMENT_LIMIT};
}
function linkedExcerpt(a:LocalDocumentPassage,b:LocalDocumentPassage){
 return a.documentId===b.documentId&&a.version===b.version&&a.title===b.title&&a.offset===b.offset&&a.quote===b.quote&&(a.pageLabel??null)===(b.pageLabel??null);
}
export function analyzeTradeDependencies(docs:readonly ChatDocument[],index:DrawingEstimateIndex|null,revision:number,documentKey:string,links:ProjectLinkList|null){
 const {current,ambiguous,recordLimit}=uniqueCurrent(docs),selection=collectLocalDocumentPassages(current),coverage=selection.coverage;
 const currentIndex=index?.valid===true&&index.revision===revision&&revision>0;
 const full=currentIndex?index.rows.filter(r=>r.variants.includes("full")):[];
 const fullById=new Map(full.map(r=>[r.id,r]));
 const reviewed=currentIndex&&!recordLimit?currentProjectLinks(links,revision,documentKey):[];
 const approved=reviewed.flatMap(l=>{
  const s=l.link.source,row=fullById.get(l.link.row.id);
  if(s.kind!=="stored_excerpt"||!row||!sameLinkRow(l.link.row,row))return [];
  return [{row,source:{documentId:s.documentId,title:s.title,version:s.version,quote:s.quote,offset:s.offset,pageLabel:s.pageLabel??undefined,id:"",sourceUrl:null}}];
 });
 const rowsByKind=new Map<InterfaceKind,DrawingCostRow[]>();
 for(const kind of Object.keys(rules) as InterfaceKind[])rowsByKind.set(kind,full.filter(r=>rules[kind].row(norm(r.label))));
 const out:InterfaceEvidence[]=[];
 for(const p of selection.passages){
  // These are exact source fragments. Avoid mixing words from separate sentences
  // or table rows to create a fictional interface. Keep whole passage for reviewed links.
  const segments=p.quote.split(/\n+|(?<=[.!?;])\s+/u).map(norm).filter(Boolean);
  for(const [kind,rule] of Object.entries(rules) as [InterfaceKind,Rule][]){
   const matching=segments.filter(s=>rule.source(s));if(!matching.length)continue;
   const byId=new Map<string,{row:DrawingCostRow;reviewed:boolean}>();
   for(const a of approved)if(linkedExcerpt(p,a.source))byId.set(a.row.id,{row:a.row,reviewed:true});
   const qualified=matching.some(s=>qualifiers.test(s)),explicitAction=matching.some(s=>action.test(s)),explicitResponsibility=matching.some(s=>responsibility.test(s));
   for(const row of rowsByKind.get(kind)??[])if(!byId.has(row.id))byId.set(row.id,{row,reviewed:false});
   const candidates=[...byId.values()];
   out.push({key:p.documentId+":"+p.offset+":"+kind,kind,label:rule.label,trades:rule.trades,check:rule.check,source:p,qualified,explicitAction,explicitResponsibility,rows:candidates.slice(0,INTERFACE_ROW_LIMIT),rowCount:candidates.length,reviewedCount:candidates.filter(x=>x.reviewed).length});
  }
 }
 out.sort((a,b)=>Number(b.explicitResponsibility)-Number(a.explicitResponsibility)||Number(b.explicitAction)-Number(a.explicitAction)||Number(b.qualified)-Number(a.qualified)||a.source.title.localeCompare(b.source.title,"pl")||a.source.offset-b.source.offset||a.kind.localeCompare(b.kind));
 return {items:out.slice(0,INTERFACE_LIMIT),total:out.length,coverage,ambiguous,recordLimit,capped:recordLimit||coverage.passageLimitReached||coverage.truncated>0||out.length>INTERFACE_LIMIT,estimateState:currentIndex?full.length?"ready" as const:"empty" as const:"unavailable" as const,fullRows:full.length,reviewedAvailable:!!currentIndex&&!!links&&links.revision===revision&&links.documentKey===documentKey&&!links.partial&&!links.invalid&&!recordLimit,counts:Object.fromEntries(Object.keys(rules).map(k=>[k,out.filter(x=>x.kind===k).length]))};
}
export const INTERFACE_CATEGORIES=Object.entries(rules).map(([id,r])=>({id,label:r.label}));
