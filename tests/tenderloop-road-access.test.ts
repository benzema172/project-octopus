import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import manifestData from '../public/tender-road-v1/manifest.json';
import {buildRoadIndex,roadEstimate,type RoadManifest} from '../lib/tenders/road-index';
import {roadCandidates,compareRoadSites} from '../components/company/tender-road-view';
const manifest=manifestData as RoadManifest;
const rows=manifest.parts.flatMap(p=>{const data=readFileSync(new URL('../public/tender-road-v1/'+p.name,import.meta.url));if(createHash('sha256').update(data).digest('hex')!==p.sha256)throw Error('Incorrect checksum');return JSON.parse(data.toString('utf8'));});
const index=buildRoadIndex(manifest,rows);
const profile={center_lat:52.808,center_lon:17.199,radius_km:60};
const site={id:'case',title:'Synthetic case',work_location:'Łekno',latitude:52.841,longitude:17.309,location_accuracy_km:.1,location_review_status:'located',location_review_source:'test public locality source'};
describe('TenderLoop V121 OSM road index',()=>{
 it('loads real source version, hashes and bounded geometry',()=>{
  expect(manifest.source.map(s=>s.region)).toEqual(['wielkopolskie','kujawsko-pomorskie','zachodniopomorskie']);expect(manifest.rows).toBeGreaterThan(1000);expect(manifest.graphEdges).toBeGreaterThan(manifest.graphNodes);expect(manifest.originSnapM).toBeLessThanOrEqual(250);expect(manifest.restrictionNodes).toBeGreaterThan(0);expect(rows.length).toBe(manifest.rows);
 });
 it('gives real public locality road distance, not a straight-line multiplier',()=>{
  const a=roadEstimate(index,52.841,17.309),b=roadEstimate(index,52.674,17.161);expect(a).not.toBeNull();expect(b).not.toBeNull();expect(a!.km).toBeGreaterThan(7.5);expect(a!.km).toBeLessThan(20);expect(b!.km).toBeGreaterThan(14);expect(b!.km).toBeLessThan(35);expect(a!.minutes).toBeGreaterThan(0);expect(a!.destinationSnapM).toBeLessThanOrEqual(300);expect(a!.nodeId).not.toBe(b!.nodeId);
 });
 it('refuses outside and invalid coordinates; no invented fallback',()=>{
  expect(roadEstimate(index,53.8,17.2)).toBeNull();expect(roadEstimate(index,NaN,17)).toBeNull();const empty={...index,grid:new Map()};expect(roadEstimate(empty,52.841,17.309)).toBeNull();
 });
 it('rejects duplicate and invalid packed rows',()=>{
  const m={...manifest,rows:2,parts:[{...manifest.parts[0],rows:2}]};expect(()=>buildRoadIndex(m,[rows[0],rows[0]])).toThrow();expect(()=>buildRoadIndex(m,[[5200000,1700000,-1,100,1],rows[0]])).toThrow();
 });
 it('strictly separates confirmed worksite from HQ, uncertain boundary, wrong centre',()=>{
  const selection=roadCandidates([site,{...site,id:'unknown',location_review_status:'pending'},{...site,id:'no-source',location_review_source:null},{...site,id:'border',latitude:53.33,longitude:17.199,location_accuracy_km:5},{...site,id:'area',location_review_status:'area'}],profile);
  expect(selection.candidates.map(c=>c.tenderId)).toEqual(['case']);expect(selection.skipped).toBe(4);expect(roadCandidates([site],{...profile,center_lat:52.0}).wrongCenter).toBe(true);expect(roadCandidates([site],{...profile,radius_km:4}).candidates).toHaveLength(0);
 });
 it('keeps individual sites and sorts only real results, no estimate for outside',()=>{
  const multi={...site,id:'multi',location_review_status:'multi_site',worksite_set:{completeness:'partial' as const,expected_count:3,unresolved:['outside'],points:[{label:'Łekno',latitude:52.841,longitude:17.309,accuracy_km:.1,simc:'1',registry:'public',source:'public worksite'},{label:'Skoki',latitude:52.674,longitude:17.161,accuracy_km:.1,simc:'2',registry:'public',source:'public worksite'},{label:'outside',latitude:54,longitude:17,accuracy_km:.1,simc:'3',registry:'public',source:'public worksite'}]}};
  const s=roadCandidates([multi],profile);expect(s.candidates).toHaveLength(2);expect(s.skipped).toBe(1);const compared=compareRoadSites(s.candidates,index,'distance');expect(compared.map(c=>c.label)).toEqual(['Łekno','Skoki']);expect(compared.every(c=>c.estimate)).toBe(true);
 });
});
