"use client";
import base from "./TenderLoop.module.css";
import s from "./TenderRenderPager.module.css";
type Props={label:string;page:number;pages:number;start:number;end:number;total:number;size:number;onPage:(page:number)=>void;disabled?:boolean};
export default function TenderRenderPager({label,page,pages,start,end,total,size,onPage,disabled}:Props){
  if(pages<=1)return null;
  return <div className={s.pager} role="group" aria-label={label}>
    <span role="status">{start+1}–{end} z {total}</span>
    <div className={s.controls}>
      <button type="button" className={base.button} aria-label="Poprzednia strona" disabled={disabled||page===0} onClick={()=>onPage(page-1)}>←</button>
      <select aria-label="Przejdź do strony" value={page} disabled={disabled} onChange={e=>onPage(Number(e.target.value))}>
        {Array.from({length:pages},(_,i)=><option key={i} value={i}>{i+1} / {pages} · {i*size+1}–{Math.min(total,(i+1)*size)}</option>)}
      </select>
      <button type="button" className={base.button} aria-label="Następna strona" disabled={disabled||page===pages-1} onClick={()=>onPage(page+1)}>→</button>
    </div>
  </div>;
}
