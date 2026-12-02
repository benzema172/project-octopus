import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { AlertTriangle, ArrowRight, Boxes, BrainCircuit, CarFront, CalendarClock, FileStack, FolderKanban, UploadCloud, UsersRound, WalletCards } from "lucide-react";
import { CompanyDashboardLiveRefresh } from "@/components/company/company-dashboard-live-refresh";
import { requireCurrentUser } from "@/lib/auth";
import { domainAccessPolicyAllows, loadDomainAccessPolicy, type Domain } from "@/lib/authorization";
import { getCompanyActionCenter, refreshOperationalNotifications } from "@/lib/data/company-action-center";
import { listProjectsForWorkspace } from "@/lib/data/projects";
import { getWorkspaceForUser } from "@/lib/data/workspace";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { groupDashboardActions, dashboardMetric, filterDashboardActions, parseDashboardActionFilter, type DashboardActionFilter, type DashboardSummary } from "@/lib/company/dashboard-overview";
import styles from "./dashboard.module.css";

export const dynamic = "force-dynamic";
type CompanyDashboardProps = { params: Promise<{ workspaceId: string }>; searchParams: Promise<{ actions?: string | string[] }> };
type SummaryDomain = "finance" | "hr" | "warehouse" | "fleet";

function actionDomain(domain: string): Domain {
  if (domain === "finance" || domain === "hr" || domain === "warehouse" || domain === "fleet" || domain === "reports" || domain === "templates" || domain === "settings") return domain;
  return "investments";
}

const domainLabels: Record<string, string> = { finance: "Finanse", hr: "Kadry", warehouse: "Magazyn", fleet: "Flota", investments: "Inwestycje", reports: "Raporty", templates: "Wzory", settings: "Ustawienia" };
const number = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 0 });
const money = new Intl.NumberFormat("pl-PL", { style: "currency", currency: "PLN", maximumFractionDigits: 0 });
const dateFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Warsaw" });
function formatMetric(summary: DashboardSummary | null, key: string, currency = false) {
  const value = dashboardMetric(summary, key);
  return value === null ? "—" : (currency ? money : number).format(value);
}
function formatDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date);
}
async function loadSummary(workspaceId: string, domain: SummaryDomain, referenceDate: string): Promise<DashboardSummary | null> {
  try {
    const { data, error } = await createServiceSupabaseClient().rpc("get_company_operations_summary", { p_workspace_id: workspaceId, p_domain: domain, p_reference_date: referenceDate });
    if (error || !data || typeof data !== "object" || Array.isArray(data)) return null;
    return data as DashboardSummary;
  } catch {
    return null;
  }
}
async function canDisplayPln(workspaceId: string) {
  try {
    const { count, error } = await createServiceSupabaseClient().from("invoices").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).neq("currency", "PLN");
    return !error && count === 0;
  } catch {
    return false;
  }
}

