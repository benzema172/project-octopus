/** Conservative offline candidate extraction and ULDK validation.
 * Official GUGiK ULDK: https://uldk.gugik.gov.pl/opis.html
 * An interior cadastral point represents the parcel, not the works themselves.
 * This module performs no live requests; the scanner must explicitly allocate
 * a shared geocoding budget and persistent cooldown before enabling lookups.
 */
import {foldPlace,qualifiersFromTerc} from "./prng-registry";
type Source="tytuł ogłoszenia"|"opis przedmiotu zamówienia"|"miejsce wskazane w ogłoszeniu";
type Admin={commune:string;county:string;province?:string};
export type ParcelCandidate=
 {kind:"id";id:string;parcel:string;source:Source} |
 {kind:"qualified";region:string;parcel:string;admin:Admin;source:Source};
export type ParcelEvidence={candidates:ParcelCandidate[];complete:boolean};
const idPattern=/^\d{6}_[1-9]\.\d{4}(?:\.AR_\d{1,4})?\.\d{1,6}(?:\/\d{1,6})?$/;
const numberPattern=/^\d{1,6}(?:\/\d{1,6})?$/;
const namePattern=/^[\p{L}][\p{L} -]{1,79}$/u;
const sourcePattern=new Set<Source>(["tytuł ogłoszenia","opis przedmiotu zamówienia","miejsce wskazane w ogłoszeniu"]);
const name=(s:unknown):s is string=>typeof s==="string"&&namePattern.test(s);
const technical=/\b(?:budow|przebudow|rozbudow|remon|moderniz|robot|wykop|wykonan|obiekt|budyn|nieruchomosc|instalac|lokalizac|miejsce realizacji|zlokalizowan|polozon|adres inwestycji|szkol|boisk|hal|zagospodarow|dostosow|przedszkol)/u;
const administrative=/\b(?:siedzib[ayie]|zamawiajac[eyou]|adres do korespondencji|kontaktow|skladania ofert|otwarcia ofert|urzedzie|starostwie|zasobu geodezyjnego|zgloszenie|zgloszeniem|uzgodnien)\b/u;
const stem=(id:string)=>id.slice(0,6)+id[7];
const parcelNo=(id:string)=>id.split(".").at(-1)!;
export function validParcelCandidate(value:unknown):value is ParcelCandidate{
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const q=value as ParcelCandidate;
 if(!sourcePattern.has(q.source)||typeof q.parcel!=="string"||!numberPattern.test(q.parcel))return false;
 if(q.kind==="id")return Object.keys(q).length===4&&typeof q.id==="string"&&idPattern.test(q.id)&&q.parcel===parcelNo(q.id)&&Boolean(qualifiersFromTerc(stem(q.id)).commune);
 return q.kind==="qualified"&&Object.keys(q).length===5&&name(q.region)&&q.admin&&typeof q.admin==="object"&&!Array.isArray(q.admin)&&name(q.admin.commune)&&name(q.admin.county)&&(!q.admin.province||name(q.admin.province))&&Object.keys(q.admin).every(k=>["commune","county","province"].includes(k));
}
const key=(q:ParcelCandidate)=>q.kind==="id"?"id:"+q.id:"qualified:"+[q.region,q.parcel,q.admin.commune,q.admin.county,q.admin.province??""].map(foldPlace).join("|");
function contextAllowed(text:string,index:number,length:number,source:Source){
 if(source==="miejsce wskazane w ogłoszeniu")return true;
 const before=text.slice(Math.max(0,index-240),index),after=text.slice(index+length,index+150);
 const local=foldPlace(before.slice(Math.max(before.lastIndexOf(". "),before.lastIndexOf("; "))+1)+" "+text.slice(index,index+length)+" "+after.split(/[;\n]|\.\s+\p{Lu}/u)[0]);
 return technical.test(local)&&!administrative.test(local);
}
const adminExpr=(marker:string)=>new RegExp(String.raw`\b${marker}\s*[:.]?\s*([\p{Lu}][\p{L}-]*(?: [\p{Lu}][\p{L}-]*){0,2}|[\p{Ll}][\p{L}-]*)`,"u");
const cut=(v:string|undefined)=>v?.trim();
function qualified(text:string,source:Source):ParcelCandidate[]{
 // Exact number and named cadastral district, with actual explicit commune
 // and county. No province inference from the buyer or stored city.
 const parcel=/\b(?:dział(?:ka|ki|kę|kach|ce|ek)|dz\.?)\s*(?:ewidencyjn\p{L}*\s*)?(?:nr\.?|numer)\s*(\d{1,6}(?:\/\d{1,6})?)(?![\d/])/giu;
 const out:ParcelCandidate[]=[];
 for(const m of text.matchAll(parcel)){
  const i=m.index??0;if(!contextAllowed(text,i,m[0].length,source))continue;
  const line=text.slice(Math.max(0,i-140),i+250).split(/[;\n]|\.\s+\p{Lu}/u).filter(x=>x.includes(m[0]))[0]??"";
  const region=cut(adminExpr("obręb(?:u)?(?: ewidencyjny)?(?: \\d{4})?").exec(line)?.[1]);
  const commune=cut(adminExpr("(?:gmina|gm\\.?)").exec(line)?.[1]);
  const county=cut(adminExpr("powiat").exec(line)?.[1]);
  const province=cut(adminExpr("(?:województwo|woj\\.?)").exec(line)?.[1]);
  if(!region||!commune||!county)continue;
  const q:ParcelCandidate={kind:"qualified",region,parcel:m[1],admin:{commune,county,...(province&&{province})},source};
  if(validParcelCandidate(q))out.push(q);
 }
 return out;
}
/** Pass only actual procurement scope/title/place fields; never organization
 * address, submission contact section, or guessed administrative metadata. */
