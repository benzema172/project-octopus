"use client";

import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin, UsersRound } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { hrCalendarDates, moveHrCalendar, groupHrBoard, matchesHrEmployee, type HrCalendarView } from "@/lib/hr/operational-calendar";
import { isPolishWorkingDay } from "@/lib/hr/polish-work-calendar";
import { useHrOperationalRange } from "./use-hr-operational-range";
import { HrTimesheetEntryEditor159 } from "./hr-timesheet-entry-editor-159";
import styles from "./hr-dashboard-calendar-147.module.css";

type Row = Record<string, unknown>;
type CalendarData = {
  referenceDate: string;
  employees: Row[];
  projects: Row[];
  timesheets: Row[];
  assignments: Row[];
  leaves: Row[];
  teams: Row[];
};

type DayStatus = "work" | "vacation" | "sick" | "absence" | "missing" | "outside" | "conflict" | "free" | "planned";
type EmployeeDay = { employee: Row; name: string; status: DayStatus; statusLabel: string; location: string; hours: number; overtime: number };

const weekdays = ["Pon", "Wt", "Śr", "Czw", "Pt", "Sob", "Nd"];
const leaveLabels: Record<string, string> = { annual: "Urlop wypoczynkowy", on_demand: "Urlop na żądanie", sick: "Zwolnienie chorobowe", unpaid: "Urlop bezpłatny", maternity: "Urlop macierzyński", parental: "Urlop rodzicielski", care: "Opieka", other: "Nieobecność" };
const vacationTypes = new Set(["annual", "on_demand", "unpaid"]);

function isoDate(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function parseIso(value: string) { const [year, month, day] = value.split("-").map(Number); return new Date(year, Math.max(0, month - 1), day || 1); }
function fullName(row: Row) { return `${String(row.first_name ?? "")} ${String(row.last_name ?? "")}`.trim() || String(row.employee_number ?? "Pracownik"); }
function inRange(date: string, from: unknown, to: unknown) { return (from ? String(from).slice(0, 10) : "0000-01-01") <= date && date <= (to ? String(to).slice(0, 10) : "9999-12-31"); }
function employedOn(employee: Row, date: string) { const hiredAt = employee.hired_at ? String(employee.hired_at).slice(0, 10) : "0000-01-01"; const terminatedAt = employee.terminated_at ? String(employee.terminated_at).slice(0, 10) : "9999-12-31"; if (date < hiredAt || date > terminatedAt) return false; if (!employee.hired_at && !employee.terminated_at && employee.status && employee.status !== "active") return false; return true; }
function formatHours(value: number) { return new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 }).format(value); }
function leaveIsVacation(row?: Row | null) { return Boolean(row && vacationTypes.has(String(row.leave_type ?? ""))); }
function dayStatusKey(employeeId: string, date: string) { return `${employeeId}|${date}`; }

