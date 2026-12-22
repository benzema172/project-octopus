import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "vitest";

const workspace = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const tender = "20000000-0000-4000-8000-000000000001";
const author = "30000000-0000-4000-8000-000000000001";
const insertRevision = "insert into public.tender_estimate_revisions(workspace_id,tender_id,revision,snapshot,author_id) values ($1,$2,$3,$4,$5)";
const recordResolution = "insert into public.tender_events(workspace_id,tender_id,kind,detail) values ($1,$2,'clarification_resolved',$3)";

test("the SQL migrations preserve immutable estimate revisions and prevent duplicate resolutions", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create table public.workspaces(id uuid primary key);
      create function public.set_updated_at() returns trigger language plpgsql
        as $$ begin new.updated_at := now(); return new; end $$;
    `);
    for (const file of ["20261221200000_tenderloop.sql", "20261221203000_tenderloop_estimate_revisions.sql", "20261222200000_tenderloop_market_comparison.sql"]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
    }
    await db.query("insert into public.workspaces values ($1), ($2)", [workspace, other]);
    await db.query("insert into public.tender_cases(id,workspace_id,title,source,external_id) values ($1,$2,'Synthetic case','manual','test-1')", [tender, workspace]);
    await db.exec("set role service_role");
    await db.query(insertRevision, [workspace, tender, 1, JSON.stringify({ lines: ["first"] }), author]);
    await db.query(insertRevision, [workspace, tender, 2, JSON.stringify({ lines: ["second"] }), author]);
    await expect(db.query(insertRevision, [workspace, tender, 2, "{}", author])).rejects.toMatchObject({ code: "23505" });
    await expect(db.query(insertRevision, [other, tender, 1, "{}", author])).rejects.toMatchObject({ code: "23503" });
    await expect(db.query(insertRevision, [workspace, tender, 3, "[]", author])).rejects.toMatchObject({ code: "23514" });
    await expect(db.query("update public.tender_estimate_revisions set snapshot='{}'")).rejects.toMatchObject({ code: "42501" });
    await expect(db.query("delete from public.tender_estimate_revisions")).rejects.toMatchObject({ code: "42501" });
    expect((await db.query("select revision,snapshot from public.tender_estimate_revisions order by revision")).rows)
      .toEqual([{ revision: 1, snapshot: { lines: ["first"] } }, { revision: 2, snapshot: { lines: ["second"] } }]);
    const resolution = JSON.stringify({ event_id: "synthetic-clarification", estimate_revision: 2 });
    await db.query(recordResolution, [workspace, tender, resolution]);
    await expect(db.query(recordResolution, [workspace, tender, resolution])).rejects.toMatchObject({ code: "23505" });
    const price="insert into public.tender_events(workspace_id,tender_id,kind,detail) values ($1,$2,'hypothetical_price_frozen',$3)";
    await db.query(price,[workspace,tender,JSON.stringify({gross:123.45})]);
    await expect(db.query(price,[workspace,tender,JSON.stringify({gross:200})])).rejects.toMatchObject({code:"23505"});
    await expect(db.query(price,[other,tender,"{}"])) .rejects.toMatchObject({code:"23503"});
    expect((await db.query("select detail from tender_events where kind='hypothetical_price_frozen'")).rows).toEqual([{detail:{gross:123.45}}]);
    await db.exec("reset role; set role authenticated");
    await expect(db.query("select * from public.tender_estimate_revisions")).rejects.toMatchObject({ code: "42501" });
    await expect(db.query("select * from public.tender_events")).rejects.toMatchObject({ code: "42501" });
  } finally {
    await db.close();
  }
}, 20_000);
