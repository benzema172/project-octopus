export const FACT_DOCUMENT_SERIES_LIMIT=75;
export type FactDocument={id:string;title:string;version:number;created_at?:string|null;source_url?:string|null;content_excerpt?:string|null};
const norm=(s:string)=>s.normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL");
/** Strict latest series selection shared by local fact/scope agents.
 * Tied revisions with differing records are not silently resolved. */
export function currentFactSeries(documents:readonly FactDocument[]){
 const versions=new Map<string,FactDocument>(),conflicts=new Set<string>();let invalid=0;
 for(const row of documents){if(!row.id||!row.title?.trim()||!Number.isSafeInteger(row.version)||row.version<1){invalid++;continue;}const key=norm(row.title),prior=versions.get(key);if(!prior||prior.version<row.version){versions.set(key,row);conflicts.delete(key);}else if(prior.version===row.version&&(prior.id!==row.id||prior.content_excerpt!==row.content_excerpt))conflicts.add(key);}
 return {latest:[...versions.entries()].filter(([k])=>!conflicts.has(k)).map(([,d])=>d),series:versions.size,ambiguous:conflicts.size,invalid};
}
