/** Deterministic evidence-only contract review of stored excerpts, not a legal opinion. */
export type ContractRevision={id:string;title:string;version?:number|string|null;content_excerpt?:string|null;source_url?:string|null;created_at?:string|null};
export const CONTRACT_CATEGORIES=[
 ["penalties","Kary umowne i ograniczenia"],
 ["payment","Płatności i rozliczenia"],
 ["warranty","Gwarancja i rękojmia"],
 ["extra","Roboty dodatkowe i zmiany"],
 ["acceptance","Odbiory"],
 ["deadlines","Terminy realizacji"],
] as const;
export type ContractCategory=typeof CONTRACT_CATEGORIES[number][0];
export type ContractEvidence={category:ContractCategory;documentId:string;title:string;version:ContractRevision["version"];sourceUrl:string|null;excerpt:string;start:number;end:number;indicators:string[]};
const docTitle=/(?:\bswz\b|\bsiwz\b|specyfikacj[aięęe]\s+warunk|(?:projekt|wz[oó]r|postanowienia|warunki|załącznik|tekst)\s+(?:do\s+)?umow|\bumow[ayę]\b|kontrakt)/iu;
const cues:Record<ContractCategory,RegExp>={
 penalties:/kar(?:a|y|ę|ach|ami|om)\s+umown|kar(?:a|y|ę)\s+za\b|odszkodowani|limit\s+kar|łączn[aąe]\s+(?:wysokoś|wartoś)\w*/iu,
 payment:/płatnoś|zapłat[ayę]|termin\w*\s+(?:płatnoś|zapłat)|faktur|rozliczeni|wynagrodzeni[aeo]\s+(?:ryczałtow|kosztorysow|częściow)|zaliczk/iu,
 warranty:/gwarancj|rękojmi|usuwani[ea]\s+wad|usuni[eę]ci[ea]\s+wad/iu,
 extra:/robot[ay]\s+dodatkow|robot[ay]\s+zamienn|zmian[ayę]\s+(?:umow|zakres)|aneks|zamówieni[a-ząęłóśżź]+\s+dodatkow|waloryzacj/iu,
 acceptance:/odbior(?:u|y|em|ów)|odbiór|protok[oó]ł\s+(?:odbior|końcow)|odmow[aę]\s+odbior/iu,
 deadlines:/termin\w*\s+(?:realizacj|wykonani|zakończeni|rozpoczęci|przekazani|ukończeni)|czas\s+realizacj|harmonogram\w*|opóźnieni[aeu]\s+w\s+wykonani/iu
};
const valueCues=[/\d+(?:[,.]\d+)?\s*%/gu,/\d+(?:[,.]\d+)?\s*(?:zł(?:ote|otych)?|PLN)\b/giu,/\d+\s*(?:dni|dniach|dzień|doby|dobę|tygodni(?:e|a)?|miesięcy|miesiąc(?:e|a)?|lat|rok(?:u)?|godzin(?:y|ę)?)\b/giu,/\b\d{1,2}[.\-/]\d{1,2}[.\-/]\d{4}\b/gu,/(?:łączn[aąe]\s+(?:wysokość|wartość)|maksymaln\w+\s+(?:wysokość|kwot\w+)|(?:od|do)\s+(?:wartości|wynagrodzenia)|(?:brutto|netto)|za\s+każd\w+\s+(?:dzień|dobę)|(?:za|w)\s+(?:zwłok\w+|opóźnieni\w+))/giu];
const MAX_DOCUMENTS=75,MAX_TEXT=20000,MAX_PER_CATEGORY=12;
function safeLink(value:string|null|undefined){try{const u=new URL(value??"");return ["http:","https:"].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}}
function validVersion(value:ContractRevision["version"]){return value!=null&&Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):null;}
/** Preserve exact offsets in the original text. Split paragraphs and meaningful sentence endings,
 * keeping rates and decimal values intact. */
function paragraphs(value:string){
 const boundaries=[0];for(const match of value.matchAll(/\r?\n\s*\r?\n|(?<=[.!?;])\s+(?=[\p{Lu}])/gu)){boundaries.push(match.index!+match[0].length);}
 boundaries.push(value.length);
 const out:{start:number;end:number;text:string}[]=[];
 for(let i=0;i<boundaries.length-1;i++){let start=boundaries[i],end=boundaries[i+1];while(start<end&&/\s/u.test(value[start]))start++;while(end>start&&/\s/u.test(value[end-1]))end--;if(start<end)out.push({start,end,text:value.slice(start,end)});}
 return out;
}
export function reviewContract(documents:readonly ContractRevision[]){
 const scoped=documents.filter(d=>docTitle.test(d.title));
 // When a single newer numbered version is known, omit older versions to avoid obsolete rates.
 const selected=scoped.filter(d=>{const same=scoped.filter(x=>x.title===d.title);const versions=same.map(x=>validVersion(x.version));if(versions.some(x=>x===null))return true;return validVersion(d.version)===Math.max(...versions as number[]);});
 const result:Record<ContractCategory,ContractEvidence[]>=Object.fromEntries(CONTRACT_CATEGORIES.map(([key])=>[key,[]])) as unknown as Record<ContractCategory,ContractEvidence[]>;
 const skipped=selected.filter(d=>!d.content_excerpt?.trim()||d.content_excerpt.length>MAX_TEXT).length;
 const ambiguousTitles=[...new Set(selected.filter(d=>selected.filter(x=>x.title===d.title).length>1).map(d=>d.title))];
 const readable=selected.filter(d=>!!d.content_excerpt?.trim()&&d.content_excerpt!.length<=MAX_TEXT).slice(0,MAX_DOCUMENTS);
 const limited:ContractCategory[]=[];
 for(const d of readable){
  const value=d.content_excerpt!;
  for(const seg of paragraphs(value)){
   for(const [category] of CONTRACT_CATEGORIES){
    if(!cues[category].test(seg.text))continue;
    if(result[category].length>=MAX_PER_CATEGORY){if(!limited.includes(category))limited.push(category);continue;}
    const indicators=[...new Set(valueCues.flatMap(r=>[...seg.text.matchAll(r)].map(m=>m[0])))].slice(0,16);
    result[category].push({category,documentId:d.id,title:d.title,version:d.version,sourceUrl:safeLink(d.source_url),excerpt:seg.text,start:seg.start,end:seg.end,indicators});
   }
  }
 }
 return {categories:result,selectedCount:selected.length,readableCount:readable.length,skippedCount:skipped,excludedCount:documents.length-scoped.length,olderCount:scoped.length-selected.length,ambiguousTitles,limited,documentLimit:readable.length<selected.length-skipped};
}
