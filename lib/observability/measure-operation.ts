import { operationalLog } from "@/lib/observability/server-logger";
export async function measureOperation<T>(module: string, action: string, workspaceId: string, operation: () => Promise<T>): Promise<T> {
  const start = performance.now();
  let success = false;
  try { const result = await operation(); success = true; return result; }
  finally { operationalLog(success?"info":"warn",{event:"operation.timing",module,action,workspaceId,durationMs:performance.now()-start,status:success?"success":"failed"}); }
}
