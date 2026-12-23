"use client";
import {memo,useMemo} from "react";
import {MAP_HEIGHT,MAP_WIDTH,type MapView} from "@/lib/tenders/radius-map";
import {offlineMapPaths} from "@/lib/tenders/basemap";
import styles from "./TenderRadiusMap.module.css";

const stablePx=(v:number)=>Number(v.toFixed(3));
export default memo(function TenderOfflineBasemap({view}:{view:MapView}){
  const paths=useMemo(()=>offlineMapPaths(view),[view]);
  return <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className={styles.offlineBasemap} aria-hidden="true" data-testid="tender-offline-basemap">
    <rect width={MAP_WIDTH} height={MAP_HEIGHT} fill="#e8ece8"/>
    <path d={paths.provinces} fill="#f3f5ef" stroke="#93a49c" strokeWidth="1.3" strokeLinejoin="round" fillRule="evenodd"/>
    <path d={paths.counties} fill="none" stroke="#bdc9bc" strokeWidth=".55" strokeLinejoin="round"/>
    <path d={paths.lakes} fill="#97c9dd" stroke="#83bccf" strokeWidth=".5" fillRule="evenodd"/>
    <path d={paths.rivers} fill="none" stroke="#79b8cf" strokeWidth={view.zoom<=6?.75:1.10} strokeOpacity={view.zoom<=6?.78:1} strokeLinecap="round" strokeLinejoin="round"/>
    <path d={paths.roads} fill="none" stroke="#d4c2a6" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round"/>
    <path d={paths.majorRoads} fill="none" stroke="#d6b17c" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"/>
    <path d={paths.majorRoads} fill="none" stroke="#faf2d9" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round"/>
    {paths.labels.map(label=><g key={label.name}>
      <circle cx={stablePx(label.x)} cy={stablePx(label.y)} r={label.important?2.5:1.75} fill={label.important?"#495964":"#687780"} stroke="#f8fafc" strokeWidth=".65"/>
      <text x={stablePx(label.x+4)} y={stablePx(label.y-4)} fontSize={label.important?11:9.5} fontWeight={label.important?700:500} fill="#33454e" stroke="#f5f7f2" strokeWidth="2.3" paintOrder="stroke">{label.name}</text>
    </g>)}
  </svg>;
});
