/** Local licensed price catalogue, not a quotation or automatically applied estimate. */
export const RMS_FILE_BYTES=2*1024*1024,RMS_EXPANDED_BYTES=12*1024*1024,RMS_ROWS=2000,RMS_BOOK_ROWS=6000,RMS_FILES=12;
export const RMS_HEADER=["typ","kod","opis","jednostka","cena"] as const;
export const RMS_TYPES=["R","M","S"] as const;
export const RMS_UNITS=["r-g","m-g","h","m","mb","m²","m³","szt.","kg","t","l","kpl.","opak.","rolka","par.","dm³"] as const;
export type RmsType=typeof RMS_TYPES[number];
export type RmsMeta={source:string;edition:string;region:string;asOf:string;currency:"PLN"|"EUR"|"USD";basis:"net"|"gross";licenseRef:string;validUntil:string|null;attested:true};
export type RmsLine={row:number;type:RmsType;code:string;description:string;unit:string;priceMicros:number};
export type RmsBatch={schema:1;sha256:string;name:string;sheet:string|null;meta:RmsMeta;rows:RmsLine[];importedAt:string};
export type RmsBook={schema:1;batches:RmsBatch[]};
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v:unknown,max:number):v is string=>typeof v==="string"&&v===v.trim()&&v.length>=1&&v.length<=max&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v)&&!/^\s*[=+@-]/u.test(v);
const normalize=(v:string)=>v.normalize("NFC").trim().toLocaleLowerCase("pl-PL").replace(/\s+/gu," ");
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const positive=(v:unknown,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0&&v<=max;
export function rmsDay(v:unknown):v is string{
 if(typeof v!=="string"||!/^20\d\d-\d\d-\d\d$/.test(v))return false;
 const d=new Date(v+"T00:00:00Z");return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===v;
}
export function quarter(v:string){return v.slice(0,4)+" Q"+Math.ceil(Number(v.slice(5,7))/3);}
export function readRmsMeta(v:unknown):RmsMeta|null{
 if(!plain(v)||!exact(v,["source","edition","region","asOf","currency","basis","licenseRef","validUntil","attested"])||!text(v.source,150)||!text(v.edition,100)||!text(v.region,100)||!rmsDay(v.asOf)||!["PLN","EUR","USD"].includes(String(v.currency))||!["net","gross"].includes(String(v.basis))||!text(v.licenseRef,250)||!(v.validUntil===null||rmsDay(v.validUntil))||v.attested!==true)return null;
 return v as unknown as RmsMeta;
}
const localDay=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export function licenseCurrent(meta:RmsMeta,today=localDay()){return meta.validUntil===null||meta.validUntil>=today;}
export function normalizeRmsUnit(v:string){
 const n=normalize(v);
 const aliases:Record<string,string>={"m2":"m²","m^2":"m²","m3":"m³","m^3":"m³","dm3":"dm³","szt":"szt.","kpl":"kpl.","opak":"opak.","par":"par."};
 const key=aliases[n]??n;return RMS_UNITS.includes(key as never)?key:null;
}
export function parseRmsPrice(v:string|number,decimal:"comma"|"dot"):number|null{
 // No grouping, currency symbols, scientific notation, signed/zero values or inferred decimal separator.
 if(typeof v==="number"){const m=Math.round(v*1e6);return Number.isFinite(v)&&v>0&&v<=1e8&&Number.isSafeInteger(m)&&Math.abs(v*1e6-m)<=Math.max(1e-7,Number.EPSILON*v*1e6*4)?m:null;}
 const re=decimal==="comma"?/^\d{1,9}(?:,\d{1,6})?$/:/^\d{1,9}(?:\.\d{1,6})?$/;
 if(!re.test(v))return null;
 const [whole,fraction=""]=v.replace(",",".").split("."),m=Number(whole)*1e6+Number(fraction.padEnd(6,"0"));
 return positive(m,1e14)?m:null;
}
function rowFromCells(c:readonly (string|number)[],row:number,decimal:"comma"|"dot"):RmsLine{
 const [type,code,description,unit,price]=c;
 const err=()=>new Error("Wiersz "+row+": wymagane R/M/S, kod tekstowy, pełny opis, rozpoznana jednostka i dodatnia cena w wybranym formacie.");
 if(c.length!==5||typeof type!=="string"||!RMS_TYPES.includes(type as never)||!text(code,100)||!text(description,400)||typeof unit!=="string")throw err();
 const u=normalizeRmsUnit(unit),p=parseRmsPrice(price,decimal);if(!u||p===null||type==="R"&&!["r-g","h"].includes(u)||type==="S"&&!["m-g","h"].includes(u)||type==="M"&&["r-g","m-g","h"].includes(u))throw err();
 return {row,type:type as RmsType,code,description,unit:u,priceMicros:p};
}
function rowKey(r:RmsLine){return JSON.stringify([r.type,normalize(r.code)]);}
function checkRows(rows:RmsLine[]){
 if(!rows.length||rows.length>RMS_ROWS)throw Error("Wymagane 1–2000 pozycji.");
 const codes=new Set<string>();for(const r of rows){const k=rowKey(r);if(codes.has(k))throw Error("Powtórzony kod RMS w wierszu "+r.row+". Rozdziel jednoznaczne katalogi.");codes.add(k);}
 return rows;
}
export function parseRmsCsv(bytes:ArrayBuffer,decimal:"comma"|"dot"){
 if(!bytes.byteLength||bytes.byteLength>RMS_FILE_BYTES)throw Error("CSV do 2 MiB.");
 const raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes).replace(/^\uFEFF/,"");
 if(/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/u.test(raw))throw Error("CSV musi być UTF-8 z separatorami średnikowymi.");
 // One physical record per line; quoted semicolons and doubled quotes allowed, multiline fields rejected.
 const lines=raw.split(/\r?\n/);if(lines.at(-1)==="")lines.pop();if(lines.length>RMS_ROWS+1)throw Error("Limit 2000 pozycji.");
 function cells(line:string){
  const out:string[]=[];let i=0;
  while(i<=line.length){let value="";if(line[i]==='"'){i++;let closed=false;while(i<line.length){if(line[i]!=='"'){value+=line[i++];continue;}if(line[i+1]==='"'){value+='"';i+=2;continue;}i++;closed=true;break;}if(!closed||i<line.length&&line[i]!==";")throw Error("Nieprawidłowy cudzysłów CSV.");}
   else{while(i<line.length&&line[i]!==";"){if(line[i]==='"')throw Error("Nieprawidłowy cudzysłów CSV.");value+=line[i++];}}
   out.push(value.trim());if(i===line.length)break;i++;
  }return out;
 }
 if(JSON.stringify(cells(lines[0]??""))!==JSON.stringify(RMS_HEADER))throw Error("Oczekiwano dokładnego nagłówka: "+RMS_HEADER.join(";"));
 return checkRows(lines.slice(1).map((line,i)=>rowFromCells(cells(line),i+2,decimal)));
}
export function parseRmsTable(cells:readonly (readonly (string|number)[])[],decimal:"comma"|"dot"){
 if(cells.length>RMS_ROWS+1||JSON.stringify(cells[0])!==JSON.stringify(RMS_HEADER))throw Error("Wymagany nagłówek RMS w wierszu 1, kolumny A:E.");
 return checkRows(cells.slice(1).map((r,i)=>rowFromCells(r,i+2,decimal)));
}
export function readRmsBatch(v:unknown):RmsBatch|null {
 if(!plain(v)||!exact(v,["schema","sha256","name","sheet","meta","rows","importedAt"])||v.schema!==1||!hash(v.sha256)||!text(v.name,150)||/[\\/:]/u.test(v.name)||!(/\.csv$/i.test(v.name)&&v.sheet===null||/\.xlsx$/i.test(v.name)&&text(v.sheet,31))||!readRmsMeta(v.meta)||typeof v.importedAt!=="string"||!Number.isFinite(Date.parse(v.importedAt))||!Array.isArray(v.rows)||v.rows.length<1||v.rows.length>RMS_ROWS)return null;
 const rows:RmsLine[]=[];
 for(const [i,r] of v.rows.entries()){if(!plain(r)||!exact(r,["row","type","code","description","unit","priceMicros"])||r.row!==i+2||!RMS_TYPES.includes(r.type as never)||!text(r.code,100)||!text(r.description,400)||typeof r.unit!=="string"||normalizeRmsUnit(r.unit)!==r.unit||!positive(r.priceMicros,1e14)||r.type==="R"&&!["r-g","h"].includes(r.unit)||r.type==="S"&&!["m-g","h"].includes(r.unit)||r.type==="M"&&["r-g","m-g","h"].includes(r.unit))return null;rows.push(r as RmsLine);}
 try{checkRows(rows);}catch{return null;}return v as unknown as RmsBatch;
}
function editionKey(m:RmsMeta){return JSON.stringify([normalize(m.source),normalize(m.edition),normalize(m.region),m.currency,m.basis]);}
export function readRmsBook(v:unknown):RmsBook|null {
 if(!plain(v)||!exact(v,["schema","batches"])||v.schema!==1||!Array.isArray(v.batches)||v.batches.length>RMS_FILES)return null;
 const hashes=new Set<string>(),keys=new Set<string>(),dates=new Map<string,string>(),batches:RmsBatch[]=[];let total=0;
 for(const raw of v.batches){const b=readRmsBatch(raw);if(!b||hashes.has(b.sha256))return null;hashes.add(b.sha256);total+=b.rows.length;const edition=editionKey(b.meta);if(dates.has(edition)&&dates.get(edition)!==b.meta.asOf)return null;dates.set(edition,b.meta.asOf);
  for(const r of b.rows){const key=edition+rowKey(r);if(keys.has(key))return null;keys.add(key);}batches.push(b);}
 return total<=RMS_BOOK_ROWS?{schema:1,batches}:null;
}
export function admitRmsBatch(book:RmsBook,b:RmsBatch,today=localDay()):RmsBook{
 if(!readRmsBook(book)||!readRmsBatch(b)||!licenseCurrent(b.meta,today)||b.meta.asOf>today)throw Error("Nieprawidłowy katalog, data przyszła lub wygasłe uprawnienie.");
 if(book.batches.some(x=>x.sha256===b.sha256))throw Error("Ten sam plik SHA-256 jest już zapisany.");
 const next=readRmsBook({schema:1,batches:[...book.batches,b]});
 if(!next)throw Error("Powtórzony kod lub sprzeczna data tego samego wydania, albo limit 12 plików / 6000 pozycji.");
 return next;
}
export type RmsCandidate={batch:RmsBatch;line:RmsLine};
export function findRms(book:RmsBook,query:string,type:RmsType,unit:string,today=localDay()){
 const u=normalizeRmsUnit(unit),q=normalize(query);
 if(!u||q.length<2||!RMS_TYPES.includes(type))return [];
 return book.batches.flatMap(b=>licenseCurrent(b.meta,today)?b.rows.filter(r=>r.type===type&&r.unit===u&&(normalize(r.code).includes(q)||normalize(r.description).includes(q))).map(line=>({batch:b,line})):[]).sort((a,b)=>b.batch.meta.asOf.localeCompare(a.batch.meta.asOf)||a.line.code.localeCompare(b.line.code,"pl")).slice(0,40);
}
export function comparableRms(a:RmsCandidate,b:RmsCandidate,today=localDay()){
 const x=a.batch.meta,y=b.batch.meta,p=a.line,q=b.line;
 return licenseCurrent(x,today)&&licenseCurrent(y,today)&&x.asOf!==y.asOf&&normalize(x.source)===normalize(y.source)&&normalize(x.region)===normalize(y.region)&&x.currency===y.currency&&x.basis===y.basis&&p.type===q.type&&p.unit===q.unit&&normalize(p.code)===normalize(q.code)&&normalize(p.description)===normalize(q.description);
}
