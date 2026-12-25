/* Local worker helper. Extract only bounded line text, engine confidence and bbox
 * from Tesseract.js 7's documented blocks -> paragraphs -> lines output.
 * No generated text, no full block/symbol payload returned to the caller. */
self.extractTenderOcrLines=function(blocks){
 if(!Array.isArray(blocks))return {status:"unavailable",lines:[]};
 const lines=[];let visited=0,chars=0,partial=false;
 outer:for(const block of blocks){
  if(!Array.isArray(block?.paragraphs)){partial=true;continue;}
  for(const para of block.paragraphs){
   if(!Array.isArray(para?.lines)){partial=true;continue;}
   for(const l of para.lines){
    if(++visited>2400||lines.length>=600){partial=true;break outer;}
    const text=typeof l?.text==="string"?l.text.trim():"";
    if(!text)continue;
    const b=l?.bbox;
    if(text.length<2||text.length>200||/[\r\n\x00-\x1f]/u.test(text)||!b||![b.x0,b.y0,b.x1,b.y1,l.confidence].every(Number.isFinite)||b.x0<0||b.y0<0||b.x1<=b.x0||b.y1<=b.y0||l.confidence<0||l.confidence>100){partial=true;continue;}
    if(chars+text.length>12000){partial=true;break outer;}
    chars+=text.length+1;
    lines.push({text,line:visited,confidence:l.confidence,bbox:{x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1}});
   }
  }
 }
 return {status:partial?"partial":lines.length?"ready":"empty",lines};
};
