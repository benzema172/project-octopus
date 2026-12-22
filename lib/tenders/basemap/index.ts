import data from "./data";
import {MAP_HEIGHT,MAP_WIDTH,mapProjection,type MapView} from "../radius-map";
type CompactPath=[number[],number[]];
type CompactPolygon=[number[],number[][]];
type Place=[string,number,number,number];
const SCALE=10000;
const rad=Math.PI/180;
const merc=(lat:number)=>Math.asinh(Math.tan(Math.max(-85.05112878,Math.min(85.05112878,lat))*rad));
const fallbackNames:Place[]=[
  ["Wągrowiec",172049,528030,25000],["Poznań",169766,524100,500000],
  ["Gniezno",175888,525414,68000],["Chodzież",169120,529904,18000],
  ["Oborniki",168419,526525,18000],["Skoki",171575,526752,4500],
  ["Łekno",173092,528433,1300],["Kalisz",181340,517513,100000],
];
export const BASEMAP_COUNTS={provinces:data.provinces.length,counties:data.counties.length,roads:data.roads.length+data.majorRoads.length,rivers:data.rivers.length,lakes:data.lakes.length,places:data.places.length};
export const OFFLINE_ATTRIBUTION="GUGiK PRG / BDOO 2026";
export function offlineMapPaths(view:MapView){
  // The documented dataset covers Poland and the regional bounding box; avoid drawing
  // a wrapped geometry on the far side of the globe if the viewport is panned there.
  const halfWorld=256*2**view.zoom/2;
  const factor=256*2**view.zoom,centerMerc=merc(view.lat);
  const xFactor=factor/360,yFactor=factor/(Math.PI*2);
  const project=(x:number,y:number)=>{
    const longitude=x/SCALE,latitude=y/SCALE;
    const dx=((longitude-view.lon+540)%360+360)%360-180;
    return {x:MAP_WIDTH/2+dx*xFactor,y:MAP_HEIGHT/2+(centerMerc-merc(latitude))*yFactor};
  };
  const relevant=(b:number[])=>{
    const a=project(b[0],b[1]),c=project(b[2],b[3]);
    if(Math.abs(a.x-c.x)>halfWorld)return false;
    return Math.max(a.x,c.x)>=-2&&Math.min(a.x,c.x)<=MAP_WIDTH+2&&Math.max(a.y,c.y)>=-2&&Math.min(a.y,c.y)<=MAP_HEIGHT+2;
  };
  const path=(points:number[],close=false)=>{
    let output="";
    for(let i=0;i<points.length;i+=2){
      const p=project(points[i],points[i+1]);
      output+=`${i===0?"M":"L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    }
    return output+(close?"Z":"");
  };
  const lineLayer=(lines:CompactPath[])=>lines.filter(([b])=>relevant(b)).map(([,line])=>path(line)).join("");
  const polygonLayer=(polygons:CompactPolygon[])=>polygons.filter(([b])=>relevant(b)).map(([,rings])=>rings.map(r=>path(r,true)).join("")).join("");
  const coverage=data.coverage.map(value=>value*SCALE);
  const insideLocal=view.lon>=data.coverage[0]&&view.lon<=data.coverage[2]&&view.lat>=data.coverage[1]&&view.lat<=data.coverage[3];
  const places=[...(data.places as Place[]),...fallbackNames].sort((a,b)=>Number(b[0]==="Wągrowiec")-Number(a[0]==="Wągrowiec")||b[3]-a[3]);
  const labels:Array<{name:string;x:number;y:number;important:boolean}>=[];
  const seen=new Set<string>();
  for(const [name,lon,lat,pop] of places){
    if(seen.has(name)||(name!=="Wągrowiec"&&(view.zoom<=6&&pop<70_000||view.zoom<=8&&pop<15_000)))continue;
    const p=project(lon,lat);
    const width=Math.min(105,Math.max(28,name.length*5.7));
    if(p.x<8||p.y<13||p.x>MAP_WIDTH-width-8||p.y>MAP_HEIGHT-9||labels.some(label=>Math.abs(label.y-p.y)<17&&Math.abs(label.x-p.x)<Math.max(width,label.name.length*5.7)))continue;
    seen.add(name);labels.push({name,x:p.x,y:p.y,important:pop>70_000||name==="Wągrowiec"});
  }
  return {
    provinces:polygonLayer(data.provinces as CompactPolygon[]),
    counties:view.zoom>=7?lineLayer(data.counties as CompactPath[]):"",
    majorRoads:view.zoom>=6?lineLayer(data.majorRoads as CompactPath[]):"",
    roads:view.zoom>=7?lineLayer(data.roads as CompactPath[]):"",
    rivers:view.zoom>=6?lineLayer(data.rivers as CompactPath[]):"",
    lakes:view.zoom>=6?polygonLayer(data.lakes as CompactPolygon[]):"",
    labels,insideLocal,coverageVisible:relevant(coverage),
  };
}
export function localMapIncludes(lat:number,lon:number){
  return lat>=data.coverage[1]&&lat<=data.coverage[3]&&lon>=data.coverage[0]&&lon<=data.coverage[2];
}
export function offlinePoint(lat:number,lon:number,view:MapView){return mapProjection({lat,lon},view);}
