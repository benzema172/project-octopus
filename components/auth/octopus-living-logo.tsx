"use client";
import { useEffect, useRef, type RefObject } from "react";
import { logoGrid, projectedHandle, type MotionPoint, type LogoDrag } from "./octopus-logo-motion";
import { makeVoxelColors, renderVoxels } from "./octopus-logo-renderer";

type Handle={id:string;x:number;y:number};
type Props={points:readonly MotionPoint[];handles:readonly Handle[];handleRefs:RefObject<Map<string,HTMLButtonElement>>;drag:LogoDrag;paused:boolean};
/** Draw solid cuboids, not a flat GIF, from the supplied original logo cells.
 * No HTML interaction or authentication is performed here. The unchanged
 * accessible tentacle buttons are a separate sibling layer. */
export function OctopusLivingLogo({points,handles,handleRefs,drag,paused}:Props){
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const dragRef=useRef<LogoDrag>(drag);
  const redrawRef=useRef<(()=>void)|null>(null);
  useEffect(()=>{dragRef.current=drag;redrawRef.current?.();},[drag]);
  useEffect(()=>{
    const canvas=canvasRef.current;if(!canvas)return;
    const ctx=canvas.getContext("2d",{alpha:true});if(!ctx)return;
    const colors=makeVoxelColors(points);
    const tips=handles.map(handle=>({handle,point:points.filter(p=>p.tentacleId===handle.id&&!p.core).reduce<MotionPoint|null>((best,p)=>!best||Math.hypot(p.x-handle.x,p.y-handle.y)<Math.hypot(best.x-handle.x,best.y-handle.y)?p:best,null)}));
    const resetHandles=()=>{for(const handle of handles){const button=handleRefs.current.get(handle.id);if(button){button.style.left=`${(handle.x+.5)/logoGrid.cols*100}%`;button.style.top=`${(handle.y+.5)/logoGrid.rows*100}%`;}}};
    const reduce=window.matchMedia("(prefers-reduced-motion: reduce)");
    let width=0,height=0,raf=0,lastPaint=-Infinity,elapsed=0,lastTick=0,disposed=false,paintInterval=1000/30,slowPaints=0;
    let observer:ResizeObserver|undefined;
    function measure(){
      const target=canvas!.getBoundingClientRect();width=target.width;height=target.height;
      if(!width||!height)return;
      const ratio=Math.max(1,Math.min(window.devicePixelRatio||1,2,1200/width));
      const w=Math.round(width*ratio),h=Math.round(height*ratio);
      if(canvas!.width!==w||canvas!.height!==h){canvas!.width=w;canvas!.height=h;}
      ctx!.setTransform(ratio,0,0,ratio,0,0);
    }
    function draw(){
      if(!width||!height||disposed)return;
      const reduced=reduce.matches;
      renderVoxels(ctx!,points,colors,width,height,elapsed,dragRef.current,reduced);
      // Moving invisible hit zones follow the matching original grid cell. This
      // preserves clicking/dragging the visible tip even at maximum wave.
      for(const {handle,point} of tips){const button=handleRefs.current.get(handle.id);if(button&&point){const {left,top}=projectedHandle(handle,point,elapsed,dragRef.current,width,height,reduced);button.style.left=`${left.toFixed(2)}%`;button.style.top=`${top.toFixed(2)}%`;}}
      // Set only after first successful complete render. If there is no 2D
      // context, the original grid remains visible without a layout shift.
      canvas!.dataset.ready="true";
    }
    function safeDraw(){try{draw();}catch{delete canvas!.dataset.ready;disposed=true;resetHandles();}}
    function tick(now:number){
      if(disposed)return;
      if(lastTick)elapsed+=Math.min(.1,(now-lastTick)/1000);lastTick=now;
      if(now-lastPaint>=paintInterval){
        lastPaint=now;const start=performance.now();safeDraw();
        // Throttle on slower phones instead of stealing time from typing and input.
        if(performance.now()-start>22){if(++slowPaints>=4)paintInterval=1000/20;}
        else if(slowPaints>0)slowPaints--;
      }
      if(!disposed&&!paused&&!reduce.matches)raf=requestAnimationFrame(tick);
    }
    function restart(){cancelAnimationFrame(raf);lastTick=0;safeDraw();if(!disposed&&!paused&&!reduce.matches)raf=requestAnimationFrame(tick);}
    function resize(){measure();safeDraw();}
    try{
      measure();safeDraw();redrawRef.current=safeDraw;
      if(typeof ResizeObserver!=="undefined"){observer=new ResizeObserver(resize);observer.observe(canvas);}
      else window.addEventListener("resize",resize);
      reduce.addEventListener?.("change",restart);
      restart();
    }catch{delete canvas.dataset.ready;disposed=true;resetHandles();}
    return ()=>{disposed=true;cancelAnimationFrame(raf);observer?.disconnect();window.removeEventListener("resize",resize);reduce.removeEventListener?.("change",restart);redrawRef.current=null;delete canvas.dataset.ready;resetHandles();};
  },[points,handles,handleRefs,paused]);
  return <canvas ref={canvasRef} className="v27-living-logo" aria-hidden="true"/>;
}
