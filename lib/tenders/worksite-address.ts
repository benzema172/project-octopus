/** Derive full civic address only from an explicitly stated object location.
 * This module never receives the buyer address or administrative contact data.
 */
import {foldPlace,lookupRegistry,type PlaceQualifiers} from "./prng-registry";
export type AddressQuery={
  city:string;street:string;number:string;simcs:string[];
  source:"tytuł ogłoszenia"|"opis przedmiotu zamówienia"|"miejsce wskazane w ogłoszeniu";
};
const streetType=String.raw`(?:[Uu][Ll](?:ica|icy|ICA|ICY)?\.?|[Aa][Ll](?:eja|ei|EJA|EI)?\.?|[Pp]lac(?:u)?|[Pp][Ll]\.?|[Oo][Ss](?:iedle|iedlu|IEDLE|IEDLU)?\.?)`;
const words=String.raw`[\p{Lu}][\p{L}\p{M}.'’-]*(?:[ \t-]+(?![Nn][Rr]\.?\s+\d)(?:[\p{Lu}][\p{L}\p{M}.'’-]*|nad|pod|na|im\.|św\.|gen\.|prof\.|dr\.|ks\.)){0,6}`;
const street=String.raw`(?:\d{1,2}\s+)?${words}`;
const numberMarker=String.raw`(?:[Nn][Rr]\.?\s+)?`;
const number=String.raw`\d{1,4}[A-Za-z]?(?:[-/]\d{1,4}[A-Za-z]?)?`;
const cWord=String.raw`[\p{Lu}][\p{L}’-]*(?:[ -]+(?:[\p{Lu}][\p{L}’-]*|nad|pod|na|koło)){0,4}`;
const technical=/\b(?:budow|przebudow|rozbudow|remon|moderniz|termomoderniz|robot|wykonan|obiekt|budyn|nieruchomosc|instalac|lokalizac|miejsce realizacji|zlokalizowan|polozon|adres inwestycji|szkol|boisk|hal|lokal|zagospodarow|dostosow|przedszkol)/u;
const administrative=/\b(?:siedzib[ayie]|zamawiajac[eyou]|adres do korespondencji|kontaktow|skladania ofert|otwarcia ofert|urzedzie|starostwie|zasobu geodezyjnego|zgloszenie|zgloszeniem|uzgodnien|instrukcj[ai] obslugi)\b/u;
const patterns=[
 new RegExp(String.raw`\b${streetType}\s+(${street})\s+${numberMarker}(${number})(?![\p{L}\d/-])\s*(?:,\s*)?(?:w|we|w miejscowości|w mieście|m\.)\s+(${cWord})`,"gu"),
 new RegExp(String.raw`\b(?:w|we|w miejscowości|w mieście|m\.)\s+(${cWord})\s*(?:,\s*)?(?:przy\s+)?${streetType}\s+(${street})\s+${numberMarker}(${number})(?![\p{L}\d/-])`,"gu"),
 new RegExp(String.raw`(?:^|[–—,:;]\s*)(${cWord})\s*(?:,\s*|\s+)${streetType}\s+(${street})\s+${numberMarker}(${number})(?![\p{L}\d/-])`,"gu"),
 new RegExp(String.raw`\b${streetType}\s+(${street})\s+${numberMarker}(${number})(?![\p{L}\d/-])\s*,\s*(${cWord})`,"gu"),
];
const norm=(s:string)=>foldPlace(s).replace(/[.’']/g,"").replace(/\s+/gu," ").trim();
export const addressKey=(q:AddressQuery)=>[norm(q.city),norm(q.street),q.number.toLowerCase(),q.simcs.slice().sort().join(".")].join("|");
function contextAllowed(text:string,matched:RegExpMatchArray,source:AddressQuery["source"]){
 if(source==="miejsce wskazane w ogłoszeniu")return true;
 const i=matched.index??0;
 // Sentence-local context: do not follow a contractor's administrative
 // office-, correspondence- or submission address from the description.
 const before=text.slice(Math.max(0,i-175),i),after=text.slice(i+matched[0].length,i+matched[0].length+90);
 const local=foldPlace(before.slice(Math.max(before.lastIndexOf(". "),before.lastIndexOf("; "))+1)+" "+matched[0]+" "+after.split(/[;\n]|\.\s+\p{Lu}/u)[0]);
 return technical.test(local)&&!administrative.test(local);
}
function qualifiedAddress(text:string,m:RegExpMatchArray,base:PlaceQualifiers):PlaceQualifiers{
 // Administrative label immediately following the same actual address,
 // not an independently mentioned buyer's organization or municipality.
 const tail=text.slice((m.index??0)+m[0].length,(m.index??0)+m[0].length+100).split(/[;.!?]/u)[0];
 const commune=/^[ ,]*(?:gmina|gm\.?)\s+([\p{Lu}][\p{L}-]*(?: [\p{Lu}][\p{L}-]*){0,2})(?=,|$)/u.exec(tail)?.[1];
 const county=/^[ ,]*powiat\s+([\p{L}-]+)(?=,|$)/iu.exec(tail)?.[1];
 return {...base,...(commune&&{commune}),...(county&&{county})};
}
/** "przy pl. Wielkopolskim nr 9" uses a locative adjective. Convert
 * only the explicit square construction; the official registry must still
 * validate the canonical exact street, municipality and number. */
function canonicalSquare(text:string,matched:RegExpMatchArray,street:string){
 const start=(matched.index??0)+matched[0].indexOf(street);
 const prefix=text.slice(Math.max(0,start-24),start);
 if(/\bprzy\s+(?:pl\.|placu)\s*$/iu.test(prefix)&&/^[\p{Lu}][\p{L}’-]{3,}(?:skim|ckim|dzkim)$/u.test(street))return street.slice(0,-1);
 return street;
}
function candidate(city:string,street:string,number:string,source:AddressQuery["source"],q:PlaceQualifiers):AddressQuery|null{
 // Longest valid exact locality alias, never fuzzy name/suffix matching.
 const cityParts=city.split(/\s+/u);let rows=lookupRegistry(city,q).matching;
 for(let i=cityParts.length-1;i>=1&&!rows.length;i--)rows=lookupRegistry(cityParts.slice(0,i).join(" "),q).matching;
 const names=[...new Set(rows.map(r=>r[0]))];if(names.length!==1||rows.length>30)return null;
 // Slash-separated apartment or range numbers are not a building point.
 // No automatic reduction to its first component.
 if(!/^\d{1,4}[A-Z]?$/i.test(number)||!street.trim()||street.length>100)return null;
 return {city:names[0],street:street.trim(),number:number.toUpperCase(),simcs:[...new Set(rows.map(r=>r[1]))].sort(),source};
}
export function extractAddressQueries(input:{title:string;scope:string;officialPlaces:readonly string[];resolvedCity?:{city:string;simc:string}},qualifiers:PlaceQualifiers):AddressQuery[]{
 const found=new Map<string,AddressQuery>();
 const merge=(row:AddressQuery)=>{
   for(const [key,old] of found){
     const a=norm(old.street),b=norm(row.street);
     if(norm(old.city)===norm(row.city)&&old.number===row.number&&old.simcs.some(x=>row.simcs.includes(x))&&(a===b||a.endsWith(" "+b)||b.endsWith(" "+a))){
       // Abbreviated and full street names in two notice sections can refer
       // to the same point. Keep longer explicit name and shared SIMCs.
       const merged={...(a.length>=b.length?old:row),simcs:old.simcs.filter(x=>row.simcs.includes(x))};
       found.delete(key);found.set(addressKey(merged),merged);return;
     }
   }
   found.set(addressKey(row),row);
 };
 const sources:[string,AddressQuery["source"]][]=[
  ...input.officialPlaces.map(s=>[s,"miejsce wskazane w ogłoszeniu"] as [string,AddressQuery["source"]]),
  [input.title,"tytuł ogłoszenia"],[input.scope.slice(0,10000),"opis przedmiotu zamówienia"]
 ];
 for(const [text,source] of sources){
   for(let p=0;p<patterns.length;p++)for(const match of text.matchAll(patterns[p])){
     if(!contextAllowed(text,match,source))continue;
     const [city,street,num]=p===0||p===3?[match[3],match[1],match[2]]:[match[1],match[2],match[3]];
     const row=candidate(city,canonicalSquare(text,match,street),num,source,qualifiedAddress(text,match,qualifiers));if(row)merge(row);
   }
 }
 // TED can state one actual worksite city in its designated performance
 // field while the official contract title supplies only the street/number.
 // Never combine a bare street from a general description with a buyer city.
 if(![...found.values()].some(x=>x.source==="tytuł ogłoszenia")&&input.officialPlaces.length===1&&lookupRegistry(input.officialPlaces[0],qualifiers).matching.length){
   const streetOnly=new RegExp(String.raw`\b${streetType}\s+(${street})\s+${numberMarker}(${number})(?![\p{L}\d/-])`,"gu");
   for(const m of input.title.matchAll(streetOnly)){
    if(!contextAllowed(input.title,m,"tytuł ogłoszenia"))continue;
    const row=candidate(input.officialPlaces[0],canonicalSquare(input.title,m,m[1]),m[2],"tytuł ogłoszenia",qualifiers);if(row)merge(row);
   }
 }
 // When one actual locality is already independently resolved from the
 // official worksite title/description, a second explicit object sentence
 // can provide its civic address (e.g. ZSE in Gniezno, then school building
 // at Bolesława Chrobrego 23). Never use an official buyer/contact address.
 if(!found.size&&input.resolvedCity){
   const streetOnly=new RegExp(String.raw`\b${streetType}\s+(${street})\s+${numberMarker}(${number})(?![\p{L}\d/-])`,"gu");
   for(const [text,source] of [[input.title,"tytuł ogłoszenia"],[input.scope.slice(0,10000),"opis przedmiotu zamówienia"]] as [string,AddressQuery["source"]][]){
    for(const m of text.matchAll(streetOnly)){
      if(!contextAllowed(text,m,source))continue;
      const before=foldPlace(text.slice(Math.max(0,(m.index??0)-120),m.index));
      if(!/\b(?:budyn|nieruchomosc|obiektu|robot|lokalizac|miejsce|polozon|zlokalizow)/u.test(before))continue;
      const row=candidate(input.resolvedCity.city,canonicalSquare(text,m,m[1]),m[2],source,qualifiers);
      if(row&&row.simcs.includes(input.resolvedCity.simc))merge({...row,simcs:[input.resolvedCity.simc]});
    }
   }
 }
 return [...found.values()];
}
