"use client";
import {useEffect,useId,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent,type PointerEvent} from "react";
import {MAP_HEIGHT,MAP_WIDTH,MIN_MAP_ZOOM,MAX_MAP_ZOOM,radiusMap,fitRadiusView,fitMapLocations,mapProjection,panMapView,zoomMapView,type MapView,type MapPixel} from "@/lib/tenders/radius-map";
import styles from "./TenderRadiusMap.module.css";
import shared from "./TenderLoop.module.css";
import TenderOfflineBasemap from "./TenderOfflineBasemap";
import {localMapIncludes} from "@/lib/tenders/basemap";
import {PHASES,type Phase,tenderMapSites,worksiteSummary,pointLocation,mapClusterDistance,type TenderCoordinates,type TenderMapSite} from "./tender-loop-view";
import {mapDeadline,valueInfo,VALUE_TIER_LEGEND,type TenderMapInfo} from "./tender-map-info";
export type MapTender=TenderCoordinates & TenderMapInfo & {id:string;title:string;status:Phase;work_location?:string|null};
type MapPinEntry={tender:MapTender;site:TenderMapSite;range:ReturnType<typeof pointLocation>};
type PinGroup={x:number;y:number;items:MapPinEntry[]};
type Props={lat:number;lon:number;radius:number;area:string;showTiles:boolean;tenders?:MapTender[];selected?:string;onSelect?:(id:string)=>void;onRadiusChange?:(km:number)=>void;dataset?:{matching:number;mappable:number;truncated:boolean};updating?:boolean};
type ViewOverride={key:string;view:MapView};
function PinInfo({entry}:{entry:MapPinEntry}){
  const {tender:item,site,range}=entry;
  const deadline=mapDeadline(item),value=valueInfo(item),summary=worksiteSummary(item);
  return <div className={styles.pinInfo}><div className={styles.pinInfoTop}><span data-phase={item.status} className={styles.statusChip}>{PHASES[item.status]}</span><b className={styles.value} data-unknown={!value.tier}>{value.label}</b></div><strong>{item.title}</strong>
    <div className={styles.siteInfo}><b>{site.label}</b><small data-site-range={range.bucket}>{range.label}</small>{summary&&<small>{summary.complete?"Pełny zestaw":"Niepełny zestaw"}: {summary.known}{summary.expected!=null?`/${summary.expected}`:""} miejsc</small>}
    {(site.registry||site.source)&&<small>Źródło: {[site.registry,site.source].filter(Boolean).join(" · ").slice(0,160)}</small>}{site.location_accuracy_km!=null&&<small>Dokładność: ±{site.location_accuracy_km} km</small>}</div>
    <small>Termin: {deadline.date} · <b data-deadline={deadline.state}>{deadline.label}</b></small>{value.amount&&<small>Wartość: {value.amount}</small>}</div>;
}
export default function TenderRadiusMap({lat,lon,radius,area,showTiles,tenders,selected,onSelect,onRadiusChange,dataset,updating}:Props){
  const tooltipId=useId();
  const key=`${lat}:${lon}:${radius}`;
  const valid=[lat,lon,radius].every(Number.isFinite)&&Math.abs(lat)<=80&&Math.abs(lon)<=180&&radius>=1&&radius<=150;
  const [override,setOverride]=useState<ViewOverride|null>(null);
  const fitted=useMemo(()=>valid?fitRadiusView(lat,lon,radius):{lat:0,lon:0,zoom:MIN_MAP_ZOOM},[valid,lat,lon,radius]);
  const view=override?.key===key?override.view:fitted;
  const model=useMemo(()=>radiusMap(lat,lon,radius,view),[lat,lon,radius,view]);
  const [unavailable,setUnavailable]=useState(false);
  const [tilePreference,setTilePreference]=useState<"osm"|"offline">("offline");
  const useOnlineTiles=showTiles&&tilePreference==="osm"&&!unavailable;
  const [openPin,setOpenPin]=useState<string|null>(null);
  const [hoverPin,setHoverPin]=useState<string|null>(null);
  const [focusPin,setFocusPin]=useState<string|null>(null);
  const [scrollZoom,setScrollZoom]=useState(false);
  const [dragging,setDragging]=useState(false);
  const [viewportWidth,setViewportWidth]=useState(MAP_WIDTH);
  const viewportRef=useRef<HTMLDivElement>(null);
  const pointers=useRef(new Map<number,MapPixel>());
  const pinchState=useRef<{distance:number;center:MapPixel}|null>(null);
  const wheelAt=useRef(0);
  useEffect(()=>{
    const node=viewportRef.current;
    if(!node||typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(entries=>{
      const width=entries[0]?.contentRect.width;
      if(width&&width>0)setViewportWidth(previous=>Math.abs(previous-width)>1?width:previous);
    });
    observer.observe(node);
    return()=>observer.disconnect();
  },[valid]);
  const normalized=(clientX:number,clientY:number):MapPixel=>{
    const rect=viewportRef.current?.getBoundingClientRect();
    return rect?{x:(clientX-rect.left)*MAP_WIDTH/Math.max(1,rect.width),y:(clientY-rect.top)*MAP_HEIGHT/Math.max(1,rect.height)}:{x:MAP_WIDTH/2,y:MAP_HEIGHT/2};
  };
  const changeView=(change:(previous:MapView)=>MapView)=>setOverride(previous=>({key,view:change(previous?.key===key?previous.view:fitted)}));
  const reset=()=>{setOverride(null);setHoverPin(null);};
  useEffect(()=>{
    const node=viewportRef.current;
    if(!node||!model)return;
    const onWheel=(event:WheelEvent)=>{
      // Deliberately allow surrounding page scrolling; explicit opt-in or Ctrl+wheel zooms.
      if(!event.ctrlKey&&!scrollZoom)return;
      event.preventDefault();
      if(Date.now()-wheelAt.current<100)return;
      wheelAt.current=Date.now();
      const rect=node.getBoundingClientRect(),anchor={x:(event.clientX-rect.left)*MAP_WIDTH/Math.max(1,rect.width),y:(event.clientY-rect.top)*MAP_HEIGHT/Math.max(1,rect.height)};
      setOverride(previous=>{const current=previous?.key===key?previous.view:fitted;return {key,view:zoomMapView(current,current.zoom+(event.deltaY<0?1:-1),anchor)};});
      setHoverPin(null);
    };
    node.addEventListener("wheel",onWheel,{passive:false});
    return()=>node.removeEventListener("wheel",onWheel);
  },[key,fitted,scrollZoom,model]);
  const pointerStart=(event:PointerEvent<HTMLDivElement>)=>{
    if(event.pointerType==="mouse"&&event.button!==0)return;
    if((event.target as Element).closest("button,a"))return;
    if(pointers.current.size>=2)return;
    event.currentTarget.focus({preventScroll:true});
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId,normalized(event.clientX,event.clientY));setDragging(true);setHoverPin(null);
    if(pointers.current.size===2){
      const [a,b]=Array.from(pointers.current.values());
      pinchState.current={distance:Math.hypot(a.x-b.x,a.y-b.y),center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}};
    }
  };
  const pointerMove=(event:PointerEvent<HTMLDivElement>)=>{
    const before=pointers.current.get(event.pointerId);if(!before)return;
    const current=normalized(event.clientX,event.clientY);pointers.current.set(event.pointerId,current);
    if(pointers.current.size===2){
      const [a,b]=Array.from(pointers.current.values()),distance=Math.hypot(a.x-b.x,a.y-b.y),center={x:(a.x+b.x)/2,y:(a.y+b.y)/2},old=pinchState.current;
      if(!old||old.distance<1){pinchState.current={distance,center};return;}
      const scale=distance/old.distance;
      const delta=scale>1.5?1:scale<.67?-1:0;
      changeView(currentView=>{const panned=panMapView(currentView,center.x-old.center.x,center.y-old.center.y);return delta?zoomMapView(panned,panned.zoom+delta,center):panned;});
      pinchState.current={distance:delta?distance:old.distance,center};
    }else changeView(previous=>panMapView(previous,current.x-before.x,current.y-before.y));
  };
  const pointerEnd=(event:PointerEvent<HTMLDivElement>)=>{
    pointers.current.delete(event.pointerId);pinchState.current=null;
    if(!pointers.current.size)setDragging(false);
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const keyboard=(event:KeyboardEvent<HTMLDivElement>)=>{
    if(event.target!==event.currentTarget)return;
    const map:Record<string,[number,number]>={ArrowLeft:[50,0],ArrowRight:[-50,0],ArrowUp:[0,50],ArrowDown:[0,-50]};
    if(event.key in map){event.preventDefault();changeView(previous=>panMapView(previous,...map[event.key]));}
    else if(event.key==="+"||event.key==="="||event.key==="-"){event.preventDefault();changeView(previous=>zoomMapView(previous,previous.zoom+(event.key==="-"?-1:1)));}
    else if(event.key==="Home"){event.preventDefault();reset();}
    else if(event.key==="Escape"){setScrollZoom(false);setHoverPin(null);setFocusPin(null);event.currentTarget.blur();}
  };
  const allSites=useMemo(()=>Array.from(new Map((tenders??[]).flatMap(tender=>tenderMapSites(tender).map(site=>[site.key,{tender,site}] as const))).values()),[tenders]);
  const partialCases=new Set((tenders??[]).filter(tender=>worksiteSummary(tender)?.complete===false).map(tender=>tender.id)).size;
  const {groups,unknown,offscreen,visibleCases,visibleSites,offscreenSites}=useMemo(()=>{
    const groups:PinGroup[]=[];const knownCases=new Set<string>(),shownCases=new Set<string>();let visibleSites=0,offscreenSites=0;
    for(const {tender,site} of allSites){
      knownCases.add(tender.id);
      const pos=mapProjection({lat:site.latitude,lon:site.longitude},view);
      if(pos.x<16||pos.x>MAP_WIDTH-16||pos.y<16||pos.y>MAP_HEIGHT-16){offscreenSites++;continue;}
      visibleSites++;shownCases.add(tender.id);
      const entry={tender,site,range:pointLocation(site,{center_lat:lat,center_lon:lon,radius_km:radius})};
      const group=groups.find(g=>Math.hypot(g.x-pos.x,g.y-pos.y)<mapClusterDistance(viewportWidth));
      if(group)group.items.push(entry);else groups.push({x:pos.x,y:pos.y,items:[entry]});
    }
    const totalCases=new Set((tenders??[]).map(t=>t.id)).size;
    return {groups,unknown:totalCases-knownCases.size,offscreen:knownCases.size-shownCases.size,visibleCases:shownCases.size,visibleSites,offscreenSites};
  },[tenders,allSites,view,lat,lon,radius,viewportWidth]);
  if(!model)return <p className={shared.notice}>Wprowadź poprawne współrzędne, aby zobaczyć mapę zasięgu.</p>;
  const expanded=groups.find(group=>group.items.some(entry=>entry.site.key===openPin));
  const hovered=groups.find(group=>group.items.some(entry=>entry.site.key===(focusPin??hoverPin)));
  const fitPins=()=>{const points=allSites.map(({site})=>({lat:site.latitude,lon:site.longitude}));setOverride({key,view:fitMapLocations(lat,lon,radius,points)});setHoverPin(null);};
  return <section className={styles.card} aria-label="Mapa promienia wyszukiwania">
    <div className={styles.header}><div><small>{tenders?"MAPA POSTĘPOWAŃ":"OBSZAR WYSZUKIWANIA"}</small><strong>{area||"Wybrany środek"}</strong></div><b className={styles.radiusPill}>{radius} km</b></div>
    {onRadiusChange&&<div className={styles.slider}><label><span>Promień wyszukiwania</span><strong>{radius} km</strong><input type="range" min={1} max={150} step={1} value={radius} onChange={event=>{setOverride(null);onRadiusChange(Number(event.currentTarget.value));}} aria-label="Promień wyszukiwania w kilometrach" aria-valuetext={`${radius} kilometrów`}/></label><div><span>1 km</span><span>50</span><span>100</span><span>150 km</span></div></div>}
    {updating&&<p className={styles.offlineNote} role="status">Aktualizuję punkty dla wybranego obszaru. Dotychczasowe pinezki mogą dotyczyć poprzednich filtrów.</p>}
    {dataset?.truncated&&<p className={styles.offlineNote}>Mapa pokazuje {tenders?.length??0} z {dataset.mappable} postępowań z punktami. Zawęź filtry, aby zobaczyć pozostałe.</p>}
    <div className={styles.controls}>
      <div className={styles.zoomGroup}><button type="button" aria-label="Powiększ mapę" disabled={view.zoom>=MAX_MAP_ZOOM} onClick={()=>changeView(previous=>zoomMapView(previous,previous.zoom+1))}>+</button><button type="button" aria-label="Pomniejsz mapę" disabled={view.zoom<=MIN_MAP_ZOOM} onClick={()=>changeView(previous=>zoomMapView(previous,previous.zoom-1))}>−</button></div>
      <button type="button" onClick={reset}>◎ Promień</button>{tenders&&<button type="button" onClick={fitPins}>⌖ Wszystkie punkty</button>}
      {showTiles&&<div className={styles.basemapControl} aria-label="Wybór podkładu mapy"><button type="button" aria-pressed={useOnlineTiles} onClick={()=>{setUnavailable(false);setTilePreference("osm");}}>OSM</button><button type="button" aria-pressed={!useOnlineTiles} onClick={()=>{setUnavailable(false);setTilePreference("offline");}}>Offline</button></div>}
      <button type="button" aria-pressed={scrollZoom} onClick={()=>setScrollZoom(value=>!value)}>Scroll: {scrollZoom?"mapa":"strona"}</button>
    </div>
    <div ref={viewportRef} tabIndex={0} role="region" aria-label="Interaktywna mapa. Przeciągnij, użyj strzałek, plus, minus lub Home. Ctrl i kółko myszy powiększa mapę." className={styles.viewport} data-dragging={dragging}
      onPointerDown={pointerStart} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={pointerEnd} onLostPointerCapture={pointerEnd} onKeyDown={keyboard}>
      <TenderOfflineBasemap view={view}/>
      {useOnlineTiles&&model.tiles.map(tile=>
        // Visible OSM tiles only; no prefetch. Native browser cache and referrer.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={tile.key} src={tile.url} alt="" draggable={false} referrerPolicy="strict-origin-when-cross-origin" onLoad={event=>{event.currentTarget.style.visibility="visible"}} onError={event=>{event.currentTarget.style.visibility="hidden";setUnavailable(true)}} style={{left:`${100*tile.x/MAP_WIDTH}%`,top:`${100*tile.y/MAP_HEIGHT}%`,width:`${25600/MAP_WIDTH}%`,height:`${25600/MAP_HEIGHT}%`}} />
      )}
      <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className={styles.ring} aria-hidden="true">
        <polygon points={model.ring} fill="#6452cf" fillOpacity=".15" stroke="#4834ae" strokeWidth="2.5" strokeLinejoin="round"/>
        <circle cx={model.origin.x} cy={model.origin.y} r="8" fill="#5330b1" stroke="white" strokeWidth="3" />
      </svg>
      {groups.map(group=>{
        const chosen=group.items.find(entry=>entry.tender.id===selected)??group.items[0],item=chosen.tender,active=group.items.some(entry=>entry.tender.id===selected);
        const info=valueInfo(item),deadline=mapDeadline(item),cluster=group.items.length>1,caseCount=new Set(group.items.map(entry=>entry.tender.id)).size;
        const summary=worksiteSummary(item),mixedRange=new Set(group.items.map(entry=>entry.range.bucket)).size>1;
        return <button type="button" className={styles.pin} data-phase={item.status} data-selected={active} data-site-range={mixedRange?"mixed":chosen.range.bucket} data-partial={group.items.some(entry=>worksiteSummary(entry.tender)?.complete===false)} data-mixed={new Set(group.items.map(entry=>entry.tender.status)).size>1} key={group.items[0].site.key} style={{left:`${100*group.x/MAP_WIDTH}%`,top:`${100*group.y/MAP_HEIGHT}%`}}
          aria-label={cluster?`${group.items.length} miejsca robót, ${caseCount} postępowania w klastrze`:`${item.title}, ${chosen.site.label}, ${PHASES[item.status]}, ${chosen.range.label}, ${summary&&!summary.complete?"niepełny zestaw miejsc, ":""}${deadline.date}, ${deadline.label}, ${info.label}`} aria-pressed={active} aria-describedby={hovered===group?tooltipId:undefined}
          onPointerEnter={()=>setHoverPin(group.items[0].site.key)} onPointerLeave={()=>setHoverPin(null)} onFocus={()=>setFocusPin(group.items[0].site.key)} onBlur={()=>setFocusPin(null)} onClick={()=>{setOpenPin(group.items[0].site.key);if(!cluster)onSelect?.(item.id)}}>{cluster?group.items.length:info.tier??"●"}</button>;
      })}
      {hovered&&<div id={tooltipId} role="tooltip" className={styles.tooltip} style={{"--tooltip-left":`${Math.max(2,Math.min(62,100*hovered.x/MAP_WIDTH))}%`,top:`${Math.max(3,Math.min(42,100*hovered.y/MAP_HEIGHT-20))}%`} as CSSProperties}>
        {hovered.items.length>1&&<b>{hovered.items.length} miejsc · {new Set(hovered.items.map(entry=>entry.tender.id)).size} postępowań · kliknij, by otworzyć klaster</b>}{hovered.items.slice(0,hovered.items.length>1?2:1).map(entry=><PinInfo entry={entry} key={entry.site.key}/>)}{hovered.items.length>2&&<small>+ {hovered.items.length-2} kolejnych miejsc</small>}
      </div>}
      {!useOnlineTiles&&<span className={styles.mapStatus}>{unavailable?"Mapa offline · podkład OSM niedostępny":"Mapa offline · dane ogólne"}{!localMapIncludes(view.lat,view.lon)?" · ograniczony zakres":""}</span>}
      <span className={styles.mapAttribution}>{useOnlineTiles?<>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors</>:<><a href="https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/" target="_blank" rel="noopener noreferrer">GUGiK PRG 2026</a> · <a href="https://www.geoportal.gov.pl/pl/dane/baza-danych-obiektow-ogolnogeograficznych-bdoo/" target="_blank" rel="noopener noreferrer">BDOO 2026</a></>}</span>
    </div>
    {!useOnlineTiles&&<p className={styles.offlineNote}>Mapa przeglądowa GUGiK: granice Polski, powiaty, główne drogi i wody w ośmiu województwach wokół Wągrowca. Nie pokazuje dokładnego przebiegu ulic ani adresów.</p>}
    <p className={styles.help}>Przeciągnij mapę · dwoma palcami przybliż / oddal · Ctrl + kółko lub włącz scroll mapy. Przyciski +/− działają też klawiaturą.</p>
    {tenders&&<><div className={styles.legend} aria-label="Legenda statusów postępowań">{Object.entries(PHASES).map(([phase,label])=><span key={phase} data-phase={phase}><i/>{label}</span>)}<span className={styles.mixedLegend}><i/>Kilka statusów</span></div>
      <div className={styles.metrics}><b>{visibleCases} postępowań na mapie</b><span>{visibleSites} miejsc robót</span><span>{dataset?dataset.matching-dataset.mappable:unknown} postępowań bez punktów{dataset?" w dopasowanym zbiorze":""}</span><span>{offscreen} postępowań w całości poza widokiem</span>{offscreenSites>0&&<span>{offscreenSites} miejsc poza widokiem</span>}{partialCases>0&&<span>W tym {partialCases} postępowań z niepełnym zestawem miejsc</span>}</div><div className={styles.rangeLegend}><span data-site-range="inside">● W promieniu</span><span data-site-range="borderline">◐ Granica</span><span data-site-range="outside">○ Poza promieniem</span><span data-site-range="mixed">◎ Różne położenia</span><span>Przerywany obrys: niepełna lista miejsc</span></div>
      <div className={styles.tierLegend}>{VALUE_TIER_LEGEND} · Przy braku danych: wartość nieznana.</div>
      {expanded&&<div className={styles.pinDetails}><div className={styles.detailHeading}><b>{expanded.items.length>1?`${expanded.items.length} miejsc robót · ${new Set(expanded.items.map(entry=>entry.tender.id)).size} postępowań`:"Wybrane miejsce"}</b><button type="button" onClick={()=>setOpenPin(null)}>Zamknij</button></div>{expanded.items.map(entry=><button type="button" className={styles.pinChoice} key={entry.site.key} aria-pressed={selected===entry.tender.id} onClick={()=>onSelect?.(entry.tender.id)}><PinInfo entry={entry}/></button>)}</div>}
      {!groups.length&&<p className={styles.metrics}>Brak punktów z ustaloną lokalizacją w widocznym obszarze. Dopasuj mapę do wszystkich punktów lub sprawdź kolejki obok.</p>}</>}
    <div className={styles.footer}><span><i/> Promień w linii prostej</span><span>Nie jest to odległość dojazdu.</span></div>
  </section>;
}
