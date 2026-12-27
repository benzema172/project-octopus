export const ESTIMATE_PAGE_SIZE=40;
export const DOCUMENT_PAGE_SIZE=12;
export function renderPage<T>(items:readonly T[],requested:number,size:number){
  const limit=Number.isSafeInteger(size)&&size>0?size:40;
  const pages=Math.max(1,Math.ceil(items.length/limit));
  const page=Math.min(pages-1,Math.max(0,Number.isSafeInteger(requested)?requested:0));
  const start=page*limit,end=Math.min(items.length,start+limit);
  return {page,pages,start,end,total:items.length,items:items.slice(start,end)};
}
export function exactItemPage<T extends {id:string}>(items:readonly T[],id:string,size:number):number|null{
  if(!id||!Number.isSafeInteger(size)||size<=0)return null;
  let found=-1;
  for(let i=0;i<items.length;i++)if(items[i].id===id){if(found!==-1)return null;found=i;}
  return found<0?null:Math.floor(found/size);
}
