#!/usr/bin/env python3
"""Build small server-only PRNG registry from GUGiK official XLSX archive.
Download once: https://opendata.geoportal.gov.pl/prng/PRNG_MIEJSCOWOSCI_XLSX.zip
Usage: python scripts/prng/build_registry.py /path/to/PRNG_MIEJSCOWOSCI_XLSX.zip
Source data are freely available for any use (GUGiK Geoportal PRNG data page).
Export stays in source registry; generated source stores public place data only.
"""
import argparse, base64, gzip, hashlib, io, json, math, re, unicodedata, zipfile
from collections import defaultdict
from pathlib import Path
import openpyxl
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'lib/tenders/prng-data'
SOURCE='https://opendata.geoportal.gov.pl/prng/PRNG_MIEJSCOWOSCI_XLSX.zip'
LICENCE='https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-nazw-geograficznych-prng/'
CENTER=(52.808,17.199); RADIUS=180  # 150km product search limit + margin
PRIMARY={'miasto','wieś','osada','kolonia','przysiółek','osada leśna'}
PROVINCES=['dolnośląskie','kujawsko-pomorskie','lubelskie','lubuskie','łódzkie','małopolskie','mazowieckie','opolskie','podkarpackie','podlaskie','pomorskie','śląskie','świętokrzyskie','warmińsko-mazurskie','wielkopolskie','zachodniopomorskie']

def fold(s):
 return ' '.join(unicodedata.normalize('NFD',s.lower().replace('ł','l')).encode('ascii','ignore').decode().replace('–','-').replace('-', ' ').split())

def distance(lat,lon):
 a,b=math.radians(lat),math.radians(CENTER[0]); dlat=a-b; dlon=math.radians(lon-CENTER[1]);
 return 6371*2*math.asin(math.sqrt(math.sin(dlat/2)**2+math.cos(a)*math.cos(b)*math.sin(dlon/2)**2))

def coord(s):
 if not isinstance(s,str): return None
 m=re.fullmatch(r'\s*(\d{1,2})°(\d{1,2})[\'′](\d{1,2}(?:[.,]\d+)?)\s*["″]\s+(\d{1,2})°(\d{1,2})[\'′](\d{1,2}(?:[.,]\d+)?)\s*["″]\s*',s)
 if not m:return None
 v=[float(x.replace(',','.')) for x in m.groups()]
 lat,lon=v[0]+v[1]/60+v[2]/3600,v[3]+v[4]/60+v[5]/3600
 return (round(lat,5),round(lon,5)) if 48.9<=lat<=55 and 14<=lon<=25 else None

IRREGULAR={'białystok':['białymstoku'],'nowy dwór':['nowym dworze'],'bielsko-biała':['bielsku-białej'],'łódź':['łodzi'],'poznań':['poznaniu'],'gniezno':['gnieźnie'],'rogoźno':['rogoźnie'],'łekno':['łeknie'],'przerzeczyn-zdrój':['przerzeczynie zdroju'],'murowana goślina':['murowanej goślinie'],'nakło nad notecią':['nakle nad notecią'],'piła':['pile'],'swarzędz':['swarzędzu'],'kłecko':['kłecku'],'wągrowiec':['wągrowcu'],'szamocin':['szamocinie'],'mieścisko':['mieścisku'],'budzyń':['budzyniu'],'kcynia':['kcyni'],'gołańcz':['gołańczy'],'żnin':['żninie'],'trzcianka':['trzciance'],'czarnków':['czarnkowie'],'łabiszyn':['łabiszynie'],'gdańsk':['gdańsku'],'włocławek':['włocławku'],'kędzierzyn-koźle':['kędzierzynie-koźlu'],'wola':['woli'],'wieś':['wsi'],'dwór':['dworze'],'góra':['górze'],'las':['lesie'],'dół':['dole'],'lublin':['lublinie'],'wrocław':['wrocławiu'],'kalisz':['kaliszu'],'kraków':['krakowie'],'łeba':['łebie'],'bydgoszcz':['bydgoszczy']}

