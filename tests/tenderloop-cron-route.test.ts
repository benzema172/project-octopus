import { afterEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ env: vi.fn(), service: vi.fn(), fetchFeeds: vi.fn(), scan: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenders/cron", () => import("../lib/tenders/cron"));
vi.mock("@/lib/env", () => ({ getOptionalEnv: mock.env }));
vi.mock("@/lib/supabase/service", () => ({ createServiceSupabaseClient: mock.service }));
vi.mock("@/lib/tenders/scanner", () => ({ fetchTenderFeeds: mock.fetchFeeds }));
vi.mock("@/lib/tenders/run-scan", () => ({ runTenderScan: mock.scan }));

import { GET as summer } from "../app/api/cron/tenderloop-summer/route";
import { GET as winter } from "../app/api/cron/tenderloop-winter/route";

describe("TenderLoop production cron entry points", () => {
  afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });
  it.each([summer,winter])("requires the configured CRON_SECRET before any DB access", async (handler) => {
    mock.env.mockReturnValue("synthetic-secret");
    for (const authorization of ["", "Bearer wrong", "Bearer xxxxxxxxxxxxxxxx"]) {
      expect((await handler(new Request("https://tender.test/cron",{headers:{authorization}}))).status).toBe(401);
    }
    mock.env.mockReturnValue(undefined);
    expect((await handler(new Request("https://tender.test/cron",{headers:{authorization:"Bearer synthetic-secret"}}))).status).toBe(401);
    expect(mock.service).not.toHaveBeenCalled();
    expect(mock.fetchFeeds).not.toHaveBeenCalled();
  });
  it("skips a valid invocation outside the Warsaw hour without touching the service", async () => {
    vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-22T18:45:00Z"));
    mock.env.mockReturnValue("synthetic-secret");
    const result=await summer(new Request("https://tender.test/cron",{headers:{authorization:"Bearer synthetic-secret"}}));
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ok:true,skipped:expect.any(String)});
    expect(mock.service).not.toHaveBeenCalled();
  });
});
