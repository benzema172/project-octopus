import {documentInventory} from "./document-inventory";
import {recognizeTenderScope} from "./scope-agent";
import type {ScopeAgentEvidence} from "./scope-agent-types";
import type {FactDocument} from "./document-series";
import type {ChatDocument} from "./document-chat";
const actions={install:"Montaż / wykonanie",remove:"Demontaż / rozbiórka",earth:"Wykop / roboty ziemne",test:"Badania / próby",restore:"Odtworzenie",supply:"Dostawa"} as const;
const subjects={pipe:"Rurociąg / sieć",hydrant:"Hydrant",valve:"Zasuwa / zawór",chamber:"Studnia / studzienka",paving:"Kostka brukowa",base:"Podbudowa",asphalt:"Nawierzchnia asfaltowa",cable:"Kabel / przewód",lighting:"Oświetlenie",pump:"Pompa",vent:"Wentylacja",wall:"Ściana / mur",roof:"Pokrycie dachu",tile:"Płytki",plaster:"Tynk",earth:"Grunt / wykop",floor:"Posadzka"} as const;
type Action=keyof typeof actions;type Subject=keyof typeof subjects;
const fold=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const actionRules:[Action,RegExp][]=[
 ["remove",/\b(?:demont\w*|rozbiork\w*|rozebran\w*|usunieci\w*)\b/u],
 ["restore",/\b(?:odtworz\w*|przywroc\w*|odbudow\w*)\b/u],
 ["earth",/\b(?:wykonan\w* wykop\w*|wykonac wykop\w*|robot\w* ziemn\w*|wykop\w* (?:reczn\w*|mechaniczn\w*|kopark\w*|oraz przekop\w*)|korytowan\w*)\b/u],
 ["test",/\b(?:prob\w* szczeln\w*|badani\w*|pomiar\w*|plukan\w*|dezynfek\w*|inspekcj\w*)\b/u],
 ["supply",/\b(?:dostaw\w*|dostarczen\w*)\b/u],
 ["install",/\b(?:montaz\w*|zamontow\w*|uloz\w*|ukladan\w*|wykonan\w*|wykonac|budow\w*|wybudow\w*|osadzen\w*|murowan\w*)\b/u],
];
const subjectRules:[Subject,RegExp][]=[
 ["pipe",/\b(?:rurociag\w*|rur\w* (?:typu )?(?:pe\d*|pvc|pp|stalow\w*|zeliwn\w*)|siec\w* (?:wodociag\w*|kanaliz\w*))\b/u],
 ["hydrant",/\bhydrant\w*\b/u],["valve",/\b(?:zasuw\w*|zawor\w*)\b/u],["chamber",/\b(?:studzien\w*|studni\w*)\b/u],
 ["paving",/\bkostk\w* brukow\w*\b/u],["base",/\bpodbudow\w*\b/u],["asphalt",/\b(?:nawierzchni\w* asfalt\w*|beton\w* asfalt\w*)\b/u],
 ["cable",/\b(?:kabl\w*|kabel\w*|przewod\w* elektrycz\w*)\b/u],["lighting",/\b(?:oswietleni\w*|opraw\w* oswietleniow\w*)\b/u],
 ["pump",/\bpomp\w*\b/u],["vent",/\b(?:kanal\w* wentylac\w*|central\w* wentylac\w*|wentylator\w*)\b/u],
 ["wall",/\b(?:scian\w*|mur\w*)\b/u],["roof",/\b(?:pokryci\w* dach\w*|pap\w* termozgrzewal\w*)\b/u],
 ["tile",/\b(?:plytk\w* (?:ceramiczn\w*|gres\w*)|gres\w*)\b/u],["plaster",/\btynk\w*\b/u],
 ["floor",/\bposadzk\w*\b/u],["earth",/\b(?:wykop\w*|grunt\w*|koryt\w*)\b/u],
];
const excluded=/\b(?:lub|albo|wariant\w*|opcjonaln\w*|ewentualn\w*|przyklad\w*|referencj\w*|poza zakresem|nie (?:nalezy|obejmuje|wykonac|przewiduje|wymaga))\b/u;
type Attr={key:"dn"|"pn"|"thickness"|"material";value:string};
function attrs(q:string):Attr[]{const n=fold(q),result:Attr[]=[];for(const m of n.matchAll(/\b(dn|pn)\s*[-:=]?\s*(\d{1,4})\b/gu))result.push({key:m[1] as "dn"|"pn",value:m[2]});for(const m of n.matchAll(/\b(?:grubosci?|gr\.?|grub\.)\s*[:=]?\s*(\d{1,3}(?:[,.]\d{1,2})?)\s*(mm|cm)\b/gu))result.push({key:"thickness",value:String(Number(m[1].replace(",","."))*(m[2]==="cm"?10:1))+" mm"});for(const m of n.matchAll(/\b(pe\s*100|pe\s*80|pvc|pp|stalow\w*|żeliwn\w*|zeliwn\w*|betonow\w*)\b/gu))result.push({key:"material",value:m[1].replace(/\s+/gu,"").replace(/^stalow\w*$/u,"stal").replace(/^zeliwn\w*$/u,"żeliwo").replace(/^betonow\w*$/u,"beton")});return result.filter((a,i)=>result.findIndex(b=>b.key===a.key&&b.value===a.value)===i);}
function classify(q:string){const n=fold(q);if(excluded.test(n)||q.includes("?"))return null;
 const matches=actionRules.filter(([,r])=>r.test(n)).map(([k])=>k);
 // A sentence like “wykonanie wykopu” is earth, not two alternative work actions.
 const explicitInstall=/\b(?:montaz\w*|zamontow\w*|uloz\w*|ukladan\w*|osadzen\w*|murowan\w*)\b/u.test(n);
 const acts=matches.filter(k=>k!=="install"||matches.length===1||explicitInstall);if(acts.length!==1)return null;
 const objs=subjectRules.filter(([,r])=>r.test(n)).map(([k])=>k).filter(s=>s!=="earth"||acts[0]==="earth");
 if(objs.length!==1)return null;return {action:acts[0],subject:objs[0],attributes:attrs(q)};
}
export type ScopeComparisonEvidence=ScopeAgentEvidence&{action:Action;subject:Subject;attributes:Attr[]};
export type ComparisonState="candidate"|"attribute_difference"|"unmatched_project"|"unmatched_boq"|"unavailable";
export type ProjectBoqPair={key:string;label:string;state:ComparisonState;project:ScopeComparisonEvidence[];boq:ScopeComparisonEvidence[];difference:string[];projectCount:number;boqCount:number};
const keys:Attr["key"][]=["dn","pn","thickness","material"];
const attrLabels={dn:"DN",pn:"PN",thickness:"Grubość",material:"Materiał"} as const;
function compareAttrs(a:ScopeComparisonEvidence[],b:ScopeComparisonEvidence[]){const result:string[]=[];for(const k of keys){const x=new Set(a.flatMap(e=>e.attributes.filter(v=>v.key===k).map(v=>v.value))),y=new Set(b.flatMap(e=>e.attributes.filter(v=>v.key===k).map(v=>v.value)));if(x.size===1&&y.size===1&&[...x][0]!==[...y][0])result.push(attrLabels[k]+": "+[...x][0]+" ↔ "+[...y][0]);}return result;}
export function compareProjectBoq(documents:readonly ChatDocument[],history?:{total:number|null;partial:boolean}){
 const inv=documentInventory(documents,history),scopeDocs:FactDocument[]=inv.packages.flatMap(p=>p.latest&&p.type&&["boq","project","st","opz"].includes(p.type)?[{id:p.latest.id,title:p.latest.title,version:p.max!,content_excerpt:p.latest.content_excerpt,source_url:p.latest.source_url}]:[]);
 const read=scopeDocs.filter(d=>d.content_excerpt?.trim()),result=recognizeTenderScope(scopeDocs,scopeDocs.length),groups=new Map<string,{project:ScopeComparisonEvidence[];boq:ScopeComparisonEvidence[];action:Action;subject:Subject}>();
 const docTypes=new Map(inv.packages.flatMap(p=>p.latest&&p.type?[[p.latest.id,p.type] as const]:[]));
 const projectDocs=read.filter(d=>docTypes.get(d.id)!=="boq").length,boqDocs=read.filter(d=>docTypes.get(d.id)==="boq").length;
 let skipped=0;for(const e of result.evidence){if(e.kind!=="works"&&e.kind!=="boq")continue;const c=classify(e.quote);if(!c){skipped++;continue;}const t=docTypes.get(e.documentId);if(!t||!["boq","project","st","opz"].includes(t))continue;const key=c.action+":"+c.subject,g=groups.get(key)??{project:[],boq:[],action:c.action,subject:c.subject};g[t==="boq"?"boq":"project"].push({...e,...c});groups.set(key,g);}
 const rows:ProjectBoqPair[]=[...groups].map(([key,g])=>{const a=g.project,b=g.boq,difference=compareAttrs(a,b);const state:ComparisonState=a.length&&b.length?difference.length?"attribute_difference":"candidate":!projectDocs||!boqDocs?"unavailable":a.length?"unmatched_project":"unmatched_boq";return {key,label:actions[g.action]+" · "+subjects[g.subject],state,project:a.slice(0,4),boq:b.slice(0,4),difference,projectCount:a.length,boqCount:b.length};});
 rows.sort((a,b)=>({attribute_difference:0,unmatched_project:1,unmatched_boq:2,unavailable:3,candidate:4}[a.state]-{attribute_difference:0,unmatched_project:1,unmatched_boq:2,unavailable:3,candidate:4}[b.state])||a.label.localeCompare(b.label,"pl"));
 return {rows:rows.slice(0,36),total:rows.length,projectDocs,boqDocs,skipped,partial:inv.partial||result.coverage.partial||!projectDocs||!boqDocs||rows.length>36||rows.some(r=>r.projectCount>r.project.length||r.boqCount>r.boq.length),counts:Object.fromEntries(["candidate","attribute_difference","unmatched_project","unmatched_boq","unavailable"].map(s=>[s,rows.filter(r=>r.state===s).length])) as Record<ComparisonState,number>};
}
