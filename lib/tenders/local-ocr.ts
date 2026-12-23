export const LOCAL_OCR_MAX_BYTES=2*1024*1024;
export const LOCAL_OCR_MAX_PIXELS=4_000_000;
export const LOCAL_OCR_TIMEOUT_MS=60_000;
export function validateOcrImage(bytes:ArrayBuffer):{width:number;height:number}{
 const view=new DataView(bytes);
 const fail=()=>{throw new Error("Wybierz prawidłowy obraz PNG lub JPEG (maks. 2 MB, 4 megapiksele).");};
 if(view.byteLength<24||view.byteLength>LOCAL_OCR_MAX_BYTES)return fail() as never;
 let width=0,height=0;
 if(view.getUint32(0)===0x89504e47&&view.getUint32(4)===0x0d0a1a0a&&view.getUint32(8)===13&&view.getUint32(12)===0x49484452){
  width=view.getUint32(16);height=view.getUint32(20);
 }else if(view.getUint16(0)===0xffd8){
  let offset=2;
  while(offset+4<=view.byteLength){
   if(view.getUint8(offset++)!==0xff)break;
   while(offset<view.byteLength&&view.getUint8(offset)===0xff)offset++;
   if(offset+3>view.byteLength)break;
   const marker=view.getUint8(offset++);
   if(marker===0xda||marker===0xd9)break;
   if(marker===1||marker>=0xd0&&marker<=0xd7)continue;
   const len=view.getUint16(offset);
   if(len<2||offset+len>view.byteLength)break;
   if([0xc0,0xc1,0xc2].includes(marker)&&len>=8){
    height=view.getUint16(offset+3);width=view.getUint16(offset+5);break;
   }
   offset+=len;
  }
 }
 if(!width||!height||width>4096||height>4096||width*height>LOCAL_OCR_MAX_PIXELS)return fail() as never;
 return {width,height};
}

/** Optional provenance is manually declared, never extracted from a source PDF. */
export function describeOcrSourcePage(page:string,total:string):string {
 if(page===""&&total==="")return "obraz 1/1";
 if(!/^\d{1,5}$/.test(page)||Number(page)<1||Number(page)>10000||
   (total!==""&&(!/^\d{1,5}$/.test(total)||Number(total)<Number(page)||Number(total)>10000)))
  throw Error("Nieprawidłowy numer strony dokumentu (1–10000).");
 return `strona ${Number(page)}/${total===""?"?":Number(total)} (numer podany ręcznie)`;
}
