"use client";
import {useEffect,useRef,useState} from 'react';
import {fetchRoadIndex,type RoadIndex,type RoadManifest} from '@/lib/tenders/road-index';
import manifestData from '@/public/tender-road-v1/manifest.json';
import {compareRoadSites,roadCandidates,type RoadCase,type RoadProfile} from './tender-road-view';
import styles from './TenderLoop.module.css';
import road from './TenderRoadAccess.module.css';
const manifest=manifestData as RoadManifest;
let sessionIndex:RoadIndex|null=null; // public OSM data only; never caches case coordinates
export default function TenderRoadAccess({cases,profile,onSelect}:{cases:readonly RoadCase[];profile:RoadProfile;onSelect?:(id:string)=>void}){
 const [index,setIndex]=useState<RoadIndex|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[order,setOrder]=useState<'time'|'distance'>('time');
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>active.current?.abort(),[]);
 const scope=roadCandidates(cases,profile);
 const results=index?compareRoadSites(scope.candidates,index,order):[];
 async function calculate(){
  if(busy||!scope.candidates.length)return;
  if(sessionIndex){setIndex(sessionIndex);setError('');return;}
  const controller=new AbortController();active.current=controller;setBusy(true);setError('');
  try{const loaded=await fetchRoadIndex(manifest,controller.signal);if(!controller.signal.aborted){sessionIndex=loaded;setIndex(loaded);}}
  catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Nie udało się odczytać danych drogowych.');}
  finally{if(!controller.signal.aborted)setBusy(false);if(active.current===controller)active.current=null;}
 }
 function cancel(){active.current?.abort();active.current=null;setBusy(false);}
 return <details className={styles.panel}><summary>🚗 Dojazd drogowy · porównanie logistyczne</summary><div className={styles.stack}>
  <p className={styles.muted}>Szacunkowa trasa samochodem osobowym od publicznego środka Wągrowca do najbliższego dostępnego punktu drogowego. Promień wyszukiwania nadal jest liczony w linii prostej.</p>
  <p className={road.scope}>{scope.wrongCenter?'Dostępne wyłącznie dla profilu Wągrowiec.':`${scope.candidates.length} miejsc z potwierdzonymi współrzędnymi · ${scope.skipped} pominiętych (brak pewności lub poza zakresem)${scope.capped?` · ${scope.capped} ponad limit 120`:''}.`}{onSelect?' Tylko aktualnie wyświetlona strona listy, nie cały rejestr.':''}</p>
  <div className={styles.actions}><button type="button" className={styles.primary} onClick={calculate} disabled={busy||!scope.candidates.length}>{busy?'Wczytuję dane dróg…':index?'Oblicz ponownie':'Oblicz dojazd'}</button>{busy&&<button type="button" className={styles.button} onClick={cancel}>Anuluj</button>}{index&&<label className={road.sort}>Sortuj <select value={order} onChange={e=>setOrder(e.target.value==='distance'?'distance':'time')}><option value="time">Czas jazdy</option><option value="distance">Dystans drogowy</option></select></label>}</div>
  {error&&<p className={styles.alert} role="alert">{error}</p>}
  {index&&<p className={styles.muted} role="status">{results.filter(r=>r.estimate).length}/{results.length} miejsc z trasą w dostępnym grafie. Dystans i czas obejmują wyłącznie sieć dróg, bez dowiązania i ruchu na żywo.</p>}
  <div className={road.rows}>{results.map(r=><article key={r.key} className={road.row}>
   <div><strong>{r.label}</strong>{onSelect&&<small>{r.title}</small>}<small>Dokładność miejsca ±{r.accuracy.toLocaleString('pl-PL')} km · {r.source}</small></div>
   {r.estimate?<><div className={road.numbers}><b>{r.estimate.km.toLocaleString('pl-PL')} km</b><b>~{r.estimate.minutes} min</b></div><small>Dowiązanie w linii prostej: start {r.estimate.originSnapM} m, cel {r.estimate.destinationSnapM} m. Nie doliczono przejazdu poza siecią. {r.accuracy>.25?'Punkt miejscowości nie jest dokładnym adresem robót.':''} <a href={'https://www.openstreetmap.org/node/'+r.estimate.nodeId} target="_blank" rel="noopener noreferrer">Punkt drogi ↗</a></small></>:<p className={road.unknown}>Brak wiarygodnego dowiązania do sieci (maks. 300 m). Nie oszacowano trasy.</p>}
   {onSelect&&<button type="button" className={styles.button} onClick={()=>onSelect(r.tenderId)}>Otwórz postępowanie</button>}
  </article>)}</div>
  <small className={styles.muted}>Dane: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors, ODbL</a>, <a href="https://download.geofabrik.de/europe/poland.html" target="_blank" rel="noopener noreferrer">Geofabrik</a>, wydanie 1.12.2026. <a href="/tender-road-v1/manifest.json" target="_blank" rel="noopener noreferrer">Wersja, sumy i pliki indeksu</a> · <a href="/tender-road-v1/README.md" target="_blank" rel="noopener noreferrer">Metoda i licencja</a>. Szacunek na podstawie realnej sieci dróg, nie nawigacja; prędkości profilowe, uproszczone ograniczenia skrętów, brak aktualnych zamknięć, korków, tonażu i wjazdu na budowę. Niedostępna trasa nie dowodzi braku drogi.</small>
 </div></details>;
}
