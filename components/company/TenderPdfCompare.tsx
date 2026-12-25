"use client";
import {useEffect,useRef,useState} from 'react';
import {validateOcrPdf,LOCAL_OCR_PDF_MAX_BYTES} from '@/lib/tenders/local-ocr';
import {validatePdfPreview,compareEligibility,comparisonSize,heatmap,type PdfGeometry,type PdfPreview} from '@/lib/tenders/pdf-page-compare';
import styles from './TenderLoop.module.css';
import s from './TenderPdfCompare.module.css';
type Page={name:string;page:number;total:number;sha256:string;geometry:PdfGeometry;url:string;blob:Blob};
type Result={a:Page;b:Page};
function renderPage(bytes:ArrayBuffer,page:number,signal:AbortSignal):Promise<PdfPreview>{
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(Error('Anulowano.'));return;}
  const worker=new Worker('/tender-ocr-v7/pdf-run.mjs?geometry=1',{type:'module'});
  const finish=()=>{clearTimeout(timer);worker.terminate();signal.removeEventListener('abort',cancel);};
  const cancel=()=>{finish();reject(Error('Anulowano.'));};
  const timer=setTimeout(()=>{finish();reject(Error('Przekroczono limit 60 s na stronę.'));},60_000);
  signal.addEventListener('abort',cancel,{once:true});
  worker.onerror=()=>{finish();reject(Error('Nie udało się otworzyć strony PDF.'));};
  worker.onmessage=({data})=>{finish();try{resolve(validatePdfPreview(data,page));}catch(e){reject(e);}};
  try{worker.postMessage({bytes,pageNumber:page,previewOnly:true},[bytes]);}catch(e){finish();reject(e);}
 });
}
async function readPage(file:File,pageText:string,signal:AbortSignal):Promise<Omit<Page,'url'>>{
 if(file.size>LOCAL_OCR_PDF_MAX_BYTES)throw Error('Maksymalnie 10 MiB na dokument.');
 const bytes=await file.arrayBuffer(),page=validateOcrPdf(bytes,pageText);
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 if(signal.aborted)throw Error('Anulowano.');
 const {image,pageCount,geometry}=await renderPage(bytes,page,signal);
 return {name:file.name,page,total:pageCount,geometry,sha256:Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join(''),blob:new Blob([image],{type:'image/jpeg'})};
}
function formatGeometry(g:PdfGeometry){return `${(g.originalWidth*25.4/72).toFixed(1)} × ${(g.originalHeight*25.4/72).toFixed(1)} mm papieru · ${g.width} × ${g.height} px`;}
function Viewer(){
 const [a,setA]=useState<File|null>(null),[b,setB]=useState<File|null>(null),[pa,setPa]=useState('1'),[pb,setPb]=useState('1'),[sa,setSa]=useState(''),[sb,setSb]=useState(''),[aligned,setAligned]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[result,setResult]=useState<Result|null>(null),[zoom,setZoom]=useState(100),[threshold,setThreshold]=useState(55),[map,setMap]=useState<{url:string;changed:number;total:number;width:number;height:number;threshold:number}|null>(null);
 const active=useRef<AbortController|null>(null),urls=useRef<string[]>([]),mapUrl=useRef('');
 function releaseMap(){if(mapUrl.current)URL.revokeObjectURL(mapUrl.current);mapUrl.current='';setMap(null);}
 function release(){for(const url of urls.current)URL.revokeObjectURL(url);urls.current=[];setResult(null);releaseMap();}
 function reset(){release();setAligned(false);setNotice('');}
 useEffect(()=>()=>{active.current?.abort();active.current=null;for(const url of urls.current)URL.revokeObjectURL(url);if(mapUrl.current)URL.revokeObjectURL(mapUrl.current);},[]);
 async function compare(){
  if(!a||!b||active.current)return;
  reset();setBusy(true);setNotice('Renderuję stronę A…');
  const controller=new AbortController();active.current=controller;
  try{
   const first=await readPage(a,pa,controller.signal);
   if(controller.signal.aborted)return;
   setNotice('Renderuję stronę B…');
   const second=await readPage(b,pb,controller.signal);
   if(controller.signal.aborted)return;
   const page=(x:typeof first):Page=>{const {blob,...meta}=x;const url=URL.createObjectURL(blob);urls.current.push(url);return {...meta,url,blob};};
   setResult({a:page(first),b:page(second)});setNotice('Obie strony odczytano lokalnie.');
  }catch(e){if(!controller.signal.aborted)setNotice(e instanceof Error?e.message:'Błąd porównania.');}
  finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 async function difference(){
  if(!result||active.current||compareEligibility(result.a.geometry,result.b.geometry,sa,sb,aligned))return;
  releaseMap();setBusy(true);setNotice('Obliczam lokalną różnicę obrazu…');
  const controller=new AbortController();active.current=controller;
  let ai:ImageBitmap|undefined,bi:ImageBitmap|undefined;
  const canvas=document.createElement('canvas');
  try{
   ai=await createImageBitmap(result.a.blob);if(controller.signal.aborted)return;bi=await createImageBitmap(result.b.blob);
   if(controller.signal.aborted)return;
   const g=result.a.geometry;
   if(ai.width!==g.width||ai.height!==g.height||bi.width!==g.width||bi.height!==g.height)throw Error('Niezgodne wymiary odczytanego rastra.');
   const {width,height}=comparisonSize(g.width,g.height);canvas.width=width;canvas.height=height;
   const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});if(!ctx)throw Error('Brak obsługi Canvas.');
   ctx.drawImage(ai,0,0,width,height);const x=ctx.getImageData(0,0,width,height);ctx.drawImage(bi,0,0,width,height);const y=ctx.getImageData(0,0,width,height);
   const diff=heatmap(x.data,y.data,threshold);const out=ctx.createImageData(width,height);out.data.set(diff.pixels);ctx.putImageData(out,0,0);
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
   if(controller.signal.aborted)return;if(!blob)throw Error('Nie udało się utworzyć mapy różnic.');
   const url=URL.createObjectURL(blob);mapUrl.current=url;setMap({url,changed:diff.changed,total:diff.total,width,height,threshold});setNotice('Mapa różnic obrazu gotowa. Wymaga interpretacji projektowej.');
  }catch(e){if(!controller.signal.aborted)setNotice(e instanceof Error?e.message:'Błąd mapy różnic.');}
  finally{ai?.close();bi?.close();canvas.width=canvas.height=1;if(active.current===controller){active.current=null;setBusy(false);}}
 }
 function cancel(){active.current?.abort();setNotice('Anulowano pracę lokalną.');}
 const reason=result?compareEligibility(result.a.geometry,result.b.geometry,sa,sb,aligned):null;
 return <div className={s.root}>
  <p className={styles.notice}>Porównuj dwie ręcznie wybrane strony dokumentacji. Pliki, obrazy i wynik pozostają w tej przeglądarce do zamknięcia panelu. Limit 10 MiB i 200 stron na PDF; jedna strona renderowana naraz. Nie rozpoznajemy automatycznie skali ani zmian ilości robót.</p>
  <div className={s.grid}>
   {([['A · wersja odniesienia',a,setA,pa,setPa,sa,setSa],['B · wersja porównywana',b,setB,pb,setPb,sb,setSb]] as const).map(([label,file,setFile,page,setPage,scale,setScale])=><section className={s.card} key={label}>
    <h3>{label}</h3>
    <label className={styles.field}>PDF<input type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e=>{setFile(e.currentTarget.files?.[0]??null);setScale('');reset();}}/></label>
    {file&&<small className={s.wrap}>{file.name} · {(file.size/1024/1024).toFixed(2)} MiB</small>}
    <label className={styles.field}>Numer strony<input type="number" min={1} max={200} step={1} value={page} disabled={busy} onChange={e=>{setPage(e.target.value);setScale('');reset();}}/></label>
    <label className={styles.field}>Skala z rysunku 1 : (opcjonalna)<input type="number" min={1} max={99999} step={1} value={scale} disabled={busy} placeholder="np. 100" onChange={e=>{setScale(e.target.value);setAligned(false);releaseMap();}}/></label>
   </section>)}
  </div>
  <div className={styles.actions}><button type="button" className={styles.primary} disabled={busy||!a||!b} onClick={()=>void compare()}>Porównaj strony PDF</button>{busy&&<button type="button" className={styles.button} onClick={cancel}>Anuluj</button>}</div>
  {notice&&<p role="status">{notice}</p>}
  {result&&<>
   <label className={styles.field}>Wspólne powiększenie: {zoom}%<input type="range" min={100} max={300} step={25} value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label>
   <div className={s.grid}>{([['A',result.a],['B',result.b]] as const).map(([label,p])=><figure key={label} className={s.card}><figcaption className={s.wrap}><strong>{label}: {p.name} · strona {p.page}/{p.total}</strong><br/>{formatGeometry(p.geometry)}<br/><small>SHA-256: {p.sha256}</small></figcaption><div className={s.scroll}>{/* raster only from capped local PDF worker */}<img src={p.url} alt={`Rysunek ${label}, strona ${p.page}`} style={{width:`${zoom}%`,maxWidth:'none',height:'auto'}}/></div></figure>)}</div>
   <div className={s.card}><h3>Mapa różnic obrazu</h3><p>Różnice pikseli mogą wynikać z kompresji, tekstu, przesunięcia, grubości linii lub skanu. Nie oznaczają automatycznie zmian geometrii, zakresu ani kosztu robót. Rozmiar papieru to nie skala projektu.</p>
    <label className={s.check}><input type="checkbox" checked={aligned} disabled={busy} onChange={e=>{setAligned(e.target.checked);releaseMap();}}/> Potwierdzam tę samą orientację, widok i położenie punktów odniesienia.</label>
    {reason&&<p className={styles.notice}>{reason}</p>}
    <label className={styles.field}>Próg różnicy (20–150): {threshold}<input type="range" min={20} max={150} step={5} value={threshold} disabled={busy} onChange={e=>{setThreshold(Number(e.target.value));releaseMap();}}/></label>
    <button className={styles.button} type="button" disabled={busy||!!reason} onClick={()=>void difference()}>Pokaż różnice pikseli</button>
    {map&&<figure className={s.card}><figcaption>Różowy: piksele powyżej progu {map.threshold}; tło: podobne. {map.changed.toLocaleString('pl-PL')} / {map.total.toLocaleString('pl-PL')} ({(100*map.changed/map.total).toFixed(2)}%) w siatce {map.width} × {map.height} px. To wskaźnik obrazu, nie procent zmienionych robót.</figcaption><div className={s.scroll}><img src={map.url} alt="Różowa mapa różnic pikseli" style={{width:`${zoom}%`,maxWidth:'none',height:'auto'}}/></div></figure>}
   </div>
  </>}
 </div>;
}
export default function TenderPdfCompare(){
 const [open,setOpen]=useState(false);
 return <details className={styles.listItem} onToggle={e=>setOpen(e.currentTarget.open)}><summary>Porównywarka stron PDF · rewizje rysunków</summary>{open&&<Viewer/>}</details>;
}
