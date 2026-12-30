export type DocumentContentSection={start:number;end:number;pageLabel?:number};
const pageMarker=/^(?:\[Strona ([1-9]\d{0,2})\][\t ]*\r?$|PDF strona ([1-9]\d{0,2})(?:[\t ]+[–—-][\t ]+|,[\t ]+(?=pkt[\t ]+[1-9]\d{0,2}(?:\.\d{1,3}){0,4}[\t ]+[–—-][\t ]+)))/gm;
// A malformed physical-page prefix must not inherit the previous page.
const possiblePageMarker=/^(?:\[Strona [^\r\n]*|PDF strona [^\r\n]*)/gm;
const pageNumber=(m:RegExpMatchArray)=>Number(m[1]??m[2]);
const nativeHeader=/^\[Wyciąg z lokalnego pliku; SHA-256: [a-f0-9]{64};/;
const ocrHeader=/^\[Wyciąg OCR strony ([1-9]|1\d|20)\/([1-9]|1\d|20); SHA-256(?: oryginału)?: [a-f0-9]{64};/;
const localPdfOcr=/^\[Wyciąg OCR: strona ([1-9]\d{0,2})\/([1-9]\d{0,2}) \(z PDF\); SHA-256 PDF: [a-f0-9]{64}; PDFium i Tesseract lokalnie \(pol\+eng\);/;
export function documentContentSections(d:{title:string},raw:string):DocumentContentSection[]{
 const native=nativeHeader.test(raw)&&/\.pdf$/i.test(d.title);
 const recognizedHeader=nativeHeader.test(raw)||/^\[Wyciąg OCR(?: strony |:)/.test(raw);
 const firstLineEnd=recognizedHeader?raw.indexOf("\n"):-1;
 if(recognizedHeader&&firstLineEnd===-1)return [];
 const start=recognizedHeader?firstLineEnd+1:0;
 if(native){
   const markers=[...raw.matchAll(pageMarker)].filter(m=>m.index!>=start);
   // Native imports may contain selected physical pages above 20. Require
   // a bounded, increasing sequence and retain the exact heading after the marker.
   const markerOffsets=new Set(markers.map(m=>m.index));
   const allMarkersRecognized=[...raw.matchAll(possiblePageMarker)].filter(m=>m.index!>=start).every(m=>markerOffsets.has(m.index));
   const strictlyIncreasing=allMarkersRecognized&&markers.every((m,i)=>pageNumber(m)<=200&&(i===0||pageNumber(m)>pageNumber(markers[i-1])));
   const result:DocumentContentSection[]=[];let from=start,label:number|undefined;
   for(const marker of markers){
     const idx=marker.index!;
     if(idx>from)result.push({start:from,end:idx,...(label!==undefined?{pageLabel:label}:{})});
     // The page marker itself isn't an evidentiary quote. Retain the exact source offset.
     from=idx+marker[0].length;
     if(raw[from]==="\n")from++;
     label=strictlyIncreasing?pageNumber(marker):undefined;
   }
   if(from<raw.length)result.push({start:from,end:raw.length,...(label!==undefined?{pageLabel:label}:{})});
   return result;
 }
 const ocr=ocrHeader.exec(raw)??localPdfOcr.exec(raw);
 const label=ocr&&Number(ocr[1])<=Number(ocr[2])&&Number(ocr[2])<=200?Number(ocr[1]):undefined;
 return [{start,end:raw.length,...(label===undefined?{}:{pageLabel:label})}];
}
