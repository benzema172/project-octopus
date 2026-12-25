import {chatDocumentLink,chatDocumentVersion,type ChatDocument} from "./document-chat";
import {TECHNICAL_CHAR_LIMIT,TECHNICAL_DOCUMENT_LIMIT} from "./technical-contradictions";

export const TECHNICAL_PARAMETER_LIMIT=160;
type Context="pipe"|"pump"|"valve"|"electrical";
const contexts={pipe:"Rury i kształtki",pump:"Pompy",valve:"Armatura",electrical:"Elektryka"} as const;
const norm=(s:string)=>s.normalize("NFC").toLocaleLowerCase("pl-PL").replace(/\s+/gu," ").trim();
const num="(\\d{1,8}(?:[,.]\\d{1,4})?)";
type Rule={key:string;label:string;unit:string;pattern:RegExp;prefix:RegExp;units?:Readonly<Record<string,number>>;material?:boolean};
const numeric=(key:string,label:string,unit:string,name:string,units?:Record<string,number>):Rule=>({
 key,label,unit,prefix:new RegExp("^(?:"+name+")(?=\\s|[:=\\d]|$)","iu"),pattern:new RegExp("^(?:"+name+")\\s*[:=]?\\s*"+num+(units?"\\s*("+Object.keys(units).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|")+")":"")+"$","iu"),units
});
const nominal=[
 numeric("dn","Średnica nominalna DN","DN","DN"),
 numeric("pn","Klasa nominalna PN","PN","PN"),
];
const pressure=numeric("workingPressure","Ciśnienie robocze","bar","ciśnienie robocze",{"bar":1,"mpa":10,"kpa":.01});
const rules:Record<Context,Rule[]>={
 pipe:[...nominal,numeric("sdr","Współczynnik SDR","SDR","SDR"),{key:"material",label:"Materiał",unit:"",pattern:/^(?:materiał\s*[:=]?\s*)?(PE\s*100(?:-RC|\s*RC)?|PE\s*80|PVC(?:-U|-O)?|PP(?:-R)?|żeliwo sferoidalne|stal nierdzewna)$/iu,prefix:/^(?:materiał|PE\s*\d|PVC\b|PP\b)/iu,material:true},pressure],
 valve:[...nominal,pressure],
 pump:[numeric("flow","Wydajność Q","m³/h","Q|wydajność|przepływ",{"m³/h":1,"m3/h":1,"l/s":3.6,"l/min":.06}),numeric("head","Wysokość podnoszenia H","m","H|wysokość podnoszenia",{m:1}),numeric("p1","Moc pobierana P1","kW","P1|moc pobierana",{kw:1,w:.001}),numeric("p2","Moc oddawana P2","kW","P2|moc oddawana",{kw:1,w:.001}),numeric("power","Moc (rodzaj nieokreślony)","kW","moc|P",{kw:1,w:.001})],
 electrical:[numeric("voltage","Napięcie","V","U|napięcie",{kv:1000,v:1}),numeric("current","Prąd","A","I|prąd",{a:1,ma:.001}),numeric("power","Moc (rodzaj nieokreślony)","kW","P|moc",{kw:1,w:.001}),numeric("section","Przekrój żyły","mm²","przekrój(?: żyły)?",{"mm²":1,"mm2":1})]
};
const candidate:Record<Context,RegExp>={
 pipe:/^(?:DN|PN|SDR)\s*(?=[:=\d]|$)|^(?:materiał|ciśnienie robocze)(?=\s|[:=]|$)|^(?:PE\s*\d|PVC\b|PP\b)/iu,
 valve:/^(?:DN|PN)\s*(?=[:=\d]|$)|^ciśnienie robocze(?=\s|[:=]|$)/iu,
 pump:/^(?:Q|H|P1|P2|P)\s*(?=[:=\d]|$)|^(?:wydajność|przepływ|wysokość podnoszenia|moc)(?=\s|[:=]|$)/iu,
 electrical:/^(?:U|I|P)\s*(?=[:=\d]|$)|^(?:napięcie|prąd|moc|przekrój)(?=\s|[:=]|$)/iu
};
function contextFor(subject:string):Context|null {
 const s=norm(subject);
 const matches:Context[]=[];
 if(/^(?:rur(?:a|y|ociąg|ociągi)|przyłącze|przewód (?:wodociągowy|kanalizacyjny)|kształtka|odcinek rurociągu)(?=\s|$)/u.test(s))matches.push("pipe");
 if(/^(?:pompa|zestaw pompowy|pompy)(?=\s|$)/u.test(s))matches.push("pump");
 if(/^(?:zawór|zasuwa|przepustnica|hydrant|armatura|reduktor)(?=\s|$)/u.test(s))matches.push("valve");
 if(/^(?:kabel|przewód elektryczny|rozdzielnica|obwód|silnik|zabezpieczenie|wyłącznik|transformator)(?=\s|$)/u.test(s))matches.push("electrical");
 return matches.length===1?matches[0]:null;
}
const isIdentified=(s:string)=>/(?:\b[A-Z]{1,5}[- ]?\d{1,6}[A-Z]?\b|\bnr\s*\d{1,6}\b)/iu.test(s.replace(/\bPE\s*\d+(?:-RC)?\b/giu,"").replace(/\b(?:DN|PN|SDR)\s*\d+/giu,""));
export type ParameterEvidence={documentId:string;title:string;version:number;sourceUrl:string|null;page?:number;line:number;offset:number;quote:string;segment:string;subject:string;context:Context;parameter:string;label:string;value:string;canonical:number|string|null;unit:string;issue?:string;identified:boolean};
export type ParameterRow={key:string;subject:string;context:Context;contextLabel:string;label:string;parameter:string;state:"single"|"agreement"|"difference"|"review";evidence:ParameterEvidence[];evidenceCount:number};
const nativeHeader=/^\[Wyciąg z lokalnego pliku; SHA-256: [a-f0-9]{64};/;
const ocrHeader=/^\[Wyciąg OCR strony ([1-9]|1\d|20)\/([1-9]|1\d|20); SHA-256(?: oryginału)?: [a-f0-9]{64};/;
const localOcr=/^\[Wyciąg OCR: strona ([1-9]\d{0,2})\/([1-9]\d{0,2}) \(z PDF\); SHA-256 PDF: [a-f0-9]{64}; PDFium i Tesseract lokalnie \(pol\+eng\);/;
function extract(d:ChatDocument,v:number){
 const raw=d.content_excerpt??"",native=nativeHeader.test(raw)&&/\.pdf$/i.test(d.title);
 const pages=native?[...raw.matchAll(/^\[Strona ([1-9]|1\d|20)\][\t ]*\r?$/gm)]:[];
 const ordered=pages.every((m,i)=>i===0||Number(m[1])>Number(pages[i-1][1]));
 const header=ocrHeader.exec(raw)??localOcr.exec(raw);
 let page=!native&&header&&Number(header[1])<=Number(header[2])&&Number(header[2])<=200?Number(header[1]):undefined;
 let offset=0,line=0,unreadable=0;const items:ParameterEvidence[]=[];
 for(const rawLine of raw.split("\n")){
  const start=offset;line++;offset+=rawLine.length+1;if(start>=TECHNICAL_CHAR_LIMIT)break;
  if(rawLine.length>320||start+rawLine.length>TECHNICAL_CHAR_LIMIT||(raw.length>=TECHNICAL_CHAR_LIMIT&&start+rawLine.length>=TECHNICAL_CHAR_LIMIT)){unreadable++;continue;}
  const quote=rawLine.trim(),p=native?quote.match(/^\[Strona ([1-9]|1\d|20)\]$/):null;
  if(p){page=ordered?Number(p[1]):undefined;continue;}
  // Explicit subject separator only. No context inferred from nearby prose,
  // column positions, file names or drawing geometry.
  const row=quote.match(/^(.{3,110}?)\s*(?:\||[–—]|\s-\s|:)\s*(.+)$/u);
  if(!row)continue;
  const subject=row[1].trim(),ctx=contextFor(subject);if(!ctx)continue;
  if(/[\[\]<>|;=]/u.test(subject)||/\b(?:lub|albo|wariant|opcjonalnie|minimum|maksimum|od|do|około|nie|bez)\b/iu.test(subject)){unreadable++;continue;}
  const identified=isIdentified(subject);
  const rowItems:ParameterEvidence[]=[];let unknown=false;
  for(const segment of row[2].split(/\s*(?:[;|]|,\s+)\s*/u).map(s=>s.trim()).filter(Boolean)){
   const base={documentId:d.id,title:d.title,version:v,sourceUrl:chatDocumentLink(d.source_url),...(page===undefined?{}:{page}),line,offset:start+rawLine.indexOf(quote),quote,segment,subject,context:ctx,identified};
   let matched=false;
   for(const rule of rules[ctx]){
    const m=rule.pattern.exec(segment);if(!m)continue;matched=true;
    const matter=rule.material?norm(m[1]).replace(/\s+/g,"").replace(/^(pe100)rc$/,"$1-rc"):null;
    const number=Number(m[1].replace(",","."));
    const canonical=rule.material?matter:Math.round(number*(rule.units?rule.units[norm(m[2])]??NaN:1)*1e6)/1e6;
    if(typeof canonical==="number"&&(!Number.isFinite(canonical)||canonical<=0|| (rule.units&&!/^(?:bar|MPa|kPa|m³\/h|m3\/h|l\/s|l\/min|m|kW|W|kV|V|A|mA|mm²|mm2)$/.test(m[2])))){rowItems.push({...base,parameter:rule.key,label:rule.label,value:segment,canonical:null,unit:rule.unit,issue:"Nieustalona lub nieprawidłowa wartość"});break;}
    rowItems.push({...base,parameter:rule.key,label:rule.label,value:segment,canonical,unit:rule.unit,...(!identified?{issue:"Brak jednoznacznego identyfikatora elementu"}:{})});break;
   }
   if(!matched){
    if(candidate[ctx].test(segment)){const rule=rules[ctx].find(x=>x.prefix.test(segment));rowItems.push({...base,parameter:rule?.key??"unparsed",label:rule?.label??"Parametr do ręcznego odczytu",value:segment,canonical:null,unit:rule?.unit??"",issue:"Zakres, brak jednostki, wiele wartości lub nieobsługiwany zapis"});}
    else {unreadable++;unknown=true;}
   }
  }
  items.push(...rowItems.map(e=>unknown&&!e.issue?{...e,issue:"Dodatkowy nierozpoznany zapis w tym samym wierszu"}:e));
 }
 return {items,unreadable};
}
export function analyzeTechnicalParameters(documents:readonly ChatDocument[]){
 const list=documents.slice(0,TECHNICAL_DOCUMENT_LIMIT),ids=new Map<string,number>();
 for(const d of list)ids.set(d.id,(ids.get(d.id)??0)+1);
 const groups=new Map<string,ChatDocument[]>();let duplicate=0;
 for(const d of list){
  if(!d.id||!d.title.trim()||ids.get(d.id)!==1){duplicate++;continue;}
  const key=norm(d.title),g=groups.get(key)??[];g.push(d);groups.set(key,g);
 }
 const evidence=new Map<string,ParameterEvidence[]>();let missing=0,ambiguousVersions=0,readable=0,truncated=0,unreadable=0,extracted=0;
 // If the input is capped or contains duplicate IDs, current versions cannot
 // be reliably determined. Exclude all titles touched by duplicate IDs.
 const duplicateTitles=new Set(list.filter(d=>(ids.get(d.id)??0)>1).map(d=>norm(d.title)));
 for(const [title,g] of groups){
  const vs=g.map(d=>({d,v:chatDocumentVersion(d)}));
  if(duplicateTitles.has(title)||vs.some(x=>x.v===null)){ambiguousVersions++;continue;}
  const max=Math.max(...vs.map(x=>x.v!)),latest=vs.filter(x=>x.v===max);
  if(latest.length!==1){ambiguousVersions++;continue;}
  const {d}=latest[0];if(!d.content_excerpt?.trim()){missing++;continue;}readable++;
  if(d.content_excerpt.length>=TECHNICAL_CHAR_LIMIT)truncated++;
  const result=extract(d,max);unreadable+=result.unreadable;
  result.items.forEach((e,i)=>{
   extracted++;
   const key=e.identified&&e.parameter!=="unparsed"?[e.context,norm(e.subject),e.parameter].join("\0"):[e.documentId,e.offset,i].join("\0");
   const values=evidence.get(key)??[];values.push(e);evidence.set(key,values);
  });
 }
 const rows:ParameterRow[]=[];
 for(const [key,all] of evidence){
  const e=all[0],seen=new Set<string>(),unique=all.filter(x=>{const k=[x.documentId,x.canonical,x.segment,x.issue].join("\0");if(seen.has(k))return false;seen.add(k);return true;});
  const per=new Map<string,Set<number|string|null>>();
  for(const x of unique){const values=per.get(x.documentId)??new Set();values.add(x.canonical);per.set(x.documentId,values);}
  const differing=new Set(unique.map(x=>x.canonical)).size>1;
  const state=documents.length>TECHNICAL_DOCUMENT_LIMIT||unique.some(x=>x.issue||x.canonical===null)||[...per.values()].some(s=>s.size>1)?"review":per.size===1?"single":differing?"difference":"agreement";
  const values=new Set<number|string|null>(),first=unique.filter(x=>{if(values.has(x.canonical))return false;values.add(x.canonical);return true;});
  rows.push({key,subject:e.subject,context:e.context,contextLabel:contexts[e.context],label:e.label,parameter:e.parameter,state,evidence:[...first,...unique.filter(x=>!first.includes(x))].slice(0,8),evidenceCount:unique.length});
 }
 rows.sort((a,b)=>({difference:0,review:1,single:2,agreement:3}[a.state]-{difference:0,review:1,single:2,agreement:3}[b.state])||a.subject.localeCompare(b.subject,"pl")||a.label.localeCompare(b.label,"pl"));
 return {rows:rows.slice(0,TECHNICAL_PARAMETER_LIMIT),rowCount:rows.length,readable,missing,ambiguousVersions,duplicate,truncated,unreadable,extracted,capped:documents.length>TECHNICAL_DOCUMENT_LIMIT||rows.length>TECHNICAL_PARAMETER_LIMIT};
}
