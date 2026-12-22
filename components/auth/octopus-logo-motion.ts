// The existing 50×40 logo is the model, not a replacement mascot. Each cell
// becomes a small solid voxel; only the eight arm paths deform independently.
export type GridPoint = readonly [number, number];
export type MotionPoint = {
  x: number; y: number; core: boolean; tentacleId: string | null;
  armProgress: number; color: string;
};
export type LogoDrag = { tentacleId: string; x: number; y: number } | null;
export type VoxelPosition = { x: number; y: number; z: number; illumination: number };
export type Camera = { yaw: number; pitch: number; focal: number };
export const logoGrid = { cols: 50, rows: 40 } as const;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** Arc-length fraction of the nearest place on this arm's original centerline. */
export function armProgressAt(x: number, y: number, path: readonly GridPoint[]): number {
  let nearest = Infinity, length = 0, nearestLength = 0;
  for (let i=1;i<path.length;i++) {
    const [ax,ay]=path[i-1],[bx,by]=path[i],dx=bx-ax,dy=by-ay;
    const span=Math.hypot(dx,dy);
    if(span===0)continue;
    const t=clamp(((x-ax)*dx+(y-ay)*dy)/(span*span),0,1);
    const d=Math.hypot(x-ax-t*dx,y-ay-t*dy);
    if(d<nearest){nearest=d;nearestLength=length+t*span;}
    length+=span;
  }
  return length===0?0:nearestLength/length;
}
const order=["upper-left","middle-left","lower-left","bottom-left","upper-right","middle-right","lower-right","bottom-right"];
export function voxelPosition(point:MotionPoint,seconds:number,drag:LogoDrag,cellWidth:number,cellHeight:number,reducedMotion=false):VoxelPosition {
  const t=reducedMotion?0:seconds;
  const u=point.core?0:clamp(point.armProgress,0,1);
  const arm=point.core?null:point.tentacleId;
  const side=arm?.endsWith("left")?-1:1;
  const phase=arm?Math.max(0,order.indexOf(arm))*.79:0;
  const weight=u*u*(3-2*u);
  const wave=2.1*t + phase - u*3.1;
  // Deliberately keep the anchored roots and original pixel-outline, with
  // growing displacement toward each tip. z is real model depth, not opacity.
  const motion=arm&&!reducedMotion?weight:0;
  let x=point.x+.55*side*motion*Math.sin(wave+.9);
  let y=point.y+1.12*motion*Math.sin(wave);
  let z=point.core ? .13 : 0;
  z+=1.38*motion*Math.cos(wave+.4);
  if(arm&&drag?.tentacleId===arm){
    const move=.15+.85*weight;
    x+=drag.x/Math.max(1,cellWidth)*move;y+=drag.y/Math.max(1,cellHeight)*move;z+=.42*weight;
  }
  const shimmer=reducedMotion?0:Math.pow(Math.max(0,Math.sin(t*1.65-point.x*.20-point.y*.075)),5);
  return {x,y,z,illumination:1+.27*shimmer};
}
export function voxelCamera(seconds:number,reducedMotion=false):Camera {
  // A subtle perspective, so recognizable silhouettes and hit zones stay put.
  return {yaw:reducedMotion ? .21 : .21+.044*Math.sin(seconds*.58),pitch:reducedMotion ? .14 : .14+.026*Math.cos(seconds*.49),focal:100};
}
export type Vertex = readonly [number,number,number];
export type Projected = {x:number;y:number;depth:number};
export function projectVertex(vertex:Vertex,camera:Camera):Projected {
  const [x,y,z]=vertex,cx=Math.cos(camera.yaw),sx=Math.sin(camera.yaw),cy=Math.cos(camera.pitch),sy=Math.sin(camera.pitch);
  const xx=x*cx+z*sx,zz=-x*sx+z*cx,yy=y*cy-zz*sy,depth=y*sy+zz*cy;
  const scale=camera.focal/Math.max(12,camera.focal-depth);
  return {x:xx*scale,y:yy*scale,depth};
}
export function shadeHex(rgb:readonly number[],factor:number):string {
  return `rgb(${rgb.map(value=>Math.round(clamp(value*factor,0,255))).join(",")})`;
}

export function projectedHandle(handle:{id:string;x:number;y:number},point:MotionPoint,seconds:number,drag:LogoDrag,width:number,height:number,reducedMotion=false) {
  const p=voxelPosition(point,seconds,drag,width/logoGrid.cols,height/logoGrid.rows,reducedMotion);
  const projected=projectVertex([p.x-(logoGrid.cols-1)/2,p.y-(logoGrid.rows-1)/2,p.z],voxelCamera(seconds,reducedMotion));
  // Retain original positions on a malformed model rather than moving controls off-board.
  const left=width/2+projected.x*width/logoGrid.cols,top=height/2+projected.y*height/logoGrid.rows;
  return {left:Number.isFinite(left)?clamp(left/width*100,1,99):(handle.x+.5)/logoGrid.cols*100,top:Number.isFinite(top)?clamp(top/height*100,1,99):(handle.y+.5)/logoGrid.rows*100};
}
