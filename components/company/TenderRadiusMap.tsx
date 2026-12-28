"use client";
import {useEffect,useId,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent,type PointerEvent} from "react";
import {MAP_HEIGHT,MAP_WIDTH,MIN_MAP_ZOOM,MAX_MAP_ZOOM,radiusMap,fitRadiusView,fitMapLocations,mapProjection,panMapView,zoomMapView,type MapView,type MapPixel} from "@/lib/tenders/radius-map";
import styles from "./TenderRadiusMap.module.css";
import {Compass,LocateFixed,Maximize2,Minus,Plus,Layers,MousePointer2} from "lucide-react";
import shared from "./TenderLoop.module.css";
import TenderOfflineBasemap from "./TenderOfflineBasemap";
import {localMapIncludes} from "@/lib/tenders/basemap";
import {countiesIntersectingRadius,projectCountyAreas,countyAtMapPixel} from "@/lib/tenders/basemap/county-polygons";
import {PHASES,PHASE_PARTICIPATION,MAP_STAGE_GROUPS,type Phase,tenderMapSites,worksiteSummary,pointLocation,mapClusterDistance,type TenderCoordinates,type TenderMapSite} from "./tender-loop-view";
import {mapDeadline,valueInfo,VALUE_TIER_LEGEND,type TenderMapInfo} from "./tender-map-info";
export type MapTender=TenderCoordinates & TenderMapInfo & {id:string;title:string;status:Phase;work_location?:string|null};
type MapPinEntry={tender:MapTender;site:TenderMapSite;range:ReturnType<typeof pointLocation>};
type PinGroup={x:number;y:number;items:MapPinEntry[]};
export type MapPlannedInvestment={id:string;title:string;lat:number;lon:number;location:string;period:string;planYear:number;amountNet:number|null;source:string;older:boolean;elapsed?:boolean};
type Props={session?:MapSession;onSessionChange?:(session:MapSession)=>void;plans?:MapPlannedInvestment[];radiusMax?:number;lat:number;lon:number;radius:number;area:string;showTiles:boolean;tenders?:MapTender[];selected?:string;onSelect?:(id:string)=>void;onRadiusChange?:(km:number)=>void;dataset?:{matching:number;mappable:number;truncated:boolean};updating?:boolean;scopeLabel?:string;radiusProfile?:{saved:number;canSave:boolean;saving:boolean;onSave:()=>void;onReset:()=>void}};
type ViewOverride={key:string;view:MapView};
export type MapSession={override:ViewOverride|null;selectedCounty:string|null;tilePreference:"osm"|"offline";scrollZoom:boolean};
const stablePercent=(v:number)=>`${Number(v.toFixed(4))}%`;
const stablePx=(v:number)=>Number(v.toFixed(3));
function PinInfo({entry}:{entry:MapPinEntry}){
  const {tender:item,site,range}=entry;
  const deadline=mapDeadline(item),value=valueInfo(item),summary=worksiteSummary(item);
  return <div className={styles.pinInfo}><div className={styles.pinInfoTop}><span data-phase={item.status} className={styles.statusChip}>{PHASES[item.status]}</span><b className={styles.value} data-unknown={!value.tier}>{value.label}</b></div><strong>{item.title}</strong><small className={styles.participation}>{PHASE_PARTICIPATION[item.status]}</small>
    <div className={styles.siteInfo}><b>{site.label}</b><small data-site-range={range.bucket}>{range.label}</small>{summary&&<small>{summary.complete?"Pełny zestaw":"Niepełny zestaw"}: {summary.known}{summary.expected!=null?`/${summary.expected}`:""} miejsc</small>}
    {(site.registry||site.source)&&<small>Źródło: {[site.registry,site.source].filter(Boolean).join(" · ").slice(0,160)}</small>}{site.location_accuracy_km!=null&&<small>Dokładność: ±{site.location_accuracy_km} km</small>}</div>
    <small>Termin: {deadline.date} · <b data-deadline={deadline.state} data-deadline-priority={deadline.priority}>{deadline.label}</b></small>{value.amount&&<small>Wartość: {value.amount}</small>}</div>;
}
function PlanPinInfo({plan}:{plan:MapPlannedInvestment}){return <div className={styles.pinInfo}><strong>{plan.title}</strong><small>Plan · brak potwierdzenia ogłoszenia</small><small>{plan.location}</small><small>Planowane wszczęcie: {plan.period||"nieustalone"} · {plan.planYear}</small><small>Wartość orientacyjna: {plan.amountNet===null?"nieustalona":plan.amountNet.toLocaleString("pl-PL",{style:"currency",currency:"PLN"})+" netto"}</small>{plan.elapsed&&<small>Planowany okres minął. Nie potwierdzono publikacji ogłoszenia.</small>}{plan.older&&<small>Starsza obserwacja, wymaga weryfikacji.</small>}</div>;}
export default function TenderRadiusMap({lat,lon,radius,area,showTiles,tenders,selected,onSelect,onRadiusChange,dataset,updating,scopeLabel,radiusProfile,plans,radiusMax=150,session,onSessionChange}:Props){
  const tooltipId=useId();
  const key=`${lat}:${lon}:${radius}`;
  const valid=[lat,lon,radius].every(Number.isFinite)&&Math.abs(lat)<=80&&Math.abs(lon)<=180&&radius>=1&&radius<=150;
  const [override,setOverride]=useState<ViewOverride|null>(()=>session?.override??null);
  const fitted=useMemo(()=>valid?fitRadiusView(lat,lon,radius):{lat:0,lon:0,zoom:MIN_MAP_ZOOM},[valid,lat,lon,radius]);
  const view=override?.key===key?override.view:fitted;
  const model=useMemo(()=>radiusMap(lat,lon,radius,view),[lat,lon,radius,view]);
  const countyCandidates=useMemo(()=>countiesIntersectingRadius(lat,lon,radiusMax),[lat,lon,radiusMax]);
  const countyAreas=useMemo(()=>countyCandidates.filter(county=>county.distanceKm<=radius),[countyCandidates,radius]);
  const countyPaths=useMemo(()=>projectCountyAreas(countyAreas,view),[countyAreas,view]);
  const [hoverCounty,setHoverCounty]=useState<string|null>(null),[selectedCounty,setSelectedCounty]=useState<string|null>(()=>session?.selectedCounty??null);
  const activeCounty=countyAreas.find(county=>county.terc===(hoverCounty??selectedCounty));
  const selectedCountyArea=countyAreas.find(county=>county.terc===selectedCounty);
  const activeCountyPath=countyPaths.find(county=>county.terc===activeCounty?.terc);
  const countyTap=useRef<{id:number;x:number;y:number}|null>(null);
  const [unavailable,setUnavailable]=useState(false);
  const [tilePreference,setTilePreference]=useState<"osm"|"offline">(()=>session?.tilePreference??"offline");
  const useOnlineTiles=showTiles&&tilePreference==="osm"&&!unavailable;
  const [openPlan,setOpenPlan]=useState<string|null>(null),[hoverPlan,setHoverPlan]=useState<string|null>(null);
  const [openPin,setOpenPin]=useState<string|null>(null);
  const [hoverPin,setHoverPin]=useState<string|null>(null);
  const [focusPin,setFocusPin]=useState<string|null>(null);
  const [scrollZoom,setScrollZoom]=useState(()=>session?.scrollZoom??false);
  useEffect(()=>{onSessionChange?.({override,selectedCounty,tilePreference,scrollZoom});},[override,selectedCounty,tilePreference,scrollZoom,onSessionChange]);
  const [dragging,setDragging]=useState(false);
  const [viewportWidth,setViewportWidth]=useState(MAP_WIDTH);
  const viewportRef=useRef<HTMLDivElement>(null);
  const pinDetailsRef=useRef<HTMLDivElement>(null);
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
  useEffect(()=>{if(openPin)pinDetailsRef.current?.scrollIntoView({block:"nearest",behavior:"auto"});},[openPin]);
  const normalized=(clientX:number,clientY:number):MapPixel=>{
    const rect=viewportRef.current?.getBoundingClientRect();
    return rect?{x:(clientX-rect.left)*MAP_WIDTH/Math.max(1,rect.width),y:(clientY-rect.top)*MAP_HEIGHT/Math.max(1,rect.height)}:{x:MAP_WIDTH/2,y:MAP_HEIGHT/2};
  };
  const changeView=(change:(previous:MapView)=>MapView)=>setOverride(previous=>({key,view:change(previous?.key===key?previous.view:fitted)}));
  const reset=()=>{setOverride(null);setHoverPin(null);setHoverCounty(null);};
  useEffect(()=>{
    const node=viewportRef.current;
    if(!node||!model)return;
    const onWheel=(event:WheelEvent)=>{
      // Deliberately allow surrounding page scrolling; explicit opt-in or Ctrl+wheel zooms.
      if(!event.ctrlKey&&!scrollZoom)return;
      if(event.deltaY===0)return;
      event.preventDefault();
      if(Date.now()-wheelAt.current<100)return;
      wheelAt.current=Date.now();
      const rect=node.getBoundingClientRect(),anchor={x:(event.clientX-rect.left)*MAP_WIDTH/Math.max(1,rect.width),y:(event.clientY-rect.top)*MAP_HEIGHT/Math.max(1,rect.height)};
      setOverride(previous=>{const current=previous?.key===key?previous.view:fitted;return {key,view:zoomMapView(current,current.zoom+(event.deltaY<0?1:-1),anchor)};});
      setHoverPin(null);setHoverCounty(null);
    };
    node.addEventListener("wheel",onWheel,{passive:false});
    return()=>node.removeEventListener("wheel",onWheel);
  },[key,fitted,scrollZoom,model]);
  const pointerStart=(event:PointerEvent<HTMLDivElement>)=>{
    if(event.pointerType==="mouse"&&event.button!==0)return;
    if((event.target as Element).closest("button,a,input,label,select")){countyTap.current=null;return;}
    // Capture a tap candidate separately from map dragging. Mobile page-scroll
    // mode still supports a stationary tap without capturing the touch pointer.
    if(pointers.current.size===0)countyTap.current={id:event.pointerId,x:event.clientX,y:event.clientY};else countyTap.current=null;
    if(event.pointerType==="touch"&&!scrollZoom)return;
    if(pointers.current.size>=2)return;
    event.currentTarget.focus({preventScroll:true});
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId,normalized(event.clientX,event.clientY));setDragging(true);setHoverPin(null);setHoverCounty(null);
    if(pointers.current.size===2){
      const [a,b]=Array.from(pointers.current.values());
      pinchState.current={distance:Math.hypot(a.x-b.x,a.y-b.y),center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}};
    }
  };
  const pointerMove=(event:PointerEvent<HTMLDivElement>)=>{
    const tap=countyTap.current;if(tap&&tap.id===event.pointerId&&Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>8)countyTap.current=null;
    const before=pointers.current.get(event.pointerId);if(!before){
      if(event.pointerType!=="touch"&&!pointers.current.size)setHoverCounty((event.target as Element).closest("button,a,input,label,select")?null:countyAtMapPixel(countyPaths,normalized(event.clientX,event.clientY)));
      return;
    }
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
    const tap=countyTap.current;countyTap.current=null;
    if(event.type==="pointerup"&&tap?.id===event.pointerId&&pointers.current.size<=1&&Math.hypot(event.clientX-tap.x,event.clientY-tap.y)<=8){
      const hit=countyAtMapPixel(countyPaths,normalized(event.clientX,event.clientY));setSelectedCounty(previous=>hit===previous?null:hit);setHoverCounty(null);
    }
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
    else if(event.key==="Escape"){setScrollZoom(false);setHoverPin(null);setFocusPin(null);setHoverCounty(null);setSelectedCounty(null);event.currentTarget.blur();}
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
  const planGroups=useMemo(()=>{const buckets:{x:number;y:number;items:MapPlannedInvestment[]}[]=[];for(const plan of plans??[]){const pos=mapProjection({lat:plan.lat,lon:plan.lon},view);if(pos.x<16||pos.x>MAP_WIDTH-16||pos.y<16||pos.y>MAP_HEIGHT-16)continue;const match=buckets.find(g=>Math.hypot(g.x-pos.x,g.y-pos.y)<mapClusterDistance(viewportWidth));if(match)match.items.push(plan);else buckets.push({x:pos.x,y:pos.y,items:[plan]});}return buckets.map(g=>{const over=groups.some(t=>Math.hypot(t.x-g.x,t.y-g.y)<mapClusterDistance(viewportWidth));const shift=over?(g.x>MAP_WIDTH-70?-1:1)*mapClusterDistance(viewportWidth):0;return {...g,x:g.x+shift};});},[plans,view,viewportWidth,groups]);
  const selectedPlanGroup=planGroups.find(g=>g.items[0].id===openPlan);const hoveredPlanGroup=planGroups.find(g=>g.items[0].id===hoverPlan);
  if(!model)return <p className={shared.notice}>Wprowadź poprawne współrzędne, aby zobaczyć mapę zasięgu.</p>;
  const expanded=groups.find(group=>group.items.some(entry=>entry.site.key===openPin));
  const hovered=groups.find(group=>group.items.some(entry=>entry.site.key===(focusPin??hoverPin)));
  const tooltipGroup=hovered===expanded?undefined:hovered;
  const compactTooltip=viewportWidth<480;
  const fitPins=()=>{const points=[...allSites.map(({site})=>({lat:site.latitude,lon:site.longitude})),...(plans??[]).map(plan=>({lat:plan.lat,lon:plan.lon}))];setOverride({key,view:fitMapLocations(lat,lon,radius,points)});setHoverPin(null);};
  return <section className={styles.card} aria-label="Mapa promienia wyszukiwania">
    <div className={styles.header}><div><small>{tenders?"MAPA POSTĘPOWAŃ":"OBSZAR WYSZUKIWANIA"}</small><strong>{area||"Wybrany środek"}</strong></div>{!onRadiusChange&&<b className={styles.radiusPill}>{radius} km</b>}</div>
    {scopeLabel&&<p className={styles.scope}><b>Widok:</b> {scopeLabel}</p>}
    {updating&&<p className={styles.offlineNote} role="status">Aktualizuję punkty dla wybranego obszaru. Pinezki pojawią się po potwierdzeniu nowych filtrów.</p>}
    {dataset?.truncated&&<p className={styles.offlineNote}>Mapa pokazuje {tenders?.length??0} z {dataset.mappable} postępowań z punktami. Zawęź filtry, aby zobaczyć pozostałe.</p>}
    <div className={styles.mapFrame} data-radius-editable={!!onRadiusChange}>
    <div className={styles.controls}>
      <div className={styles.controlGroup} aria-label="Powiększenie i dopasowanie">
        <div className={styles.zoomGroup}><button type="button" aria-label="Powiększ mapę" disabled={view.zoom>=MAX_MAP_ZOOM} onClick={()=>changeView(previous=>zoomMapView(previous,previous.zoom+1))}><Plus size={19} aria-hidden="true"/></button><button type="button" aria-label="Pomniejsz mapę" disabled={view.zoom<=MIN_MAP_ZOOM} onClick={()=>changeView(previous=>zoomMapView(previous,previous.zoom-1))}><Minus size={19} aria-hidden="true"/></button></div>
        <button type="button" title="Wyśrodkuj mapę w promieniu profilu" onClick={reset}><LocateFixed size={16} aria-hidden="true"/> Promień</button>{tenders&&<button type="button" aria-label="⌖ Wszystkie punkty" title="Dopasuj wszystkie dostępne punkty i promień" onClick={fitPins}><Maximize2 size={15} aria-hidden="true"/><span className={styles.fitLong}>Wszystkie punkty</span><span className={styles.fitShort} aria-hidden="true">Wszystkie</span></button>}
      </div>
    </div>
    {onRadiusChange&&<div className={styles.mapDock} aria-label="Regulacja obszaru mapy">
      <div className={styles.dockTop}><span className={styles.dockTitle}><Compass size={18} aria-hidden="true"/><span>Promień wyszukiwania<small>W linii prostej od środka</small></span></span><output className={styles.dockValue}>{radius} <small>km</small></output></div>
      <div className={styles.dockSlider}><button type="button" className={styles.radiusStep} aria-label="Zmniejsz promień o 5 km" disabled={radius<=1} onClick={()=>{setOverride(null);onRadiusChange(Math.max(1,radius-5));}}><Minus size={18} aria-hidden="true"/></button><div className={styles.rangeBody}><input type="range" min={1} max={radiusMax} step={1} value={radius} onChange={event=>{setOverride(null);onRadiusChange(Number(event.currentTarget.value));}} aria-label="Promień wyszukiwania w kilometrach" aria-valuetext={`${radius} kilometrów`} style={{"--range-progress":`${(radius-1)/Math.max(1,radiusMax-1)*100}%`} as CSSProperties}/><div className={styles.rangeMarks}><span>1</span><span>{Math.round(radiusMax/3)}</span><span>{Math.round(radiusMax*2/3)}</span><span>{radiusMax} km</span></div></div><button type="button" className={styles.radiusStep} aria-label="Zwiększ promień o 5 km" disabled={radius>=radiusMax} onClick={()=>{setOverride(null);onRadiusChange(Math.min(radiusMax,radius+5));}}><Plus size={18} aria-hidden="true"/></button></div>
      {radiusProfile&&<div className={styles.dockFooter}><span className={styles.radiusStatus} data-preview={radius!==radiusProfile.saved}><i/>{radius!==radiusProfile.saved?`Podgląd · zapisano ${radiusProfile.saved} km`:"Zapisany zakres skanera"}</span>{radius!==radiusProfile.saved&&<div className={styles.dockActions}>{radiusProfile.canSave&&<button type="button" className={shared.primary} disabled={radiusProfile.saving} onClick={radiusProfile.onSave}>Zapisz promień skanera</button>}<button type="button" className={shared.button} disabled={radiusProfile.saving} onClick={radiusProfile.onReset}>Przywróć zapisany</button></div>}</div>}
    </div>}
    <div ref={viewportRef} tabIndex={0} role="region" aria-label="Interaktywna mapa. Przeciągnij, użyj strzałek, plus, minus lub Home. Ctrl i kółko myszy powiększa mapę." className={styles.viewport} data-dragging={dragging} data-gesture-mode={scrollZoom?"map":"page"}
      onPointerDown={pointerStart} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={pointerEnd} onLostPointerCapture={pointerEnd} onPointerLeave={()=>setHoverCounty(null)} onKeyDown={keyboard}>
      <TenderOfflineBasemap view={view}/>
      {useOnlineTiles&&model.tiles.map(tile=>
        // Visible OSM tiles only; no prefetch. Native browser cache and referrer.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={tile.key} src={tile.url} alt="" draggable={false} referrerPolicy="strict-origin-when-cross-origin" onLoad={event=>{event.currentTarget.style.visibility="visible"}} onError={event=>{event.currentTarget.style.visibility="hidden";setUnavailable(true)}} style={{left:stablePercent(100*tile.x/MAP_WIDTH),top:stablePercent(100*tile.y/MAP_HEIGHT),width:`${25600/MAP_WIDTH}%`,height:`${25600/MAP_HEIGHT}%`}} />
      )}
      {countyPaths.length>0&&<svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className={styles.countyOverlay} aria-hidden="true" data-testid="tender-county-overlay" data-counties-in-radius={countyAreas.length}>
        {countyPaths.map(county=><path key={county.terc} data-county-terc={county.terc} d={county.path} fill={county.color} fillRule="evenodd" className={styles.countyArea}/>)}
        {activeCountyPath&&<path data-active-county={activeCountyPath.terc} d={activeCountyPath.path} fill={activeCountyPath.color} fillRule="evenodd" className={styles.countyLifted}/>}
      </svg>}
      <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className={styles.ring} aria-hidden="true">
        <polygon points={model.ring} fill="#6452cf" fillOpacity=".15" stroke="#4834ae" strokeWidth="2.5" strokeLinejoin="round"/>
        <circle cx={stablePx(model.origin.x)} cy={stablePx(model.origin.y)} r="8" fill="#5330b1" stroke="white" strokeWidth="3" />
      </svg>
      {groups.map(group=>{
        const chosen=group.items.find(entry=>entry.tender.id===selected)??group.items[0],item=chosen.tender,active=group.items.some(entry=>entry.tender.id===selected);
        const info=valueInfo(item),deadline=mapDeadline(item),cluster=group.items.length>1,caseCount=new Set(group.items.map(entry=>entry.tender.id)).size;
        const summary=worksiteSummary(item),mixedRange=new Set(group.items.map(entry=>entry.range.bucket)).size>1;
        return <button type="button" className={styles.pin} data-phase={item.status} data-selected={active} data-site-range={mixedRange?"mixed":chosen.range.bucket} data-partial={group.items.some(entry=>worksiteSummary(entry.tender)?.complete===false)} data-mixed={new Set(group.items.map(entry=>entry.tender.status)).size>1} key={group.items[0].site.key} style={{left:stablePercent(100*group.x/MAP_WIDTH),top:stablePercent(100*group.y/MAP_HEIGHT)}}
          aria-label={cluster?`${group.items.length} miejsca robót, ${caseCount} postępowania w klastrze`:`${item.title}, ${chosen.site.label}, ${PHASES[item.status]}, ${chosen.range.label}, ${summary&&!summary.complete?"niepełny zestaw miejsc, ":""}${deadline.date}, ${deadline.label}, ${info.label}`} aria-pressed={active} aria-describedby={tooltipGroup===group?tooltipId:undefined}
          onPointerEnter={()=>setHoverPin(group.items[0].site.key)} onPointerLeave={()=>setHoverPin(null)} onFocus={()=>setFocusPin(group.items[0].site.key)} onBlur={()=>setFocusPin(null)} onKeyDown={event=>{if(event.key==="Escape"){event.preventDefault();event.stopPropagation();setHoverPin(null);setFocusPin(null);setOpenPin(null);setScrollZoom(false);viewportRef.current?.focus({preventScroll:true});}}} onClick={()=>{setHoverPin(null);setFocusPin(null);if(!cluster&&onSelect){setOpenPin(null);onSelect(item.id);}else setOpenPin(group.items[0].site.key);}}>{cluster?group.items.length:info.marker??"●"}</button>;
      })}
      {planGroups.map(g=><button type="button" className={`${styles.pin} ${styles.planPin}`} key={g.items[0].id} data-plan-marker="true" style={{left:stablePercent(100*g.x/MAP_WIDTH),top:stablePercent(100*g.y/MAP_HEIGHT)}} aria-label={g.items.length>1?`${g.items.length} planowane inwestycje`:`Planowana inwestycja: ${g.items[0].title}`} aria-pressed={selectedPlanGroup===g} onPointerEnter={()=>setHoverPlan(g.items[0].id)} onPointerLeave={()=>setHoverPlan(null)} onFocus={()=>setHoverPlan(g.items[0].id)} onBlur={()=>setHoverPlan(null)} onClick={()=>{setOpenPlan(g.items[0].id);setHoverPlan(null);setOpenPin(null);}}>{g.items.length>1?g.items.length:"◇"}</button>)}
      {hoveredPlanGroup&&!compactTooltip&&<div role="tooltip" className={`${styles.tooltip} ${styles.planTooltip}`} style={{"--tooltip-left":`${Math.max(2,Math.min(62,100*hoveredPlanGroup.x/MAP_WIDTH))}%`,top:`${Math.max(3,Math.min(37,100*hoveredPlanGroup.y/MAP_HEIGHT-24))}%`} as CSSProperties}><b>Planowana inwestycja{hoveredPlanGroup.items.length>1?` · ${hoveredPlanGroup.items.length} pozycji`:""}</b>{hoveredPlanGroup.items.slice(0,2).map(plan=><PlanPinInfo key={plan.id} plan={plan}/>)}</div>}
      {tooltipGroup&&!compactTooltip&&<div id={tooltipId} role="tooltip" className={styles.tooltip} style={{"--tooltip-left":`${Math.max(2,Math.min(62,100*tooltipGroup.x/MAP_WIDTH))}%`,top:`${Math.max(3,Math.min(37,100*tooltipGroup.y/MAP_HEIGHT-24))}%`} as CSSProperties}>
        {tooltipGroup.items.length>1&&<b>{tooltipGroup.items.length} miejsc · {new Set(tooltipGroup.items.map(entry=>entry.tender.id)).size} postępowań · kliknij, by otworzyć klaster</b>}{tooltipGroup.items.slice(0,tooltipGroup.items.length>1?2:1).map(entry=><PinInfo entry={entry} key={entry.site.key}/>)}{tooltipGroup.items.length>2&&<small>+ {tooltipGroup.items.length-2} kolejnych miejsc</small>}
      </div>}
      {activeCountyPath&&!dragging&&!tooltipGroup&&!hoveredPlanGroup&&<div className={styles.countyBadge} data-testid="tender-county-badge"><i style={{background:activeCountyPath.color}}/><span><b>{activeCountyPath.name}</b><small>TERC {activeCountyPath.terc} · przecina promień</small></span></div>}
      {!useOnlineTiles&&<span className={styles.mapStatus}>{unavailable?"Mapa offline · podkład OSM niedostępny":"Mapa offline · dane ogólne"}{!localMapIncludes(view.lat,view.lon)?" · ograniczony zakres":""}</span>}
      <span className={styles.mapAttribution}>{useOnlineTiles?<>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors{countyPaths.length>0&&<> · <a href="https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/" target="_blank" rel="noopener noreferrer">PRG 2026</a></>}</>:<><a href="https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/" target="_blank" rel="noopener noreferrer">GUGiK PRG 2026</a> · <a href="https://www.geoportal.gov.pl/pl/dane/baza-danych-obiektow-ogolnogeograficznych-bdoo/" target="_blank" rel="noopener noreferrer">BDOO 2026</a></>}</span>
    </div>
    <div className={`${styles.controls} ${styles.mapModes}`}>
      <div className={styles.controlGroup} aria-label="Podkład i gesty">
        {showTiles&&<div className={styles.basemapControl} aria-label="Wybór podkładu mapy"><Layers size={15} aria-hidden="true"/><button type="button" aria-pressed={useOnlineTiles} onClick={()=>{setUnavailable(false);setTilePreference("osm");}}>OSM</button><button type="button" aria-pressed={!useOnlineTiles} onClick={()=>{setUnavailable(false);setTilePreference("offline");}}>Offline</button></div>}
        <button type="button" className={styles.gestureToggle} aria-pressed={scrollZoom} title={scrollZoom?"Wyłącz przechwytywanie kółka i gestów dotykowych":"Włącz powiększanie kółkiem oraz przesuwanie i powiększanie palcami"} onClick={()=>{setScrollZoom(value=>!value);setHoverPin(null);}}><MousePointer2 size={15} aria-hidden="true"/><span>Kółko i gesty: {scrollZoom?"mapa":"strona"}</span></button>
      </div>
    </div>
    {countyAreas.length>0&&<div className={styles.countyControls}><label><span><b>Powiaty w promieniu: {countyAreas.length}</b><small>Kolory granic · najedź lub dotknij obszaru</small></span><select aria-label="Podświetl powiat przecinający promień" value={selectedCountyArea?.terc??""} onChange={event=>{setHoverCounty(null);setSelectedCounty(event.currentTarget.value||null);}}><option value="">Wybierz powiat</option>{countyAreas.map(county=><option key={county.terc} value={county.terc}>{county.name}</option>)}</select></label><small aria-live="polite">{selectedCountyArea?`${selectedCountyArea.name} · TERC ${selectedCountyArea.terc}${countyPaths.some(county=>county.terc===selectedCountyArea.terc)?"":" · poza bieżącym widokiem"}`:"Granice powiatów nie zmieniają kryterium filtrowania miejsca robót."}</small></div>}
    </div>
    {selectedPlanGroup&&<div className={`${styles.pinDetails} ${styles.planDetails}`} aria-label="Planowane inwestycje w wybranym punkcie"><div className={styles.detailHeading}><b>Planowane inwestycje ({selectedPlanGroup.items.length})</b><button type="button" onClick={()=>setOpenPlan(null)}>Zamknij</button></div>{selectedPlanGroup.items.map(plan=><div key={plan.id} className={styles.pinChoice}><PlanPinInfo plan={plan}/><a href={plan.source} target="_blank" rel="noreferrer">Oficjalny plan ↗</a></div>)}</div>}
    {tooltipGroup&&compactTooltip&&<div id={tooltipId} role="tooltip" className={styles.mobileTooltip}><b>{tooltipGroup.items.length>1?`Klaster: ${tooltipGroup.items.length} miejsc · dotknij, by rozwinąć`:"Wybrane miejsce"}</b>{tooltipGroup.items.slice(0,1).map(entry=><PinInfo entry={entry} key={entry.site.key}/>)}</div>}
    {expanded&&<div ref={pinDetailsRef} className={styles.pinDetails} aria-label="Miejsca robót w wybranym punkcie"><div className={styles.detailHeading}><b>{expanded.items.length>1?`Miejsca: ${expanded.items.length} · postępowania: ${new Set(expanded.items.map(entry=>entry.tender.id)).size}`:"Wybrane miejsce"}</b><button type="button" onClick={()=>setOpenPin(null)}>Zamknij</button></div>{expanded.items.map(entry=><button type="button" className={styles.pinChoice} key={entry.site.key} aria-pressed={selected===entry.tender.id} onClick={()=>onSelect?.(entry.tender.id)}><PinInfo entry={entry}/></button>)}</div>}
    <p className={styles.gestureHint}>{scrollZoom?"Tryb mapy włączony: kółko powiększa mapę, gesty przesuwają ją. Przełącz na stronę, aby przewijać.":compactTooltip?"Przewijanie strony włączone. Włącz gesty mapy, aby przesuwać i zbliżać palcami. +/− zawsze działa.":"Przewijanie strony włączone. Przeciągaj myszą; Ctrl + kółko, +/− lub włącz gesty mapy."}</p>
    {plans&&<div className={styles.metrics}><span className={styles.planKey}>◇ Planowane inwestycje</span><b>{planGroups.reduce((total,g)=>total+g.items.length,0)} widocznych z {plans.length} z ustaloną lokalizacją</b></div>}
    {tenders&&<>
      <div className={styles.metrics}><b>{visibleCases} postępowań na mapie</b><span>{visibleSites} miejsc robót</span>{(dataset?dataset.matching-dataset.mappable:unknown)>0&&<span>{dataset?dataset.matching-dataset.mappable:unknown} postępowań bez punktów{dataset?" w dopasowanym zbiorze":""}</span>}{offscreen>0&&<span>{offscreen} postępowań w całości poza widokiem</span>}{offscreenSites>0&&<span>{offscreenSites} miejsc poza widokiem</span>}{partialCases>0&&<span>{partialCases} postępowań z niepełnym zestawem miejsc</span>}</div>
      {!groups.length&&<p className={styles.metrics}>Brak punktów z ustaloną lokalizacją w widocznym obszarze. Dopasuj mapę do wszystkich punktów lub sprawdź kolejki obok.</p>}
    </>}
    <details className={styles.mapHelp}>
      <summary>{tenders?"Legenda i obsługa mapy":"Jak korzystać z mapy"}{tenders&&<span className={styles.summaryHint}>Kolor: etap · obrys: zasięg · $: wartość</span>}</summary>
      {tenders&&<>
        <p>Kolor pinezki oznacza etap postępowania. Analiza lub wycena nie oznacza złożenia oferty. Obrys oznacza położenie względem promienia, a $ oznacza kategorię wartości.</p>
        <div className={styles.legend} aria-label="Legenda statusów postępowań">{MAP_STAGE_GROUPS.map(group=><div className={styles.legendGroup} key={group.label}><b>{group.label}</b><div>{group.phases.map(phase=><span key={phase} data-phase={phase}><i/>{PHASES[phase]}</span>)}</div></div>)}<span className={styles.mixedLegend}><i/>Kilka statusów</span></div>
        <div className={styles.rangeLegend}><span data-site-range="inside">● W promieniu</span><span data-site-range="borderline">◐ Granica</span><span data-site-range="outside">○ Poza promieniem</span><span data-site-range="mixed">◎ Różne położenia</span><span>Przerywany obrys: niepełna lista miejsc</span></div>
        <p>{VALUE_TIER_LEGEND} · Przy braku danych: wartość nieznana.</p>
      </>}
      <p>Pastelowe pola wyznaczają całe powiaty, których granice przecinają promień, a nie wszystkie miejsca kwalifikujące się do przetargów. Dotknij lub najedź na pole, aby podnieść je wizualnie (granice PRG 2026, uproszczone do 100 m).</p>
      <p>Przeciągnij myszą. W trybie mapy przesuwaj jednym palcem i zmieniaj przybliżenie dwoma. Ctrl + kółko zawsze przybliża mapę; strzałki, plus/minus, Home i Escape działają po ustawieniu fokusu na mapie.</p>
      {!useOnlineTiles&&<p>Mapa przeglądowa GUGiK: granice Polski, powiaty, główne drogi i wody w ośmiu województwach wokół Wągrowca. Nie pokazuje dokładnego przebiegu ulic ani adresów.</p>}
      <div className={styles.footer}><span><i/> Promień w linii prostej</span><span>Nie jest to odległość dojazdu.</span></div>
    </details>
  </section>;
}
