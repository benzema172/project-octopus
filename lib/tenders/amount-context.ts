import {dateContextLines} from "./date-context";
/** Historical amount blocks are not current candidates. Keep the underlying
 * question/answer eligibility and exact original quote for date analysis. */
export function amountContextLines(raw:string){
 let historical=false;
 return dateContextLines(raw).map(l=>{
  if(/^Przed zmianą\s*:\s*$/iu.test(l.text))historical=true;
  if(/^(?:Po zmianie|Aktualnie)\s*:\s*$/iu.test(l.text))historical=false;
  return {...l,amountEligible:l.eligible&&!historical};
 });
}
