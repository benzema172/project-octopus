export const PUBLIC_TARIFF_KIND="public_tariff_observation_v1",PUBLIC_TARIFF_LIMIT=1000,PUBLIC_TARIFF_BATCH=50,PUBLIC_TARIFF_BODY_BYTES=100000;
export type PublicTariff={provider:string;facility:string;code:string;description:string;unit:"t"|"m3"|"m2"|"m"|"szt."|"kpl."|"h"|"doba";netPln:number;effectiveDate:string;checkedDate:string;sourceUrl:string;sourceSha256:string;page:number;condition:string};
const fields=["provider","facility","code","description","unit","netPln","effectiveDate","checkedDate","sourceUrl","sourceSha256","page","condition"] as const;
const units=new Set(["t","m3","m2","m","szt.","kpl.","h","doba"]);
const text=(v:unknown,n:number):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=n&&!/[\x00-\x1f\x7f]/u.test(v);
export const tariffCivilDate=(now:Date=new Date())=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
const date=(v:unknown):v is string=>typeof v==="string"&&/^20\d{2}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const source=(x:unknown)=>{if(!text(x,1000))return null;try{const u=new URL(x);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&u.hostname.includes(".")&&!/^(?:localhost|\d+\.\d+\.\d+\.\d+)$/.test(u.hostname)&&![...u.searchParams.keys()].some(k=>/token|secret|password|signature|session|auth|key/i.test(k))?u.href:null;}catch{return null;}};
const obj=(x:unknown)=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const fold=(v:string)=>v.normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL");
export function tariffFamily(t:PublicTariff){return [t.provider,t.facility,t.code,t.unit].map(fold).join("|");}
export function tariffKey(t:PublicTariff){return tariffFamily(t)+"|"+t.effectiveDate+"|"+t.sourceSha256;}
export function readPublicTariff(raw:unknown,now=new Date()):PublicTariff|null{
 const x=obj(raw);if(!x||Object.keys(x).length!==fields.length||fields.some(k=>!Object.hasOwn(x,k))||!text(x.provider,120)||!text(x.facility,120)||!text(x.code,70)||!text(x.description,400)||!text(x.unit,8)||!units.has(x.unit)||typeof x.netPln!=="number"||!Number.isFinite(x.netPln)||x.netPln<0||x.netPln>1e8||Math.abs(x.netPln*100-Math.round(x.netPln*100))>1e-6||!date(x.effectiveDate)||!date(x.checkedDate)||x.checkedDate>tariffCivilDate(now)||!source(x.sourceUrl)||typeof x.sourceSha256!=="string"||!/^([a-f0-9]{64})$/.test(x.sourceSha256)||typeof x.page!=="number"||!Number.isSafeInteger(x.page)||x.page<1||x.page>500||!text(x.condition,400))return null;
 return {provider:x.provider.trim(),facility:x.facility.trim(),code:x.code.trim(),description:x.description.trim(),unit:x.unit as PublicTariff["unit"],netPln:x.netPln,effectiveDate:x.effectiveDate,checkedDate:x.checkedDate,sourceUrl:source(x.sourceUrl)!,sourceSha256:x.sourceSha256,page:x.page,condition:x.condition.trim()};
}
export function parseTariffBatch(raw:unknown,now=new Date()){
 if(!Array.isArray(raw)||!raw.length||raw.length>PUBLIC_TARIFF_BATCH)return null;
 const parsed=raw.map(x=>readPublicTariff(x,now));if(parsed.some(x=>x===null))return null;
 const list=parsed as PublicTariff[],keys=new Set(list.map(tariffKey));if(keys.size!==list.length)return null;return list;
}
export function tariffCatalog(tariffs:readonly PublicTariff[],today:string){
 const grouped=new Map<string,PublicTariff[]>();for(const t of tariffs){const k=tariffFamily(t),a=grouped.get(k)??[];a.push(t);grouped.set(k,a);}
 return [...grouped].map(([key,records])=>{
  records.sort((a,b)=>b.effectiveDate.localeCompare(a.effectiveDate)||b.checkedDate.localeCompare(a.checkedDate)||a.sourceSha256.localeCompare(b.sourceSha256));
  const latestEffective=records.find(r=>r.effectiveDate<=today)?.effectiveDate??null,latest=latestEffective?records.filter(r=>r.effectiveDate===latestEffective):[],conflict=new Set(latest.map(x=>x.netPln)).size>1;
  const future=records.filter(r=>r.effectiveDate>today);
  return {key,provider:records[0].provider,facility:records[0].facility,code:records[0].code,description:records[0].description,unit:records[0].unit,current:conflict?null:latest[0]??null,conflict,future,records};
 });
}
