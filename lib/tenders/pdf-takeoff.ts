import type {PdfGeometry} from './pdf-page-compare';

export type Point={x:number;y:number};
export type MeasureKind='length'|'area'|'count';
export type Calibration={points:[Point,Point];knownMetres:number;paperDistance:number;metresPerPaperUnit:number;reference:string};
export type MeasureResult={kind:MeasureKind;points:Point[];calculated:number;unit:'m'|'m²'|'szt.';calibration:Calibration|null};
export type Correction={value:number;reason:string};
export type TakeoffRow=MeasureResult&{id:number;label:string;correction:Correction|null};
export const MAX_POINTS=300,MAX_ROWS=40;
const near=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)<0.000001;
function assertGeometry(g:PdfGeometry){
 if(!g||![g.width,g.height].every(n=>Number.isInteger(n)&&n>=1&&n<=4096)||g.width*g.height>4_000_000||![g.originalWidth,g.originalHeight].every(n=>Number.isFinite(n)&&n>=1&&n<=20000))throw Error('Nieprawidłowa geometria strony.');
}
export function normalizedClick(x:number,y:number,rect:{left:number;top:number;width:number;height:number},g:PdfGeometry):Point{
 assertGeometry(g);
 if(![x,y,rect.left,rect.top,rect.width,rect.height].every(Number.isFinite)||rect.width<=0||rect.height<=0)throw Error('Nieprawidłowy punkt.');
 const p={x:(x-rect.left)/rect.width*g.width,y:(y-rect.top)/rect.height*g.height};
 return validatePoint(p,g);
}
export function validatePoint(p:Point,g:PdfGeometry):Point{
 assertGeometry(g);
 if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.y<0||p.x>g.width||p.y>g.height)throw Error('Punkt poza stroną.');
 return {x:Math.round(p.x*1000)/1000,y:Math.round(p.y*1000)/1000};
}
function paperPoint(p:Point,g:PdfGeometry):Point{return {x:p.x/g.width*g.originalWidth,y:p.y/g.height*g.originalHeight};}
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
export function quantityNumber(raw:string):number{
 const v=raw.trim().replace(',','.');
 if(!/^\d{1,10}(?:\.\d{1,6})?$/.test(v)||!Number.isFinite(Number(v)))throw Error('Podaj liczbę bez jednostki (maks. 6 miejsc po przecinku).');
 return Number(v);
}
export function calibrate(g:PdfGeometry,points:readonly Point[],value:string,unit:'m'|'cm'|'mm',reference:string):Calibration{
 if(points.length!==2)throw Error('Wskaż dwa końce znanego wymiaru.');
 const a=validatePoint(points[0],g),b=validatePoint(points[1],g);
 if(distance(a,b)<20)throw Error('Odcinek kalibracyjny musi mieć co najmniej 20 pikseli rastra. Wybierz dłuższy wymiar.');
 const m=quantityNumber(value)/(unit==='m'?1:unit==='cm'?100:unit==='mm'?1000:NaN);
 if(!Number.isFinite(m)||m<0.001||m>100000)throw Error('Znany wymiar musi mieścić się od 1 mm do 100 km.');
 const note=reference.trim();
 if(!note||note.length>300)throw Error('Podaj odniesienie do znanego wymiaru (maks. 300 znaków).');
 const paperDistance=distance(paperPoint(a,g),paperPoint(b,g));
 return {points:[a,b],knownMetres:m,paperDistance,metresPerPaperUnit:m/paperDistance,reference:note};
}
const cross=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const sign=(v:number)=>Math.abs(v)<1e-8?0:Math.sign(v);
function onLine(a:Point,b:Point,c:Point){return sign(cross(a,b,c))===0&&c.x>=Math.min(a.x,b.x)-1e-8&&c.x<=Math.max(a.x,b.x)+1e-8&&c.y>=Math.min(a.y,b.y)-1e-8&&c.y<=Math.max(a.y,b.y)+1e-8;}
function intersects(a:Point,b:Point,c:Point,d:Point){
 const x=sign(cross(a,b,c)),y=sign(cross(a,b,d)),z=sign(cross(c,d,a)),w=sign(cross(c,d,b));
 return x*y<0&&z*w<0||onLine(a,b,c)||onLine(a,b,d)||onLine(c,d,a)||onLine(c,d,b);
}
function assertSimplePolygon(p:Point[]){
 const n=p.length;
 for(let i=0;i<n;i++){
  const prev=p[(i+n-1)%n],a=p[i],b=p[(i+1)%n];
  if(sign(cross(prev,a,b))===0&&(prev.x-a.x)*(b.x-a.x)+(prev.y-a.y)*(b.y-a.y)>0)throw Error('Boki wielokąta nakładają się.');
  for(let j=i+1;j<n;j++){
   if(j===i+1||i===0&&j===n-1)continue;
   if(intersects(a,b,p[j],p[(j+1)%n]))throw Error('Wielokąt ma przecinające się boki. Popraw kolejność punktów.');
  }
 }
}
export function measure(g:PdfGeometry,kind:MeasureKind,points:readonly Point[],c:Calibration|null):MeasureResult{
 assertGeometry(g);
 const min=kind==='count'?1:kind==='length'?2:kind==='area'?3:Infinity;
 if(points.length<min||points.length>MAX_POINTS)throw Error('Nieprawidłowa liczba punktów pomiarowych.');
 const pp=points.map(p=>validatePoint(p,g));
 for(let i=0;i<pp.length;i++)for(let j=i+1;j<pp.length;j++)if(near(pp[i],pp[j]))throw Error('Nie zaznaczaj dwukrotnie tego samego punktu.');
 if(kind==='count')return {kind,points:pp,calculated:pp.length,unit:'szt.',calibration:null};
 if(!c)throw Error('Najpierw skalibruj znany wymiar.');
 // Revalidate the association with this geometry; callers may not supply an arbitrary conversion.
 if(!Number.isFinite(c.knownMetres)||c.knownMetres<0.001||c.knownMetres>100000)throw Error('Niezgodna kalibracja strony.');
 const a=validatePoint(c.points[0],g),b=validatePoint(c.points[1],g);
 if(distance(a,b)<20||!c.reference.trim()||c.reference.length>300)throw Error('Niezgodna kalibracja strony.');
 const paperDistance=distance(paperPoint(a,g),paperPoint(b,g));
 const resc:Calibration={points:[a,b],knownMetres:c.knownMetres,paperDistance,metresPerPaperUnit:c.knownMetres/paperDistance,reference:c.reference};
 if(!Number.isFinite(c.metresPerPaperUnit)||Math.abs(resc.metresPerPaperUnit-c.metresPerPaperUnit)>Math.max(1e-10,resc.metresPerPaperUnit*1e-9))throw Error('Niezgodna kalibracja strony.');
 const p=pp.map(x=>paperPoint(x,g)),ratio=resc.metresPerPaperUnit;
 let value=0;
 if(kind==='length'){for(let i=1;i<p.length;i++)value+=distance(p[i-1],p[i]);value*=ratio;}
 else {assertSimplePolygon(p);for(let i=0;i<p.length;i++){const b=p[(i+1)%p.length];value+=p[i].x*b.y-b.x*p[i].y;}value=Math.abs(value)*ratio*ratio/2;}
 if(!Number.isFinite(value)||value<=0||value>1e9)throw Error('Wynik pomiaru poza bezpiecznym zakresem.');
 return {kind,points:pp,calculated:value,unit:kind==='length'?'m':'m²',calibration:resc};
}
export function manualCorrection(raw:string,reason:string,kind:MeasureKind):Correction|null{
 if(raw.trim()===''&&reason.trim()==='')return null;
 const n=quantityNumber(raw),note=reason.trim();
 if(n<0||n>1e9||kind==='count'&&!Number.isInteger(n)||!note||note.length>300)throw Error('Korekta wymaga poprawnej ilości oraz uzasadnienia (maks. 300 znaków). Licznik tylko całkowity.');
 return {value:n,reason:note};
}
export function makeTakeoffRow(id:number,label:string,result:MeasureResult,correction:Correction|null):TakeoffRow{
 const name=label.trim();if(!Number.isInteger(id)||id<1||!name||name.length>200)throw Error('Podaj opis mierzonej pozycji (maks. 200 znaków).');
 return {...result,id,label:name,correction};
}
