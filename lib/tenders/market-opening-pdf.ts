import {getDocumentProxy} from "unpdf";
import {createHash} from "node:crypto";
import type {PlanTextPage} from "./plan-pdf";
import {money} from "./market-comparison";
const plain=(s:string)=>s.trim().replace(/\s+/gu," ");
const fail=()=>{throw Error("Nie rozpoznano pełnej jednoznacznej tabeli otwarcia. Użyj ręcznego wprowadzenia.");};
function pln(s:string,tag="PLN") {const m=plain(s).match(new RegExp(`^(\\d{1,3}(?: \\d{3})+|\\d+),(\\d{2}) *${tag}$`,`i`));if(!m)return null;const n=Number(m[1].replace(/ /g,""))+Number(m[2])/100;return money(n)===null?null:n;}
/** Narrow, documented A4 one-page Open Nexus report layout. No network, no OCR or guesses. */
export function parseOpeningPdfPages(pages:PlanTextPage[]){
 if(pages.length!==1)return fail();const p=pages[0];if(p.width<594||p.width>597||p.height<840||p.height>844)return fail();
 const items=p.items.filter(t=>t.text.trim()).map(t=>({...t,text:plain(t.text)}));
 const unique=(label:string)=>{const a=items.filter(t=>t.text===label);return a.length===1?a[0]:null;};
 const title=unique("INFORMACJA Z OTWARCIA OFERT"),refLabel=unique("Numer postępowania"),linkLabel=unique("Link do postępowania:");
 const name=unique("Nazwa (firma) Wykonawcy i adres siedziby Wykonawcy"),price=unique("Cena"),lp=unique("Lp.");
 if(!title||!refLabel||!linkLabel||!name||!price||!lp||Math.abs(name.y-price.y)>1||Math.abs(name.y-lp.y)>1||price.x<420||price.x>480||lp.x<30||lp.x>50)return fail();
 const right=(l:{x:number;y:number})=>items.filter(t=>t.x>l.x+80&&Math.abs(t.y-l.y)<1.5).map(t=>t.text).join(" ");
 const reference=right(refLabel),procedureUrl=right(linkLabel);
 if(!reference||reference.length>250||!/^https:\/\/platformazakupowa\.pl\/transakcja\/[1-9]\d{0,14}$/.test(procedureUrl))return fail();
 const budgetLabels=items.filter(t=>/^Kwota brutto, jaką Zamawiający zamierza przeznaczyć na sfinansowanie zamówienia wynosi:$/.test(t.text));
 if(budgetLabels.length!==1)return fail();const budgetItems=items.filter(t=>Math.abs(t.y-budgetLabels[0].y)<1.5&&t.x>350);const budgetGross=pln(budgetItems.map(t=>t.text).join(" "),"BRUTTO PLN");if(budgetGross===null)return fail();
 const footer=items.filter(t=>t.text==="Informacje dodatkowe:"&&t.x<50&&t.y<name.y);if(footer.length!==1)return fail();
 const rowItems=items.filter(t=>t.y<name.y-8&&t.y>footer[0].y+5);
 const starts=rowItems.filter(t=>t.x>=30&&t.x<=50&&/^\d{1,3}\.$/.test(t.text)).sort((a,b)=>b.y-a.y);
 const prices=rowItems.filter(t=>t.x>=410&&t.x<500&&pln(t.text)!==null);
 if(!starts.length||starts.length>100||prices.length!==starts.length)return fail();
 const offers=starts.map((r,i)=>{
  if(Number(r.text.slice(0,-1))!==i+1)return fail();
  const row=rowItems.filter(t=>Math.abs(t.y-r.y)<1.8).sort((a,b)=>a.x-b.x);
  const cost=row.filter(t=>t.x>=410&&t.x<500);if(cost.length!==1)return fail();const gross=pln(cost[0].text);if(gross===null||gross<=0)return fail();
  const full=plain(row.filter(t=>t.x>=55&&t.x<410).map(t=>t.text).join(" "));const bidder=full.split(",")[0].trim().replace(/-\s+/g,"-");
  if(!bidder||bidder.length>250)return fail();return {number:i+1,bidder,gross,page:1};
 });
 // A price on a wrapped row would otherwise masquerade as an omitted offer.
 if(prices.some(t=>!starts.some(r=>Math.abs(r.y-t.y)<1.8)))return fail();
 return {reference,procedureUrl,budgetGross,offers,warnings:["Sprawdź każdą nazwę i cenę z PDF. Nagłówek Cena nie rozstrzyga samodzielnie brutto/netto; potwierdź kwoty brutto i wspólny zakres.","Data publikacji wymaga osobnego potwierdzenia na stronie postępowania; nie używamy godziny otwarcia ani podpisu."]};
}
export {matchesOpeningCase} from "./market-observation";
export async function extractOpeningPdf(bytes:Buffer){
 if(!bytes.length||bytes.length>2*1024*1024||bytes.subarray(0,5).toString()!=="%PDF-")return fail();
 const pdf=await getDocumentProxy(new Uint8Array(bytes));try{if(pdf.numPages!==1)return fail();const p=await pdf.getPage(1),v=p.getViewport({scale:1}),c=await p.getTextContent();let total=0;const items:PlanTextPage["items"]=[];for(const t of c.items){if(!("str" in t))continue;total+=t.str.length;if(total>100000||items.length>4000)return fail();if(t.str.trim())items.push({text:t.str,x:t.transform[4],y:t.transform[5]});}return {...parseOpeningPdfPages([{width:v.width,height:v.height,items}]),sha256:createHash("sha256").update(bytes).digest("hex")};}finally{await pdf.loadingTask.destroy();}
}
