"use client";
import {useEffect,useRef,useState} from 'react';
import type {FreeModel} from '@/lib/tenders/free-ai';
import {CROSSCHECK_LABELS,compareModelRuns,crosscheckModelIdentity,type CrosscheckRun} from '@/lib/tenders/ai-crosscheck';
import {inputSize,type InferenceReceipt} from '@/lib/tenders/inference-budget';
import styles from './TenderLoop.module.css';
import TenderActivityMark from './TenderActivityMark';
type Provider='openrouter'|'gemini';
type Choice={provider:Provider;model:string;label:string};
const statusLabels={consistent:'Zgodne cytaty',conflict:'Sprzeczność',invalid:'Odrzucony cytat',partial:'Częściowy dowód',missing:'Brak dowodu'};
export default function TenderAiCrosscheck({workspaceId,disabled,onReceipt,onBusyChange}:{workspaceId:string;disabled:boolean;onReceipt:(receipt:InferenceReceipt)=>void;onBusyChange?:(busy:boolean)=>void}){
 const [choices,setChoices]=useState<Choice[]>([]),[notices,setNotices]=useState<string[]>([]),[selected,setSelected]=useState(['','']),[fragment,setFragment]=useState(''),[source,setSource]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[runs,setRuns]=useState<CrosscheckRun[]>([]);
 const [operation,setOperation]=useState<'catalog'|'comparison'|null>(null);
 const ref=useRef<AbortController|null>(null);useEffect(()=>()=>ref.current?.abort(),[]);
 const base='/api/company/tenders/free-ai?workspaceId='+encodeURIComponent(workspaceId);
 const key=(c:Choice)=>`${c.provider}:${c.model}`;
 function reset(){setConfirmed(false);setRuns([]);setError('');}
 async function catalog(){if(ref.current)return;const ctrl=new AbortController();ref.current=ctrl;setBusy(true);setOperation('catalog');onBusyChange?.(true);const timeout=setTimeout(()=>ctrl.abort(),30000);setError('');setChoices([]);setSelected(['','']);setNotices([]);reset();
  try{const results=await Promise.all((['openrouter','gemini'] as const).map(async provider=>{try{const response=await fetch(`${base}&provider=${provider}&catalog=1`,{cache:'no-store',signal:ctrl.signal});const data=await response.json();if(!response.ok||!data.enabled)return {models:[],notice:`${provider}: niedostępny lub brak konfiguracji`};return {models:(data.models as FreeModel[]).filter(model=>model.id!=='openrouter/free').map(model=>({provider,model:model.id,label:`${provider} · ${model.name}`})),notice:`${provider}: katalog dostępny, gotowość potwierdzana przed zapytaniem`};}catch{return {models:[],notice:`${provider}: nie udało się potwierdzić katalogu`};}}));if(!ctrl.signal.aborted){setChoices(results.flatMap(r=>r.models));setNotices(results.map(r=>r.notice));}else setError('Odczyt modeli przerwany; dostępność niepotwierdzona.');}
  finally{clearTimeout(timeout);ref.current=null;setBusy(false);setOperation(null);onBusyChange?.(false);}}
 const chosen=selected.map(id=>choices.find(c=>key(c)===id));const valid=chosen.every(Boolean)&&crosscheckModelIdentity(chosen[0]!.model)!==crosscheckModelIdentity(chosen[1]!.model);
 const summary=compareModelRuns(runs);
 async function compare(){if(ref.current||!valid||!confirmed)return;const ctrl=new AbortController();ref.current=ctrl;setBusy(true);setOperation('comparison');onBusyChange?.(true);setError('');setRuns([]);const timeout=setTimeout(()=>ctrl.abort(),68000);
  try{const response=await fetch(base+'&mode=crosscheck',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({publicOnly:confirmed,fragment,models:chosen.map(c=>({provider:c!.provider,model:c!.model}))}),signal:ctrl.signal});const data=await response.json();if(!response.ok)throw Error(data.error||'Porównanie nieukończone.');for(const receipt of data.receipts??[])onReceipt(receipt);setRuns(data.runs);}
  catch(e){setError(ctrl.signal.aborted?'Przerwano porównanie; odpowiedzi i koszty nieustalone. Brak ponowienia.':e instanceof Error?e.message:'Porównanie nieukończone.');}finally{clearTimeout(timeout);ref.current=null;setBusy(false);setOperation(null);onBusyChange?.(false);setConfirmed(false);}}
 return <details><summary>Wzajemna weryfikacja dwóch modeli AI</summary><div className={styles.stack}>
  <p className={styles.muted}>Dwa jawnie wybrane modele, ten sam krótki publiczny fragment. Jedna próba na model, 65 s łącznie, bez płatnego fallbacku. Zgodność modeli nie zastępuje oficjalnego źródła. Nie zapisuje danych do przetargu.</p>
  <button type="button" className={styles.button} disabled={busy||disabled} onClick={()=>void catalog()}>Sprawdź dostępne modele</button>{operation==='catalog'&&<TenderActivityMark label="Sprawdzanie dostępności modeli" detail="Oczekiwanie na katalogi dostawców."/>}
  {notices.map(n=><small key={n}>{n}</small>)}
  <small>Ollama i lokalny model przeglądarki pozostają w oddzielnym trybie urządzenia; nie wliczamy ich do wyniku chmurowego. Bezpośrednie integracje Groq, Cloudflare i płatne AI Gateway nie są aktywne.</small>
  {choices.length>0&&<>{selected.map((id,i)=><label key={i}>Model {i+1}<select value={id} disabled={busy||disabled} onChange={e=>{setSelected(old=>old.map((v,j)=>j===i?e.target.value:v));reset();}}><option value="">Wybierz model</option>{choices.map(c=><option key={key(c)} value={key(c)}>{c.label}</option>)}</select></label>)}
  <label>Oznaczenie źródła i rewizji (pozostaje w przeglądarce)<input value={source} maxLength={300} disabled={busy||disabled} onChange={e=>{setSource(e.target.value);reset();}} placeholder="Np. numer BZP, data/strona ogłoszenia"/></label>
  <label>Publiczny fragment (bez prywatnych danych)<textarea value={fragment} maxLength={5000} rows={5} disabled={busy||disabled} onChange={e=>{setFragment(e.target.value);reset();}}/></label>
  <label><input type="checkbox" checked={confirmed} disabled={busy||disabled} onChange={e=>setConfirmed(e.target.checked)}/> Potwierdzam, że tekst jest publiczny i nie zawiera danych osobowych ani prywatnych danych firmy; zgadzam się na wysłanie go do obu wybranych modeli.</label>
  <button type="button" className={styles.primary} disabled={busy||disabled||!valid||!source.trim()||fragment.trim().length<15||inputSize(fragment).inputBytes>15000||!confirmed} onClick={()=>void compare()}>Porównaj bez zapisu (0 USD)</button>{operation==='comparison'&&<TenderActivityMark label="Wzajemna weryfikacja dwóch modeli" detail="Odpowiedzi zostaną porównane z cytatami po zakończeniu."/>}</>}
  {busy&&<button type="button" className={styles.button} onClick={()=>ref.current?.abort()}>Anuluj</button>}
  {error&&<p role="alert">{error}</p>}
  {runs.length>0&&<section aria-label="Wynik porównania AI"><strong role="status">Odpowiedzi różnych modeli: {summary.completed}/{summary.attempted} · z dopasowanym cytatem: {summary.checked}/{summary.attempted}</strong><p style={{overflowWrap:'anywhere'}}>Źródło podane ręcznie: {source}. Nie zweryfikowano autentyczności ani aktualności źródła.</p>{runs.map((r,i)=><p key={i} style={{overflowWrap:'anywhere'}}>{r.provider} · {r.returnedModel??r.requestedModel} · {r.status==='complete'?'odpowiedź otrzymana':r.status==='partial'?'odpowiedź niepełna':'brak wyniku'} {r.reason}</p>)}{summary.fields.map(({field,status,values})=><div key={field}><b>{CROSSCHECK_LABELS[field]} · {statusLabels[status]}</b>{values.map(({run,observation},i)=><p key={i} style={{overflowWrap:'anywhere'}}>{run.returnedModel}: {observation.status==='literal'?`„${observation.quote}”`:observation.status==='invalid'?'Cytat niezgodny z fragmentem lub niejednoznaczny':'Nie znaleziono'}</p>)}</div>)}<small>Sprawdzamy dosłowne cytaty i format wartości, nie rozstrzygamy ważności dokumentów. Weryfikuj źródło przed decyzją.</small></section>}
 </div></details>;
}
