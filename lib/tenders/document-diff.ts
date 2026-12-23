/** Compare recorded excerpts, never imply full document comparison. Exact title
 * and consecutive versions only. Bounded LCS, no hidden truncation. */
type Revision={id:string;title:string;version?:number|string|null;content_excerpt?:string|null;source_url?:string|null;created_at?:string|null};
export type DiffSegment={kind:"same"|"removed"|"added";text:string};
export type DiffResult={state:"different"|"same"|"missing"|"large";segments:DiffSegment[];added:number;removed:number};
function split(value:string){return value.replace(/\r\n?/g,"\n").split(/\n+|(?<=[.!?;])\s+(?=[\p{Lu}\d])/u).map(s=>s.trim()).filter(Boolean);}
const MAX=240, LIMIT=20000;
export function compareExcerpts(before:string|null|undefined,after:string|null|undefined):DiffResult{
 const empty=(state:DiffResult["state"]):DiffResult=>({state,segments:[],added:0,removed:0});
 if(!before?.trim()||!after?.trim())return empty("missing");
 if(before.length>LIMIT||after.length>LIMIT)return empty("large");
 if(before===after)return empty("same");
 const a=split(before),b=split(after);
 if(a.length>MAX||b.length>MAX)return empty("large");
 if(a.length===b.length&&a.every((s,i)=>s===b[i]))return empty("same");
 const s=new Uint16Array((a.length+1)*(b.length+1)),width=b.length+1;
 for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)
  s[i*width+j]=a[i]===b[j]?1+s[(i+1)*width+j+1]:Math.max(s[(i+1)*width+j],s[i*width+j+1]);
 let i=0,j=0,added=0,removed=0;const segments:DiffSegment[]=[];
 while(i<a.length||j<b.length){
  if(i<a.length&&j<b.length&&a[i]===b[j]){segments.push({kind:"same",text:a[i++]});j++;}
  else if(i<a.length&&(j===b.length||s[(i+1)*width+j]>=s[i*width+j+1])){segments.push({kind:"removed",text:a[i++]});removed++;}
  else {segments.push({kind:"added",text:b[j++]});added++;}
 }
 return {state:"different",segments,added,removed};
}
export function latestDocumentPairs<T extends Revision>(docs:readonly T[]){
 const byTitle=new Map<string,T[]>();
 for(const doc of docs){if(!doc.title.trim()||doc.version==null||!Number.isSafeInteger(Number(doc.version))||Number(doc.version)<1)continue;const list=byTitle.get(doc.title)??[];list.push(doc);byTitle.set(doc.title,list);}
 const pairs:{prior:T;current:T}[]=[];
 for(const list of byTitle.values()){
  const ordered=list.sort((a,b)=>Number(b.version)-Number(a.version));
  if(ordered.length<2||Number(ordered[0].version)!==Number(ordered[1].version)+1||ordered.filter(d=>Number(d.version)===Number(ordered[1].version)).length!==1)continue;
  pairs.push({prior:ordered[1],current:ordered[0]});
 }
 return pairs;
}
