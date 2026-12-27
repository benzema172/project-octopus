// Dedicated module worker; one explicit user-selected file lives only inside this worker.
import * as W from './web-ifc-browser.mjs';
import {openIfc,geometryIfc,preflightIfc,IFC_LIMITS} from './inspect.mjs';
let api=null,session=null,busy=false;
const dispose=()=>{try{if(session)api?.CloseModel(session.model);}finally{session=null;try{api?.Dispose();}catch{/* worker is terminated by caller */}api=null;}};
self.onmessage=async({data})=>{
 if(busy)return;busy=true;const request=data?.request;
 try{
  if(data?.kind==='open'){
   dispose();if(!(data.bytes instanceof ArrayBuffer)||data.bytes.byteLength>IFC_LIMITS.bytes)throw Error('Limit pliku IFC.');
   const bytes=new Uint8Array(data.bytes),pre=preflightIfc(bytes),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
   api=new W.IfcAPI();api.SetBooleanFallback(null);await api.Init(path=>{if(path!=='web-ifc.wasm')throw Error('Niedozwolony zasób WASM.');return new URL('./web-ifc-capped.wasm',import.meta.url).href;},true);
   session=openIfc(api,W,bytes,pre);self.postMessage({kind:'report',request,hash,report:session.report});
  }else if(data?.kind==='geometry'&&session&&Number.isInteger(data.id))self.postMessage({kind:'geometry',request,geometry:geometryIfc(api,session.model,session.report,data.id)});
  else throw Error('Nieprawidłowa operacja IFC.');
 }catch(e){if(data?.kind==='open')dispose();self.postMessage({kind:'error',request,message:e instanceof Error?e.message.slice(0,300):'Nie udało się odczytać IFC.'});}
 finally{busy=false;}
};
