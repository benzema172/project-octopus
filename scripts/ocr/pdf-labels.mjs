// PDFium 3.0.1 pinned wrapper exposes these C API bindings at runtime.
// Official coordinate conversion uses the same render rectangle and rotation:
// https://pdfium.googlesource.com/pdfium/+/main/public/fpdf_text.h
// https://pdfium.googlesource.com/pdfium/+/main/public/fpdfview.h
// Fail closed if bindings change. No inferred boxes from unlocated text.
const MAX_CHARS=12000,MAX_LABELS=600,MAX_LABEL_LENGTH=200;
export function extractPdfLabels(page,width,height){
 const m=page.module,p=page.pageIdx;
 if(!m||!p||!['_FPDFText_LoadPage','_FPDFText_ClosePage','_FPDFText_CountChars','_FPDFText_GetUnicode','_FPDFText_GetCharBox','_FPDF_PageToDevice'].every(k=>typeof m[k]==='function'))return {status:'unavailable',labels:[]};
 let t=0,b=0;
 try{
  t=m._FPDFText_LoadPage(p);if(!t)return {status:'unavailable',labels:[]};
  const n=m._FPDFText_CountChars(t);if(!Number.isInteger(n)||n<0)return {status:'unavailable',labels:[]};
  if(n===0)return {status:'empty',labels:[]};
  b=m.wasmExports.malloc(40);if(!b)throw Error('memory');
  const labels=[];let current=null,space=false,limited=n>MAX_CHARS,unlocated=0;
  const flush=()=>{if(current&&current.text.trim().length>=2){if(labels.length<MAX_LABELS)labels.push({...current,text:current.text.trim()});else limited=true;}else if(current?.text.trim())unlocated++;current=null;space=false;};
  const box=(i)=>{
   if(!m._FPDFText_GetCharBox(t,i,b,b+8,b+16,b+24))return null;
   const d=new DataView(m.HEAPU8.buffer),l=d.getFloat64(b,true),r=d.getFloat64(b+8,true),bottom=d.getFloat64(b+16,true),top=d.getFloat64(b+24,true);
   if(![l,r,bottom,top].every(Number.isFinite)||r<=l||top<=bottom)return null;
   const xs=[],ys=[];
   for(const [x,y] of [[l,bottom],[l,top],[r,bottom],[r,top]]){
    if(!m._FPDF_PageToDevice(p,0,0,width,height,0,x,y,b+32,b+36))return null;
    const v=new DataView(m.HEAPU8.buffer);xs.push(v.getInt32(b+32,true));ys.push(v.getInt32(b+36,true));
   }
   const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
   if(x0<0||y0<0||x1>width||y1>height||x1<=x0||y1<=y0)return null;
   return {x:x0,y:y0,w:x1-x0,h:y1-y0};
  };
  for(let i=0;i<Math.min(n,MAX_CHARS);i++){
   const code=m._FPDFText_GetUnicode(t,i);
   if(!Number.isInteger(code)||code<=0||code>0x10ffff||code>=0xd800&&code<=0xdfff){flush();unlocated++;continue;}
   const ch=String.fromCodePoint(code);
   if(ch==='\r'||ch==='\n'){flush();continue;}
   if(/\s/u.test(ch)){space=true;continue;}
   if(/\p{C}/u.test(ch)){flush();unlocated++;continue;}
   const g=box(i);if(!g){flush();unlocated++;continue;}
   // Horizontal adjacent characters only. Rotated/vertical or widely separated
   // labels are deliberately not joined into a fabricated phrase.
   if(current){
    const overlap=Math.min(current.y+current.h,g.y+g.h)-Math.max(current.y,g.y);
    const gap=g.x-(current.x+current.w);
    if(overlap<Math.min(current.h,g.h)*.45||gap>Math.max(current.h,g.h)*1.15||gap< -Math.max(g.w,2)||current.text.length+(space?1:0)+ch.length>MAX_LABEL_LENGTH)flush();
   }
   if(!current)current={text:ch,start:i,end:i+1,...g};
   else{
    const x=Math.min(current.x,g.x),y=Math.min(current.y,g.y);
    current={text:current.text+(space?' ':'')+ch,start:current.start,end:i+1,x,y,w:Math.max(current.x+current.w,g.x+g.w)-x,h:Math.max(current.y+current.h,g.y+g.h)-y};
   }
   space=false;
  }
  flush();
  return {status:limited||unlocated?'partial':labels.length?'ready':'empty',labels};
 }catch{return {status:'unavailable',labels:[]};}
 finally{if(b)m.wasmExports.free(b);if(t)m._FPDFText_ClosePage(t);}
}
