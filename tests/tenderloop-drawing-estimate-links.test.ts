import {describe,it,expect} from 'vitest';
import {validateDrawingLabels,drawingEstimateIndex,buildDrawingMatcher,canCompareQuantity,upsertDrawingEvidence,reverseDrawingEvidence,findProjectPassages,guardedProjectAiPassages,type DrawingPageEvidence} from '../lib/tenders/drawing-estimate-links';
import type {EstimateRow,EstimateInput} from '../lib/tenders/estimates';
const geometry={width:1000,height:500,originalWidth:500,originalHeight:250};
const label={text:'Płytki podłogowe',start:0,end:16,x:10,y:15,w:100,h:20};
const row=(id:string,label:string,overrides:Partial<EstimateRow>={}):EstimateRow=>({id,label,reference:'KNR '+id,unit:'m2',quantity:28,source:'boq',applies_to:['boq','full'],material:60,labor_hours:1,equipment:2,transport:1,disposal:0,other:0,pricing_state:'confirmed',...overrides});
const input:EstimateInput={revision:3,labor_rate:30,overhead:20,profit:10,rows:[
 row('a','Ułożenie płytek podłogowych gres'),row('b','Płytki ścienne'),row('c','Rozbiórka płytek podłogowych'),row('d','Płytki ceramiczne',{pricing_state:'pending'}),
 row('e','Przygotowanie podłoża pod posadzki'),row('f','Panele podłogowe'),row('g','Rury DN100',{unit:'m'}),row('h','Rury DN150',{unit:'m'}),
 row('i','Panele fotowoltaiczne'),row('j','Podłoga z wykładziny',{reference:'Legenda P-01'})
]};
describe('drawing to estimate evidence',()=>{
 it('validates bounded ordered character geometry and refuses malformed data',()=>{
  expect(validateDrawingLabels({status:'ready',labels:[label]},geometry).status).toBe('ready');
  expect(validateDrawingLabels({status:'ready',labels:[{...label,x:990}]},geometry).status).toBe('unavailable');
  expect(validateDrawingLabels({status:'ready',labels:[label,label]},geometry).status).toBe('unavailable');
  expect(validateDrawingLabels({status:'empty',labels:[label]},geometry).status).toBe('unavailable');
 });
 it('matches explicit context, rejects wall and demolition, labels related layers and unpriced rows',()=>{
  const idx=drawingEstimateIndex(input),matches=buildDrawingMatcher(idx)('Płytki podłogowe');
  expect(idx.valid).toBe(true);
  expect(matches.map(m=>[m.row.id,m.kind])).toEqual([['a','material_context'],['d','material_uncertain'],['e','related_layer']]);
  expect(matches[0].row.unitCost).toBe(93);expect(matches[0].row.lineCost).toBe(2604);
  expect(matches[1].row.unitCost).toBeNull();
 });
 it('does not imply unknown floor/wall or unrelated solar panel and respects explicit technical conflict',()=>{
  const match=buildDrawingMatcher(drawingEstimateIndex(input));
  expect(match('Płytki').map(x=>x.kind)).toEqual(['material_uncertain','material_uncertain','material_uncertain']);
  expect(match('Panele podłogowe').map(x=>x.row.id)).toEqual(['f','e']);
  expect(match('Rury DN100','m').map(x=>x.row.id)).toEqual(['g']);
  expect(match('Rury DN100','m²')).toEqual([]);
  expect(match('P-01').map(x=>x.row.id)).toEqual(['j']);
 });
 it('invalid snapshots and duplicate row IDs cannot provide a price',()=>{
  expect(drawingEstimateIndex({...input,rows:[input.rows[0],input.rows[0]]}).valid).toBe(false);
  expect(drawingEstimateIndex({...input,revision:0}).valid).toBe(false);
 });
 it('allows arithmetic comparison only with explicit whole-scope review and same unit',()=>{
  const r=drawingEstimateIndex(input).rows[0];
  expect(canCompareQuantity(r,'m²',25,false)).toBe(false);
  expect(canCompareQuantity(r,'m',25,true)).toBe(false);
  expect(canCompareQuantity(r,'m²',25,true)).toBe(true);
 });
 it('uses the SAME exact drawing map in reverse and refuses revision/document/row change',()=>{
  const idx=drawingEstimateIndex(input),r=idx.rows[0],matches=buildDrawingMatcher(idx)(label.text);
  const p:DrawingPageEvidence={documentKey:'v1',revision:3,sha256:'a'.repeat(64),name:'rzut.pdf',page:1,total:1,geometry,blob:new Blob(),labels:[{label,matches}]};
  expect(reverseDrawingEvidence([p],r,3,'v1')).toHaveLength(1);
  expect(reverseDrawingEvidence([p],r,4,'v1')).toHaveLength(0);
  expect(reverseDrawingEvidence([p],r,3,'v2')).toHaveLength(0);
  expect(reverseDrawingEvidence([p],{...r,quantity:30},3,'v1')).toHaveLength(0);
  expect(upsertDrawingEvidence([p],{...p,revision:4})).toHaveLength(1);
  expect(upsertDrawingEvidence(Array.from({length:8},(_,i)=>({...p,page:i+1})),{...p,page:9})).toHaveLength(8);
 });
 it('guards independent AI project candidates before retrieval, preserves exact source and reports bounds',()=>{
  const base=drawingEstimateIndex(input).rows[0],r={...base,label:'Ułożenie płytek gresowych na posadzce grubości 8 mm',unit:'m2'};
  const common={documentId:'doc',title:'Projekt techniczny',version:2,sourceUrl:'https://example.test/project',offset:25,pageLabel:4};
  const p=(id:string,quote:string,title=common.title)=>({...common,id,quote,title});
  const selected=guardedProjectAiPassages(r,[p('1','Posadzka ceramiczna 8 mm, 25 m².'),p('2','Ściana z płytek ceramicznych 8 mm.'),p('3','Rozbiórka gresu na posadzce 8 mm.'),p('4','Posadzka gresowa 12 mm.'),p('5','Nie obejmuje układania płytek.'),p('6','Posadzka z paneli 8 mm.'),p('7','Pozycja 24 m3 gresu.'),p('8','Posadzka gresowa 8 mm.','Przedmiar robót')]);
  expect(selected.passages.map(p=>p.id)).toEqual(['1']);expect(selected.passages[0]).toMatchObject({quote:'Posadzka ceramiczna 8 mm, 25 m².',version:2,pageLabel:4,offset:25});expect(selected.excluded).toBe(7);
  const many=guardedProjectAiPassages(r,Array.from({length:105},(_,i)=>({...common,id:String(i),offset:i,quote:'Posadzka ceramiczna 8 mm, 25 m².'})));expect(many.eligible).toBe(105);expect(many.passages).toHaveLength(100);expect(many.partial).toBe(true);
  expect(guardedProjectAiPassages({...r,quantity:-1},[p('1','Posadzka ceramiczna 8 mm.')]).passages).toEqual([]);
 });
 it('refuses unrelated sanitary fragments for a paving position even when dimensions are absent',()=>{
  const base=drawingEstimateIndex(input).rows[0],r={...base,label:'Nawierzchnie z kostki brukowej betonowej o grubości 8 cm grafitowej',unit:'m2'};
  const common={documentId:'doc',title:'Projekt techniczny',version:2,sourceUrl:null,offset:25,pageLabel:4};
  const p=(id:string,quote:string)=>({...common,id,quote});
  expect(guardedProjectAiPassages(r,[p('1','Płukanie i dezynfekcja sieci wodociągowej po zakończeniu budowy.'),p('2','Roboty ziemne: odwodnienie wykopów i zagęszczanie gruntu.'),p('3','Nawierzchnia z elementów prefabrykowanych grafitowych grubości 8 cm, 20 m².'),p('4','Ułożenie kostki brukowej betonowej 8 cm.')]).passages.map(x=>x.id)).toEqual(['3','4']);
 });
 it('reverse quotes preserve exact passage and reject contrary surface',()=>{
  const r=drawingEstimateIndex(input).rows[0],common={documentId:'doc',title:'Projekt',version:2,sourceUrl:null,offset:25,pageLabel:4};
  const get=findProjectPassages(r,[{...common,id:'1',quote:'Posadzki: płytki gresowe w korytarzu.'},{...common,id:'2',quote:'Ściany: płytki ceramiczne.'},{...common,id:'3',quote:'Rozbiórka płytek podłogowych.'}]);
  expect(get.map(x=>x.passage.id)).toEqual(['1']);expect(get[0].passage).toMatchObject({pageLabel:4,offset:25,version:2});
 });
});
