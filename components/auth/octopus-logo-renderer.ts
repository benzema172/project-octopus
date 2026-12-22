import { logoGrid, projectVertex, shadeHex, voxelCamera, voxelPosition, type MotionPoint, type LogoDrag, type Projected, type Vertex } from "./octopus-logo-motion";

const rgbFrom=(value:string)=>value.match(/\d+/g)?.slice(0,3).map(Number)??[138,43,226];
const centerX=(logoGrid.cols-1)/2,centerY=(logoGrid.rows-1)/2;
const offsets:readonly Vertex[]=[[-.42,-.42,-1.42],[.42,-.42,-1.42],[.42,.42,-1.42],[-.42,.42,-1.42],[-.42,-.42,.35],[.42,-.42,.35],[.42,.42,.35],[-.42,.42,.35]];
const faces=[{indices:[0,1,5,4],shade:.66},{indices:[0,4,7,3],shade:.56},{indices:[1,2,6,5],shade:.72},{indices:[3,7,6,2],shade:.63},{indices:[4,5,6,7],shade:1}] as const;
const polygon=(ctx:CanvasRenderingContext2D,p:readonly Projected[],ix:readonly number[],fill:string)=>{
  const a=p[ix[0]];ctx.beginPath();ctx.moveTo(a.x,a.y);for(let i=1;i<ix.length;i++){const b=p[ix[i]];ctx.lineTo(b.x,b.y);}ctx.closePath();ctx.fillStyle=fill;ctx.fill();
};

export function makeVoxelColors(points:readonly MotionPoint[]){return points.map(point=>rgbFrom(point.color));}
export function renderVoxels(ctx:CanvasRenderingContext2D,points:readonly MotionPoint[],colors:readonly number[][],width:number,height:number,elapsed:number,drag:LogoDrag,reduced:boolean){
      const camera=voxelCamera(elapsed,reduced),cw=width/logoGrid.cols,ch=height/logoGrid.rows;
      ctx.clearRect(0,0,width,height);
      const queue=points.map((point,index)=>{
        const p=voxelPosition(point,elapsed,drag,cw,ch,reduced);
        const origin=projectVertex([p.x-centerX,p.y-centerY,p.z],camera);
        return {p,index,depth:origin.depth};
      }).sort((a,b)=>a.depth-b.depth);
      for(const {p,index} of queue){
        const model=offsets.map(([x,y,z])=>projectVertex([p.x-centerX+x,p.y-centerY+y,p.z+z],camera));
        const pts=model.map(v=>({x:width/2+v.x*cw,y:height/2+v.y*ch,depth:v.depth}));
        // Back-to-front visible side faces, then the original luminous top.
        const sorted=faces.slice(0,4).map(face=>({face,depth:face.indices.reduce<number>((sum,k)=>sum+pts[k].depth,0)/4})).sort((a,b)=>a.depth-b.depth);
        for(const {face} of sorted)polygon(ctx,pts,face.indices,shadeHex(colors[index],face.shade*p.illumination));
        polygon(ctx,pts,faces[4].indices,shadeHex(colors[index],p.illumination));
        // Small specular edge on each solid voxel emphasises the depth while
        // the sweeping illumination travels across the existing neon palette.
        ctx.beginPath();ctx.moveTo(pts[7].x,pts[7].y);ctx.lineTo(pts[4].x,pts[4].y);ctx.lineTo(pts[5].x,pts[5].y);
        ctx.lineWidth=Math.max(.35,Math.min(.85,cw*.055));ctx.strokeStyle=`rgba(255,255,255,${.16+(p.illumination-1)*.66})`;ctx.stroke();
      }
 }
