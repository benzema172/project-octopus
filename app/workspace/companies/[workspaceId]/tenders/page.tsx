import { notFound } from "next/navigation";
import { DomainAccessDenied } from "@/components/access/domain-access-denied";
import { TenderLoop } from "@/components/company/TenderLoop";
import { requireCurrentUser } from "@/lib/auth";
import { domainAccessPolicyAllows, loadDomainAccessPolicy } from "@/lib/authorization";
import { getWorkspaceForUser } from "@/lib/data/workspace";

export const dynamic = "force-dynamic";

export default async function TenderLoopPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const user = await requireCurrentUser();
  const workspace = await getWorkspaceForUser(user, workspaceId);
  if (!workspace) notFound();
  const policy = await loadDomainAccessPolicy({ workspaceId: workspace.id, userId: user.id });
  if (!domainAccessPolicyAllows(policy, { domain: "investments", level: "read", projectId: null })) {
    return <DomainAccessDenied workspaceId={workspace.id} area="Przetargi" />;
  }
  const canWrite = domainAccessPolicyAllows(policy, { domain: "investments", level: "write", projectId: null });
  const canApprove = domainAccessPolicyAllows(policy, { domain: "investments", level: "approve", projectId: null });
  const canSettings = domainAccessPolicyAllows(policy, { domain: "investments", level: "admin", projectId: null });
  return <TenderLoop key={`${workspace.id}:${user.id}`} workspaceId={workspace.id} userId={user.id} canWrite={canWrite} canApprove={canApprove} canSettings={canSettings} />;
}
