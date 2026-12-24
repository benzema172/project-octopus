import {stat} from "node:fs/promises";
import {inspectArchive,openArchive} from "./tenders/ted-archive.mjs";
import {loadProductionReview} from "./tenders/ted-archive-review.mjs";

const [file,date,gazette,...extra]=process.argv.slice(2);
if(!file||!date||!gazette||extra.length){
 console.error("Usage: node scripts/tender-ted-archive-review.mjs <local.tar.gz> <YYYY-MM-DD> <NNN/YYYY>");
 process.exitCode=2;
}else{
 try{
  const info=await stat(file);
  if(!info.isFile()||info.size>40_000_000)throw Error("Expected local regular archive up to 40 MB");
  const reviewer=await loadProductionReview();
  const report=await inspectArchive(openArchive(file),{date,gazette,nuts:reviewer.nuts});
  const candidates=report.candidates.map(reviewer.review);
  const dispositions=Object.create(null);
  for(const candidate of candidates)dispositions[candidate.disposition]=(dispositions[candidate.disposition]??0)+1;
  console.log(JSON.stringify({...report,date,gazette,scope:{center:"Wągrowiec",radiusKm:60,nuts:reviewer.nuts},
    archiveUrl:"https://ted.europa.eu/packages/daily/"+gazette.slice(4)+gazette.slice(0,3).padStart(5,"0"),
    mode:"read_only_manual_recovery",verifiedArchiveStructure:true,sourceAuthenticity:"verify_download_origin_separately",
    limitations:["Not a live scan or database import","Only eForms competition/change notices with explicitly matching performance NUTS","No original recovered solely from a change notice","Unknown or ambiguous worksites require review","Local registry coordinates are approximate","PLN estimate is not confirmed budget"],
    dispositions,candidates},null,2));
 }catch(e){console.error("TED archive rejected:",e instanceof Error?e.message:String(e));process.exitCode=1;}
}
