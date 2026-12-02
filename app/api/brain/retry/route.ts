import { NextResponse } from "next/server";
import { processDocumentVersion } from "@/lib/ai/process-document";
import { findExistingExactDuplicate } from "@/lib/documents/exact-duplicate-guard";
import { runInvoiceIntakeChecks, containsInvoiceBusinessDocument, approvedDocumentContainsInvoice } from "@/lib/finance/document-invoice-finalization";
import { recordDocumentPipelineStage } from "@/lib/documents/pipeline-stages";
import { applyDocumentAutopilot } from "@/lib/ai/document-autopilot";
import { safeProjectRoutingTarget } from "@/lib/ai/project-matcher";
import { recordPipelineOutcome, type FinancialPipelineChecks } from "@/lib/documents/pipeline-outcome";
import { enrichDocumentWithInvestmentRouting } from "@/lib/ai/investment-document-routing";
import { geminiRateLimitInfo, geminiRateLimitMessage } from "@/lib/ai/gemini-rate-limit";
import { getRequestUser } from "@/lib/auth";
import { domainForDocumentCategory, hasDomainAccess } from "@/lib/authorization";
import { ensureWorkspaceForUser, getWorkspaceForUser } from "@/lib/data/workspace";
import { errorFields, operationalLog, requestIdFrom } from "@/lib/observability/server-logger";
import { createServiceSupabaseClient } from "@/lib/supabase/service";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  const startedAt = performance.now();
  const requestId = requestIdFrom(request);
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Brak aktywnej sesji." }, { status: 401 });
  let body: { workspaceId?: string; documentId?: string; force?: boolean; stage?: "finance"|"accounting"|"reconciliation" };
  try { body = await request.json() as typeof body; } catch { return NextResponse.json({ error: "Nieprawidłowe dane ponowienia." }, { status: 400 }); }
  if (body.stage && !["finance", "accounting", "reconciliation"].includes(body.stage)) return NextResponse.json({ error: "Nieprawidłowy etap ponowienia." }, { status: 400 });
  if (!body.documentId) return NextResponse.json({ error: "Brakuje dokumentu." }, { status: 400 });
  const workspace = body.workspaceId ? await getWorkspaceForUser(user, body.workspaceId) : await ensureWorkspaceForUser(user);
  if (!workspace) return NextResponse.json({ error: "Brak dostępu do firmy." }, { status: 403 });
  const supabase = createServiceSupabaseClient();
  const { data: document, error: documentError } = await supabase
    .from("documents")
    .select("id,current_version_id,project_id,category")
    .eq("id", body.documentId)
    .eq("workspace_id", workspace.id)
    .maybeSingle<{ id: string; current_version_id: string | null; project_id: string | null; category: string | null }>();
  if (documentError || !document?.current_version_id) return NextResponse.json({ error: "Dokument nie ma aktualnej wersji." }, { status: 404 });
  if (!await hasDomainAccess({ workspaceId: workspace.id, userId: user.id, domain: domainForDocumentCategory(document.category), level: "write", projectId: document.project_id })) {
    return NextResponse.json({ error: "Brak uprawnienia do ponowienia analizy tego dokumentu." }, { status: 403 });
  }

  // Re-run only the financial checks, without re-OCR'ing the file, altering
  // the source document, or replaying published investment/warehouse writes.
  if (body.stage) {
    const { data: routingState, error: routingStateError } = await supabase
      .from("document_pipeline_stages").select("status")
      .eq("workspace_id", workspace.id)
      .eq("document_version_id", document.current_version_id)
      .eq("stage", "route")
      .maybeSingle<{ status: string }>();
    if (routingStateError || routingState?.status !== "complete")
      return NextResponse.json({ error:"Najpierw trzeba zakończyć i zweryfikować routing dokumentu." },{status:409});
    const exactDuplicate = await findExistingExactDuplicate({
      workspaceId:workspace.id,documentId:document.id,versionId:document.current_version_id
    });
    if (exactDuplicate)
      return NextResponse.json({error:"Podejrzany duplikat wymaga rozstrzygnięcia przed ponowieniem finansowym."},{status:409});
    if (!await approvedDocumentContainsInvoice(workspace.id,document.current_version_id,document.category ?? ""))
      return NextResponse.json({error:"Wybrany dokument nie zawiera faktury do kontroli."},{status:422});
    try {
      const checks = await runInvoiceIntakeChecks({ workspaceId:workspace.id,documentId:document.id,actorId:user.id });
      const outcome = await recordPipelineOutcome({
        workspaceId:workspace.id,documentId:document.id,versionId:document.current_version_id,
        category:document.category ?? "invoice",routeOk:true,isInvoice:true,checks
      });
      const requiresReview = outcome.requiresReview;
      return NextResponse.json({ok:true,status:requiresReview?"review":"completed",stage:body.stage,
        message:requiresReview?"Kontrola została odświeżona, decyzje wymagają zatwierdzenia.":"Kontrola etapu została ukończona."});
    } catch (error) {
      const message=error instanceof Error?error.message:"Nie udało się ponowić kontroli finansowej.";
      await recordDocumentPipelineStage({
        workspaceId:workspace.id,documentId:document.id,versionId:document.current_version_id,
        stage:body.stage,status:"review",details:{reason:message}
      });
      return NextResponse.json({error:message,status:"review"},{status:422});
    }
  }

  try {
    const { data, error } = await supabase.rpc("retry_document_processing_atomic", {
      p_workspace_id: workspace.id,
      p_document_id: document.id,
      p_actor_id: user.id
    });
    if (error) throw error;
    const result = Array.isArray(data) ? data[0] : data;
    operationalLog("info", {
      event: body.force ? "document.retry_forced" : "document.retry_queued",
      route: "/api/brain/retry",
      method: "POST",
      module: "documents",
      action: body.force ? "force_retry" : "retry",
      workspaceId: workspace.id,
      projectId: document.project_id,
      requestId,
      durationMs: performance.now() - startedAt,
      status: 200,
      meta: { documentId: document.id, jobId: String(result?.job_id ?? "") }
    });

    if (!body.force) {
      return NextResponse.json({ ok: true, status: "queued", jobId: result?.job_id ?? null });
    }

    const { data: sourceVersion, error: versionError } = await supabase.from("document_versions")
      .select("file_name")
      .eq("id", document.current_version_id)
      .maybeSingle<{ file_name: string }>();
    if (versionError || !sourceVersion) throw new Error(`Nie udało się odczytać wersji dokumentu: ${versionError?.message ?? "brak danych"}`);

    try {
      const analysis = await processDocumentVersion({
        workspaceId: workspace.id,
        versionId: document.current_version_id,
        userId: user.id
      });

      if ("package" in analysis) {
        await recordPipelineOutcome({workspaceId:workspace.id,documentId:document.id,versionId:document.current_version_id,category:"other",routeOk:true,isInvoice:false});
        return NextResponse.json({ok:true,status:"package_expanded",jobId:result?.job_id??null,package:{packageId:analysis.package.id,acceptedEntries:analysis.package.accepted,skippedEntries:analysis.package.rejected,queuedVersionIds:analysis.package.queuedVersionIds}});
      }
      const exactDuplicate = await findExistingExactDuplicate({
        workspaceId: workspace.id, documentId: document.id,
        versionId: document.current_version_id
      });
      const routingProjectId = safeProjectRoutingTarget(document.project_id,analysis.proposedProjectId,analysis.projectMatch);
      let routingErrorMessage: string | null = null;
      if (routingProjectId && !exactDuplicate && analysis.confidence >= 0.82) {
        try {
          await enrichDocumentWithInvestmentRouting({
            workspaceId: workspace.id,
            projectId: routingProjectId,
            documentId: document.id,
            versionId: document.current_version_id,
            userId: user.id,
            fileName: sourceVersion.file_name,
            analysis
          });
        } catch (routingError) {
          routingErrorMessage = routingError instanceof Error ? routingError.message : "Nie udało się przypisać inwestycji.";
          operationalLog("warn", {
            event: "document.force_retry_routing_failed",
            route: "/api/brain/retry",
            method: "POST",
            module: "documents",
            workspaceId: workspace.id,
            projectId: document.project_id,
            requestId,
            ...errorFields(routingError)
          });
        }
      }

      if (routingErrorMessage) {
        await recordPipelineOutcome({
          workspaceId:workspace.id,documentId:document.id,versionId:document.current_version_id,
          category:analysis.effectiveCategory,routeOk:false,
          isInvoice:analysis.effectiveCategory==="invoice"||containsInvoiceBusinessDocument(analysis),
          failure:routingErrorMessage
        });
        return NextResponse.json({ok:false,status:"review",error:routingErrorMessage},{status:422});
      }
      const autopilot = await applyDocumentAutopilot({
        workspaceId: workspace.id,
        documentId: document.id,
        versionId: document.current_version_id,
        category: analysis.effectiveCategory,
        projectId: routingProjectId,
        actorId: user.id
      });

      const isInvoice = analysis.effectiveCategory === "invoice" || containsInvoiceBusinessDocument(analysis);
      const routeOk = autopilot.failed === 0 && autopilot.status === "applied" && !routingErrorMessage;
      let pipelineChecks: FinancialPipelineChecks | null = null;
      if (routeOk && isInvoice) {
        pipelineChecks = await runInvoiceIntakeChecks({ workspaceId: workspace.id, documentId: document.id, actorId: user.id });
      }
      const outcome = await recordPipelineOutcome({
        workspaceId:workspace.id,documentId:document.id,versionId:document.current_version_id,
        category:analysis.effectiveCategory,routeOk,isInvoice,checks:pipelineChecks,failure:routingErrorMessage
      });
      if (!routeOk || outcome.requiresReview) {
        const { error: reviewError } = await supabase.from("documents")
          .update({ ai_status: "review", review_status: "pending" })
          .eq("workspace_id",workspace.id).eq("id",document.id);
        if (reviewError) throw new Error(`Nie udało się zachować wyniku do weryfikacji: ${reviewError.message}`);
        return NextResponse.json({
          ok: true, status: "review", jobId: result?.job_id ?? null,
          message: [routingErrorMessage, ...autopilot.errors].filter(Boolean).join(" | ")
            || "Wymagana weryfikacja dokumentu przed jego publikacją."
        });
      }
      return NextResponse.json({ ok: true, status: "completed", jobId: result?.job_id ?? null });
    } catch (processingError) {
      const rateLimit = geminiRateLimitInfo(processingError);
      if (!rateLimit) throw processingError;
      const message = geminiRateLimitMessage(rateLimit);
      const { error: deferError } = await supabase.rpc("defer_gemini_rate_limit", {
        p_workspace_id: workspace.id,
        p_document_id: document.id,
        p_document_version_id: document.current_version_id,
        p_retry_at: rateLimit.retryAt,
        p_message: message
      });
      if (deferError) throw deferError;
      return NextResponse.json({
        ok: true,
        status: "waiting_rate_limit",
        retryAt: rateLimit.retryAt,
        retryAfterSeconds: Math.ceil(rateLimit.retryAfterMs / 1000),
        message
      }, { status: 202, headers: { "Cache-Control": "no-store", "Retry-After": String(Math.ceil(rateLimit.retryAfterMs / 1000)) } });
    }
  } catch (error) {
    operationalLog("error", {
      event: "document.retry_failed",
      route: "/api/brain/retry",
      method: "POST",
      module: "documents",
      action: body.force ? "force_retry" : "retry",
      workspaceId: workspace.id,
      projectId: document.project_id,
      requestId,
      durationMs: performance.now() - startedAt,
      status: 500,
      ...errorFields(error)
    });
    return NextResponse.json({ error: "Nie udało się ponowić przetwarzania dokumentu." }, { status: 500 });
  }
}
