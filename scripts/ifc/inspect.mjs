// Local IFC inspection; no network, writes, inferred quantities, or automatic estimate changes.
export const IFC_LIMITS=Object.freeze({bytes:10*1024*1024,entities:70000,maxId:300000,elements:4000,relations:16000,quantities:16000,triangles:1600,vertices:12000});
const supported=new Set(['IFC2X3','IFC4','IFC4X3_ADD2']);
const fail=message=>{throw Error(message);};
export function preflightIfc(bytes){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>IFC_LIMITS.bytes)fail('Plik IFC musi mieć od 1 B do 10 MiB.');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);if(text.includes('\0'))fail('Nieprawidłowe dane binarne.');
 let phase=0,schema=null,statement='',depth=0,quote=false,comment=false;const ids=new Set(),refs=new Set(),entityTypes=new Map();
 const accept=raw=>{
  const s=raw.trim();if(s==='ISO-10303-21'&&phase===0){phase=1;return;}
  if(s==='HEADER'&&phase===1){phase=2;return;}
  if(phase===2){if(s==='ENDSEC'){if(!schema)fail('Brak FILE_SCHEMA.');phase=3;return;}if(/^FILE_SCHEMA\b/i.test(s)){const m=/^FILE_SCHEMA\s*\(\s*\(\s*'([A-Z0-9_]+)'\s*\)\s*\)$/i.exec(s);if(!m||schema||!supported.has(m[1].toUpperCase()))fail('Nieobsługiwany lub wieloznaczny schemat IFC.');schema=m[1].toUpperCase();}else if(!/^(?:FILE_DESCRIPTION|FILE_NAME)\s*\(/i.test(s))fail('Nieobsługiwany nagłówek STEP.');return;}
  if(s==='DATA'&&phase===3){phase=4;return;}
  if(phase===4){if(s==='ENDSEC'){phase=5;return;}const m=/^#([1-9]\d*)\s*=\s*([A-Z][A-Z0-9_]*)\s*\([\s\S]*\)$/i.exec(s);
   if(!m||!m[2].toUpperCase().startsWith('IFC'))fail('Nieprawidłowa encja IFC/STEP.');const id=Number(m[1]);if(!Number.isSafeInteger(id)||id>IFC_LIMITS.maxId||ids.has(id)||ids.size>=IFC_LIMITS.entities)fail('Powielony EXPRESS ID lub przekroczony limit encji.');ids.add(id);entityTypes.set(id,m[2].toUpperCase());return;}
  if(s==='END-ISO-10303-21'&&phase===5){phase=6;return;}
  fail('Nieprawidłowa struktura STEP.');
 };
 for(let i=0;i<text.length;i++){
  const c=text[i],n=text[i+1];if(comment){if(c==='*'&&n==='/'){comment=false;i++;statement+=' ';}continue;}
  if(!quote&&c==='/'&&n==='*'){comment=true;i++;continue;}
  if(c==="'"){statement+=c;if(quote&&n==="'"){statement+=n;i++;}else quote=!quote;if(statement.length>256*1024)fail('Pojedyncza encja przekracza limit.');continue;}
  if(!quote){
   if(c==='('&&++depth>128)fail('Zbyt głęboka struktura STEP.');
   if(c===')'&&--depth<0)fail('Nieprawidłowe nawiasy STEP.');
   if(c===';'&&depth===0){accept(statement);statement='';continue;}
   if(c==='#'&&phase===4){let j=i+1;while(j<text.length&&/[0-9]/.test(text[j]))j++;const id=Number(text.slice(i+1,j));if(!Number.isInteger(id)||id<1||id>IFC_LIMITS.maxId)fail('Nieprawidłowe odwołanie EXPRESS.');refs.add(id);}
   if(c==='\0')fail('Nieprawidłowe dane binarne.');
  }
  statement+=c;if(statement.length>256*1024)fail('Pojedyncza encja przekracza limit.');
 }
 if(phase!==6||quote||comment||depth!==0||statement.trim()||!ids.size||[...refs].some(id=>!ids.has(id)))fail('Plik niekompletny lub zawiera nieistniejące odwołanie.');
 return {schema,ids,entityTypes};
}
const ref=x=>x&&x.type===5&&Number.isSafeInteger(x.value)&&x.value>0?x.value:null;
const str=x=>typeof x?.value==='string'&&x.value.length<=250&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x.value)?x.value:'';
const rawNum=x=>typeof x?.value==='number'&&Number.isFinite(x.value)?x.value:null;
const enumVal=x=>x?.type===3&&typeof x.value==='string'?x.value:null;
const guid=x=>/^[0-3][0-9A-Za-z_$]{21}$/.test(str(x))?str(x):null;
const prefixes={EXA:1e18,PETA:1e15,TERA:1e12,GIGA:1e9,MEGA:1e6,KILO:1e3,HECTO:100,DECA:10,DECI:.1,CENTI:.01,MILLI:.001,MICRO:1e-6,NANO:1e-9,PICO:1e-12,FEMTO:1e-15,ATTO:1e-18};
const dimensions={LENGTHUNIT:{kind:'Length',field:'LengthValue',si:'METRE',exponent:1,unit:'m'},AREAUNIT:{kind:'Area',field:'AreaValue',si:'SQUARE_METRE',exponent:2,unit:'m²'},VOLUMEUNIT:{kind:'Volume',field:'VolumeValue',si:'CUBIC_METRE',exponent:3,unit:'m³'},MASSUNIT:{kind:'Weight',field:'WeightValue',si:'GRAM',exponent:1,unit:'kg'}};
export function convertIfcSI(line,expected){
 const key=enumVal(line?.UnitType),d=dimensions[key],name=enumVal(line?.Name),prefix=line?.Prefix==null?null:enumVal(line.Prefix);
 if(!d||key!==expected||name!==d.si||prefix!==null&&!Object.hasOwn(prefixes,prefix)||line.Prefix!=null&&prefix===null)return null;
 const multiplier=(prefix===null?1:prefixes[prefix])**d.exponent*(key==='MASSUNIT'?.001:1);
 return {unit:d.unit,factor:multiplier,sourceUnit:(prefix??'')+' '+name};
}
function idsOf(api,model,code,inherited,limit){
 const v=api.GetLineIDsWithType(model,code,inherited);try{const n=v.size();if(!Number.isSafeInteger(n)||n<0||n>limit)fail('Przekroczono limit obiektów lub powiązań. Wczytaj mniejszy model.');return Array.from({length:n},(_,i)=>v.get(i));}finally{v.delete?.();}
}
function uniqueRefs(value){if(!Array.isArray(value)||value.length>IFC_LIMITS.relations)return null;const arr=value.map(ref);return arr.every(x=>x!==null)&&new Set(arr).size===arr.length?arr:null;}
const qKind=Object.fromEntries(Object.entries(dimensions).map(([k,v])=>['IfcQuantity'+v.kind,{key:k,...v}]));
qKind.IfcQuantityCount={key:'COUNT',kind:'Count',field:'CountValue',unit:'szt.'};
export function inspectIfc(api,W,model,pre){
 const all=api.GetAllLines(model);try{if(all.size()!==pre.ids.size)fail('Silnik nie odczytał wszystkich encji; wynik odrzucony.');const seen=new Set();for(let i=0;i<all.size();i++){const id=all.get(i);if(!pre.ids.has(id)||seen.has(id)||api.GetNameFromTypeCode(api.GetLineType(model,id))?.toUpperCase()!==pre.entityTypes.get(id))fail('Niespójna lista EXPRESS ID lub nieobsługiwana encja.');seen.add(id);}}finally{all.delete?.();}
 const actual=api.GetModelSchema(model);if(actual!==pre.schema&&!(pre.schema==='IFC4X3_ADD2'&&actual==='IFC4X3'))fail('Silnik zgłasza inny schemat.');
 const line=id=>{if(!pre.ids.has(id))return null;const l=api.GetLine(model,id,false,false);return l&&l.expressID===id?l:null;};
 const kind=l=>l&&api.GetNameFromTypeCode(l.type);
 const warnings=new Set(),warn=x=>warnings.add(x),unitRecords=[],defaults=new Map();
 const projectIds=idsOf(api,model,W.IFCPROJECT,false,10);
 if(projectIds.length!==1)warn('Brak pojedynczego projektu: jednostki projektowe niepotwierdzone.');
 else {
  const assembly=line(ref(line(projectIds[0])?.UnitsInContext)),units=kind(assembly)==='IfcUnitAssignment'?uniqueRefs(assembly.Units):null;
  if(!units)warn('Brak jednoznacznego IfcUnitAssignment.');
  else for(const uid of units){const u=line(uid),key=enumVal(u?.UnitType);if(!Object.hasOwn(dimensions,key))continue;const checked=kind(u)==='IfcSIUnit'?convertIfcSI(u,key):null;unitRecords.push({id:uid,kind:key,name:str(u?.Name),prefix:str(u?.Prefix),valid:!!checked,factor:checked?.factor??null,unit:checked?.unit??null});if(defaults.has(key)){defaults.set(key,null);warn('Powielone jednostki projektowe: '+key);}else defaults.set(key,checked?{...checked,id:uid}:null);}
 }
 const elementIds=idsOf(api,model,W.IFCELEMENT,true,IFC_LIMITS.elements),spaceIds=idsOf(api,model,W.IFCSPACE,false,IFC_LIMITS.elements);
 const allObjects=[...new Set([...elementIds,...spaceIds])];if(allObjects.length>IFC_LIMITS.elements)fail('Model przekracza limit 4000 obiektów.');
 const elements=allObjects.map(id=>{const l=line(id);if(!l)fail('Niepełny odczyt obiektu.');const type=kind(l);return {id,guid:guid(l.GlobalId),type,name:str(l.Name),category:spaceIds.includes(id)?'space':'element',hasRepresentation:ref(l.Representation)!==null,hierarchy:false,duplicateGuid:false,quantities:[]};});
 const byId=new Map(elements.map(e=>[e.id,e])),guidCount=new Map();for(const e of elements)if(e.guid)guidCount.set(e.guid,(guidCount.get(e.guid)??0)+1);
 for(const e of elements){e.duplicateGuid=!!e.guid&&guidCount.get(e.guid)>1;if(!e.guid||e.duplicateGuid)warn('Nieprawidłowy lub powielony GlobalId: wyłączono te obiekty z sum.');}
 for(const code of [W.IFCRELAGGREGATES,W.IFCRELNESTS]){
  if(!code)continue;for(const rid of idsOf(api,model,code,false,IFC_LIMITS.relations)){const r=line(rid),p=ref(r?.RelatingObject),children=uniqueRefs(r?.RelatedObjects);if(!children){warn('Niejednoznaczna hierarchia: wstrzymano sumy.');for(const e of elements)e.hierarchy=true;continue;}
   // Spatial aggregation (building/storey > spaces) is not overlapping element assembly, but object > object is.
   if(byId.has(p)){byId.get(p).hierarchy=true;for(const child of children)if(byId.has(child))byId.get(child).hierarchy=true;}}
 }
 let quantityCount=0;const quantitySet=(setId,relationId,basis)=>{
  const set=line(setId);if(kind(set)!=='IfcElementQuantity')return [];const name=str(set.Name),method=str(set.MethodOfMeasurement),methodValid=set.MethodOfMeasurement==null||!!method,refs=uniqueRefs(set.Quantities);
  if(!refs){warn('Nieprawidłowa lista ilości w #'+setId);return [];}
  return refs.map(qid=>{if(++quantityCount>IFC_LIMITS.quantities)fail('Przekroczono limit 16 000 ilości.');
   const q=line(qid),type=kind(q),d=qKind[type],raw=d?rawNum(q[d.field]):null,qname=str(q?.Name),uid=ref(q?.Unit);let converted=null,unitSource='nieustalona',unitId=uid,sourceUnit='';
   if(d?.key==='COUNT'&&q.Unit==null&&Number.isSafeInteger(raw)&&raw>=0){converted=raw;unitSource='liczba bez jednostki';sourceUnit='szt.';}
   if(d&&d.key!=='COUNT'&&raw!==null&&Number.isFinite(raw)&&raw>=0){
    let u=null;if(q.Unit==null){u=defaults.get(d.key);unitSource='projekt';unitId=u?.id??null;}else if(uid){const ul=line(uid);u=kind(ul)==='IfcSIUnit'?convertIfcSI(ul,d.key):null;unitSource='jawna';}
    if(u&&Number.isFinite(raw*u.factor)&&raw*u.factor<=1e15){converted=raw*u.factor;sourceUnit=u.sourceUnit;}
   }
   if(!d||converted===null||!qname||!name)warn('Niektóre ilości mają brak lub nieobsługiwaną jednostkę, nazwę albo wartość.');
   return {id:qid,setId,relationId,basis,set:name,method,name:qname,type,raw,unit:d?.unit??null,unitSource,unitId,sourceUnit,value:converted,formula:str(q?.Formula),methodValid,shared:false};
  });
 };
 const relations=idsOf(api,model,W.IFCRELDEFINESBYPROPERTIES,false,IFC_LIMITS.relations);
 for(const rid of relations){
  const r=line(rid),targets=uniqueRefs(r?.RelatedObjects),pid=ref(r?.RelatingPropertyDefinition);
  if(!targets||!pid){warn('Nieobsługiwana wielokrotna definicja właściwości #'+rid+'; sumy wstrzymane.');for(const e of elements)e.hierarchy=true;continue;}
  if(kind(line(pid))!=='IfcElementQuantity')continue;
  const rows=quantitySet(pid,rid,'instance');for(const tid of targets)if(byId.has(tid)){const e=byId.get(tid);if(e.quantities.length+rows.length>300||(quantityCount+=rows.length)>IFC_LIMITS.quantities)fail('Limit ilości przypisanych do obiektów.');e.quantities.push(...rows.map(q=>({...q})));}
 }
 const typeMap=new Map();
 for(const rid of idsOf(api,model,W.IFCRELDEFINESBYTYPE,false,IFC_LIMITS.relations)){
  const r=line(rid),tid=ref(r?.RelatingType),targets=uniqueRefs(r?.RelatedObjects);if(!tid||!targets){warn('Nieczytelne powiązanie typu #'+rid);continue;}
  const t=line(tid);if(!t)continue;
  if(!typeMap.has(tid)){const sets=t.HasPropertySets==null?[]:uniqueRefs(t.HasPropertySets);if(!sets){warn('Nieczytelne zestawy ilości typu #'+tid);continue;}
   const q=sets.flatMap(s=>quantitySet(s,null,'type'));typeMap.set(tid,{id:tid,guid:guid(t.GlobalId),type:kind(t),name:str(t.Name),related:new Set(),relations:[],quantities:q});}
  const entry=typeMap.get(tid);if(entry){entry.relations.push(rid);for(const target of targets)if(byId.has(target))entry.related.add(target);}
 }
 const types=[...typeMap.values()].map(({related,...t})=>({...t,related:[...related]}));
 const owners=new Map();for(const e of elements)for(const q of e.quantities){for(const key of ['q:'+q.id,'set:'+q.setId]){const set=owners.get(key)??new Set();set.add(e.id);owners.set(key,set);}}
 for(const e of elements)for(const q of e.quantities){q.shared=owners.get('q:'+q.id).size>1||owners.get('set:'+q.setId).size>1;if(q.shared)warn('Współdzielony zestaw lub ilość między obiektami: nie sumujemy tego zakresu.');}
 const groups=new Map();for(const e of elements){const group=groups.get(e.type)??{type:e.type,count:0,representation:0,eligible:0,rows:[]};group.count++;if(e.hasRepresentation)group.representation++;if(e.guid&&!e.duplicateGuid&&!e.hierarchy&&!/Opening|Voiding|Virtual/i.test(e.type))group.eligible++;groups.set(e.type,group);}
 // No total across quantity names, gross/net, measurement methods, types, levels, duplicate/ambiguous objects.
 const perGroup=new Map();
 for(const e of elements){
  const keys=new Map();for(const q of e.quantities){const key=JSON.stringify([q.set,q.method,q.name,q.type,q.unit]);const list=keys.get(key)??[];list.push(q);keys.set(key,list);}
  for(const [key,qs] of keys){const q=qs[0],gkey=JSON.stringify([e.type,key]),g=perGroup.get(gkey)??{type:e.type,set:q.set,method:q.method,name:q.name,quantityType:q.type,unit:q.unit,count:0,blocked:0,sum:0};g.count++;
   if(qs.length!==1||q.value===null||!q.name||!q.set||!q.methodValid||q.shared||!e.guid||e.duplicateGuid||e.hierarchy||/Opening|Voiding|Virtual/i.test(e.type)){g.blocked++;if(qs.length!==1)warn('Powielona ilość tego samego obiektu; suma wstrzymana.');}else g.sum+=q.value;perGroup.set(gkey,g);}
 }
 for(const g of perGroup.values()){const total=groups.get(g.type).count,complete=g.blocked===0&&g.count===total&&Number.isFinite(g.sum)&&g.sum<=1e15;groups.get(g.type).rows.push({...g,total,complete,sum:complete?g.sum:null});}
 return {schema:pre.schema,entities:pre.ids.size,elements,types,groups:[...groups.values()].sort((a,b)=>a.type.localeCompare(b.type)),units:unitRecords,warnings:[...warnings],metricGeometry:!!defaults.get('LENGTHUNIT')};
}
export function geometryIfc(api,model,report,id){
 const e=report.elements.find(e=>e.id===id);if(!e)fail('Nieznany obiekt.');if(!e.hasRepresentation)return {id,state:'missing',triangles:[],bounds:null,metric:false};
 const mesh=api.GetFlatMesh(model,id,true),triangles=[],lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];let verts=0;
 try{const vector=mesh.geometries;if(vector.size()>100)return {id,state:'limit',triangles:[],bounds:null,metric:false};
  for(let i=0;i<vector.size();i++){const p=vector.get(i);if(p.geomType!==0)continue;const m=p.flatTransformation;if(!Array.isArray(m)||m.length!==16||!m.every(Number.isFinite))fail('Nieprawidłowa transformacja siatki.');
   const g=api.GetGeometry(model,p.geometryExpressID);try{const nv=g.GetVertexDataSize(),ni=g.GetIndexDataSize();if(!Number.isInteger(nv)||nv%6||!Number.isInteger(ni)||ni%3||nv<0||ni<0)fail('Nieprawidłowa siatka.');
    if((verts+=nv/6)>IFC_LIMITS.vertices||triangles.length+ni/3>IFC_LIMITS.triangles)return {id,state:'limit',triangles:[],bounds:null,metric:false};
    const vertices=api.GetVertexArray(g.GetVertexData(),nv),indices=api.GetIndexArray(g.GetIndexData(),ni),points=[];
    for(let j=0;j<nv;j+=6){const [x,y,z]=vertices.subarray(j,j+3),v=[m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]];if(!v.every(n=>Number.isFinite(n)&&Math.abs(n)<1e10))fail('Nieprawidłowe współrzędne siatki.');points.push(v);}
    for(let j=0;j<indices.length;j+=3){const t=[points[indices[j]],points[indices[j+1]],points[indices[j+2]]];if(t.some(p=>!p))fail('Indeks siatki poza zakresem.');for(const v of t)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],v[k]);hi[k]=Math.max(hi[k],v[k]);}triangles.push(t);}
   }finally{g.delete?.();}}
 }finally{mesh.geometries?.delete?.();mesh.delete?.();}
 if(!triangles.length)return {id,state:'missing',triangles:[],bounds:null,metric:false};
 if(hi.every((n,i)=>n===lo[i]))return {id,state:'missing',triangles:[],bounds:null,metric:false};
 return {id,state:'ok',triangles,bounds:{min:lo,max:hi},metric:report.metricGeometry};
}
export function openIfc(api,W,bytes,pre=preflightIfc(bytes)){const model=api.OpenModel(bytes,{ALLOW_INCOMPATIBLE_SCHEMA_ALIASES:false,COORDINATE_TO_ORIGIN:true,MEMORY_LIMIT:96*1024*1024,TAPE_SIZE:16*1024*1024,CIRCLE_SEGMENTS:12,EXPORT_POLYLINES:false});
 if(!Number.isInteger(model)||model<0)fail('Silnik IFC nie otworzył modelu.');
 try{const report=inspectIfc(api,W,model,pre);return {model,report};}catch(e){api.CloseModel(model);throw e;}
}
