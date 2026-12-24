import {stat,readFile} from "node:fs/promises";
import {registerHooks} from "node:module";
import {existsSync,statSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
import {resolve,dirname,relative,isAbsolute} from "node:path";
const lib=fileURLToPath(new URL("../lib/tenders/",import.meta.url));
const within=p=>{const rel=relative(lib,p);return rel!==""&&!rel.startsWith("..")&&!isAbsolute(rel);};
const args=process.argv.slice(2);
if(args.length<2||args.length>10||args.length%2){console.error("Usage: node scripts/tender-bzp-recovery-review.mjs <original-number> <local.json> [<change-number> <local.json> ...]");process.exitCode=2;}
else try{
 const inputs=[];
 for(let i=0;i<args.length;i+=2){
  const info=await stat(args[i+1]);
  if(!info.isFile()||info.size>2_000_000)throw Error("Expected local JSON file up to 2 MB.");
  inputs.push({number:args[i],body:await readFile(args[i+1])});
 }
 const hook=registerHooks({resolve(spec,ctx,next){if(ctx.parentURL?.startsWith("file:")&&within(fileURLToPath(ctx.parentURL))&&spec.startsWith("./")){
  const p=resolve(dirname(fileURLToPath(ctx.parentURL)),spec);
  if(within(p))for(const f of [p+".ts",resolve(p,"index.ts")])if(existsSync(f)&&statSync(f).isFile())return next(pathToFileURL(f).href,ctx);
 }return next(spec,ctx);}});
 try{const {reviewBzpRecovery}=await import("../lib/tenders/bzp-recovery.ts");console.log(JSON.stringify(reviewBzpRecovery(inputs[0],inputs.slice(1)),null,2));}finally{hook.deregister();}
}catch(e){console.error("BZP recovery rejected:",e instanceof Error?e.message:String(e));process.exitCode=1;}
