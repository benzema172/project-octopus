// Canonical raster geometry for both the page renderer and the native index.
const MAX_PIXELS=4_000_000;
export function pdfRasterGeometry(page){
 const {originalWidth:w,originalHeight:h}=page.getOriginalSize();
 if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1||w>20000||h>20000)throw Error('geometry');
 const scale=Math.min(3,4096/w,4096/h,Math.sqrt(MAX_PIXELS/(w*h)));
 const width=Math.floor(w*scale),height=Math.floor(h*scale);
 if(width<1||height<1||width*height>MAX_PIXELS||width>4096||height>4096)throw Error('geometry');
 return {originalWidth:w,originalHeight:h,width,height};
}