export function extractParcelEvidence(input:{title?:string;scope?:string;officialPlaces?:string[]}):ParcelEvidence{
 const texts:[string,Source][]=[...(input.officialPlaces??[]).slice(0,16).map(s=>[s.slice(0,4000),"miejsce wskazane w ogłoszeniu"] as [string,Source]),[input.scope?.slice(0,24000)??"","opis przedmiotu zamówienia"],[input.title?.slice(0,4000)??"","tytuł ogłoszenia"]];
 const candidates=new Map<string,ParcelCandidate>();
 let complete=true;
 for(const [text,source] of texts){
  // The cadastral id must occur in an actual parcel/land context. A TERC
  // district code alone is never completed with an inferred parcel number.
  for(const m of text.matchAll(/(?<![\d.])\d{6}_[1-9]\.\d{4}(?:\.AR_\d{1,4})?\.\d{1,6}(?:\/\d{1,6})?(?![\d/]|\.\d)/g)){
   const i=m.index??0;
   if(!/działk|dz\.|identyfikator|obręb|ewidenc/iu.test(text.slice(Math.max(0,i-120),i))||!contextAllowed(text,i,m[0].length,source))continue;
   const q:ParcelCandidate={kind:"id",id:m[0],parcel:parcelNo(m[0]),source};
   if(validParcelCandidate(q)&&!candidates.has(key(q)))candidates.set(key(q),q);
  }
  for(const q of qualified(text,source))if(!candidates.has(key(q)))candidates.set(key(q),q);
  // A list or linear footprint without independently resolved IDs is never
  // represented as a single parcel. A heading "działki" also signals caution.
  const scoped=foldPlace(text);
  if(/\b(?:dzial(?:kach|ki|ka|ke|ce|ek)|dz\.)\s*(?:ewidencyjn\w*\s*)?(?:nr\.?|numer(?:y)?)?\s*\d+(?:\/\d+)?\s*(?:,|i\b|oraz\b|[-–])\s*\d/u.test(scoped)||/\b(?:na wielu dzialkach|rozne dzialki|pozostale dzialki|odcinek|przebieg trasy)\b/u.test(scoped)||/\d{6}_[1-9]\.\d{4}(?:\.ar_\d{1,4})?\.\d+(?:\/\d+)?\s*(?:,|i\b|oraz\b)\s*\d+(?:\/\d+)?(?![\d_])/u.test(scoped))complete=false;
 }
 // Distinct forms are kept separate until their exact registered identities
 // can be cross-verified; same numbers in different districts never collapse.
 const entries=[...candidates.values()];
 const chosen=entries;
 return {candidates:chosen.slice(0,16),complete:complete&&chosen.length>0&&chosen.length<=16};
}
/** Never average multiple parcels or collapse a partial scope. */
export function singleParcelCandidate(e:ParcelEvidence):ParcelCandidate|null{return e.complete&&e.candidates.length===1?e.candidates[0]:null;}
export function uldkParcelUrl(q:ParcelCandidate):URL|null{
 if(!validParcelCandidate(q))return null;
 const url=new URL("https://uldk.gugik.gov.pl/");
 url.search=new URLSearchParams({request:"GetParcelByIdOrNr",id:q.kind==="id"?q.id:q.region+" "+q.parcel,result:"id,voivodeship,county,commune,region,parcel,geom_wkt,datasource",srid:"4326"}).toString();
 return url;
}
type XY=[number,number];
const cross=(a:XY,b:XY,c:XY)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const between=(a:XY,b:XY,p:XY)=>p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]);
function intersects(a:XY,b:XY,c:XY,d:XY){
 const ac=cross(a,b,c),ad=cross(a,b,d),ca=cross(c,d,a),cb=cross(c,d,b);
 return ((ac>0&&ad<0||ac<0&&ad>0)&&(ca>0&&cb<0||ca<0&&cb>0))||
  (ac===0&&between(a,b,c))||(ad===0&&between(a,b,d))||(ca===0&&between(c,d,a))||(cb===0&&between(c,d,b));
}
function representative(wkt:string){
 const m=/^SRID=4326;POLYGON\s*\(\(([^()]+)\)\)$/i.exec(wkt.trim());if(!m)return null;
 const parts=m[1].split(",");if(parts.length<4||parts.length>500)return null;
 const ring:XY[]=[];
 for(const part of parts){
  const pair=/^\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*$/.exec(part);if(!pair)return null;
  const x=Number(pair[1]),y=Number(pair[2]);if(!Number.isFinite(x)||!Number.isFinite(y)||x<14||x>25||y<49||y>55)return null;
  ring.push([x,y]);
 }
 const first=ring[0],last=ring.at(-1)!;
 if(first[0]!==last[0]||first[1]!==last[1]||new Set(ring.slice(0,-1).map(p=>p.join(","))).size!==ring.length-1)return null;
 const n=ring.length-1;
 for(let i=0;i<n;i++)for(let j=i+2;j<n;j++){
  if(i===0&&j===n-1)continue;
  if(intersects(ring[i],ring[i+1],ring[j],ring[j+1]))return null;
 }
 const minX=Math.min(...ring.map(r=>r[0])),maxX=Math.max(...ring.map(r=>r[0])),minY=Math.min(...ring.map(r=>r[1])),maxY=Math.max(...ring.map(r=>r[1]));
 if(maxX<=minX||maxY<=minY)return null;
 // Choose a scanline strictly between consecutive vertex latitudes, then
 // midpoint of a valid inside interval. No centroid outside concave polygon.
 const levels=[...new Set(ring.map(p=>p[1]))].sort((a,b)=>a-b);
 let best:{x:number;y:number;width:number}|null=null;
 for(let k=1;k<levels.length;k++){
  const y=(levels[k-1]+levels[k])/2, xs:number[]=[];
  for(let i=0;i<n;i++){const [x1,y1]=ring[i],[x2,y2]=ring[i+1];if((y1>y)!==(y2>y))xs.push(x1+(y-y1)*(x2-x1)/(y2-y1));}
  xs.sort((a,b)=>a-b);if(xs.length%2)return null;
  for(let j=0;j<xs.length;j+=2){const width=xs[j+1]-xs[j];if(width>0&&(!best||width>best.width))best={x:(xs[j]+xs[j+1])/2,y,width};}
 }
 if(!best)return null;
 // Entire bounding box covered by a conservative path-metric upper bound,
 // with a 50m extra buffer. 112km/degree > WGS84 maximum; do not imply survey
 // accuracy. Very large extents remain area/manual review.
 const radius=112*(Math.max(best.x-minX,maxX-best.x)+Math.max(best.y-minY,maxY-best.y))+.05;
 if(!Number.isFinite(radius)||radius>10)return null;
 return {latitude:best.y,longitude:best.x,location_accuracy_km:Math.ceil(radius*100)/100};
}
const adminFold=(s:string)=>foldPlace(s).replace(/^(?:powiat|gmina)\s+/u,"").replace(/\s*\((?:miasto|gmina miejska|gmina wiejska)\)\s*$/u,"");
export type ParcelResolution={status:"located";id:string;work_location:string;latitude:number;longitude:number;location_accuracy_km:number;location_registry:string;location_review_reason:string;location_review_source:string}|{status:"ambiguous"|"provider_error"|"missing"|"area";reason:string};
export function parseUldkParcel(status:number,body:string,q:ParcelCandidate):ParcelResolution{
 if(status!==200)return {status:"provider_error",reason:"Urzędowy rejestr działek chwilowo niedostępny."};
 if(!validParcelCandidate(q)||typeof body!=="string"||body.length>200000)return {status:"provider_error",reason:"Nieprawidłowa lub zbyt duża odpowiedź ULDK."};
 const lines=body.trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean),count=Number(lines[0]);
 if(!Number.isInteger(count)||count<0||count!==lines.length-1)return {status:"provider_error",reason:"Niekompletna odpowiedź rejestru działek."};
 if(count===0)return {status:"missing",reason:"Nie znaleziono działki z oficjalnego zakresu."};
 if(count!==1)return {status:"ambiguous",reason:"Numer działki wskazuje kilka urzędowych rekordów lub arkuszy; nie wybrano arbitralnie."};
 const fields=lines[1].split("|");if(fields.length!==8)return {status:"provider_error",reason:"Nieprawidłowy format odpowiedzi ULDK."};
 const [id,province,county,commune,region,parcel,wkt,source]=fields;
 if(!idPattern.test(id)||parcelNo(id)!==q.parcel||parcel!==q.parcel||!source.trim())return {status:"missing",reason:"Urzędowa odpowiedź nie potwierdza numeru działki."};
 const registered=qualifiersFromTerc(stem(id));
 if(!registered.commune||!registered.county||!registered.province||
   adminFold(registered.commune)!==adminFold(commune)||adminFold(registered.county)!==adminFold(county)||adminFold(registered.province)!==adminFold(province))return {status:"ambiguous",reason:"Brak zgodności jednostek administracyjnych ULDK i TERYT."};
 if(q.kind==="id"?id!==q.id:adminFold(region)!==adminFold(q.region)||adminFold(commune)!==adminFold(q.admin.commune)||adminFold(county)!==adminFold(q.admin.county)||(q.admin.province&&adminFold(province)!==adminFold(q.admin.province)))return {status:"missing",reason:"Działka nie odpowiada dokładnemu identyfikatorowi lub urzędowemu obrębowi i gminie."};
 const point=representative(wkt);if(!point)return {status:"area",reason:"Geometria działki nie jest jednoznacznie ograniczona lub nie może być reprezentowana pojedynczym punktem."};
 return {status:"located",id,work_location:region+", działka "+parcel+", gm. "+commune,...point,location_registry:"GUGiK ULDK / EGiB; "+id,location_review_source:q.source+" + GUGiK ULDK, "+id,location_review_reason:"Punkt wewnątrz zweryfikowanej działki; bufor "+point.location_accuracy_km+" km obejmuje jej obwiednię. Nie jest dokładnym obrysem robót."};
}
