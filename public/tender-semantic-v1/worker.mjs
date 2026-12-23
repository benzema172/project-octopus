import {parseWeights,parseTokenizer,rank} from "./engine.mjs";
let weights=null,vocab=null;
self.onmessage=({data})=>{
 try{
  if(data?.kind==="prepare"&&!weights&&!vocab){const nextWeights=parseWeights(data.weights);const nextVocab=parseTokenizer(data.tokenizer);weights=nextWeights;vocab=nextVocab;self.postMessage({kind:"ready"});}
  else if(data?.kind==="rank"&&weights&&vocab){self.postMessage({kind:"result",rows:rank(data.query,data.items,vocab,weights)});}
  else throw Error("Nieprawidłowy etap modelu.");
 }catch{self.postMessage({kind:"error",message:"Nie udało się wykonać lokalnej analizy. Sprawdź dane i spróbuj ponownie."});}
};
