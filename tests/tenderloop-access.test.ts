import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { canTransitionTender, distanceKm, externalLink, questionDraftingAvailable, warsawSlot } from "../lib/tenders/policy";

describe("TenderLoop permissions and scheduling", () => {
  it("uses the correct Warsaw window in winter and summer", () => {
    expect(warsawSlot(new Date("2026-12-21T19:47Z"))).toEqual({ date: "2026-12-21", hour: 20 });
    expect(warsawSlot(new Date("2027-07-21T18:11Z"))).toEqual({ date: "2027-07-21", hour: 20 });
    expect(warsawSlot(new Date("2027-07-21T19:11Z")).hour).toBe(21);
  });
  it("requires the formal and detailed decisions before drafting", () => {
    expect(canTransitionTender("new","detailed")).toBe(false);
    expect(canTransitionTender("observed","formal")).toBe(true);
    expect(canTransitionTender("formal","detailed")).toBe(true);
    expect(questionDraftingAvailable("formal")).toBe(false);
    expect(questionDraftingAvailable("detailed")).toBe(true);
  });
  it("uses straight-line kilometers and only trustworthy protocols for links", () => {
    expect(distanceKm(52.808,17.199,52.808,17.199)).toBe(0);
    expect(distanceKm(52.808,17.199,52.464,17.601)).toBeGreaterThan(40);
    expect(externalLink("javascript:alert(1)")).toBeNull();
    expect(externalLink("https://a:b@example.com")).toBeNull();
    expect(externalLink("https://example.com")).toBe("https://example.com/");
  });
  it("denies direct client reads and blocks question evidence from another case", async () => {
    const db = new PGlite();
    const w="00000000-0000-4000-8000-000000000001", t1="00000000-0000-4000-8000-000000000002", t2="00000000-0000-4000-8000-000000000003", doc="00000000-0000-4000-8000-000000000004";
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
        create table workspaces(id uuid primary key);
        create function set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now(); return new; end$$;
        insert into workspaces values ('${w}');`);
      await db.exec(await readFile(new URL("../supabase/migrations/20261221200000_tenderloop.sql",import.meta.url),"utf8"));
      await db.exec(`set role service_role;
        insert into tender_cases(id,workspace_id,title,source,external_id) values ('${t1}','${w}','A','test','a'), ('${t2}','${w}','B','test','b');
        insert into tender_documents(id,workspace_id,tender_id,title) values ('${doc}','${w}','${t1}','Projekt');`);
      await expect(db.exec(`insert into tender_questions(workspace_id,tender_id,document_id,title,body,dedupe_key) values ('${w}','${t2}','${doc}','P','Treść','q');`)).rejects.toMatchObject({code:"23503"});
      await db.exec(`insert into tender_questions(workspace_id,tender_id,document_id,title,body,dedupe_key) values ('${w}','${t1}','${doc}','P','Treść','q');`);
      expect((await db.query("select id from tender_questions")).rows).toHaveLength(1);
      await db.exec("reset role;");
      await db.exec(await readFile(new URL("../supabase/migrations/20261221203000_tenderloop_estimate_revisions.sql",import.meta.url),"utf8"));
      await db.exec("set role service_role;");
      const insert = `insert into tender_estimate_revisions(workspace_id,tender_id,revision,snapshot,author_id) values ('${w}','${t1}',1,'{"rows":[]}','${w}');`;
      await db.exec(insert);
      await expect(db.exec(insert)).rejects.toMatchObject({code:"23505"});
      await expect(db.exec("update tender_estimate_revisions set revision=2")).rejects.toMatchObject({code:"42501"});
      await db.exec("reset role; set role authenticated;");
      await expect(db.query("select * from tender_estimate_revisions")).rejects.toMatchObject({code:"42501"});
      await expect(db.query("select * from tender_questions")).rejects.toMatchObject({code:"42501"});
    } finally { await db.close(); }
  },15000);
});
