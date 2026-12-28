// Fixed MIT Shimmer-multilingual sparse model, Latin-script PL/EN tokenizer.
// Reference: model2vec 0.13.0, model2vec-rs 0.6.1.
export const MAX_ITEMS=100,MAX_QUERY_CHARS=500,MAX_ITEM_CHARS=1500,MAX_TOKENS=2048;
const VOCAB=250000,NNZ=3020282,MODEL_BYTES=26162584,TOKENIZER_BYTES=7417392;
const punct=/[\p{P}\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/u;
const latin=(s)=>!Array.from(s).some(c=>/\p{L}/u.test(c)&&!/[\p{Script=Latin}]/u.test(c));
export function parseWeights(bytes){
 if(!(bytes instanceof ArrayBuffer)||bytes.byteLength!==MODEL_BYTES)throw Error("Nieprawidłowy rozmiar Shimmer.");
 const offset=Number(new DataView(bytes).getBigUint64(0,true))+8;if(offset!==320)throw Error("Nieprawidłowy nagłówek modelu.");
 const t=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,8,offset-8)));
 const expect=[["embeddings.indptr","I64",[VOCAB+1],[0,2000008]],["embeddings.data","F32",[NNZ],[2000008,14081136]],["embeddings.indices","I32",[NNZ],[14081136,26162264]]];
 if(Object.keys(t).length!==4||expect.some(([key,dtype,shape,off])=>t[key]?.dtype!==dtype||JSON.stringify(t[key]?.shape)!==JSON.stringify(shape)||JSON.stringify(t[key]?.data_offsets)!==JSON.stringify(off)))throw Error("Nieprawidłowa struktura Shimmer.");
 const indptr=new BigInt64Array(bytes,offset,VOCAB+1),data=new Float32Array(bytes,offset+2000008,NNZ),indices=new Int32Array(bytes,offset+14081136,NNZ),self=new Float32Array(VOCAB);
 if(indptr[0]!==0n||indptr[VOCAB]!==BigInt(NNZ))throw Error("Niespójny indeks modelu.");
 const ptr=new Uint32Array(VOCAB+1);
 for(let i=0;i<VOCAB;i++){const start=Number(indptr[i]),end=Number(indptr[i+1]);if(!Number.isSafeInteger(start)||start<0||end<start||end>NNZ)throw Error("Niespójny indeks modelu.");ptr[i]=start;
  for(let j=start;j<end;j++){if(indices[j]<0||indices[j]>=VOCAB||!Number.isFinite(data[j])||data[j]<0)throw Error("Niespójna waga modelu.");if(indices[j]===i)self[i]=data[j];}
 }ptr[VOCAB]=NNZ;
 return {ptr,data,indices,self};
}
export function parseTokenizer(bytes){
 if(!(bytes instanceof ArrayBuffer)||bytes.byteLength!==TOKENIZER_BYTES)throw Error("Nieprawidłowy słownik Shimmer.");
 const t=JSON.parse(new TextDecoder().decode(bytes)),m=t.model,n=t.normalizer,p=t.pre_tokenizer;
 if(m?.type!=="WordPiece"||m.max_input_chars_per_word!==100||m.continuing_subword_prefix!=="##"||m.unk_token!=="[UNK]"||m.vocab?.["[UNK]"]!==1||m.vocab?.["[PAD]"]!==0||Object.keys(m.vocab??{}).length!==220000||n?.type!=="BertNormalizer"||n.strip_accents!==false||!n.lowercase||!n.clean_text||!n.handle_chinese_chars||p?.type!=="Sequence"||p.pretokenizers?.[0]?.type!=="BertPreTokenizer"||p.pretokenizers?.[1]?.type!=="FixedLength"||p.pretokenizers[1].length!==100)throw Error("Niezgodny tokenizer Shimmer.");
 return new Map(Object.entries(m.vocab).filter(([,v])=>Number.isSafeInteger(v)&&v>=0&&v<220000));
}
export function tokenIds(text,vocab){
 if(!latin(text))return null;
 let n="";for(const char of text){if(char==="\0"||char==="\ufffd")continue;if(/\s/u.test(char)){n+=" ";continue;}if(/[\p{Cc}\p{Cf}]/u.test(char))continue;n+=punct.test(char)?" "+char+" ":char;}
 const out=[];
 for(const word of n.toLowerCase().trim().split(/\s+/u)){const c=Array.from(word);for(let k=0;k<c.length;k+=100){const part=c.slice(k,k+100),local=[];let i=0;while(i<part.length){let end=part.length,id;for(;end>i;end--){id=vocab.get((i?"##":"")+part.slice(i,end).join(""));if(id!==undefined)break;}if(id===undefined){local.length=0;local.push(1);break;}local.push(id);i=end;}out.push(...local);if(out.length>=MAX_TOKENS)return out.slice(0,MAX_TOKENS);}}
 return out;
}
function count(ids){const m=new Map();for(const id of ids)if(id!==0&&id!==1)m.set(id,(m.get(id)||0)+1);return m;}
export function encodeQuery(text,vocab,w){const ids=tokenIds(text,vocab);if(!ids)return null;return [...count(ids)].map(([id,c])=>[id,Math.sqrt(c)*Math.pow(w.self[id],1.5)]).filter(x=>x[1]>0);}
export function scoreDocument(query,text,vocab,w){const raw=tokenIds(text,vocab);if(!raw)return null;const ids=count(raw),m=new Map();let mass=0;for(const [id,c] of ids){mass+=w.self[id]*c;for(let i=w.ptr[id];i<w.ptr[id+1];i++)m.set(w.indices[i],(m.get(w.indices[i])||0)+w.data[i]*c);}if(mass<=0)return null;const norm=Math.pow(mass,.4);let total=0;for(const [id,q] of query){const v=Math.pow(m.get(id)||0,.7)/norm;total+=q*1.2*v/(v+.2);}return Number.isFinite(total)&&total>=0?total:null;}
export function rank(query,items,vocab,w){
 if(typeof query!=="string"||query.trim().length<3||query.length>MAX_QUERY_CHARS||!Array.isArray(items)||items.length>MAX_ITEMS)throw Error("Nieprawidłowy lokalny zakres wyszukiwania.");
 const q=encodeQuery(query,vocab,w);if(!q?.length)throw Error("Zapytanie nie zawiera rozpoznanych słów w obsługiwanym alfabecie.");
 const seen=new Set(),rows=[];
 for(const item of items){if(typeof item?.id!=="string"||item.id.length>120||seen.has(item.id)||typeof item.text!=="string"||item.text.length>MAX_ITEM_CHARS)throw Error("Nieprawidłowy fragment.");
 seen.add(item.id);const s=scoreDocument(q,item.text,vocab,w);if(s!==null)rows.push({id:item.id,score:s});}
 return rows.sort((a,b)=>b.score-a.score);
}
