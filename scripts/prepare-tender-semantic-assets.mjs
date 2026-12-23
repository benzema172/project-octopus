import {readFile,mkdir,rename,rm,stat} from "node:fs/promises";
import {createHash} from "node:crypto";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import path from "node:path";
const execute=promisify(execFile);
const folder=path.join(process.cwd(),"public/tender-semantic-v1");
const manifest=JSON.parse(await readFile(path.join(folder,"manifest.json"),"utf8"));
await mkdir(folder,{recursive:true});
async function valid(file,record){
 try{
  if((await stat(file)).size!==record.size)return false;
  return createHash("sha256").update(await readFile(file)).digest("hex")===record.sha256;
 }catch{return false;}
}
for(const entry of manifest.files){
 if(!/^[a-zA-Z0-9._-]+$/.test(entry.name)||entry.size>15_000_000||!/^[a-f0-9]{64}$/.test(entry.sha256))throw Error("Invalid semantic model manifest");
 const local=path.join(folder,entry.name);
 if(await valid(local,entry))continue;
 const temporary=local+".tmp";
 try{
  const url="https://huggingface.co/"+manifest.repository+"/resolve/"+manifest.revision+"/"+entry.name;
  await execute("curl",["--fail","--silent","--show-error","--location","--proto","=https","--proto-redir","=https","--connect-timeout","15","--max-time","120","--max-filesize",String(entry.size),url,"--output",temporary]);
  if(!await valid(temporary,entry))throw Error("Niepoprawny rozmiar lub SHA-256 modelu: "+entry.name);
  await rename(temporary,local);
 }finally{await rm(temporary,{force:true});}
}
console.log("Tender semantic: zweryfikowane artefakty modelu",manifest.files.reduce((sum,file)=>sum+file.size,0),"B");