export default async function CompanyDashboard({ params, searchParams }: CompanyDashboardProps) {
  const [{ workspaceId }, query] = await Promise.all([params, searchParams]);
  const filter = parseDashboardActionFilter(query.actions);
  const user = await requireCurrentUser();
  const workspace = await getWorkspaceForUser(user, workspaceId);
  if (!workspace) notFound();

  const accessPolicy = await loadDomainAccessPolicy({ workspaceId: workspace.id, userId: user.id });
  const canRead = (domain: Domain) => domainAccessPolicyAllows(accessPolicy, { domain, level: "read", projectId: null });
  const canUploadCompany = domainAccessPolicyAllows(accessPolicy, { domain: "investments", level: "write", projectId: null });
  const now = new Date();
  const referenceDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const summary = (domain: SummaryDomain) => canRead(domain) ? loadSummary(workspace.id, domain, referenceDate) : Promise.resolve(null);
  const [allProjects, actionItems, finance, hr, warehouse, fleet, pln] = await Promise.all([
    listProjectsForWorkspace(user, workspace.id),
    getCompanyActionCenter(workspace.id, 250).catch(() => null),
    summary("finance"), summary("hr"), summary("warehouse"), summary("fleet"),
    canRead("finance") ? canDisplayPln(workspace.id) : Promise.resolve(false)
  ]);
  after(async () => {
    try { await refreshOperationalNotifications(workspace.id); }
    catch (error) { console.error("Project Octopus: operational notification refresh failed", { workspaceId: workspace.id, message: error instanceof Error ? error.message : String(error) }); }
  });

  const base = "/workspace/companies/" + workspace.id;
  const projects = allProjects.filter((project) => domainAccessPolicyAllows(accessPolicy, { domain: "investments", level: "read", projectId: project.id }));
  const active = projects.filter((project) => project.status === "active");
  const visibleActions = (actionItems ?? []).filter((item) => domainAccessPolicyAllows(accessPolicy, { domain: actionDomain(item.domain), level: "read", projectId: item.projectId }));
  const critical = filterDashboardActions(visibleActions, "critical", referenceDate).length;
  const overdue = filterDashboardActions(visibleActions, "overdue", referenceDate).length;
  const limited = (actionItems?.length ?? 0) >= 250;
  const count = (n: number) => actionItems === null ? "—" : (limited ? "≥ " : "") + number.format(n);
  const selectedActions = filterDashboardActions(visibleActions, filter, referenceDate);
  const groups = groupDashboardActions(selectedActions);
  const actionHref = (value: DashboardActionFilter) => base + (value === "overview" ? "" : "?actions=" + value) + "#dashboard-actions";
  const filterLabels: Record<DashboardActionFilter, string> = { overview: "Centrum działań", all: "Wszystkie sprawy do zrobienia", overdue: "Sprawy po terminie", critical: "Sprawy krytyczne" };
  const canSeeProjects = canRead("investments") || projects.length > 0;
  const financeValue = (key: string) => formatMetric(pln ? finance : null, key, true);
  const overview = [
    { domain: "hr" as const, label: "Kadry", path: "hr", icon: UsersRound, value: formatMetric(hr, "activeEmployees"), caption: "Aktywni pracownicy", secondary: formatMetric(hr, "pendingLeaves"), detail: "Wnioski urlopowe do decyzji" },
    { domain: "warehouse" as const, label: "Magazyn", path: "warehouse", icon: Boxes, value: formatMetric(warehouse, "activeItems"), caption: "Aktywne kartoteki", secondary: formatMetric(warehouse, "openReservations"), detail: "Otwarte rezerwacje" },
    { domain: "fleet" as const, label: "Flota", path: "fleet", icon: CarFront, value: formatMetric(fleet, "activeVehicles"), caption: "Aktywne pojazdy", secondary: formatMetric(fleet, "due30"), detail: "Dokumenty z terminem do 30 dni" }
  ].filter((item) => canRead(item.domain));

  function renderGroup(group: (typeof groups)[number]) {
    const first = group.items[0];
    const label = domainLabels[first.domain] ?? first.domain;
    return <details className={styles.actionGroup} key={filter + group.key} open={filter !== "overview" ? true : undefined}>
      <summary><span className={first.severity === "critical" ? styles.dangerIcon : styles.actionIcon}><AlertTriangle size={17} aria-hidden="true" /></span>
        <span className={styles.actionText}><strong>{first.title}</strong><small>{label}{group.items.length > 1 ? " · " + group.items.length + " spraw" : first.dueAt ? " · " + formatDate(first.dueAt) : ""}</small></span>
        <span className={styles.actionCount}>{group.items.length}</span><span className={styles.chevron} aria-hidden="true">⌄</span>
      </summary>
      <div className={styles.actionDetails}>{group.items.map((item) => <div key={item.itemKey}>
        <span><strong>{item.title}</strong><small>{[item.detail, formatDate(item.dueAt), projects.find((project) => project.id === item.projectId)?.name].filter(Boolean).join(" · ") || "Oczekuje na obsługę"}</small></span>
        {item.href ? <Link prefetch={false} href={item.href} aria-label={"Otwórz: " + item.title}>Otwórz <ArrowRight size={14} /></Link> : <small>Brak odnośnika</small>}
      </div>)}</div>
    </details>;
  }

  return <main className={"co-page co-dashboard-simplified " + styles.dashboard}>
    <CompanyDashboardLiveRefresh />
    <header className={styles.hero}>
      <div><p className={styles.eyebrow}>OCTOPUS / CENTRUM ZARZĄDZANIA</p><h1>{workspace.name}</h1><p className={styles.heroSub}>Pulpit operacyjny firmy <span>·</span> {new Intl.DateTimeFormat("pl-PL", { dateStyle: "long", timeZone: "Europe/Warsaw" }).format(now)}</p></div>
      <div className={styles.heroActions}>
        {canUploadCompany ? <Link prefetch={false} href={base + "/documents?upload=1"} className={styles.primary}><UploadCloud size={18} /> Wrzutnia</Link> : null}
        {canRead("investments") ? <Link prefetch={false} href={base + "/documents"} className={styles.secondary}><FileStack size={17} /> Dokumenty</Link> : null}
      </div>
    </header>
    <section className={styles.kpis} aria-label="Najważniejsze informacje">
      {canSeeProjects ? <Link prefetch={false} href={base + "/investments"} className={styles.kpi}><span className={styles.kpiTop}><span>Aktywne inwestycje</span><FolderKanban size={20} /></span><strong>{number.format(active.length)}</strong><small>{number.format(projects.length)} inwestycji w Twoim zakresie <ArrowRight size={14} /></small></Link> : null}
      <Link prefetch={false} href={actionHref("all")} className={styles.kpi} aria-current={filter === "all" ? "true" : undefined}><span className={styles.kpiTop}><span>Do zrobienia</span><CalendarClock size={20} /></span><strong>{count(visibleActions.length)}</strong><small>{limited ? "Kolejka ograniczona do 250 pozycji" : "Sprawy wymagające obsługi"} <ArrowRight size={14} /></small></Link>
      <Link prefetch={false} href={actionHref("overdue")} className={styles.kpi} aria-current={filter === "overdue" ? "true" : undefined}><span className={styles.kpiTop}><span>Po terminie</span><CalendarClock size={20} /></span><strong className={overdue ? styles.warn : undefined}>{count(overdue)}</strong><small>Sprawy z przekroczonym terminem <ArrowRight size={14} /></small></Link>
      <Link prefetch={false} href={actionHref("critical")} className={styles.kpi} aria-current={filter === "critical" ? "true" : undefined}><span className={styles.kpiTop}><span>Krytyczne</span><AlertTriangle size={20} /></span><strong className={critical ? styles.danger : undefined}>{count(critical)}</strong><small>Najwyższy priorytet <ArrowRight size={14} /></small></Link>
    </section>
    <div className={styles.mainGrid}>
      <section className={styles.panel} id="dashboard-actions" aria-labelledby="dashboard-actions-title">
        <div className={styles.sectionHead}><div><p className={styles.eyebrow}>PRIORYTETY</p><h2 id="dashboard-actions-title">{filterLabels[filter]}</h2></div><span className={styles.pill}>{count(selectedActions.length)} spraw</span></div>
        <nav className={styles.actionFilters} aria-label="Filtr spraw">{(["overview", "all", "overdue", "critical"] as const).map((value) => <Link key={value} prefetch={false} href={actionHref(value)} aria-current={filter === value ? "true" : undefined}>{value === "overview" ? "Przegląd" : value === "all" ? "Wszystkie (" + count(visibleActions.length) + ")" : value === "overdue" ? "Po terminie (" + count(overdue) + ")" : "Krytyczne (" + count(critical) + ")"}</Link>)}</nav>
        {actionItems === null ? <p className={styles.empty}>Nie udało się odczytać kolejki. Spróbuj odświeżyć widok.</p> : groups.length ? <div className={styles.actionList}>
          {(filter === "overview" ? groups.slice(0, 5) : groups).map(renderGroup)}
          {filter === "overview" && groups.length > 5 ? <details className={styles.more}><summary>Pozostałe grupy ({groups.length - 5})</summary>{groups.slice(5).map(renderGroup)}</details> : null}
          {limited ? <p className={styles.note}>Widok obejmuje pierwszych 250 pozycji kolejki przed filtrowaniem uprawnień.</p> : null}
        </div> : <p className={styles.empty}>{filter === "overdue" ? "Brak spraw po terminie." : filter === "critical" ? "Brak spraw krytycznych." : "Brak spraw w dostępnej kolejce."}</p>}
      </section>
      {canRead("finance") ? <section className={styles.panel} aria-labelledby="dashboard-finance-title">
        <div className={styles.sectionHead}><div><p className={styles.eyebrow}>KONTROLA FINANSOWA</p><h2 id="dashboard-finance-title">Finanse firmy</h2></div><Link prefetch={false} href={base + "/finances"} className={styles.textLink}>Finanse <ArrowRight size={15} /></Link></div>
        <div className={styles.financeGrid}>
          <div className={styles.financeItem}><span>Należności</span><strong>{financeValue("receivablesOpen")}</strong><small>Do otrzymania</small></div>
          <div className={styles.financeItem}><span>Zobowiązania</span><strong>{financeValue("payablesOpen")}</strong><small>Do zapłaty</small></div>
          <div className={styles.financeItem}><span>Po terminie</span><strong className={styles.warn}>{financeValue("overduePayables")}</strong><small>{formatMetric(finance, "overduePayablesCount")} faktur zakupowych</small></div>
          <div className={styles.financeItem}><span>Do 14 dni</span><strong>{financeValue("due14Gross")}</strong><small>Najbliższy odpływ wg Finansów</small></div>
        </div>
        <div className={styles.financeFooter}><WalletCards size={17} /><span><strong>{formatMetric(finance, "records")}</strong> faktur w rejestrze firmy</span><Link prefetch={false} href={base + "/finances"} className={styles.textLink}>Zobacz rozrachunki <ArrowRight size={14} /></Link></div>
        {!finance ? <p className={styles.note}>Podsumowanie jest chwilowo niedostępne.</p> : !pln ? <p className={styles.note}>Kwoty ukryte: nie potwierdzono jednolitej waluty PLN.</p> : null}
      </section> : null}
    </div>
    {canSeeProjects ? <section className={styles.panel} aria-labelledby="dashboard-projects-title">
      <div className={styles.sectionHead}><div><p className={styles.eyebrow}>REALIZACJA</p><h2 id="dashboard-projects-title">Aktywne inwestycje</h2></div><Link prefetch={false} href={base + "/investments"} className={styles.textLink}>Wszystkie inwestycje <ArrowRight size={15} /></Link></div>
      {active.length ? <div className={styles.projects}>{active.slice(0, 6).map((project) => {
        const issues = visibleActions.filter((item) => item.projectId === project.id);
        return <Link prefetch={false} className={styles.project} href={"/workspace/projects/" + project.id} key={project.id}><span className={styles.projectIcon}><FolderKanban size={22} /></span><span className={styles.projectTitle}><strong>{project.name}</strong><small>{[project.location, project.investor_name].filter(Boolean).join(" · ") || "Brak danych lokalizacyjnych"}</small></span><span className={styles.projectStatus}>W realizacji</span><span className={styles.projectTasks}>{count(issues.length)} spraw</span><ArrowRight size={17} /></Link>;
      })}</div> : <p className={styles.empty}>Brak aktywnych inwestycji w Twoim zakresie.</p>}
    </section> : null}
    {overview.length ? <section aria-label="Działy firmy" className={styles.modules}>
      {overview.map(({ domain, label, path, icon: Icon, value, caption, secondary, detail }) => <Link prefetch={false} key={domain} href={base + "/" + path} className={styles.module}><div className={styles.moduleHead}><span className={styles.projectIcon}><Icon size={20} /></span><h2>{label}</h2><ArrowRight size={17} /></div><div className={styles.moduleData}><div><strong>{value}</strong><small>{caption}</small></div><div><strong>{secondary}</strong><small>{detail}</small></div></div></Link>)}
    </section> : null}
    {canRead("investments") ? <section className={styles.aiStrip}><div className={styles.aiIcon}><BrainCircuit size={25} /></div><div><h2>OctopusAI</h2><p>Przejdź do centrum kontroli dokumentów, analiz i decyzji AI.</p></div><Link prefetch={false} href={base + "/ai-inbox"} className={styles.textLink}>Centrum AI <ArrowRight size={16} /></Link></section> : null}
  </main>;
}
