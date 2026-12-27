#!/usr/bin/env python3
"""Reproducible ODbL fixed-origin passenger-car road estimate index.
Requires pyosmium; use only the three dated public Geofabrik extracts documented
in public/tender-road-v1/README.md. Never reads procurement or private data.
"""
import collections, hashlib, heapq, json, math, pathlib, sys
import osmium
ORIGIN=(52.808,17.199)
BUFFER_KM=85
RADIUS_KM=61 # tiny snap buffer, admission remains <=60km
SPEED={'motorway':100,'motorway_link':40,'trunk':80,'trunk_link':40,'primary':65,'primary_link':35,'secondary':55,'secondary_link':30,'tertiary':45,'tertiary_link':25,'unclassified':40,'residential':25,'living_street':15}
ALLOWED={'yes','designated','permissive'}
def metres(a,b):
    p,q=math.radians(a[0]),math.radians(b[0]); h=math.sin((q-p)/2)**2+math.cos(p)*math.cos(q)*math.sin(math.radians(b[1]-a[1])/2)**2
    return 12742000*math.asin(math.sqrt(min(1,h)))
def usable(tags):
    access=next((tags[k] for k in ('motorcar','motor_vehicle','vehicle','access') if k in tags),'yes')
    return access in ALLOWED and not any(k.startswith(('access:conditional','vehicle:conditional','motor_vehicle:conditional','motorcar:conditional','oneway:conditional','maxspeed:conditional')) for k in tags)
class Extract(osmium.SimpleHandler):
    def __init__(self):
        super().__init__();self.coords={};self.ways={};self.restrictions={};self.block_nodes=set()
    def node(self,n):
        if not len(n.tags) or not n.location.valid():return
        p=(n.location.lat,n.location.lon)
        if abs(p[0]-ORIGIN[0])>.8 or abs(p[1]-ORIGIN[1])>1.4 or metres(ORIGIN,p)>BUFFER_KM*1000:return
        t=dict(n.tags)
        if (t.get('barrier','no')!='no' and not any(t.get(k) in ALLOWED for k in ('motorcar','motor_vehicle'))) or t.get('ford','no')!='no' or not usable(t):self.block_nodes.add(n.id)
    def way(self,w):
        t=dict(w.tags);kind=t.get('highway')
        if kind not in SPEED or not usable(t) or t.get('area')=='yes' or t.get('ford','no')!='no' or any(k.startswith(('motorcar:','motor_vehicle:','vehicle:','access:','oneway:')) for k in t):return
        oneway=t.get('oneway','yes' if t.get('junction') in ('roundabout','circular') or kind=='motorway' else 'no')
        if oneway not in ('yes','1','true','no','0','false','-1'):return
        speed=SPEED[kind]
        if 'maxspeed' in t:
            try:
                x=float(t['maxspeed']);speed=min(speed,x)
                if not 5<=speed<=140:return
            except ValueError:
                # conservative default for unknown/symbolic limits, not live speed
                speed=min(speed,20)
        for k in ('maxspeed:forward','maxspeed:backward'):
            if k in t:
                try:speed=min(speed,float(t[k]))
                except ValueError:speed=min(speed,20)
        if not 5<=speed<=140:return
        if t.get('surface') in ('unpaved','gravel','ground','dirt','sand','mud','compacted','fine_gravel','cobblestone','sett'):speed=min(speed,20)
        rows=[]
        for n in w.nodes:
            p=(n.lat,n.lon) if n.location.valid() else None
            if p is not None and abs(p[0]-ORIGIN[0])<=.8 and abs(p[1]-ORIGIN[1])<=1.4 and metres(ORIGIN,p)<=BUFFER_KM*1000:
                self.coords[n.ref]=p;rows.append(n.ref)
            else:rows.append(None)
        if not any(a is not None and b is not None for a,b in zip(rows,rows[1:])):return
        val=(kind,speed,oneway,tuple(rows))
        old=self.ways.get(w.id)
        if old is not None and old!=val:
            # Never fuse partial or conflicting versions. Exclude conservatively.
            self.ways[w.id]=False
        else:self.ways[w.id]=val
    def relation(self,r):
        t=dict(r.tags)
        if not t.get('type','').startswith('restriction'):return
        if set(t.get('except','').replace(' ','').split(';')) & {'motorcar','motor_vehicle','vehicle'}:return
        typ=t.get('restriction:motorcar',t.get('restriction:motor_vehicle',t.get('restriction','')))
        if any('conditional' in k and k.startswith('restriction') for k in t):typ='unsupported-conditional'
        members=tuple((m.type,m.ref,m.role) for m in r.members)
        self.restrictions[r.id]=(typ,members)
def graph(ex):
    blocked_ways=set(); rules=collections.defaultdict(list);unsupported=0
    for typ,mem in ex.restrictions.values():
        f=[ref for k,ref,role in mem if k=='w' and role=='from'];t=[ref for k,ref,role in mem if k=='w' and role=='to'];v=[(k,ref) for k,ref,role in mem if role=='via']
        if not any(i in ex.ways for i in f+t+[ref for k,ref in v if k=='w']):continue
        if len(f)==len(t)==len(v)==1 and v[0][0]=='n' and typ.startswith(('no_','only_')) and '@' not in typ:
            rules[v[0][1]].append((f[0],t[0],typ.startswith('only_')))
        else:
            unsupported+=1
            # Via-way/ambiguous/conditional restriction: conservatively omit its
            # via way/node, or from/to ways when the via is not explicit.
            for k,ref in v:
                if k=='n':ex.block_nodes.add(ref)
                elif k=='w':blocked_ways.add(ref)
            if not v:blocked_ways.update(f+t)
    adj=collections.defaultdict(list);snap=set()
    for wid,val in sorted(ex.ways.items()):
        if not val or wid in blocked_ways:continue
        kind,speed,oneway,refs=val
        for a,b in zip(refs,refs[1:]):
            if a is None or b is None or a==b or a in ex.block_nodes or b in ex.block_nodes:continue
            d=metres(ex.coords[a],ex.coords[b]);secs=d*3.6/speed
            if d<0.01:continue
            if oneway!='-1':adj[a].append((b,wid,d,secs))
            if oneway not in ('yes','1','true'):adj[b].append((a,wid,d,secs))
            if kind not in ('motorway','motorway_link','trunk','trunk_link'):
                snap.update((a,b))
    return adj,snap,rules,unsupported

