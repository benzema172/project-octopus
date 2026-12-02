import {readFileSync} from "node:fs";
import {evaluateBenchmark} from "./ai-quality-lab-core.mjs";
const path=process.argv[2];
if(!path){console.error("Usage: node scripts/ai-quality-lab.mjs <human-verified-manifest.json>");process.exit(1);}
try{
 const results=evaluateBenchmark(JSON.parse(readFileSync(path,"utf8")));
 console.log(JSON.stringify({kind:"human_verified_benchmark",results},null,2));
 if(results.some(row=>!row.minimum100DocumentsMet))process.exitCode=2;
}catch(error){console.error(error.message);process.exitCode=1;}
