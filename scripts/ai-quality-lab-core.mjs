// Compare exported, human-verified reference values with per-model results.
// No documents, private inputs or synthetic scores are transmitted to providers.
export function evaluateBenchmark(cases) {
  if (!Array.isArray(cases) || !cases.length) throw new Error("Brak zweryfikowanych przypadków.");
  const byModel = new Map();
  const seen = new Set();
  for (const row of cases) {
    if (!row || typeof row.documentId !== "string" || !row.documentId.trim() || typeof row.model !== "string" || !row.model.trim() || row.humanVerified !== true || !row.expected || typeof row.expected !== "object" || Array.isArray(row.expected) || !row.actual || typeof row.actual !== "object" || Array.isArray(row.actual)) throw new Error("Nieprawidłowy lub niezweryfikowany przypadek.");
    const key=JSON.stringify([row.documentId,row.model]);
    if(seen.has(key))throw new Error("Powtórzony dokument/model.");
    seen.add(key);
    const stats=byModel.get(row.model)??{documents:0,fields:0,correct:0,missing:0,extra:0,review:0,reviewMeasured:0,latencyMs:[],cost:0,costMeasured:0};
    const keys=Object.keys(row.expected);
    if(!keys.length)throw new Error("Pusta lista pól referencyjnych.");
    stats.documents++;stats.fields+=keys.length;
    for(const field of keys){
      if(!Object.hasOwn(row.actual,field)||row.actual[field]===null||row.actual[field]===""){stats.missing++;continue;}
      if(JSON.stringify(row.actual[field])===JSON.stringify(row.expected[field]))stats.correct++;
    }
    stats.extra+=Object.keys(row.actual).filter(field=>!Object.hasOwn(row.expected,field)).length;
    if(typeof row.requiresHuman==="boolean"){stats.reviewMeasured++;if(row.requiresHuman)stats.review++;}
    if(typeof row.latencyMs==="number"&&Number.isFinite(row.latencyMs)&&row.latencyMs>=0)stats.latencyMs.push(row.latencyMs);
    if(typeof row.costPln==="number"&&Number.isFinite(row.costPln)&&row.costPln>=0){stats.cost+=row.costPln;stats.costMeasured++;}
    byModel.set(row.model,stats);
  }
  return [...byModel.entries()].map(([model,s])=>({model,documents:s.documents,referenceFields:s.fields,correctFields:s.correct,missingFields:s.missing,extraFields:s.extra,fieldAccuracy:s.correct/s.fields,requiresHumanRate:s.reviewMeasured===s.documents?s.review/s.documents:null,averageLatencyMs:s.latencyMs.length===s.documents?s.latencyMs.reduce((a,b)=>a+b,0)/s.documents:null,totalCostPln:s.costMeasured===s.documents?s.cost:null,minimum100DocumentsMet:s.documents>=100}));
}
