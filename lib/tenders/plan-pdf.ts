import {importPlanRadar} from "./plan-radar";
import {getDocumentProxy} from "unpdf";
import {createHash} from "node:crypto";
export type PlanTextItem={text:string;x:number;y:number};
export type PlanTextPage={width:number;height:number;items:PlanTextItem[]};
const plain=(s:string)=>s.trim().replace(/\s+/gu," ");
const pos=/^[12]\.[123]\.[1-9]\d{0,3}$/;
const at=(x:number,min:number,max:number)=>x>=min&&x<=max;
export function parsePlanPdfPages(pages:PlanTextPage[]){
 const first=pages[0];if(!first)throw Error("Brak stron planu.");
 const title=first.items.findIndex(i=>i.text==="Plan postępowań o udzielenie zamówień na rok");
 const header=first.items.find(i=>/^Zamieszczony w Biuletynie Zamówień Publicznych w dniu /.test(i.text));
 const m=header?.text.match(/^Zamieszczony w Biuletynie Zamówień Publicznych w dniu (\d{1,2})\.(\d{1,2})\.(\d{4}) nr (\d{4}\/BZP \d{8}\/\d{2}\/P)$/);
 const year=title>=0?first.items.slice(title+1,title+5).map(x=>x.text).join(""):"";
 if(!m||!/^20\d{2}$/.test(year)||!first.items.slice(title+1,title+5).every(i=>/^\d$/.test(i.text)))throw Error("Nie rozpoznano nagłówka oryginalnego planu BZP. Użyj ręcznego importu.");
 const [,day,month,pubYear,ref]=m,publicationDate=pubYear+"-"+month.padStart(2,"0")+"-"+day.padStart(2,"0"),planYear=Number(year);
 const publisherNames=first.items.filter(i=>i.text.startsWith("Nazwa: ")).map(i=>plain(i.text.slice(7)));
 const publisher=publisherNames.length===1&&publisherNames[0].length<=180?publisherNames[0]:null;
 const warnings:string[]=[],rows:string[]=[],seen=new Set<string>();
 for(let i=1;i<pages.length;i++){
  const p=pages[i],page=i+1;if(!at(p.width,840,844)||!at(p.height,593,597)){warnings.push("Strona "+page+": nieznany układ tabeli.");continue;}
  const xs=p.items.filter(t=>t.text.trim());const headerOkay=xs.some(t=>t.text==="Przedmiot zamówienia")&&xs.some(t=>t.text==="Orientacyjna wartość")&&xs.some(t=>t.text==="Przewidywany termin wszczęcia");
  const starts=xs.flatMap((t,j)=>pos.test(t.text)&&at(t.x,49,56)?[j]:[]);
  if(!starts.length)continue;
  if(!headerOkay){warnings.push("Strona "+page+": brak nagłówków tabeli, pominięto pozycje.");continue;}
  for(let k=0;k<starts.length;k++){
   const j=starts[k],id=xs[j].text,part=xs.slice(j+1,starts[k+1]??xs.length);
   const stop=part.findIndex((t,k)=>t.text==="Pozycja"&&at(t.x,60,70)||/^[123]$/.test(t.text)&&at(t.x,250,450)&&part[k+1]?.text==="."&&Math.abs(part[k+1].y-t.y)<2);const body=stop>=0?part.slice(0,stop):part;
   const cell=(min:number,max:number)=>plain(body.filter(t=>at(t.x,min,max)).map(t=>t.text).join(" "));
   const titleText=cell(102,115),amount=cell(380,405),period=cell(480,515),change=cell(700,730);
   const row=[id,titleText,amount,period,change,String(page)].join("\t");
   if(seen.has(id)||!titleText||!amount||!/^\d[\d \u00a0\u202f]*,\d{2} PLN$/.test(amount)||importPlanRadar({ref,planYear,publicationDate,rows:row,verified:true}).errors.length){warnings.push("Strona "+page+", poz. "+id+": niejednoznaczny lub niepełny wiersz; sprawdź ręcznie.");continue;}
   seen.add(id);if(rows.length<100)rows.push(row);else if(!warnings.includes("Limit 100 pozycji — podgląd częściowy."))warnings.push("Limit 100 pozycji — podgląd częściowy.");
  }
 }
 if(!rows.length)throw Error("Nie rozpoznano jednoznacznych wierszy oficjalnej tabeli BZP. Użyj ręcznego importu.");
 return {ref,planYear,publicationDate,publisher,rows:rows.join("\n"),count:rows.length,warnings,pages:pages.length};
}
export async function extractPlanPdf(bytes:Buffer){
 if(!bytes.length||bytes.length>2*1024*1024||bytes.subarray(0,5).toString()!=="%PDF-")throw Error("Wybierz PDF do 2 MB.");
 const pdf=await getDocumentProxy(new Uint8Array(bytes));
 try{
  if(pdf.numPages>20)throw Error("Limit 20 stron PDF — użyj ręcznego importu dla większych planów.");
  const pages:PlanTextPage[]=[];let total=0;
  for(let i=1;i<=pdf.numPages;i++){
   const p=await pdf.getPage(i),viewport=p.getViewport({scale:1}),c=await p.getTextContent();
   const items:PlanTextItem[]=[];for(const item of c.items){if(!("str" in item))continue;total+=item.str.length;if(total>250000)throw Error("Limit odczytu tekstu.");if(item.str.trim())items.push({text:plain(item.str),x:item.transform[4],y:item.transform[5]});}
   pages.push({width:viewport.width,height:viewport.height,items});
  }
  return {...parsePlanPdfPages(pages),sha256:createHash("sha256").update(bytes).digest("hex")};
 }finally{await pdf.loadingTask.destroy();}
}