def solve(adj,snap,rules,coords):
    origins=[n for n in snap if n in adj and n not in rules];start=min(origins,key=lambda n:(metres(ORIGIN,coords[n]),n));startgap=metres(ORIGIN,coords[start]);assert startgap<=250
    best={(start,0):(0.,0.)};q=[(0.,0.,start,0)];prev={};nd={}
    while q:
        secs,d,n,inc=heapq.heappop(q);key=(n,inc)
        if best.get(key)!=(secs,d):continue
        if n not in nd:nd[n]=(secs,d,key)
        for b,wid,dist,elapsed in adj.get(n,()):
            if any(frm==inc and ((only and wid!=to) or (not only and wid==to)) for frm,to,only in rules.get(n,())):continue
            k=(b,wid if b in rules else 0);val=(secs+elapsed,d+dist)
            if val<best.get(k,(float('inf'),float('inf'))):best[k]=val;prev[k]=(key,wid,dist,elapsed);heapq.heappush(q,(*val,*k))
    return start,startgap,nd,prev

def main():
    out=pathlib.Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True);ex=Extract();sources=[]
    for arg in sys.argv[2:]:
        p=pathlib.Path(arg);h=hashlib.file_digest(p.open('rb'),'sha256').hexdigest();header=osmium.io.Reader(str(p)).header();sources.append({'region':p.stem.split('.')[0],'sha256':h,'bytes':p.stat().st_size,'timestamp':header.get('osmosis_replication_timestamp')});ex.apply_file(str(p),locations=True,idx='sparse_mem_array');print('read',p.name,len(ex.coords),len(ex.ways),flush=True)
    adj,snap,rules,unsupported=graph(ex);start,gap,nd,prev=solve(adj,snap,rules,ex.coords);print('graph',len(adj),sum(map(len,adj.values())),len(nd),len(rules),unsupported,'start',start,gap,flush=True)
    # Sample actual accessible OSM road nodes, choosing the one closest to each
    # grid centre, never inventing connectors. Keep road route length/time only.
    cells={}
    for n in snap & nd.keys():
        p=ex.coords[n]
        if metres(ORIGIN,p)>RADIUS_KM*1000:continue
        a=math.floor(p[0]/.002);b=math.floor(p[1]/.0033);cell=(a,b)
        offset=metres(p,((a+.5)*.002,(b+.5)*.0033));candidate=(offset,n)
        if candidate<cells.get(cell,(float('inf'),0)):cells[cell]=candidate
    rows=[]
    for _,n in sorted(cells.values(),key=lambda x:x[1]):
        sec,d,_=nd[n];lat,lon=ex.coords[n];rows.append([round(lat*100000),round(lon*100000),round(d),round(sec),n])
    rows.sort();parts=[]
    for i in range(0,len(rows),1250):
        name=f'points-{i//1250:02}.json';raw=json.dumps(rows[i:i+1250],separators=(',',':'))+'\n';(out/name).write_text(raw);parts.append({'name':name,'rows':min(1250,len(rows)-i),'sha256':hashlib.sha256(raw.encode()).hexdigest()})
    meta={'version':'osm-2026-12-01-car-v1','origin':list(ORIGIN),'originNode':start,'originRoad':list(ex.coords[start]),'originSnapM':round(gap),'graphRadiusKm':BUFFER_KM,'sampleRadiusKm':RADIUS_KM,'rows':len(rows),'graphNodes':len(adj),'graphEdges':sum(map(len,adj.values())),'reachableNodes':len(nd),'restrictionNodes':len(rules),'unsupportedRestrictionsOmitted':unsupported,'source':sources,'parts':parts}
    (out/'manifest.json').write_text(json.dumps(meta,indent=2)+'\n')
    # Verify an actual reconstructed path in each public locality, using
    # exact OSM node ids and source edges; no private address or case fixture.
    for name,p in [('Łekno',(52.841,17.309)),('Gołańcz',(52.943,17.299)),('Skoki',(52.674,17.161)),('Wysoka',(53.180,17.084)),('Gniezno',(52.535,17.599)),('Poznań',(52.409,16.932))]:
        row=min(rows,key=lambda r:metres(p,(r[0]/100000,r[1]/100000)));n=row[4];secs,d,key=nd[n];edges=0;actual_d=actual_s=0.;last=key
        while last in prev:
            old,wid,dist,elapsed=prev[last];assert (last[0],wid,dist,elapsed) in adj[old[0]];assert not any(f==old[1] and ((only and wid!=t) or (not only and wid==t)) for f,t,only in rules.get(old[0],()));actual_d+=dist;actual_s+=elapsed;edges+=1;last=old
        assert last==(start,0) and abs(actual_d-d)<.01 and abs(actual_s-secs)<.01
        print(name,'node',n,'road km',round(d/1000,2),'minutes',round(secs/60,1),'snap m',round(metres(p,ex.coords[n])),'edges',edges,flush=True)
    print('samples',len(rows),'parts',len(parts),flush=True)
if __name__=='__main__':main()
