"use client";
import {useState} from "react";
import {MAP_HEIGHT,MAP_WIDTH,radiusMap} from "@/lib/tenders/radius-map";
import styles from "./TenderLoop.module.css";

export default function TenderRadiusMap({lat,lon,radius,area,showTiles}:{lat:number;lon:number;radius:number;area:string;showTiles:boolean}){
  const model=radiusMap(lat,lon,radius);
  const [unavailable,setUnavailable]=useState(false);
  if(!model)return <p className={styles.notice}>Wprowadź poprawne współrzędne, aby zobaczyć mapę zasięgu.</p>;
  return <section className={styles.radiusPreview} aria-label="Mapa promienia wyszukiwania">
    <div className={styles.radiusHeader}><div><small>OBSZAR WYSZUKIWANIA</small><strong>{area||"Wybrany środek"}</strong></div><b>{radius} km</b></div>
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
      {(!showTiles||unavailable)&&<span className={styles.mapStatus}>{!showTiles?"Podgląd zasięgu bez podkładu mapy":"Podkład chwilowo niedostępny, pokazano punkty orientacyjne"}</span>}
      <span className={styles.mapAttribution}>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors</span>
    </div>
    <div className={styles.mapFooter}><span><i/> Promień w linii prostej</span><span>Nie jest to odległość dojazdu.</span></div>
  </section>;
}