def locative(word,adjective=False):
 w=word.lower(); known=IRREGULAR.get(w,[])
 # Generate conservative spelling alternants. They only become a point if
 # the resulting exact national alias is unique after source qualifiers.
 rules=[('iów','iowie'),('ów','owie'),('iec','cu'),('eń','eniu'),('ń','niu'),('ek','ku'),('sk','sku'),('ck','cku'),('rz','rzu'),('cz','czu'),('sz','szu'),('dz','dzu'),('ż','żu'),('ć','ciu'),('ść','ści'),('ź','dzi'),('ł','le'),('r','rze'),('t','cie'),('d','dzie'),('b','bie'),('p','pie'),('f','fie'),('m','mie'),('w','wie'),('s','sie'),('z','zie'),('n','nie'),('l','lu'),('k','ku'),('g','gu'),('c','cu'),('j','ju'),('ch','chu'),('h','hu')]
 if w.endswith(('ski','cki')):return [w+'m']+known
 if w.endswith(('ska','cka')):return [w[:-1]+'iej']+known
 if w.endswith(('skie','ckie')):return [w[:-1]+'m']+known
 if adjective:
  if w.endswith('a'):return [w[:-1]+'ej']+known
  if w.endswith('y'):return [w+'m']+known
  if w.endswith('i'):return [w+'m']+known
  if w.endswith('e'):return [w[:-1]+'ym',w[:-1]+'im']+known
 if w.endswith(('ice','yce','ce')):return [w[:-1]+'ach']+known
 if w.endswith(('sko','cko','ko')):return [w[:-1]+'u']+known
 if w.endswith('o'):return [w[:-1]+'ie',w[:-1]+'u']+known
 if w.endswith('a'):
  for ending,replacement in [('ka','ce'),('ga','dze'),('cha','sze'),('ha','że'),('ra','rze'),('ła','le'),('na','nie'),('ta','cie'),('da','dzie'),('ca','cy'),('sza','szy'),('cza','czy'),('ża','ży'),('ia','ii'),('la','li')]:
   if w.endswith(ending):return [w[:-len(ending)]+replacement]+known
  return [w[:-1]+'ie',w[:-1]+'i']+known
 if w.endswith(('y','i')):return [w[:-1]+'ach']+known
 if w.endswith('e'):return [w[:-1]+'ach',w[:-1]+'em',w[:-1]+'ym']+known
 for ending,replacement in rules:
  if w.endswith(ending):return [w[:-len(ending)]+replacement]+known
 return known

def genitive(name, gen):
 if not gen:return []
 gen=gen.strip();name=name.lower()
 if not gen.startswith('-'):
  return [gen] if re.fullmatch(r'[\w -]+',gen) else []
 suffix=gen[1:].lower(); n=name.split()[0]; suffix_word=suffix.split()[0]
 # Registry abbreviation: '-wca' (Wągrowiec), '-kowa' (Pruszków), '-na' (Łekno).
 # Match initial character only when present in the final 8 characters.
 i=n.rfind(suffix_word[:1],max(1,len(n)-8))
 return [n[:i]+suffix] if i>=1 else []

def variants(name,gen):
 name=name.lower(); words=name.replace('-', ' ').split(); vs={fold(name)}
 if len(words)==1: vs.update(fold(x) for x in locative(words[0]))
 elif len(words)<=6:
  if any(w in ('nad','pod','koło','przy','na') for w in words[1:]):
   vs.update(fold(a+' '+' '.join(words[1:])) for a in locative(words[0]))
  else:
   # first word adjectival; hyphenated compound usually has two independent nouns.
   import itertools
   groups=[locative(w,adjective=(i<len(words)-1 and '-' not in name)) or [w] for i,w in enumerate(words)]
   if math.prod(len(g) for g in groups)<=20:vs.update(fold(' '.join(t)) for t in itertools.product(*groups))
 vs.update(fold(x) for x in IRREGULAR.get(name,[])); vs.update(fold(x) for x in genitive(name,gen))
 return {x for x in vs if x and len(x)<=100}

