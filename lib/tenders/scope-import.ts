/** Scope only. Never infer labor or unit costs from unknown spreadsheet columns. */
export type ImportedScopeRow = { label: string; unit: string; quantity: number; reference: string };
export const scopeTemplateHeader = "pozycja;jednostka;ilość;odwołanie";
export function parseScopeCsv(raw: string): { rows: ImportedScopeRow[]; errors: string[] } {
  const fail=(message: string)=>({rows:[],errors:[message]});
  if(raw.length>160_000) return fail("Plik przekracza 160 000 znaków.");
  const text=raw.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
  if(text.includes("\u0000"))return fail("Plik nie jest tekstem CSV w kodowaniu UTF-8.");
  const all:string[][]=[];
  let row:string[]=[], cell="", quoted=false, afterQuote=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}
      else if(c==='"'){quoted=false;afterQuote=true;}
      else cell+=c;
      continue;
    }
    if(afterQuote&&c!==";"&&c!=="\n")return fail("Nieprawidłowe cudzysłowy w CSV.");
    if(c==='"'){if(cell)return fail("Nieprawidłowe cudzysłowy w CSV.");quoted=true;}
    else if(c===";"||c==="\n"){
      row.push(cell.trim()); cell="";afterQuote=false;
      if(c==="\n"){all.push(row);row=[];}
    } else cell+=c;
  }
  if(quoted)return fail("Nie zamknięto pola w cudzysłowie.");
  row.push(cell.trim());all.push(row);
  const filled=all.filter(line=>line.some(Boolean));
  if(filled.shift()?.join(";").toLocaleLowerCase("pl-PL")!==scopeTemplateHeader)return fail("Wymagany nagłówek: "+scopeTemplateHeader+".");
  if(!filled.length||filled.length>750)return fail("Podaj od 1 do 750 pozycji.");
  const errors:string[]=[],rows:ImportedScopeRow[]=[],seen=new Set<string>();
  for(const [i,line] of filled.entries()){
    const [label,unit,q,reference]=line;
    const quantity=Number(q?.replace(",","."));
    if(line.length!==4||!label||label.length>250||!unit||unit.length>24||!reference||reference.length>250||!/^\d+(?:[,.]\d{1,6})?$/.test(q)||!Number.isFinite(quantity)||quantity<=0||quantity>1e8){
      errors.push("Pozycja "+(i+1)+": wymagane są opis, jednostka, dodatnia ilość i odwołanie.");continue;
    }
    const key=[label,unit,reference].map(v=>v.normalize("NFC").toLocaleLowerCase("pl-PL").replace(/\s+/g," ")).join("\u001F");
    if(seen.has(key)){errors.push("Pozycja "+(i+1)+": powtórzono opis, jednostkę i odwołanie.");continue;}
    seen.add(key);rows.push({label,unit,quantity,reference});
  }
  return errors.length?{rows:[],errors}:{rows,errors};
}
