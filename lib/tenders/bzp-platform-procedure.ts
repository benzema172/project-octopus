/** Exact public Open Nexus procedure link, never an arbitrary URL or title match.
 * BZP's original body must independently name the same card in 3.1 and 8.2.
 * The stable OCDS reference/search URL remains separate for recovery and revisions. */
const canonical=/^https:\/\/platformazakupowa\.pl\/transakcja\/[1-9]\d{0,14}\/?$/u;
const original=/^\d{4}\/BZP \d{8}\/01$/u;
const section3=/\bSEKCJA III\s*[–—-]\s*UDOSTĘPNIANIE DOKUMENTÓW ZAMÓWIENIA I KOMUNIKACJA\b/giu;
const section8=/\bSEKCJA VIII\s*[–—-]\s*PROCEDURA\b/giu;
function section(text:string,heading:RegExp,stop:RegExp){
 const matches=[...text.matchAll(heading)];if(matches.length!==1)return null;
 const start=(matches[0].index??0)+matches[0][0].length,rest=text.slice(start),end=stop.exec(rest);
 return end?rest.slice(0,end.index):rest;
}
export function bzpPlatformProcedure(text:string):string|null {
 if(!text||text.length>512*1024)return null;
 const communication=section(text,section3,/\bSEKCJA IV\b/iu),submission=section(text,section8,/\bSEKCJA (?:IX|X)\b/iu);
 if(!communication||!submission)return null;
 const first=[...communication.matchAll(/(?:^|\s)3\.1\.\)\s*Adres strony internetowej prowadzonego postępowania\s*:?\s*(\S+)\s+(?=3\.2\.\))/giu)];
 const second=[...submission.matchAll(/(?:^|\s)8\.2\.\)\s*Miejsce składania ofert\s*:\s*([\s\S]{1,1200}?)(?=\s+8\.3\.\))/giu)];
 if(first.length!==1||second.length!==1||!canonical.test(first[0][1]))return null;
 const urls=second[0][1].match(/https?:\/\/[^\s<>"']+/giu)??[];
 if(urls.length!==1||!canonical.test(urls[0]))return null;
 const a=first[0][1].replace(/\/$/u,''), b=urls[0].replace(/\/$/u,'');return a===b?a:null;
}
export function officialBzpPlatformLink(n:{source:string;external_id:string;is_update?:boolean;official_platform_procedure_url?:string}):string|undefined {
 const url=n.official_platform_procedure_url;
 return n.source==='bzp'&&!n.is_update&&original.test(n.external_id)&&url&&canonical.test(url)?url.replace(/\/$/u,''):undefined;
}