def build(path):
 with zipfile.ZipFile(path) as z:
  data=z.read(next(n for n in z.namelist() if n.endswith('MIEJSCOWOSCI_XLSX.xlsx')))
  export_name=next(n for n in z.namelist() if n.startswith('Export danych PRNG'))
  export_date=re.search(r'\d{4}-\d{2}-\d{2}',export_name).group(0)
 wb=openpyxl.load_workbook(io.BytesIO(data),read_only=True,data_only=True).active
 rows=[]; active=0; base_aliases=set(); base_count=0; base_ids=set(); terc={}
 # include all official names in collision computation, even missing coordinates
 for i,r in enumerate(wb.values):
  if i==0: assert r[2]=='nazwa główna' and r[14]=='identyfikator zewnętrzny' and r[19]=='współrzędne geograficzne'; continue
  if r[7]!='urzędowa' or r[13]!='TERYT (SIMC)':continue
  name,gen,kind,simc=r[2],r[5],r[9],str(r[14] or '').zfill(7)
  if not name or not re.fullmatch(r'\d{7}',simc): continue
  p=coord(r[19]); prov=str(r[32] or ''); county=str(r[33] or ''); commune=re.sub(r'-gmina .*$', '',str(r[34] or '')); aliases=variants(name,gen)
  code=str(r[35] or "").zfill(7)
  if re.fullmatch(r"\d{7}",code) and prov and county and commune:
   val=(prov,county,commune)
   if code in terc and terc[code]!=val:raise ValueError(f"TERC collision {code}")
   terc[code]=val
  row=(name,simc,kind,prov,county,commune,p[0] if p else None,p[1] if p else None,sorted(aliases))
  active+=1
  base=kind=='miasto' or bool(p and (kind in PRIMARY and distance(*p)<=RADIUS or distance(*p)<=65))
  if base:base_aliases.update(aliases);base_count+=1;base_ids.add(simc)
  rows.append(row)
 # Retain exact representative coordinates for all nationwide cities and
 # the local primary subset (plus nearby smaller localities). Count omitted
 # national homonyms/grammar collisions per alias and province bitmask so a
 # local-only subset can never falsely assert uniqueness. Any unexcluded
 # omitted candidate forces a registry lookup or human review.
 blockers=defaultdict(lambda:[0,0,set()]);packed=[]
 for r in rows:
  aa=[a for a in r[8] if a in base_aliases]
  if r[1] in base_ids:packed.append([*r[:8],aa])
  else:
   for a in aa:
    blockers[a][0]+=1
    blockers[a][1]|=1<<(PROVINCES.index(r[3]) if r[3] in PROVINCES else 16)
    blockers[a][2].add(fold(r[4]) if r[4] else '')
 # deduplicate exact SIMC rows (multiple records for same locality are rejected below)
 seen={}; ambiguous_ids=set()
 for r in packed:
  key=r[1]
  if key in seen and seen[key]!=r:ambiguous_ids.add(key)
  else:seen[key]=r
 if ambiguous_ids:raise ValueError(f'non-unique SIMC official rows {len(ambiguous_ids)}')
 packed=sorted(seen.values(),key=lambda x:x[1]); OUT.mkdir(exist_ok=True)
 # separate compressed chunks, each independently auditable/transferable
 chunk_size=1250
 for old in OUT.glob('chunk-*.ts'):old.unlink()
 files=[]
 for n,i in enumerate(range(0,len(packed),chunk_size)):
  raw=json.dumps(packed[i:i+chunk_size],ensure_ascii=False,separators=(',',':')).encode()
  gz=gzip.compress(raw,compresslevel=9,mtime=0); b64=base64.b64encode(gz).decode(); fn=f'chunk-{n:03}.ts'; files.append(fn)
  (OUT/fn).write_text('// Generated public GUGiK PRNG subset; see scripts/prng/build_registry.py.\nexport default '+json.dumps(b64)+';\n')
 county_names=sorted(set(c for x in blockers.values() for c in x[2]));county_codes={c:i for i,c in enumerate(county_names)}
 bitems=sorted([[a,x[0],x[1],sorted(county_codes[c] for c in x[2])] for a,x in blockers.items()]); bfiles=[]
 for old in OUT.glob('blockers-*.ts'):old.unlink()
 for n,i in enumerate(range(0,len(bitems),4000)):
  raw=json.dumps(bitems[i:i+4000],ensure_ascii=False,separators=(',',':')).encode(); b64=base64.b64encode(gzip.compress(raw,compresslevel=9,mtime=0)).decode();fn=f'blockers-{n:03}.ts';bfiles.append(fn)
  (OUT/fn).write_text('// Generated public GUGiK PRNG national collision summary.\nexport default '+json.dumps(b64)+';\n')
 metadata={'source':SOURCE,'licence':LICENCE,'exportDate':export_date,'sourceZipSha256':hashlib.sha256(path.read_bytes()).hexdigest(),'nationalRows':active,'baseRows':base_count,'registryRows':len(packed),'aliasCount':len(base_aliases),'blockedAliases':len(blockers),'center':list(CENTER),'radiusKm':RADIUS,'nearbyAllKindsKm':65,'chunks':len(files),'collisionChunks':len(bfiles)}
 (OUT/'terc.ts').write_text('// Generated official PRNG commune code index.\nexport default '+json.dumps(base64.b64encode(gzip.compress(json.dumps(terc,ensure_ascii=False,separators=(',',':')).encode(),compresslevel=9,mtime=0)).decode())+';\n')
 index='// Generated by scripts/prng/build_registry.py. Do not edit.\n'+''.join(f'import c{n} from "./{fn[:-3]}";\n' for n,fn in enumerate(files))+''.join(f'import b{n} from "./{fn[:-3]}";\n' for n,fn in enumerate(bfiles))+'export const PRNG_METADATA='+json.dumps(metadata,ensure_ascii=False,separators=(',',':'))+' as const;\nexport const PRNG_PROVINCES='+json.dumps(PROVINCES,ensure_ascii=False)+' as const;\nexport const PRNG_COUNTIES='+json.dumps(county_names,ensure_ascii=False)+' as const;\nexport const PRNG_BLOCKERS=['+','.join(f'b{n}' for n in range(len(bfiles)))+'];\nexport default ['+','.join(f'c{n}' for n in range(len(files)))+'];\n'
 (OUT/'index.ts').write_text(index)
 files+=bfiles
 print(json.dumps(metadata,ensure_ascii=False,indent=2)); print('encoded bytes',sum((OUT/x).stat().st_size for x in files))
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('archive',type=Path);build(p.parse_args().archive)
