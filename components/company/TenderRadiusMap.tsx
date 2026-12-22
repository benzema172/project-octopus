"use client";
import {useState} from "react";
import {MAP_HEIGHT,MAP_WIDTH,radiusMap} from "@/lib/tenders/radius-map";
import styles from "./TenderLoop.module.css";
import {PHASES,type Phase,hasCoordinates,projectPin,type Coordinates} from "./tender-loop-view";
type MapTender=Coordinates & {id:string;title:string;status:Phase;work_location?:string|null};
type PinGroup={x:number;y:number;items:MapTender[]};

export default function TenderRadiusMap({lat,lon,radius,area,showTiles,tenders,selected,onSelect}:{lat:number;lon:number;radius:number;area:string;showTiles:boolean;tenders?:MapTender[];selected?:string;onSelect?:(id:string)=>void}){
  const model=radiusMap(lat,lon,radius);
  const [unavailable,setUnavailable]=useState(false);
  const [openPin,setOpenPin]=useState<string|null>(null);
  if(!model)return <p className={styles.notice}>Wprowadź poprawne współrzędne, aby zobaczyć mapę zasięgu.</p>;
  const groups:PinGroup[]=[];
  let offscreen=0,unknown=0;
  for(const tender of tenders??[]){
    if(!hasCoordinates(tender)){unknown++;continue;}
    const pos=projectPin(tender.latitude,tender.longitude,lat,lon,model.zoom);
    if(!pos.visible){offscreen++;continue;}
    const group=groups.find(g=>Math.hypot(g.x-pos.x,g.y-pos.y)<19);
    if(group) group.items.push(tender);
    else groups.push({x:pos.x,y:pos.y,items:[tender]});
  }
  const expanded=groups.find(group=>group.items.some(tender=>tender.id===openPin));
  return <section className={styles.radiusPreview} aria-label="Mapa promienia wyszukiwania">
    <div className={styles.radiusHeader}><div><small>{tenders?"MAPA POSTĘPOWAŃ":"OBSZAR WYSZUKIWANIA"}</small><strong>{area||"Wybrany środek"}</strong></div><b>{radius} km</b></div>
    <div className={styles.mapViewport}>
      {showTiles&&model.tiles.map(tile=>
        // Direct browser loading of visible OSM tiles only; cache and referer
        // are honored by the browser. No optimization proxy or prefetch.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={tile.key} src={tile.url} alt="" draggable={false} referrerPolicy="strict-origin-when-cross-origin"
          onError={event=>{event.currentTarget.style.visibility="hidden";setUnavailable(true)}}
          style={{left:`${100*tile.x/MAP_WIDTH}%`,top:`${100*tile.y/MAP_HEIGHT}%`,width:`${25600/MAP_WIDTH}%`,height:`${25600/MAP_HEIGHT}%`}} />
      )}
      <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className={styles.mapRing} role="img" aria-label={`Okrąg o promieniu ${radius} kilometrów od wybranego środka`}>
        <polygon points={model.ring} fill="#6452cf" fillOpacity=".23" stroke="#4834ae" strokeWidth="2.5" strokeLinejoin="round"/>
        {(!showTiles||unavailable)&&model.labels.map(label=><g key={label.name}><circle cx={label.x} cy={label.y} r="2.5" fill="#334155"/><text x={label.x+5} y={label.y-5} fontSize="11" fill="#334155" stroke="#f8fafc" strokeWidth="2.2" paintOrder="stroke">{label.name}</text></g>)}
        <circle cx={MAP_WIDTH/2} cy={MAP_HEIGHT/2} r="8" fill="#5330b1" stroke="white" strokeWidth="3" />
      </svg>
      {groups.map(group=>{
        const item=group.items.find(tender=>tender.id===selected)??group.items[0];
        const active=group.items.some(tender=>tender.id===selected);
        return <button type="button" className={styles.mapPin} data-phase={item.status} data-selected={active} data-mixed={new Set(group.items.map(t=>t.status)).size>1} key={group.items[0].id} style={{left:`${100*group.x/MAP_WIDTH}%`,top:`${100*group.y/MAP_HEIGHT}%`}} aria-label={group.items.length===1?`${item.title}, ${PHASES[item.status]}`:`${group.items.length} postępowania w tym miejscu`} aria-pressed={active} title={group.items.map(t=>`${PHASES[t.status]}: ${t.title}`).join("\n")} onClick={()=>{setOpenPin(group.items[0].id);if(group.items.length===1)onSelect?.(item.id)}}>{group.items.length>1?group.items.length:"●"}</button>;
      })}
      {(!showTiles||unavailable)&&<span className={styles.mapStatus}>{!showTiles?"Podgląd zasięgu bez podkładu mapy":"Podkład chwilowo niedostępny, pokazano punkty orientacyjne"}</span>}
      <span className={styles.mapAttribution}>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors</span>
    </div>
    {tenders&&<><div className={styles.mapLegend} aria-label="Legenda statusów postępowań">{Object.entries(PHASES).map(([phase,label])=><span key={phase} data-phase={phase}><i/>{label}</span>)}<span className={styles.mixedLegend}><i/>Kilka statusów</span></div>
      <div className={styles.mapMetrics}><b>{tenders.length-unknown-offscreen} na mapie</b><span>{unknown} bez współrzędnych</span><span>{offscreen} poza widocznym obszarem mapy</span></div>
      {expanded&&<div className={styles.pinDetails}><div className={styles.toolbar}><b>{expanded.items.length>1?`Postępowania w tym miejscu (${expanded.items.length})`:"Wybrane miejsce"}</b><button type="button" className={styles.button} onClick={()=>setOpenPin(null)}>Zamknij</button></div>{expanded.items.map(item=><button type="button" className={styles.pinChoice} key={item.id} aria-pressed={selected===item.id} onClick={()=>onSelect?.(item.id)}><span className={styles.chip} data-phase={item.status}>{PHASES[item.status]}</span><b>{item.title}</b><small>{item.work_location??"Miejsce robót"}</small></button>)}</div>}
      {!groups.length&&<p className={styles.mapMetrics}>Brak punktów z ustaloną lokalizacją w widocznym obszarze. Sprawdź kolejki obok mapy.</p>}</>}
    <div className={styles.mapFooter}><span><i/> Promień w linii prostej</span><span>Nie jest to odległość dojazdu.</span></div>
  </section>;
}