export function HrDashboardCalendar159({ workspaceId, canWrite, data, onOpenEmployeeCalendar }: { workspaceId: string; canWrite: boolean; data: CalendarData; onOpenEmployeeCalendar?: (employeeId: string, referenceDate: string) => void }) {
  const [view, setView] = useState<HrCalendarView>("month");
  const [selectedDate, setSelectedDate] = useState(data.referenceDate);
  const [anchorDate, setAnchorDate] = useState(data.referenceDate);
  const [board, setBoard] = useState(false);
  const [groupBy, setGroupBy] = useState<"project" | "team" | "status">("project");
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const [focusedEmployee, setFocusedEmployee] = useState<string | null>(null);
  const days = useMemo(() => hrCalendarDates(anchorDate, view).map(parseIso), [anchorDate, view]);
  const visibleFrom = isoDate(days[0] ?? parseIso(anchorDate));
  const visibleTo = isoDate(days[days.length - 1] ?? parseIso(anchorDate));
  const { rangeData, loading, error: dayStatusError } = useHrOperationalRange(workspaceId, visibleFrom, visibleTo, revision);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  const selectDate = (date: string) => { setSelectedDate(date); setFocusedEmployee(null); };
  const move = (direction: -1 | 1) => { const date = moveHrCalendar(anchorDate, view, direction); setAnchorDate(date); selectDate(date); };
  const changeView = (value: HrCalendarView) => { setView(value); setAnchorDate(selectedDate); };
  const teamNames = useMemo(() => new Map(data.teams.map(row => [String(row.id), String(row.name ?? "Brygada")])), [data.teams]);
  const projectNames = useMemo(() => new Map(data.projects.map((row) => [String(row.id), String(row.name ?? "Inwestycja")])), [data.projects]);
  const teamProjects = useMemo(() => new Map(data.teams.map((row) => [String(row.id), row.project_id ? String(row.project_id) : ""])), [data.teams]);
  const timesheetIndex = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const row of rangeData?.timesheets ?? []) {
      if (row.status === "rejected") continue;
      const key = `${String(row.employee_id)}|${String(row.work_date).slice(0, 10)}`;
      map.set(key, [...(map.get(key) ?? []), row]);
    }
    return map;
  }, [rangeData]);
  const assignmentIndex = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const row of rangeData?.assignments ?? []) {
      const employeeId = String(row.employee_id);
      map.set(employeeId, [...(map.get(employeeId) ?? []), row]);
    }
    return map;
  }, [rangeData]);
  const approvedLeaveIndex = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const row of rangeData?.leaves ?? []) {
      if (String(row.status) !== "approved") continue;
      const employeeId = String(row.employee_id);
      map.set(employeeId, [...(map.get(employeeId) ?? []), row]);
    }
    return map;
  }, [rangeData]);
  const dayStatusIndex = useMemo(() => new Map((rangeData?.dayStatuses ?? []).map((row) => [dayStatusKey(String(row.employee_id), String(row.work_date).slice(0, 10)), row])), [rangeData]);

  const employeeEntries = useCallback((employeeId: string, date: string) => timesheetIndex.get(`${employeeId}|${date}`) ?? [], [timesheetIndex]);
  const assignmentIds = useCallback((employeeId: string, date: string) => (assignmentIndex.get(employeeId) ?? []).filter((row) => inRange(date, row.date_from, row.date_to)).map((row) => String(row.project_id ?? "")).filter(Boolean), [assignmentIndex]);
  const approvedLeave = useCallback((employeeId: string, date: string) => (approvedLeaveIndex.get(employeeId) ?? []).find((row) => inRange(date, row.date_from, row.date_to)) ?? null, [approvedLeaveIndex]);
  const sickMarker = useCallback((employeeId: string, date: string) => dayStatusIndex.get(dayStatusKey(employeeId, date))?.status === "sick", [dayStatusIndex]);
  const employeeDay = useCallback((employee: Row, date: string): EmployeeDay => {
    const employeeId = String(employee.id);
    if (!employedOn(employee, date)) return { employee, name: fullName(employee), status: "outside", statusLabel: "Poza zatrudnieniem", location: "—", hours: 0, overtime: 0 };
    const leave = isPolishWorkingDay(date) ? approvedLeave(employeeId, date) : null;
    const sick = sickMarker(employeeId, date);
    const sheets = employeeEntries(employeeId, date);
    const hours = sheets.reduce((sum, row) => sum + Number(row.hours ?? 0), 0);
    const overtime = sheets.reduce((sum, row) => sum + Number(row.overtime_hours ?? 0), 0);
    const sheetProjectIds = sheets.map((row) => row.project_id ? String(row.project_id) : row.team_id ? teamProjects.get(String(row.team_id)) ?? "" : "").filter(Boolean);
    const assignmentProjectIds = assignmentIds(employeeId, date);
    const projectIds = Array.from(new Set(sheetProjectIds.length ? sheetProjectIds : assignmentProjectIds));
    const location = projectIds.map((id) => projectNames.get(id) ?? "Inwestycja").join(" / ") || "Brak przypisania";
    if (sick && leave) return { employee, name: fullName(employee), status: "conflict", statusLabel: "Chorobowe + urlop / nieobecność", location, hours, overtime };
    if (sick && (hours > 0 || overtime > 0)) return { employee, name: fullName(employee), status: "conflict", statusLabel: "Chorobowe + wpis czasu", location, hours, overtime };
    if (leave && (hours > 0 || overtime > 0)) return { employee, name: fullName(employee), status: "conflict", statusLabel: "Urlop / nieobecność + wpis czasu", location, hours, overtime };
    if (sick) return { employee, name: fullName(employee), status: "sick", statusLabel: "Chorobowe", location: "Chorobowe", hours: 0, overtime: 0 };
    if (leave) {
      const label = leaveLabels[String(leave.leave_type ?? "other")] ?? "Nieobecność";
      return { employee, name: fullName(employee), status: String(leave.leave_type) === "sick" ? "sick" : leaveIsVacation(leave) ? "vacation" : "absence", statusLabel: label, location: label, hours: 0, overtime: 0 };
    }
    if (hours > 0 || overtime > 0) return { employee, name: fullName(employee), status: "work", statusLabel: "Praca", location, hours, overtime };
    if (!isPolishWorkingDay(date)) return { employee, name: fullName(employee), status: "free", statusLabel: "Dzień wolny", location, hours: 0, overtime: 0 };
    if (date > data.referenceDate) return { employee, name: fullName(employee), status: "planned", statusLabel: "Plan / przyszły dzień", location, hours: 0, overtime: 0 };
    return { employee, name: fullName(employee), status: "missing", statusLabel: assignmentProjectIds.length ? "Brak wpisu czasu" : "Brak danych", location: assignmentProjectIds.length ? location : "Brak przypisania", hours: 0, overtime: 0 };
  }, [approvedLeave, assignmentIds, employeeEntries, projectNames, sickMarker, teamProjects, data.referenceDate]);

  const selectedRows = useMemo(() => rangeData ? data.employees.map((employee) => employeeDay(employee, selectedDate)) : [], [data.employees, employeeDay, selectedDate, rangeData]);
  const shownRows = selectedRows.filter(row => matchesHrEmployee(row.name, query) && (!focusedEmployee || String(row.employee.id) === focusedEmployee));
  const boardGroups = groupHrBoard(selectedRows.filter(row => row.status !== "outside" && matchesHrEmployee(row.name, query)), row => {
    if (groupBy === "status") return row.statusLabel;
    if (groupBy === "project") return row.location;
    const employeeId = String(row.employee.id);
    const explicit = employeeEntries(employeeId, selectedDate).map(entry => String(entry.team_id ?? "")).filter(Boolean);
    const assigned = (assignmentIndex.get(employeeId) ?? []).filter(entry => inRange(selectedDate, entry.date_from, entry.date_to)).map(entry => String(entry.source_team_id ?? "")).filter(Boolean);
    const teams = [...new Set(explicit.length ? explicit : assigned)].map(id => teamNames.get(id) ?? "Brygada");
    return teams.join(" / ") || "Bez przypisanej brygady";
  });
  const selectedSummary = useMemo(() => ({
    work: selectedRows.filter((row) => row.status === "work").length,
    vacation: selectedRows.filter((row) => row.status === "vacation").length,
    sick: selectedRows.filter((row) => row.status === "sick").length,
    absence: selectedRows.filter((row) => row.status === "absence").length,
    missing: selectedRows.filter((row) => row.status === "missing").length,
    conflict: selectedRows.filter((row) => row.status === "conflict").length
  }), [selectedRows]);
  const daySummaries = useMemo(() => new Map(days.map((day) => {
    const value = isoDate(day);
    const rows = rangeData ? data.employees.map((employee) => employeeDay(employee, value)) : [];
    const work = rows.filter((row) => row.status === "work").length;
    const vacation = rows.filter((row) => row.status === "vacation").length;
    const sick = rows.filter((row) => row.status === "sick").length;
    const absence = rows.filter((row) => row.status === "absence").length;
    const missing = rows.filter((row) => row.status === "missing").length;
    const conflict = rows.filter((row) => row.status === "conflict").length;
    return [value, { work, vacation, sick, absence, missing, conflict, signalTotal: work + vacation + sick + absence + missing + conflict }];
  })), [data.employees, days, employeeDay, rangeData]);
  const monthLabel = view === "month" ? parseIso(anchorDate).toLocaleDateString("pl-PL", { month: "long", year: "numeric" }) : visibleFrom === visibleTo ? parseIso(visibleFrom).toLocaleDateString("pl-PL") : parseIso(visibleFrom).toLocaleDateString("pl-PL") + " – " + parseIso(visibleTo).toLocaleDateString("pl-PL");
  const selected = parseIso(selectedDate);
  const selectedLabel = selected.toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return <section className={styles.calendarPanel} aria-label="Kalendarz i tablica kadr" data-hr-editable-calendar="1">
    <header className={styles.header}>
      <div className={styles.titleBlock}><span className={styles.icon}><CalendarDays size={18} /></span><div><p className={styles.kicker}>Pulpit kadr</p><h2>Kalendarz kadr</h2><p>Kliknij dzień i przypisz pracę, Urlop albo Chorobowe. Urlop tworzy wniosek; Chorobowe jest wyłącznie znacznikiem ewidencji.</p></div></div>
      <strong className={styles.monthTitle}>{monthLabel}</strong>
      <div className={styles.controls}><button type="button" className={styles.iconButton} onClick={() => move(-1)} aria-label="Poprzedni okres"><ChevronLeft size={17} /></button><button type="button" className={styles.todayButton} onClick={() => { setAnchorDate(data.referenceDate); selectDate(data.referenceDate); }}>Dzisiaj</button><button type="button" className={styles.iconButton} onClick={() => move(1)} aria-label="Następny okres"><ChevronRight size={17} /></button></div>
    </header>
    <div className={styles.operationalToolbar}>
      <div className={styles.segments} aria-label="Zakres kalendarza">{([["day","Dzień"],["week","Tydzień"],["eleven","11 dni"],["month","Miesiąc"]] as const).map(([id,label]) => <button type="button" key={id} aria-pressed={view === id && !board} onClick={() => { setBoard(false); changeView(id); }}>{label}</button>)}<button type="button" aria-pressed={board} onClick={() => { setBoard(!board); setFocusedEmployee(null); }}>Tablica</button></div>
      <label className={styles.quickDate}>Data <input type="date" value={selectedDate} onChange={event => { if (event.target.value) { setAnchorDate(event.target.value); selectDate(event.target.value); } }} /></label>
      <label className={styles.quickDate}>Pracownik <input type="search" value={query} placeholder="Szukaj…" onChange={event => { setQuery(event.target.value); setFocusedEmployee(null); }} /></label>
    </div>
    {loading ? <div className={styles.empty} role="status">Ładowanie ewidencji wybranego okresu…</div> : null}
    {dayStatusError ? <div className={styles.syncError} role="alert">{dayStatusError} <button type="button" onClick={reload}>Ponów</button></div> : null}
    {rangeData && board ? <div className={styles.board}><div className={styles.boardHeader}><strong>Tablica operacyjna · {selectedLabel}</strong><label>Grupuj według <select value={groupBy} onChange={event => setGroupBy(event.target.value as typeof groupBy)}><option value="project">Inwestycji / miejsca pracy</option><option value="team">Brygad</option><option value="status">Statusu dnia</option></select></label></div>
      <div className={styles.boardColumns}>{boardGroups.map(([label,rows]) => <section key={label} className={styles.boardColumn}><h3>{label} <small>{rows.length}</small></h3>{rows.map(row => <button type="button" key={String(row.employee.id)} className={styles.boardCard} onClick={() => { setFocusedEmployee(String(row.employee.id)); document.getElementById("hr-selected-day")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }}><strong>{row.name}</strong><span><i className={styles["status_" + row.status]} />{row.statusLabel}</span><small>{row.hours + row.overtime > 0 ? formatHours(row.hours + row.overtime) + " h" : "Bez zarejestrowanych godzin"}</small></button>)}</section>)}</div>{!boardGroups.length ? <p className={styles.empty}>Brak pracowników dla wybranego filtra.</p> : null}</div> : null}

    {rangeData && !board ? <div className={styles.calendarScroll}><div className={styles.calendarGrid + " " + styles["view_" + view]} role="grid" aria-label={monthLabel}>
      {view === "month" ? weekdays.map((weekday, index) => <div className={`${styles.weekday} ${index > 4 ? styles.weekendLabel : ""}`} role="columnheader" key={weekday}>{weekday}</div>) : null}
      {days.map((day) => {
        const value = isoDate(day); const currentMonth = view !== "month" || day.getMonth() === parseIso(anchorDate).getMonth(); const isToday = value === data.referenceDate; const isSelected = value === selectedDate; const isWeekend = day.getDay() === 0 || day.getDay() === 6;
        const summary = daySummaries.get(value) ?? { work: 0, vacation: 0, sick: 0, absence: 0, missing: 0, conflict: 0, signalTotal: 0 };
        const { work, vacation, sick, absence, missing, conflict, signalTotal } = summary;
        return <button type="button" role="gridcell" aria-selected={isSelected} aria-label={day.toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} className={`${styles.day} ${!currentMonth ? styles.outside : ""} ${isWeekend ? styles.weekend : ""} ${isToday ? styles.today : ""} ${isSelected ? styles.selected : ""}`} key={value} onClick={() => selectDate(value)}>
          <div className={styles.dayTop}><span className={styles.dayNumber}>{view === "month" ? day.getDate() : day.toLocaleDateString("pl-PL", { weekday: "short", day: "numeric", month: "numeric" })}</span>{isToday ? <span className={styles.todayChip}>Dziś</span> : null}</div>
          <div className={styles.dayCounters} aria-hidden="true">{work ? <span className={styles.counterWork}>{work}</span> : null}{vacation ? <span className={styles.counterVacation}>{vacation}</span> : null}{sick ? <span className={styles.counterSick}>{sick}</span> : null}{absence ? <span className={styles.counterAbsence}>{absence}</span> : null}{missing ? <span className={styles.counterMissing}>{missing}</span> : null}{conflict ? <span className={styles.counterConflict}>{conflict}</span> : null}</div>
          <span className={styles.stateBar} aria-hidden="true">{work ? <i className={styles.barWork} style={{ flexGrow: work / Math.max(1, signalTotal) }} /> : null}{vacation ? <i className={styles.barVacation} style={{ flexGrow: vacation / Math.max(1, signalTotal) }} /> : null}{sick ? <i className={styles.barSick} style={{ flexGrow: sick / Math.max(1, signalTotal) }} /> : null}{absence ? <i className={styles.barAbsence} style={{ flexGrow: absence / Math.max(1, signalTotal) }} /> : null}{missing ? <i className={styles.barMissing} style={{ flexGrow: missing / Math.max(1, signalTotal) }} /> : null}{conflict ? <i className={styles.barConflict} style={{ flexGrow: conflict / Math.max(1, signalTotal) }} /> : null}</span>
        </button>;
      })}
    </div></div> : null}

    {rangeData ? <section className={styles.dayDrawer} id="hr-selected-day" key={selectedDate} aria-label={`Status pracowników: ${selectedLabel}`}>
      <header className={styles.drawerHeader}><div><small>Wybrany dzień</small><h3>{selectedLabel}</h3></div><div className={styles.drawerStatusRow}><div className={styles.summaryChips}><span className={styles.summaryWork}>{selectedSummary.work} praca</span><span className={styles.summaryVacation}>{selectedSummary.vacation} urlop</span><span className={styles.summarySick}>{selectedSummary.sick} chorobowe</span><span className={styles.summaryAbsence}>{selectedSummary.absence} nieobecność</span><span className={styles.summaryMissing}>{selectedSummary.missing} brak wpisu</span>{selectedSummary.conflict ? <span className={styles.summaryConflict}>{selectedSummary.conflict} konflikt</span> : null}</div><div className={styles.legend} aria-label="Legenda statusów kalendarza"><span><i className={styles.legendWork} /> Praca</span><span><i className={styles.legendVacation} /> Urlop</span><span><i className={styles.legendSick} /> Chorobowe</span><span><i className={styles.legendAbsence} /> Nieobecność</span><span><i className={styles.legendMissing} /> Brak wpisu</span><span><i className={styles.legendConflict} /> Konflikt danych</span></div></div></header>
      {focusedEmployee ? <button className={styles.clearFocus} type="button" onClick={() => setFocusedEmployee(null)}>Pokaż pozostałych pracowników</button> : null}
      <div className={styles.employeeTable}>
        <div className={styles.tableHead}><span><UsersRound size={14} /> Pracownik</span><span><MapPin size={14} /> Tryb dnia / inwestycja</span><span><Clock3 size={14} /> Godziny</span></div>
        {shownRows.length ? shownRows.map((row) => {
          const employeeId = String(row.employee.id); const entries = employeeEntries(employeeId, selectedDate); const suggestedProjectId = assignmentIds(employeeId, selectedDate)[0] ?? ""; const editable = row.status !== "outside"; const leave = isPolishWorkingDay(selectedDate) ? approvedLeave(employeeId, selectedDate) : null; const sick = sickMarker(employeeId, selectedDate);
          return <div className={styles.employeeRow} key={employeeId}>
            <div className={styles.employeeCell}>
              <i className={`${styles.statusDot} ${styles[`status_${row.status}`]}`} aria-hidden="true" />
              <button type="button" className={styles.employeeLink} onClick={() => onOpenEmployeeCalendar?.(employeeId, selectedDate)} title={`Otwórz kalendarz pracy: ${row.name}`}>{row.name}</button>
              <small className={`${styles.statusBadge} ${styles[`badge_${row.status}`]}`}>{row.statusLabel}</small>
            </div>
            {editable ? <div className={styles.inlineEditorCell}><HrTimesheetEntryEditor159 workspaceId={workspaceId} employeeId={employeeId} employeeName={row.name} workDate={selectedDate} projects={data.projects} entries={entries} canWrite={canWrite} variant="inline" suggestedProjectId={suggestedProjectId} leave={leave} dayStatus={sick ? "sick" : null} enableSickStatus onDayStatusChanged={reload} onChanged={reload} /></div> : <><div className={styles.locationCell}><span>{row.location}</span></div><div className={styles.hoursCell}><strong>{formatHours(row.hours + row.overtime)} h</strong>{row.overtime > 0 ? <small>w tym {formatHours(row.overtime)} nadg.</small> : null}</div></>}
          </div>;
        }) : <div className={styles.empty}>Brak pracowników w ewidencji.</div>}
      </div>
    </section> : null}
  </section>;
}
