import {type ImportedScopeRow,parseScopeCsv,scopeTemplateHeader} from "./scope-import";
import {MAX_SCOPE_XLSX_BYTES} from "./scope-workbook";
const fail=(reason:string):never=>{throw new Error("ATH: "+reason);};
const quote=(s:string)=>'"'+s.replace(/"/g,'""')+'"';
const decimal=/^\d+(?:[.,]\d{1,6})?$/;
const number=(s:string)=>Number(s.replace(",","."));
/** Read explicit stored quantities in text ATH, wf=1 and wf=4 only.
 * Samples: public Norma 4.03 and Norma 5.8.400.9 exports in BIP (see docs).
 * Never evaluate formulas, import prices or interpret activity/margin/RMS flags.
 */
export function parseScopeAth(bytes:Buffer,name:string):{rows:ImportedScopeRow[];fileName:string;sheet:string;skippedBlankRows:number}{
 if(!name||name.length>100||/[\\/\u0000-\u001f\u007f]/u.test(name)||!name.toLowerCase().endsWith(".ath"))fail("Wybierz plik .ath z bezpieczną nazwą do 100 znaków.");
 if(!bytes.length||bytes.length>MAX_SCOPE_XLSX_BYTES)fail("Plik musi mieć maksymalnie 2 MB.");
 let raw:string;
 try{raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{try{raw=new TextDecoder("windows-1250",{fatal:true}).decode(bytes);}catch{fail("Nieobsługiwane kodowanie. Eksportuj do XLSX lub CSV.");}}
 if(raw!.includes("\0")||!raw!.startsWith("[KOSZTORYS ATHENASOFT]"))fail("Nieobsługiwany format binarny lub nagłówek. Eksportuj do XLSX lub CSV.");
 const lines=raw!.split(/\r\n|\n|\r/);
 if(lines[0]!=="[KOSZTORYS ATHENASOFT]")fail("Nieobsługiwana struktura nagłówka.");
 let version="",section="KOSZTORYS ATHENASOFT",position=0;
 let fields=new Map<string,string>(); const csv=[scopeTemplateHeader];
 const usedNumbers=new Set<string>();
 const finish=()=>{
  if(section!=="POZYCJA")return;
  position++;
  if(position>750)fail("Przekroczono limit 750 pozycji.");
  const label=fields.get("na")?.trim()??"",rawUnit=fields.get("jm")?.trim()??"",ob=fields.get("ob")?.trim()??"",ref=fields.get("nu")?.trim()??"";
  const unit=rawUnit.match(/^(.+?)[\t ]+\d{3}$/u)?.[1]?.trim()??"";
  let q=ob;
  // Norma 5 saves [display quantity, numeric quantity, 1]; require exact agreement,
  // not a guess about unequal/multiplied quantities. Norma 4 and archived wf=1 use a scalar.
  const tuple=ob.split(/[\t ]+/);
  if(version==="4"&&tuple.length===3&&tuple[0]&&tuple[1]&&decimal.test(tuple[0])&&decimal.test(tuple[1])&&number(tuple[0])===number(tuple[1])&&tuple[2]==="1")q=tuple[0];
  const bad=(detail:string)=>fail("Pozycja "+position+": "+detail+" Eksportuj do XLSX lub CSV.");
  if(!label||/[\u0000-\u001f\u007f\ufffd]/u.test(label)||!unit||/[\u0000-\u001f\u007f\ufffd]/u.test(unit)||!decimal.test(q)||number(q)<=0||number(q)>1e8)bad("brakuje jednoznacznego opisu, jednostki lub dodatniej zapisanej ilości.");
  if(ref&&(!/^[0-9]+(?:[._/-][0-9]+)*$/.test(ref)||usedNumbers.has(ref)))bad("niejednoznaczny numer pozycji.");
  if(ref)usedNumbers.add(ref);
  const reference=name+" / ATH poz. "+(ref||position)+" (kolejność "+position+")";
  csv.push([label,unit,q,reference].map(quote).join(";"));
 };
 for(let i=1;i<lines.length;i++){
  const line=lines[i];
  if(!line.trim())continue;
  const header=line.match(/^\[([^\[\]]+)\]$/);
  if(header){
    finish();
    section=header[1];
    if(section==="KOSZTORYS ATHENASOFT")fail("Powtórzony nagłówek.");
    if(!version||!["1","4"].includes(version))fail("Nieobsługiwana wersja wf. Eksportuj do XLSX lub CSV.");
    // Refuse ambiguous compound/unknown position sections rather than skipping items.
    if(!/^(?:POZYCJA|PRZEDMIAR|ELEMENT \d+|RMS \d+|RMS ZEST \d+|NARZUTY NORMA \d+|STRONA TYT|CHARAKTERYSTYKA OBIEKTU|MNO.NIKI RMS)$/u.test(section))fail("Nieobsługiwana sekcja (wiersz "+(i+1)+"). Eksportuj do XLSX lub CSV.");
    fields=new Map();continue;
  }
  const eq=line.indexOf("=");
  if(eq<1||!/^[a-z][a-z0-9]*$/i.test(line.slice(0,eq)))fail("Nieobsługiwany zapis (wiersz "+(i+1)+"). Eksportuj do XLSX lub CSV.");
  const key=line.slice(0,eq),value=line.slice(eq+1);
  if(section==="KOSZTORYS ATHENASOFT"&&key==="wf"){if(version)fail("Powtórzona wersja wf.");version=value.trim();}
  if(section==="POZYCJA"&&["na","jm","ob","nu"].includes(key)){if(fields.has(key))fail("Powtórzone pole pozycji (wiersz "+(i+1)+").");fields.set(key,value);}
 }
 finish();
 const result=parseScopeCsv(csv.join("\n"));if(result.errors.length)fail(result.errors.join(" ").slice(0,1500));
 return {rows:result.rows,fileName:name,sheet:"ATH (wf="+version+")",skippedBlankRows:0};
}
