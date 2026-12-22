import { createHash } from "node:crypto";
import { buildLogo } from "../components/auth/octopus-logo-model";
import { readFileSync } from "node:fs";
import { describe,expect,it } from "vitest";
import { armProgressAt, voxelPosition, voxelCamera, projectVertex, shadeHex, projectedHandle, type MotionPoint } from "../components/auth/octopus-logo-motion";
const root:MotionPoint={x:17,y:19,core:false,tentacleId:"upper-left",armProgress:0,color:"rgb(255,45,134)"};
const tip={...root,x:7,y:19,armProgress:1};
describe("original Octopus logo as animated solid voxels",()=>{
  it("retains exactly the previous 824 cells, original colors and all eight handles",()=>{
    const logo=buildLogo();expect(logo.points).toHaveLength(824);expect(logo.handles).toHaveLength(8);
    const points=logo.points.map(({armProgress,...point})=>{expect(armProgress).toBeGreaterThanOrEqual(0);expect(armProgress).toBeLessThanOrEqual(1);return point;});
    const hash=createHash("sha256").update(JSON.stringify({points,handles:logo.handles})).digest("hex");
    expect(hash).toBe("e687c437d83cd49de21c375fdde81ede2aee8b0b024c84972e6ab7cf38c1635e");
  });
  it("maps the arm to its original path and anchors the root",()=>{
    const path=[[0,0],[3,0],[3,4]] as const;
    expect(armProgressAt(0,0,path)).toBe(0);expect(armProgressAt(3,0,path)).toBeCloseTo(3/7);expect(armProgressAt(3,4,path)).toBe(1);
    expect(voxelPosition(root,0,null,12,12)).toMatchObject({x:17,y:19,z:0});
    expect(voxelPosition(root,2,null,12,12)).toMatchObject({x:17,y:19,z:0});
  });
  it("waves independently in depth and plane, while head and reduced motion stay intact",()=>{
    const first=voxelPosition(tip,0,null,12,12);const second=voxelPosition(tip,1,null,12,12);
    expect(first.y).not.toBe(second.y);expect(first.z).not.toBe(second.z);
    expect(voxelPosition({...tip,tentacleId:"middle-left"},0,null,12,12).y).not.toBe(first.y);
    expect(Math.abs(first.x-tip.x)).toBeLessThan(1);expect(Math.abs(first.y-tip.y)).toBeLessThan(1.2);
    expect(voxelPosition({...tip,core:true},3,null,12,12)).toMatchObject({x:7,y:19,z:.13});
    expect(voxelPosition(tip,0,null,12,12,true)).toEqual(voxelPosition(tip,100,null,12,12,true));
    expect(voxelCamera(0,true)).toEqual(voxelCamera(100,true));
  });
  it("preserves pointer interaction displacement and the original palette",()=>{
    const moved=voxelPosition(tip,0,{tentacleId:"upper-left",x:30,y:-12},12,12,true);
    expect(moved.x).toBeCloseTo(9.5);expect(moved.y).toBe(18);
    expect(voxelPosition(tip,0,{tentacleId:"upper-right",x:30,y:0},12,12,true).x).toBe(7);
    expect(shadeHex([255,45,134],1)).toBe("rgb(255,45,134)");
    expect(shadeHex([0,230,209],1.2)).toBe("rgb(0,255,251)");
    expect(projectVertex([0,0,1],voxelCamera(0,true)).depth).toBeGreaterThan(projectVertex([0,0,-1],voxelCamera(0,true)).depth);
  });
  it("keeps each moving hit zone within its board and follows its projected cell",()=>{
    const model=buildLogo();for(const handle of model.handles){
      const p=model.points.filter(p=>p.tentacleId===handle.id&&!p.core).sort((a,b)=>Math.hypot(a.x-handle.x,a.y-handle.y)-Math.hypot(b.x-handle.x,b.y-handle.y))[0];
      for(const t of [0,1.5,3]){const result=projectedHandle(handle,p,t,null,630,500);expect(result.left).toBeGreaterThan(1);expect(result.left).toBeLessThan(99);expect(result.top).toBeGreaterThan(1);expect(result.top).toBeLessThan(99);}
    }
  });
  it("keeps actual login and fallback markup, not an alternate form",()=>{
    const source=readFileSync("components/auth/project-octopus-login.tsx","utf8");
    expect(source).toContain("<OctopusLivingLogo points={logo.points} handles={logo.handles} handleRefs={handleRefs} drag={drag} paused={paused} />");
    expect(source).toContain('className="v27-logo-layer"');expect(source).toContain('onClick={openLogin}');
    expect(source).toContain("signInWithPassword");expect(source).toContain("Kliknij lub pociągnij mackę, aby się zalogować");
    const css=readFileSync("app/globals.css","utf8");expect(css).toContain('.v27-living-logo[data-ready="true"] + .v27-logo-layer');
  });
});
