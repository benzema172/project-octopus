"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import styles from "./TenderLoop.module.css";
import workspaceStyles from "./TenderWorkspace.module.css";
import { WORKSPACE_VIEWS, TENDER_DETAIL_VIEWS, DEADLINE_LABELS, deadlineAgenda, compareOfferDeadline, canEstimate, type WorkspaceView, type TenderDetailView, type TenderDeadline } from "./tender-workspace-view";
import TenderEstimate from "./TenderEstimate";
import TenderRadiusMap from "./TenderRadiusMap";
import TenderMarketComparison from "./TenderMarketComparison";
import { TenderValueSettings,TenderValueEditor } from "./TenderValue";
import type { TenderValue,StoredValueThresholds } from "@/lib/tenders/value";
import { geoReviewCounts,geoReviewLabel,type GeoReviewFields } from "./tender-geo-review-view";
import { defaultIndustries, industryChoices, type Industry } from "@/lib/tenders/industries";
import { deadlineInfo, offerChecks } from "@/lib/tenders/offer-review";
import { MAX_RADIUS_KM } from "@/lib/tenders/policy";
import { BZP_PROVINCES,REGIONAL_WINDOWS,DEFAULT_REGIONAL_WINDOW,type BzpProvince,type RegionalWindow } from "@/lib/tenders/bzp-regions";

import {PHASES, type Phase, LOCATION_LABELS, type LocationFilter, type LocationBucket, tenderLocation as currentLocation, matchesPhase, matchesLocation, worksiteSummary, tenderMapSites, pointLocation, type WorksiteFields} from "./tender-loop-view";
type Tender = {
  id: string; title: string; reference?: string | null; buyer?: string | null; work_location?: string | null;
  latitude?: number | null; longitude?: number | null; distance_km?: number | null; location_accuracy_km?: number | null; source?: string | null;
  source_url?: string | null; procedure_url?: string | null; status: Phase; offer_deadline?: string | null;
  questions_deadline?: string | null; site_visit_at?: string | null; wadium?: number | string | null;
  notes?: string | null; formal_checklist?: unknown; updated_at?: string | null;
} & TenderValue & GeoReviewFields & WorksiteFields;
type Settings = { enabled: boolean; radius_km: number; center_lat: number | null; center_lon: number | null; area_label: string; keywords: string[]; sources: string[]; industries: Industry[] } & StoredValueThresholds;
type Run = { id?: string; status?: string; started_at?: string; finished_at?: string; created_at?: string; error?: string | null; message?: string | null; details?: unknown; summary?: unknown };
type Question = { id: string; title?: string | null; body: string; evidence?: unknown; status: string; version: number; receipt?: unknown; created_at?: string | null };
type Revision = { id: string; title: string; source_url?: string | null; content_excerpt?: string | null; version?: number | string | null; created_at?: string | null };
type Index = { tenders: Tender[]; settings?: Partial<Settings> | null; runs?: Run[] };
type TenderEvent = {id: string; kind: string; created_at?: string; detail?: {title?: string; source_url?: string; old_deadline?: string; new_deadline?: string; excerpt?:string; impact?:string; resolution?:string; event_id?:string; estimate_revision?:number|null; baseline_revision?:number}};
type Detail = { tender: Tender; documents: Revision[]; questions: Question[]; events?: TenderEvent[]; pendingClarifications?: TenderEvent[]; estimates?: {revision?:number} };
const FORMAL_FIELDS = { scope: "Zakres i części", qualifications: "Kwalifikacje i referencje", documents: "Dokumenty i tryb złożenia", deadline: "Terminy i zmiany", site_visit: "Wizja lokalna", wadium: "Wadium i zabezpieczenia" };
const DEFAULTS: Settings = { enabled: false, radius_km: 40, center_lat: 52.808, center_lon: 17.199, area_label: "Wągrowiec", keywords: [], sources: ["bzp"], industries: [...defaultIndustries] };
const TZ = "Europe/Warsaw";
const inputDateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function displayDate(value?: string | null) {
  if (!value) return "Nie ustalono";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("pl-PL", { dateStyle: "medium", timeStyle: "short", timeZone: TZ });
}
function localDate(value?: string | null) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? inputDateFormat.format(date).replace(" ", "T") : "";
}
function dateForApi(value: string) {
  if (!value) return null;
  // Convert the selected Warsaw time without relying on the browser's locale or time zone.
  const nominal = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(nominal)) throw new Error("Nieprawidłowa data lub godzina.");
  const matched = [1, 2].map((h) => new Date(nominal - h * 3600000)).filter((date) => localDate(date.toISOString()) === value);
  if (!matched.length) throw new Error("Ta godzina nie istnieje w strefie Europe/Warsaw.");
  if (matched.length > 1) throw new Error("Godzina jest niejednoznaczna z powodu zmiany czasu. Zapisz termin poza powtarzaną godziną lub wpisz go w notatce do potwierdzenia.");
  return matched[0].toISOString();
}
function parseURL(value?: string | null) {
  try {
    if (!value) return null;
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
function sourceLink(value: string | null | undefined, text: string) {
  const href = parseURL(value);
  return href && <a className={styles.button} href={href} target="_blank" rel="noopener noreferrer">{text} ↗</a>;
}
function formString(data: FormData, key: string) { return String(data.get(key) ?? "").trim(); }
function lines(value: string) { return value.split(/[\r\n,]+/).map((v) => v.trim()).filter(Boolean); }
function stripText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(stripText).filter(Boolean).join("\n");
  if (value && typeof value === "object") return Object.entries(value).map(([k, v]) => `${k}: ${stripText(v)}`).join("\n");
  return value == null ? "" : String(value);
}
function formatQuestion(question: Question) { return [question.title, question.body].filter(Boolean).join("\n\n"); }
function Field({ label, children, full }: { label: string; children: ReactNode; full?: boolean }) {
  return <label className={styles.field + (full ? " " + styles.full : "")}>{label}{children}</label>;
}
function Fact({ title, children }: { title: string; children: ReactNode }) { return <div><dt>{title}</dt><dd>{children || "Nie ustalono"}</dd></div>; }
type Mutate = (action: string, extra?: Record<string, unknown>, message?: string) => Promise<boolean>;

function Profile({ profile, runs, canWrite, busy, mutate }: { profile: Settings; runs: Run[]; canWrite: boolean; busy: boolean; mutate: Mutate }) {
  const profileKey = JSON.stringify(profile);
  const last = runs[0];
  const [radius,setRadius]=useState(Math.max(1,Math.min(MAX_RADIUS_KM,Math.round(profile.radius_km))));
  const [lat,setLat]=useState(String(profile.center_lat??"")), [lon,setLon]=useState(String(profile.center_lon??""));
  const [area,setArea]=useState(profile.area_label);
  const [mapOpen,setMapOpen]=useState(false);
  return <section className={styles.panel}>
    <div className={workspaceStyles.viewHead}><div><h2>Profil monitorowania</h2><p>{profile.enabled ? "Włączony" : "Wyłączony"} · {profile.area_label} + {profile.radius_km} km</p></div></div>
    <div className={styles.stack}>
      <p className={styles.muted}>Wyniki obejmują skonfigurowane i obsługiwane źródła, nie cały rynek. Część postępowań może nie mieć potwierdzonego miejsca robót lub terminu. Skan obejmuje ostatnie 36 godzin publikacji (BZP: roboty i usługi; TED: ogłoszenia i zmiany w Polsce). Osobne uzupełnienie BZP umożliwia przegląd publikacji do 60 dni wstecz, po jednym ograniczonym przedziale i województwie na skan. Punkty miejscowości z GUGiK są przybliżone, nie stanowią adresu budowy. Terminy zawsze sprawdź w oficjalnym postępowaniu.</p>
      {canWrite && <form key={profileKey} className={`${styles.grid} ${styles.fieldset}`} onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void mutate("settings", { settings: { enabled: data.has("enabled"), area_label: formString(data, "area"), radius_km: Number(data.get("radius")), center_lat: Number(data.get("lat")), center_lon: Number(data.get("lon")), keywords: lines(formString(data, "keywords")), sources: data.getAll("sources"), industries: data.getAll("industries") } }, "Profil zapisany. Nowy zakres obowiązuje od następnego skanu.");
      }}>
        <label className={`${styles.check} ${styles.full}`}><input name="enabled" type="checkbox" defaultChecked={profile.enabled} />Włącz profil monitorowania</label>
        <Field label="Obszar"><input name="area" required maxLength={100} value={area} onChange={event=>setArea(event.target.value)} /></Field>
        <div className={styles.radiusControl}><label htmlFor="tender-radius">Promień od środka <strong>{radius} km</strong></label><input id="tender-radius" name="radius" type="range" min={1} max={MAX_RADIUS_KM} step={1} value={radius} onChange={event=>setRadius(Number(event.target.value))} aria-valuetext={`${radius} kilometrów`} /><div className={styles.rangeLabels}><span>1 km</span><span>150 km</span></div></div>
        {profile.radius_km>MAX_RADIUS_KM&&<p className={styles.notice+" "+styles.full}>Dotychczasowy promień przekracza 150 km. Po zapisaniu będzie wynosił {radius} km.</p>}
        <div className={styles.full}><button type="button" className={styles.button} aria-expanded={mapOpen} onClick={()=>setMapOpen(value=>!value)}>{mapOpen?"Ukryj podgląd obszaru":"Pokaż podgląd obszaru ustawień"}</button></div>
        {mapOpen&&<div className={styles.full}><TenderRadiusMap lat={lat.trim()?Number(lat):NaN} lon={lon.trim()?Number(lon):NaN} radius={radius} area={area} showTiles={true} {...{onRadiusChange:setRadius}}/></div>}
        <Field label="Szerokość geograficzna"><input name="lat" type="number" step="any" min={-90} max={90} required value={lat} onChange={event=>setLat(event.target.value)} /></Field>
        <Field label="Długość geograficzna"><input name="lon" type="number" step="any" min={-180} max={180} required value={lon} onChange={event=>setLon(event.target.value)} /></Field>
        <fieldset className={`${styles.full} ${styles.profileChoices}`}><legend>Branże do wyszukiwania</legend>
          <div className={styles.grid}>{Object.entries(industryChoices).map(([id,label])=><label key={id} className={styles.check}><input name="industries" value={id} type="checkbox" defaultChecked={profile.industries.includes(id as Industry)} />{label}</label>)}</div>
          <small>Zaznacz wszystkie, które Cię interesują. Własne słowa kluczowe poszerzają wybór w pobranych robotach i usługach; nie zastępują weryfikacji zakresu.</small>
        </fieldset>
        <Field label="Dodatkowe słowa kluczowe (osobne wiersze lub przecinki)" full><textarea name="keywords" defaultValue={profile.keywords.join("\n")} placeholder="np. konkretne roboty, urządzenia, technologie" /></Field>
        <fieldset className={`${styles.full} ${styles.profileChoices}`}><legend>Oficjalne źródła</legend><div className={styles.grid}>
          <label className={styles.check}><input name="sources" value="bzp" type="checkbox" defaultChecked={profile.sources.includes("bzp")} />BZP / e-Zamówienia</label>
          <label className={styles.check}><input name="sources" value="ted" type="checkbox" defaultChecked={profile.sources.includes("ted")} />TED (UE)</label>
        </div><small>Nie jest to komplet wszystkich platform. Sprawdź wynik ostatniego skanu.</small></fieldset>
        <div className={`${styles.actions} ${styles.full}`}><button disabled={busy} className={styles.primary}>Zapisz profil</button></div>
      </form>}
      {!canWrite && <p className={styles.muted}>Źródła: {profile.sources.join(", ") || "nie skonfigurowano"} · Branże: {profile.industries.map(id=>industryChoices[id]).join(", ") || "tylko słowa kluczowe"}</p>}
      <div className={styles.stack}>
        <h3>Ostatnie skany</h3>
        {!last && <p className={styles.muted}>Brak uruchomień do pokazania.</p>}
        {runs.slice(0, 5).map((run, i) => <div key={run.id ?? i} className={styles.listItem}>
          <div className={styles.inline}><strong>{displayDate(run.finished_at ?? run.started_at ?? run.created_at)}</strong><span className={styles.chip}>{({ ok: "Zakończony", completed: "Zakończony", success: "Zakończony", partial: "Częściowy", failed: "Błąd", error: "Błąd", running: "W toku", skipped: "Pominięty" } as Record<string, string>)[run.status ?? ""] ?? (run.status || "Status nieznany")}</span></div>
          {(run.error || run.message || run.details || run.summary) ? <p className={styles.body}>{run.error || run.message || stripText(run.details ?? run.summary)}</p> : null}
        </div>)}
      </div>
    </div>
  </section>;
}

function TenderForm({ tender, busy, onSubmit }: { tender?: Tender; busy: boolean; onSubmit: (data: Record<string, unknown>) => Promise<boolean> }) {
  const [formError, setFormError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      setFormError("");
      const result = await onSubmit({
        title: formString(data, "title"),
        wadium: formString(data, "wadium") ? Number(data.get("wadium")) : null,
        ...Object.fromEntries(["reference", "buyer", "work_location", "source_url", "procedure_url", "notes"].map((key) => [key, formString(data, key) || null])),
        ...Object.fromEntries(["offer_deadline", "questions_deadline", "site_visit_at"].map((key) => [key, dateForApi(formString(data, key))])),
        formal_checklist: Object.fromEntries(Object.keys(FORMAL_FIELDS).map((key) => [key, data.has(`check-${key}`)])),
      });
      if (result && !tender) form.reset();
    } catch (error) { setFormError(error instanceof Error ? error.message : "Sprawdź dane formularza."); }
  }
  const checklist = (tender?.formal_checklist ?? {}) as Record<string, unknown>;
  return <form className={`${styles.grid} ${styles.fieldset}`} onSubmit={submit}>
    {formError && <p role="alert" className={`${styles.alert} ${styles.full}`}>{formError}</p>}
    <Field label="Nazwa postępowania" full><input name="title" defaultValue={tender?.title} maxLength={400} required /></Field>
    <Field label="Numer referencyjny"><input name="reference" defaultValue={tender?.reference ?? ""} maxLength={160} /></Field>
    <Field label="Zamawiający"><input name="buyer" defaultValue={tender?.buyer ?? ""} maxLength={300} /></Field>
    <Field label="Miejsce robót (nie adres zamawiającego)"><input name="work_location" defaultValue={tender?.work_location ?? ""} maxLength={300} /></Field>
    <div className={styles.field}><span>Źródło rekordu</span><strong>{tender?.source??"Ręcznie dodany"}</strong><small>Współrzędne wpisz po zapisaniu w sekcji potwierdzenia miejsca robót.</small></div>
    <Field label="Link do ogłoszenia"><input name="source_url" type="url" defaultValue={tender?.source_url ?? ""} /></Field>
    <Field label="Link do oficjalnej platformy postępowania"><input name="procedure_url" type="url" defaultValue={tender?.procedure_url ?? ""} /></Field>
    <Field label="Termin oferty (czas polski)"><input name="offer_deadline" type="datetime-local" defaultValue={localDate(tender?.offer_deadline)} /></Field>
    <Field label="Termin pytań (czas polski)"><input name="questions_deadline" type="datetime-local" defaultValue={localDate(tender?.questions_deadline)} /></Field>
    <Field label="Wizja lokalna (czas polski)"><input name="site_visit_at" type="datetime-local" defaultValue={localDate(tender?.site_visit_at)} /></Field>
    <Field label="Wadium (PLN, jeżeli podano)"><input name="wadium" type="number" min={0} step="0.01" defaultValue={tender?.wadium ?? ""} /></Field>
    <Field label="Notatki: warunki, wadium, ryzyka, wyjaśnienia" full><textarea name="notes" defaultValue={tender?.notes ?? ""} maxLength={18000} /></Field>
    <div className={`${styles.full} ${styles.grid}`}>
      <strong className={styles.full}>Sprawdzono w analizie formalnej</strong>
      {Object.entries(FORMAL_FIELDS).map(([key, name]) =>
        <label key={key} className={styles.check}><input name={`check-${key}`} type="checkbox" defaultChecked={checklist[key] === true} />{name}</label>
      )}
    </div>
    <div className={`${styles.actions} ${styles.full}`}><button disabled={busy} className={styles.primary}>{tender ? "Zapisz dane i checklistę" : "Dodaj postępowanie"}</button></div>
  </form>;
}

function DocumentRevisions({ detail, canWrite, busy, mutate }: { detail: Detail; canWrite: boolean; busy: boolean; mutate: Mutate }) {
  return <section className={`${styles.panel} ${styles.stack}`} aria-label="Dokumenty i wersje">
    <h2>Dokumenty i wersje</h2>
    {!detail.documents.length && <p className={styles.muted}>Brak zapisanych wersji dokumentów.</p>}
    {detail.documents.map((doc) => <article key={doc.id} className={`${styles.listItem} ${styles.stack}`}>
      <h3>{doc.title}</h3>
      <p className={styles.muted}>{doc.version != null ? `Wersja ${doc.version} · ` : ""}{displayDate(doc.created_at)}</p>
      {doc.content_excerpt && <p className={styles.body}>{doc.content_excerpt}</p>}
      <div>{sourceLink(doc.source_url, "Otwórz dokument źródłowy")}</div>
    </article>)}
    {canWrite && <details>
      <summary>Dodaj wersję, zapis odpowiedzi lub korektę</summary>
      <form className={`${styles.grid} ${styles.fieldset} ${styles.listItem}`} onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const ok = await mutate("document", { tenderId: detail.tender.id, document: { title: formString(data, "title"), source_url: formString(data, "source_url") || null, content_excerpt: formString(data, "content_excerpt") || null } }, "Zapisano wersję dokumentu.");
        if (ok) form.reset();
      }}>
        <Field label="Tytuł" full><input name="title" required maxLength={300} /></Field>
        <Field label="Adres źródłowy" full><input name="source_url" type="url" /></Field>
        <Field label="Wyciąg lub opis zmian" full><textarea name="content_excerpt" maxLength={20000} /></Field>
        <div className={styles.full}><button className={styles.primary} disabled={busy}>Zapisz wersję</button></div>
      </form>
    </details>}
  </section>;
}

function QuestionForm({ question, tenderId, busy, mutate }: { question?: Question; tenderId: string; busy: boolean; mutate: Mutate }) {
  return <form className={`${styles.grid} ${styles.fieldset}`} onSubmit={async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const ok = await mutate("saveQuestion", { tenderId, question: { ...(question ? { id: question.id, version: question.version } : {}), title: formString(data, "title"), body: formString(data, "body"), evidence: formString(data, "evidence") } }, "Zapisano roboczą wersję pytania.");
    if (ok && !question) form.reset();
  }}>
    <Field label="Tytuł pytania" full><input name="title" required maxLength={220} defaultValue={question?.title ?? ""} /></Field>
    <Field label="Treść pytania do zamawiającego" full><textarea name="body" required maxLength={10000} defaultValue={question?.body ?? ""} /></Field>
    <Field label="Podstawa: dokument, strona, rysunek, poz. przedmiaru" full><textarea name="evidence" maxLength={6000} defaultValue={stripText(question?.evidence)} /></Field>
    <div className={styles.full}><button className={styles.primary} disabled={busy}>Zapisz szkic</button></div>
  </form>;
}

function Questions({ detail, canWrite, canApprove, busy, mutate }: { detail: Detail; canWrite: boolean; canApprove: boolean; busy: boolean; mutate: Mutate }) {
  const [copy, setCopy] = useState<{ id: string; status: string } | null>(null);
  const tenderId = detail.tender.id;
  const phaseAllowsDrafting = ["detailed", "priced"].includes(detail.tender.status);
  const externalUrl = parseURL(detail.tender.procedure_url);
  const approvedQuestions = detail.questions.filter((q) => q.status === "approved");
  const packet = approvedQuestions.map((q, i) => `${i + 1}. ${formatQuestion(q)}`).join("\n\n");
  const packetLength = packet.length;
  return <section className={`${styles.panel} ${styles.stack}`} aria-label="Pytania do zamawiającego">
    <div className={styles.toolbar}><h2>Pytania do zamawiającego</h2>
      {canWrite && phaseAllowsDrafting && <button className={styles.button} disabled={busy || !detail.documents.some((doc) => doc.content_excerpt?.trim())} onClick={() => void mutate("draftQuestions", { tenderId }, "Zapisano propozycje do przejrzenia. Niczego nie wysłano.")}>Zaproponuj pytania z dokumentów</button>}
    </div>
    <p className={styles.muted}>Termin według zapisanych danych: {displayDate(detail.tender.questions_deadline)}. Projekt nie przekazuje treści na zewnątrz. Zatwierdzenie pozwala skopiować konkretną wersję i przejść na platformę; wysłanie wykonujesz tam we własnym imieniu.</p>
    {canApprove && approvedQuestions.length > 0 && <div className={styles.toolbar}>
      <p className={styles.muted}>Zatwierdzony pakiet: {approvedQuestions.length} pytań · {packetLength.toLocaleString("pl-PL")} / 10 000 znaków.</p>
      <button type="button" className={styles.button} disabled={packetLength > 10000} onClick={async () => {
        try {
          await navigator.clipboard.writeText(packet);
          setCopy({ id: "packet", status: "Skopiowano zatwierdzony pakiet. Niczego nie wysłano." });
        } catch { setCopy({ id: "packet", status: "Schowek niedostępny. Skopiuj treść ręcznie." }); }
      }}>Kopiuj zatwierdzony pakiet</button>
      {packetLength > 10000 && <p className={styles.notice}>Pakiet przekracza 10 000 znaków. Kopiuj pytania osobno; tekst nie zostanie obcięty.</p>}
      {copy?.id === "packet" && <p role="status">{copy.status}</p>}
    </div>}
    {!phaseAllowsDrafting && <p className={styles.notice}>Propozycje i nowe szkice są dostępne po drugiej decyzji: „Bierz 2”.</p>}
    {canWrite && phaseAllowsDrafting && !detail.documents.some((doc) => doc.content_excerpt?.trim()) && <p className={styles.muted}>Aby wygenerować propozycje, dodaj najpierw wyciąg z dokumentu lub treść korekty.</p>}
    {!detail.questions.length && <p className={styles.muted}>Nie zapisano jeszcze pytań.</p>}
    {detail.questions.map((question) => {
      const editable = ["draft", "proposed", "manual"].includes(question.status);
      const approved = question.status === "approved";
      const sent = ["sent", "recorded"].includes(question.status);
      return <article key={`${question.id}:${question.version}`} className={`${styles.listItem} ${styles.stack}`}>
        <div className={styles.toolbar}>
          <h3>{question.title || "Pytanie bez tytułu"}</h3>
          <span className={styles.chip}>{approved ? "Zatwierdzone" : sent ? "Zapisano wysłanie" : editable ? "Szkic" : question.status} · wersja {question.version}</span>
        </div>
        <p className={styles.body}>{question.body}</p>
        {!!question.evidence && <p className={styles.body}><strong>Podstawa: </strong>{stripText(question.evidence)}</p>}
        {!!question.receipt && <p className={styles.body}><strong>Potwierdzenie z platformy: </strong>{stripText(question.receipt)}</p>}
        {canWrite && editable && phaseAllowsDrafting && <details><summary>Edytuj szkic</summary><QuestionForm question={question} tenderId={tenderId} busy={busy} mutate={mutate} /></details>}
        {canApprove && editable && phaseAllowsDrafting && <div><button className={styles.button} disabled={busy} onClick={() => void mutate("approveQuestion", { tenderId, questionId: question.id, version: question.version }, "Zatwierdzono tę wersję pytania. Niczego nie wysłano.")}>Zatwierdź wersję {question.version} (bez wysyłki)</button></div>}
        {canApprove && approved && <div className={styles.stack}>
          <div className={styles.actions}>
            <button type="button" className={styles.button} onClick={async () => {
              try {
                await navigator.clipboard.writeText(formatQuestion(question));
                setCopy({ id: question.id, status: "Skopiowano zatwierdzoną wersję." });
              } catch { setCopy({ id: question.id, status: "Kopiowanie automatyczne niedostępne. Zaznacz i skopiuj treść powyżej." }); }
            }}>Kopiuj zatwierdzone pytanie</button>
            {externalUrl && sourceLink(externalUrl, "Przejdź na zapisaną platformę")}
          </div>
          {copy?.id === question.id && <p role="status">{copy.status}</p>}
          {!externalUrl && <p className={styles.notice}>Nie wpisano adresu używanej platformy. Sprawdź ogłoszenie i uzupełnij oficjalny adres.</p>}
          <details>
            <summary>Zarejestruj wysłanie wykonane na platformie</summary>
            <form className={`${styles.stack} ${styles.fieldset}`} onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              await mutate("recordQuestionSent", { tenderId, questionId: question.id, version: question.version, receipt: formString(data, "receipt") }, "Zapisano zgłoszone przez Ciebie potwierdzenie.");
            }}>
              <Field label="Numer albo treść potwierdzenia z platformy"><textarea name="receipt" required maxLength={1200} /></Field>
              <label className={styles.check}><input type="checkbox" required />Potwierdzam, że samodzielnie wysłałem tę wersję na platformie.</label>
              <div><button className={styles.primary} disabled={busy}>Zapisz potwierdzenie</button></div>
            </form>
          </details>
        </div>}
      </article>;
    })}
    {canWrite && phaseAllowsDrafting && <details><summary>Dodaj pytanie ręcznie</summary><QuestionForm tenderId={tenderId} busy={busy} mutate={mutate} /></details>}
  </section>;
}

function ClarificationQueue({ detail, busy, canResolve, mutate }: {detail:Detail;busy:boolean;canResolve:boolean;mutate:Mutate}) {
  const events=detail.events??[];
  const resolutions=new Map(events.filter(event=>event.kind==="clarification_resolved").map(event=>[event.detail?.event_id,event]));
  const answers=events.filter(event=>event.kind==="clarification_logged");
  const pending=detail.pendingClarifications??answers.filter(event=>!resolutions.has(event.id));
  const pendingIds=new Set(pending.map(event=>event.id));
  const finished=answers.filter(event=>!pendingIds.has(event.id)&&resolutions.has(event.id));
  const latest=detail.estimates?.revision??0;
  if(!pending.length&&!finished.length)return <p className={styles.muted}>Brak odpowiedzi do rozpatrzenia i rozpatrzonych w ostatnich zdarzeniach.</p>;
  return <div className={styles.stack}>
    <p className={pending.length?styles.notice:styles.muted}><strong>Do rozpatrzenia: {pending.length}</strong>. Powiązanie odnotowuje decyzję, ale nie zmienia kwot kosztorysu.</p>
    {[...pending,...finished].map(answer=>{
      const resolved=pendingIds.has(answer.id)?undefined:resolutions.get(answer.id);
      const baseline=answer.detail?.baseline_revision;
      const linkable=latest>0&&(baseline===undefined||latest>baseline);
      return <details key={answer.id} className={styles.listItem}>
        <summary>{answer.detail?.title??"Odpowiedź"} · {resolved?"rozpatrzono":"oczekuje na decyzję"}</summary>
        <div className={styles.stack}>
          <small className={styles.muted}>{displayDate(answer.created_at)}</small>
          <p className={styles.body}>{answer.detail?.excerpt}</p>
          <p className={styles.body}><strong>Wpływ do sprawdzenia:</strong> {answer.detail?.impact}</p>
          {baseline!==undefined&&<small className={styles.muted}>Wersja przy rejestracji odpowiedzi: {baseline||"brak zapisanej wyceny"}.</small>}
          {sourceLink(answer.detail?.source_url,"Otwórz źródło odpowiedzi")}
          {resolved?<p className={styles.body}><strong>Decyzja:</strong> {resolved.detail?.resolution} · {resolved.detail?.estimate_revision ? "Powiązana wersja kosztorysu: "+resolved.detail.estimate_revision : "Bez zmiany wyceny"}</p>:
            canResolve&&<form key={latest} className={styles.stack} onSubmit={async(event)=>{
              event.preventDefault();
              const data=new FormData(event.currentTarget);
              const choice=formString(data,"estimate_revision");
              const resolution=formString(data,"resolution").trim();
              if(!resolution||(choice!=="none"&&(!linkable||choice!==String(latest))))return;
              await mutate("resolveClarification",{tenderId:detail.tender.id,eventId:answer.id,resolution,affectsEstimate:choice!=="none",revision:choice==="none"?undefined:Number(choice)},"Zapisano decyzję o wpływie odpowiedzi.");
            }}>
              <Field label="Decyzja i uzasadnienie"><textarea name="resolution" maxLength={3000} required placeholder="Co sprawdzono i co zmieniono?"/></Field>
              <Field label="Powiązanie z wyceną"><select defaultValue="" name="estimate_revision" required>
                <option value="" disabled>Wybierz po sprawdzeniu odpowiedzi</option>
                <option value="none">Bez zmiany wyceny</option>
                {linkable&&<option value={latest}>Powiąż z zapisaną wersją {latest}</option>}
              </select></Field>
              <small className={styles.muted}>{linkable?"Jeśli odpowiedź zmienia zakres lub kwoty, powiąż ją dopiero po sprawdzeniu rewizji.":"Aby powiązać zmianę kwot, zapisz nową wersję kosztorysu po rejestracji tej odpowiedzi."}</small>
              <button type="submit" className={styles.button} disabled={busy}>Zapisz decyzję</button>
            </form>}
        </div>
      </details>;
    })}
  </div>;
}

function OfferReviewPanel({detail,busy,canApprove,mutate}:{detail:Detail;busy:boolean;canApprove:boolean;mutate:Mutate}){
  const tender=detail.tender,record=(tender.formal_checklist as Record<string,unknown>|null)?.offer_record as {revision?:number;receipt?:string;submitted_at?:string;review?:Record<string,{decision:string;note:string}>}|undefined;
  const revision=detail.estimates?.revision??0;
  if(record&&tender.status!=="priced")return <section className={styles.panel} aria-label="Odnotowane złożenie oferty">
    <h3>Odnotowane złożenie poza aplikacją</h3><p className={styles.notice}>Rewizja {record.revision} · {displayDate(record.submitted_at)}</p><p className={styles.body}>{record.receipt}</p>
    <ul>{Object.entries(offerChecks).map(([key,title])=><li key={key}><strong>{title}</strong>: {record.review?.[key]?.note??"Brak zapisu"}</li>)}</ul>
  </section>;
  if(tender.status!=="priced")return null;
  return <details className={styles.panel}><summary>Kontrola przedofertowa i potwierdzenie złożenia</summary>
    <form className={styles.stack} onSubmit={async e=>{
      e.preventDefault();const form=e.currentTarget,d=new FormData(form);
      const dateInput=form.elements.namedItem("submittedAt") as HTMLInputElement;
      let submittedAt:string|null;
      try{submittedAt=dateForApi(formString(d,"submittedAt"));}catch(error){dateInput.setCustomValidity(error instanceof Error?error.message:"Sprawdź datę.");dateInput.reportValidity();return;}
      const review=Object.fromEntries(Object.keys(offerChecks).map(key=>[key,{decision:formString(d,key),note:formString(d,key+"-note")}]));
      await mutate("update",{tenderId:tender.id,patch:{status:"submitted"},offerRecord:{review,revision,caseVersion:tender.updated_at,receipt:formString(d,"receipt"),submittedAt}},"Odnotowano złożenie oferty poza aplikacją.");
    }}>
      {record&&<p className={styles.muted}>Poprzedni zapis: rewizja {record.revision}, {displayDate(record.submitted_at)}.</p>}
      <p className={styles.notice}>Rewizja {revision||"nie zapisana"}. Ta lista służy wyłącznie do ręcznej kontroli. Aplikacja nie składa oferty.</p>
      {Object.entries(offerChecks).map(([key,title])=><div key={key} className={styles.reviewCard}>
        <Field label={title}><select name={key} required disabled={!canApprove||busy} defaultValue=""><option value="">Do sprawdzenia</option><option value="checked">Sprawdzone</option>{key==="security"&&<option value="not_applicable">Nie dotyczy</option>}</select></Field>
        <Field label="Dowód / dokument lub uzasadnienie"><input name={key+"-note"} maxLength={1000} required disabled={!canApprove||busy}/></Field>
      </div>)}
      <Field label="Faktyczna data i godzina złożenia (czas polski)"><input name="submittedAt" type="datetime-local" onChange={e=>e.currentTarget.setCustomValidity("")} required disabled={!canApprove||busy}/></Field>
      <Field label="Numer lub treść potwierdzenia z platformy"><textarea name="receipt" maxLength={1000} required disabled={!canApprove||busy}/></Field>
      <button className={styles.primary} disabled={busy||!canApprove||!revision||!!detail.pendingClarifications?.length}>Zapisz potwierdzenie już złożonej oferty</button>
    </form>
  </details>;
}

function WorksiteDetails({tender,profile}:{tender:Tender;profile:Settings}){
  const summary=worksiteSummary(tender);
  if(!summary)return null;
  const sites=tenderMapSites(tender);
  return <section className={styles.reviewCard} aria-label="Miejsca realizacji postępowania">
    <div className={styles.toolbar}><h3>Miejsca robót ({summary.known}{summary.expected!=null?`/${summary.expected}`:""})</h3><span className={styles.worksiteBadge} data-complete={summary.complete}>{summary.complete?"Pełny zestaw":"Niepełny zestaw"}</span></div>
    <p className={styles.muted}>{currentLocation(tender,profile).label}. Każde miejsce ma własny punkt; nie uśredniamy współrzędnych.</p>
    {sites.map(site=>{const range=pointLocation(site,profile);return <div className={styles.worksiteRow} data-location={range.bucket} key={site.key}><div><b>{site.label}</b><small>{range.label}</small></div><div><small>{site.registry??"Rejestr nieustalony"}{site.source?` · ${site.source}`:""}</small><small>Dokładność ±{site.location_accuracy_km} km</small></div></div>})}
    {summary.unresolved.length>0&&<div className={styles.notice}><b>Do ustalenia ({summary.unresolved.length})</b><ul>{summary.unresolved.map((label,i)=><li key={i}>{label}</li>)}</ul></div>}
    {!summary.complete&&<p className={styles.muted}>Nie można zakwalifikować całego postępowania jako wewnątrz lub poza promieniem, dopóki zestaw nie będzie kompletny.</p>}
  </section>;
}
function LocationVerification({tender,profile,busy,mutate}:{tender:Tender;profile:Settings;busy:boolean;mutate:Mutate}) {
  const [formError,setFormError]=useState("");
  const location=currentLocation(tender,profile);
  const submit=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    const work_location=String(fields.get("work_location")??"").trim();
    const source_url=String(fields.get("source_url")??"").trim();
    const latitude=Number(fields.get("latitude")),longitude=Number(fields.get("longitude"));
    const accuracy_km=Number(fields.get("accuracy_km"));
    if(!work_location||!parseURL(source_url)||!source_url.startsWith("https://")||!fields.get("latitude")||!fields.get("longitude")||!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<49||latitude>55||longitude<14||longitude>25||!Number.isFinite(accuracy_km)||accuracy_km<0||!fields.get("confirmation")){
      setFormError("Podaj miejsce, prawidłowe współrzędne, HTTPS źródło dokumentacji i potwierdź zgodność z miejscem robót.");return;
    }
    setFormError("");
    await mutate("verifyLocation",{tenderId:tender.id,location:{work_location,latitude,longitude,source_url,accuracy_km,confirmed:true}},"Zapisano potwierdzoną lokalizację robót i przeliczono odległość.");
  };
  return <details className={styles.reviewCard} open={location.bucket==="unknown"||location.bucket==="borderline"}>
    <summary>Weryfikacja geograficzna · {LOCATION_LABELS[location.bucket]}</summary>
    <p className={styles.muted}>Podaj faktyczne miejsce wykonywania robót zgodnie z dokumentacją; nie siedzibę zamawiającego. Zapis aktualizuje mapę i kolejki lokalizacji, nie etap udziału.</p>
    <form className={styles.grid} onSubmit={submit}>
      <Field label="Miejsce / adres wykonywania robót" full><input name="work_location" required defaultValue={tender.work_location??""}/></Field>
      <Field label="Szerokość geograficzna (N)"><input name="latitude" type="number" step="any" min="49" max="55" required defaultValue={tender.latitude??""}/></Field>
      <Field label="Długość geograficzna (E)"><input name="longitude" type="number" step="any" min="14" max="25" required defaultValue={tender.longitude??""}/></Field>
      <Field label="Dokładność / niepewność (km)"><input name="accuracy_km" type="number" step="any" min="0" max="150" required defaultValue={tender.location_accuracy_km??2}/></Field>
      <Field label="Link HTTPS do dokumentu / ogłoszenia potwierdzającego adres"><input name="source_url" type="url" required defaultValue={tender.procedure_url??tender.source_url??""}/></Field>
      <label className={`${styles.full} ${styles.check}`}><input name="confirmation" type="checkbox" required/> Potwierdzam, że współrzędne odpowiadają faktycznemu miejscu robót wskazanemu w źródle.</label>
      {formError&&<p role="alert" className={`${styles.full} ${styles.alert}`}>{formError}</p>}
      <div className={styles.full}><button className={styles.primary} type="submit" disabled={busy}>Potwierdź miejsce i zapisz</button></div>
    </form>
  </details>;
}
function TenderDetail({ workspaceId, detail, profile, canWrite, canApprove, busy, mutate, onEstimateSaved }: { workspaceId:string; detail: Detail; profile:Settings; onEstimateSaved:(revision:number)=>void; canWrite: boolean; canApprove: boolean; busy: boolean; mutate: Mutate }) {
  const { tender } = detail;
  const [view,setView]=useState<TenderDetailView>("decision");
  const change = (status: Phase) => void mutate("update", { tenderId: tender.id, patch: { status } }, `Zapisano etap: ${PHASES[status].toLowerCase()}.`);
  const actions: Partial<Record<Phase, [Phase, string]>> = {
    new: ["formal", "Bierz 1 · dopuszczam analizę formalną"],
    formal: ["detailed", "Bierz 2 · dopuszczam analizę szczegółową"],
    observed: ["formal", "Bierz 1 · wróć do analizy formalnej"],
    detailed: ["priced", "Oznacz jako wycenione"],

  };
  const action = actions[tender.status];
  const checklist = (tender.formal_checklist ?? {}) as Record<string, unknown>;
  const verified = Object.entries(FORMAL_FIELDS).filter(([key]) => checklist[key] === true).map(([, label]) => label);
  return <div className={styles.stack}>
    <section className={`${styles.panel} ${workspaceStyles.detailSummary}`} aria-label="Wybrane postępowanie">
      <div className={styles.toolbar}><h2>{tender.title}</h2><span className={styles.chip} data-phase={tender.status}>{PHASES[tender.status] ?? tender.status}</span></div>
      <div className={workspaceStyles.detailContext}><span>{tender.reference || "Brak numeru"}</span><span>{tender.worksite_set?currentLocation(tender,profile).label:tender.work_location||"Nieustalone miejsce robót"}</span><span>Oferty: {displayDate(tender.offer_deadline)}</span><span className={styles.deadline} data-state={deadlineInfo(tender.offer_deadline).state}>{deadlineInfo(tender.offer_deadline).label}</span></div>
      <div className={styles.actions}>
        {sourceLink(tender.source_url, "Ogłoszenie źródłowe")}
        {sourceLink(tender.procedure_url, "Otwórz platformę postępowania")}
      </div>
    </section>
    <nav className={workspaceStyles.detailNavigation} aria-label="Zakładki wybranego przetargu">
      {(Object.entries(TENDER_DETAIL_VIEWS) as [TenderDetailView,string][]).map(([key,label])=><button type="button" key={key} aria-current={view===key?"page":undefined} onClick={()=>setView(key)}>{label}{key==="documents"&&detail.pendingClarifications?.length?` (${detail.pendingClarifications.length})`:key==="questions"&&detail.questions.length?` (${detail.questions.length})`:""}</button>)}
    </nav>
    {view==="decision"&&<>
    <section className={`${styles.panel} ${styles.stack}`} aria-label="Szczegóły postępowania">
      <h3>Status udziału i dane formalne</h3>
      <dl className={styles.facts}>
        <Fact title="Numer referencyjny">{tender.reference}</Fact><Fact title="Zamawiający">{tender.buyer}</Fact>
        <Fact title="Miejsce robót">{tender.worksite_set?tenderMapSites(tender).map(site=>site.label).join(" · "):tender.work_location}</Fact><Fact title="Odległość od środka profilu">{currentLocation(tender,profile).label}</Fact>
        <Fact title="Źródło">{tender.source}</Fact><Fact title="Wadium">{tender.wadium != null ? new Intl.NumberFormat("pl-PL", { style: "currency", currency: "PLN" }).format(Number(tender.wadium)) : null}</Fact>
        <Fact title="Termin ofert · czas polski">{displayDate(tender.offer_deadline)} <span className={styles.deadline} data-state={deadlineInfo(tender.offer_deadline).state}>{deadlineInfo(tender.offer_deadline).label}</span></Fact>
        <Fact title="Termin pytań · czas polski">{displayDate(tender.questions_deadline)}</Fact>
        <Fact title="Wizja lokalna · czas polski">{displayDate(tender.site_visit_at)}</Fact>
        <Fact title="Ostatnia aktualizacja rekordu">{displayDate(tender.updated_at)}</Fact>
      </dl>
      <WorksiteDetails tender={tender} profile={profile}/>
      {tender.notes && <p className={styles.body}>{tender.notes}</p>}
      <p className={styles.muted}><strong>Sprawdzenia formalne: </strong>{verified.length ? verified.join(", ") : "Nie odnotowano."}</p>
      <p className={styles.phase}>Nowe → Bierz 1 (analiza formalna) → Bierz 2 (analiza szczegółowa) → wycena. Obserwacja nie wydaje zgody na analizę.</p>
      {canWrite && <div className={styles.actions}>
        {action && (!["detailed", "submitted"].includes(action[0]) || canApprove) && <button className={styles.primary} disabled={busy} onClick={() => change(action[0])}>{action[1]}</button>}
        {tender.status==="priced"&&canApprove&&<button className={styles.button} disabled={busy} onClick={()=>change("detailed")}>Wróć do analizy szczegółowej</button>}
        {["new", "formal"].includes(tender.status) && <button className={styles.button} disabled={busy} onClick={() => change("observed")}>Tylko obserwuj</button>}
        {!["archived", "rejected", "submitted"].includes(tender.status) && <button className={styles.button} disabled={busy} onClick={() => change("rejected")}>Odrzuć</button>}
        {tender.status !== "archived" && <button className={styles.button} disabled={busy} onClick={() => change("archived")}>Archiwizuj</button>}
      </div>}
      <GeoReviewHint tender={tender}/>
      {tender.location_review_checked_at&&<p className={styles.muted}>Ostatnia weryfikacja miejsca: {displayDate(tender.location_review_checked_at)}{tender.location_review_source?` · ${tender.location_review_source}`:""}</p>}
      {canWrite&&!tender.worksite_set&&<LocationVerification key={tender.updated_at??tender.id} tender={tender} profile={profile} busy={busy} mutate={mutate}/>}
      <TenderValueEditor key={`value-${tender.updated_at??tender.id}`} tender={tender} settings={profile} canEdit={canWrite} busy={busy} onSave={value=>mutate("setTenderValue",{tenderId:tender.id,value},"Zapisano wartość.")}/>
      {canWrite && <details><summary>Edytuj dane i checklistę formalną</summary><TenderForm key={tender.updated_at ?? tender.id} tender={tender} busy={busy} onSubmit={(patch) => mutate("update", { tenderId: tender.id, patch }, "Dane postępowania zapisane.")} /></details>}
    </section>
    <OfferReviewPanel key={tender.id+":"+detail.estimates?.revision+":"+tender.updated_at} detail={detail} busy={busy} canApprove={canApprove} mutate={mutate}/>
    </>}
    {view==="documents"&&<>
    <section className={styles.panel}>
      <h3>Zmiany opublikowane w źródłach</h3>
      {(detail.events ?? []).some((event) => event.kind === "source_change") ? <ul>
        {(detail.events ?? []).filter((event) => event.kind === "source_change").map((event) => <li key={event.id}>
          {displayDate(event.created_at)}: {event.detail?.title ?? "Zmiana w ogłoszeniu"} {sourceLink(event.detail?.source_url, "Otwórz źródło")}
          {event.detail?.old_deadline !== event.detail?.new_deadline && <p>Termin ofert: {displayDate(event.detail?.old_deadline)} → {displayDate(event.detail?.new_deadline)}</p>}
        </li>)}
      </ul> : <p className={styles.muted}>Nie zarejestrowano zmian w obsługiwanych źródłach. Odpowiedzi i załączniki sprawdzaj także na karcie zamawiającego.</p>}
    </section>
    <section className={styles.panel} aria-label="Odpowiedzi zamawiającego">
      <h3>Odpowiedzi zamawiającego i wpływ na kosztorys</h3>
      <ClarificationQueue key={tender.id} detail={detail} busy={busy} canResolve={canApprove&&["detailed","priced"].includes(tender.status)} mutate={mutate} />
      {canWrite&&<details><summary>Dodaj odpowiedź zamawiającego</summary>
        <form className={styles.stack} onSubmit={async(e)=>{
          e.preventDefault();const form=e.currentTarget,d=new FormData(form);
          if(await mutate("recordClarification",{tenderId:tender.id,clarification:{title:formString(d,"title"),
            source_url:formString(d,"source")||null,excerpt:formString(d,"excerpt"),impact:formString(d,"impact")}}))form.reset();
        }}>
          <Field label="Tytuł"><input name="title" maxLength={250} required/></Field>
          <Field label="Link do źródła"><input name="source" type="url"/></Field>
          <Field label="Treść odpowiedzi"><textarea name="excerpt" maxLength={18000} required/></Field>
          <Field label="Wpływ na zakres lub wycenę"><textarea name="impact" maxLength={3000} required/></Field>
          <button className={styles.button} disabled={busy}>Zapisz odpowiedź</button>
        </form></details>}
    </section>
    <DocumentRevisions detail={detail} canWrite={canWrite} busy={busy} mutate={mutate} />
    </>}
    {view==="questions"&&<Questions key={tender.id} detail={detail} canWrite={canWrite} canApprove={canApprove} busy={busy} mutate={mutate} />}
    {view==="estimate"&&(canEstimate(tender.status)?<TenderEstimate workspaceId={workspaceId} tenderId={tender.id}
      key={tender.id} canWrite={canWrite&&["detailed","priced"].includes(tender.status)} onSaved={onEstimateSaved}/>:<section className={`${styles.panel} ${styles.stack}`}><h3>Kosztorys po decyzji Bierz 2</h3><p className={styles.muted}>Najpierw potwierdź dopuszczenie do analizy formalnej i szczegółowej w zakładce Status i decyzja. Samo obserwowanie przetargu nie uruchamia wyceny.</p><div><button type="button" className={styles.button} onClick={()=>setView("decision")}>Przejdź do statusu i decyzji</button></div></section>)}
    {view==="market"&&<TenderMarketComparison key={tender.id} workspaceId={workspaceId} tenderId={tender.id} revision={detail.estimates?.revision??0} canFreeze={canApprove&&["detailed","priced"].includes(tender.status)&&!!tender.offer_deadline&&deadlineInfo(tender.offer_deadline).state!=="past"} canWrite={canWrite} busy={busy} mutate={mutate}/>}
  </div>;
}

function GeoReviewHint({tender}:{tender:Tender}){
  if((tender.latitude!=null&&tender.longitude!=null)||!tender.location_review_status||tender.location_review_status==="located")return null;
  return <p className={styles.muted}><strong>{geoReviewLabel(tender.location_review_status)}</strong>{tender.location_review_reason?` · ${tender.location_review_reason}`:""}</p>;
}
function TenderCards({tenders,profile,selected,busy,canWrite,canApprove,onSelect,onQuickChange}: {tenders:Tender[];profile:Settings;selected:string;busy:boolean;canWrite:boolean;canApprove:boolean;onSelect:(id:string)=>void;onQuickChange:(tender:Tender,status:Phase)=>void}) {
  return <div className={styles.cardGrid}>{tenders.map(tender=><article className={styles.tenderCard} data-phase={tender.status} data-selected={selected===tender.id} key={tender.id}>
    <div className={styles.toolbar}><span className={styles.chip} data-phase={tender.status}>{PHASES[tender.status]??tender.status}</span>{!["submitted","archived","rejected"].includes(tender.status)&&<span className={styles.deadline} data-state={deadlineInfo(tender.offer_deadline).state}>{deadlineInfo(tender.offer_deadline).label}</span>}</div>
    <button type="button" className={styles.cardTitle} onClick={()=>onSelect(tender.id)}>{tender.title}</button>
    <small>{[tender.reference,tender.worksite_set?null:tender.work_location].filter(Boolean).join(" · ")||(tender.worksite_set?"Brak numeru":"Brak numeru lub miejsca robót")}</small>
    <small>{currentLocation(tender,profile).label}</small>{tender.worksite_set&&<div className={styles.worksiteCardSummary}><span className={styles.worksiteBadge} data-complete={worksiteSummary(tender)?.complete}>{worksiteSummary(tender)?.complete?"Pełny zestaw":"Niepełny zestaw"}</span><small>{tenderMapSites(tender).slice(0,3).map(site=>site.label).join(" · ")}{tenderMapSites(tender).length>3?` + ${tenderMapSites(tender).length-3}`:""}</small></div>}<GeoReviewHint tender={tender}/>
    <small>Oferty: <b>{displayDate(tender.offer_deadline)}</b>{tender.source?` · ${tender.source.toUpperCase()}`:""}{tender.value_tier?` · ${tender.value_tier}`:""}</small>
    <div className={styles.quickActions}>
      <button type="button" className={styles.button} onClick={()=>onSelect(tender.id)}>Otwórz kartę</button>
      {canWrite&&["new","observed"].includes(tender.status)&&<button type="button" className={styles.primary} disabled={busy} onClick={()=>onQuickChange(tender,"formal")}>Bierz 1</button>}
      {canWrite&&canApprove&&tender.status==="formal"&&<button type="button" className={styles.primary} disabled={busy} onClick={()=>onSelect(tender.id)}>Sprawdź i Bierz 2</button>}
      {canWrite&&["new","formal"].includes(tender.status)&&<button type="button" className={styles.button} disabled={busy} onClick={()=>onQuickChange(tender,"observed")}>Obserwuj</button>}
      {canWrite&&["new","formal","observed"].includes(tender.status)&&<button type="button" className={styles.button} disabled={busy} onClick={()=>onQuickChange(tender,"rejected")}>Odrzuć</button>}
    </div>
  </article>)}</div>;
}
function CaseRows({tenders,...props}:React.ComponentProps<typeof TenderCards>) {
  const [page,setPage]=useState(1);
  const pageSize=18, pages=Math.max(1,Math.ceil(tenders.length/pageSize));
  const current=Math.min(page,pages), start=(current-1)*pageSize;
  return <>
    <TenderCards {...props} tenders={tenders.slice(start,start+pageSize)}/>
    {pages>1&&<div className={workspaceStyles.pagination}><span>{start+1}–{Math.min(start+pageSize,tenders.length)} z {tenders.length} postępowań</span><div className={styles.actions}><button type="button" className={styles.button} disabled={current===1} onClick={()=>setPage(value=>Math.max(1,Math.min(value,pages)-1))}>← Poprzednia</button><span>Strona {current} z {pages}</span><button type="button" className={styles.button} disabled={current===pages} onClick={()=>setPage(value=>Math.min(pages,value+1))}>Następna →</button></div></div>}
  </>;
}
function PhaseSelect({value,onChange}:{value:string;onChange:(value:string)=>void}) {
  return <Field label="Udział / etap"><select value={value} onChange={event=>onChange(event.target.value)}>
    <option value="active">Aktywne (w tym nowe i obserwowane)</option><option value="participating">W analizie / wycenione / złożone</option><option value="notParticipating">Bez aktywnego udziału</option><option value="all">Wszystkie</option>
    {Object.entries(PHASES).map(([key,label])=><option key={key} value={key}>{label}</option>)}
  </select></Field>;
}
function DeadlineRows({rows,onSelect,now}:{rows:TenderDeadline[];onSelect:(id:string)=>void;now:number}) {
  return <div className={workspaceStyles.deadlineList}>{rows.map(item=><article className={workspaceStyles.deadlineRow} key={item.tenderId+":"+item.kind}>
    <time dateTime={item.at}>{displayDate(item.at)}<small>{DEADLINE_LABELS[item.kind]}</small></time>
    <div><b>{item.title}</b><small>{PHASES[item.status]}</small></div>
    <div><span className={styles.deadline} data-state={deadlineInfo(item.at,now).state}>{deadlineInfo(item.at,now).label}</span></div>
    <button type="button" className={styles.button} onClick={()=>onSelect(item.tenderId)}>Otwórz kartę</button>
  </article>)}</div>;
}
function Deadlines({tenders,onSelect,now}:{tenders:Tender[];onSelect:(id:string)=>void;now:number}) {
  const [includeClosed,setIncludeClosed]=useState(false);
  const agenda=deadlineAgenda(tenders,now,includeClosed);
  return <div className={styles.stack}>
    <section className={`${styles.panel} ${styles.stack}`}><div className={workspaceStyles.viewHead}><div><h2>Terminy z zapisanych postępowań</h2><p>Czas polski · najbliższe terminy ofert, pytań i wizji lokalnych.</p></div><label className={styles.check}><input type="checkbox" checked={includeClosed} onChange={event=>setIncludeClosed(event.target.checked)}/> Pokaż również odrzucone i zarchiwizowane</label></div>
      <div className={styles.summary}><div data-summary="Analiza formalna"><small>Najbliższe 7 dni</small><strong>{agenda.upcoming.length}</strong></div><div><small>Późniejsze</small><strong>{agenda.later.length}</strong></div><div><small>Po terminie</small><strong>{agenda.past.length}</strong></div><div><small>Brak terminu ofert</small><strong>{agenda.undated.length}</strong></div></div>
      <p className={styles.muted}>Zapisane godziny mają charakter informacyjny. Sprawdź najnowsze dokumenty źródłowe przed złożeniem oferty.</p>
    </section>
    <section className={`${styles.panel} ${workspaceStyles.deadlineGroup}`}><h3>Najbliższe 7 dni ({agenda.upcoming.length})</h3>{agenda.upcoming.length?<DeadlineRows rows={agenda.upcoming} onSelect={onSelect} now={now}/>:<p className={styles.muted}>Nie znaleziono zapisanych terminów w najbliższym tygodniu.</p>}</section>
    <section className={`${styles.panel} ${workspaceStyles.deadlineGroup}`}><h3>Późniejsze terminy ({agenda.later.length})</h3>{agenda.later.length?<DeadlineRows rows={agenda.later} onSelect={onSelect} now={now}/>:<p className={styles.muted}>Brak późniejszych terminów.</p>}</section>
    <details className={styles.panel}><summary>Terminy, które minęły ({agenda.past.length})</summary>{agenda.past.length?<DeadlineRows rows={agenda.past} onSelect={onSelect} now={now}/>:<p className={styles.muted}>Brak zapisanych terminów po dacie.</p>}</details>
    <details className={styles.panel}><summary>Brak ustalonego terminu ofert ({agenda.undated.length})</summary><div className={workspaceStyles.deadlineList}>{agenda.undated.map(tender=><article className={styles.listItem} key={tender.id}><div className={styles.toolbar}><div><b>{tender.title}</b><p className={styles.muted}>{PHASES[tender.status]}</p></div><button type="button" className={styles.button} onClick={()=>onSelect(tender.id)}>Sprawdź termin</button></div></article>)}{!agenda.undated.length&&<p className={styles.muted}>Wszystkie widoczne postępowania mają zapisany termin ofert.</p>}</div></details>
  </div>;
}

export function TenderLoop({ workspaceId, canWrite, canApprove, canSettings }: { workspaceId: string; canWrite: boolean; canApprove: boolean; canSettings: boolean }) {
  const [index, setIndex] = useState<Index | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selected, setSelected] = useState("");
  const [view,setView]=useState<WorkspaceView>("overview");
  const [returnView,setReturnView]=useState<Exclude<WorkspaceView,"detail">>("overview");
  const [filter, setFilter] = useState("active");
  const [locationFilter, setLocationFilter] = useState<LocationFilter>("all");
  const [mapPhase,setMapPhase]=useState("active");
  const [mapLocation,setMapLocation]=useState<LocationFilter>("inside");
  const [mapSyncLocation,setMapSyncLocation]=useState(false);
  const [previewRadius,setPreviewRadius]=useState<number|null>(null);
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),60000);return ()=>window.clearInterval(timer);},[]);
  const navRef=useRef<HTMLElement>(null);
  const firstView=useRef(true);
  useEffect(()=>{if(firstView.current){firstView.current=false;return;}navRef.current?.scrollIntoView({block:"nearest",behavior:"auto"});},[view]);
  const base = `/api/company/tenders?workspaceId=${encodeURIComponent(workspaceId)}`;
  const api = useCallback(async <T,>(url: string, init?: RequestInit): Promise<T> => {
    const response = await fetch(url, { cache: "no-store", ...init });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const fallback = response.status === 401 ? "Zaloguj się ponownie, aby otworzyć przetargi." : response.status === 403 ? "Nie masz uprawnień do tej operacji w przestrzeni firmy." : "Nie udało się wykonać operacji.";
      throw new Error(typeof data?.error === "string" ? data.error : fallback);
    }
    if (!data || typeof data !== "object") throw new Error("Serwer nie zwrócił danych przetargów.");
    return data as T;
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    api<Index>(base, { signal: controller.signal }).then(setIndex).catch((err) => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [api, base, reload]);
  useEffect(() => {
    if (!selected||view!=="detail") return;
    const controller = new AbortController();
    api<Detail>(`${base}&tenderId=${encodeURIComponent(selected)}`, { signal: controller.signal }).then(setDetail).catch((err) => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [api, base, selected, reload, view]);
  const selectTender=(id:string)=>{
    setError("");if(view!=="detail")setReturnView(view);
    setSelected(id);setView("detail");
  };
  const navigate=(next:WorkspaceView)=>{setError("");setView(next);};
  const mutate: Mutate = async (action, extra = {}, message = "") => {
    if (busy || (!canWrite && !canApprove && !canSettings)) return false;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api<{ tender?: Tender; settings?: Partial<Settings>; scan?: { message?: string }; message?: string }>("/api/company/tenders", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspaceId, action, ...extra }),
      });
      if (action === "create" && result.tender?.id) selectTender(result.tender.id);
      if(action==="settings"&&result.settings){const nextSettings=result.settings;setIndex(current=>current?{...current,settings:{...current.settings,...nextSettings}}:current);setPreviewRadius(null);}
      setReload((count) => count + 1);
      setNotice(result.scan?.message ?? result.message ?? message);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operacja nie powiodła się.");
      return false;
    } finally { setBusy(false); }
  };
  const profile: Settings = { ...DEFAULTS, ...(index?.settings ?? {}), keywords: index?.settings?.keywords ?? [], sources: index?.settings?.sources ?? DEFAULTS.sources, industries:index?.settings?.industries??DEFAULTS.industries };
  const effectiveProfile={...profile,radius_km:previewRadius??Math.max(1,Math.min(MAX_RADIUS_KM,Math.round(Number(profile.radius_km))))};
  const radiusChanged=effectiveProfile.radius_km!==Number(profile.radius_km);
  const tenderRows=index?.tenders??[];
  const filtered = useMemo(() => (index?.tenders ?? []).filter(tender=>matchesPhase(tender.status,filter)&&(!phrase.trim()||[tender.title,tender.reference,tender.buyer,tender.work_location,...(tender.worksite_set?.points??[]).map(site=>site.label),...(tender.worksite_set?.unresolved??[])].join(" ").toLocaleLowerCase("pl-PL").includes(phrase.trim().toLocaleLowerCase("pl-PL")))),[index,filter,phrase]);
  const mapTenders=tenderRows.filter(tender=>matchesPhase(tender.status,mapPhase));
  const countLocations=(rows:Tender[])=>{const counts={inside:0,borderline:0,mixed:0,unknown:0,outside:0};for(const tender of rows)counts[currentLocation(tender,effectiveProfile).bucket]++;return counts;};
  const locationCounts=countLocations(filtered),mapCounts=countLocations(mapTenders);
  const partialCount=mapTenders.filter(tender=>matchesLocation(tender,effectiveProfile,"partial")).length,multiCount=mapTenders.filter(tender=>matchesLocation(tender,effectiveProfile,"multi")).length;
  const unknownBreakdown=geoReviewCounts(mapTenders.filter(tender=>tenderMapSites(tender).length===0));
  const visible=filtered.filter(tender=>matchesLocation(tender,effectiveProfile,locationFilter)).sort((a,b)=>compareOfferDeadline(a,b,now));
  const mapVisible=mapTenders.filter(tender=>matchesLocation(tender,effectiveProfile,mapLocation)).sort((a,b)=>compareOfferDeadline(a,b,now));
  const counts = tenderRows.reduce((value, tender) => ({ ...value, [tender.status]: (value[tender.status] ?? 0) + 1 }), {} as Partial<Record<Phase, number>>);
  const upcomingCount=deadlineAgenda(tenderRows,now).upcoming.length;
  const quickChange=(tender:Tender,status:Phase)=>{
    void mutate("update",{tenderId:tender.id,patch:{status}},`Zapisano etap: ${PHASES[status].toLowerCase()}.`).then(ok=>{if(ok&&status==="formal")selectTender(tender.id);});
  };
  const cardProps={profile:effectiveProfile,selected,busy,canWrite,canApprove,onSelect:selectTender,onQuickChange:quickChange};
  const openCases=(phase:string,location:LocationFilter)=>{setFilter(phase);setLocationFilter(location);setPhrase("");navigate("cases");};
  const viewCounts:Partial<Record<WorkspaceView,number>>={cases:tenderRows.length,deadlines:upcomingCount};
  return <main className={`co-page ${styles.shell}`}>
    <header className="co-page-heading"><div><p className="co-kicker">TenderLoop</p><h1>Przetargi</h1><p>Monitoring ogłoszeń, dwie decyzje o analizie i ręczne przekazanie pytań.</p></div></header>
    {error && <div className={`${styles.alert} ${styles.toolbar}`} role="alert"><span>{error}</span><button className={styles.button} type="button" onClick={() => { setError(""); setReload((count) => count + 1); }}>Odśwież dane</button></div>}
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    {!index && !error && <p role="status" className={styles.panel}>Wczytuję postępowania…</p>}
    {index && <>
      {!canWrite && !canApprove && !canSettings && <p className={styles.notice}>Masz dostęp tylko do odczytu. Zmiany i zatwierdzenia wykonuje uprawniona osoba.</p>}
      {tenderRows.length>=250&&<p className={styles.notice}>Widok obejmuje najnowsze 250 zapisanych postępowań zwróconych przez skaner. Liczniki i terminy dotyczą tego zestawu; starsze rekordy mogą pozostawać w rejestrze.</p>}
      <nav ref={navRef} className={workspaceStyles.navigation} data-selected={!!selected} aria-label="Nawigacja po TenderLoop">
        {(Object.entries(WORKSPACE_VIEWS) as [WorkspaceView,{label:string;description:string}][]).filter(([key])=>key!=="detail"||!!selected).map(([key,item])=><button type="button" className={workspaceStyles.navButton} key={key} aria-current={view===key?"page":undefined} onClick={()=>navigate(key)}><span><strong>{item.label}</strong><small>{item.description}</small></span>{viewCounts[key]!==undefined&&<b className={workspaceStyles.navCount}>{viewCounts[key]}</b>}</button>)}
      </nav>
      <div className={workspaceStyles.view} aria-label={WORKSPACE_VIEWS[view].label}>
        {view==="overview"&&<>
          <div className={workspaceStyles.briefStats} aria-label="Skróty do postępowań i terminów">
            <button type="button" className={workspaceStyles.briefTile} data-color="new" onClick={()=>openCases("new","all")}><small>Nowe do decyzji</small><strong>{counts.new??0}</strong></button>
            <button type="button" className={workspaceStyles.briefTile} data-color="observed" onClick={()=>openCases("observed","all")}><small>Obserwowane</small><strong>{counts.observed??0}</strong></button>
            <button type="button" className={workspaceStyles.briefTile} data-color="analysis" onClick={()=>openCases("participating","all")}><small>Udział / analiza</small><strong>{(counts.formal??0)+(counts.detailed??0)+(counts.priced??0)+(counts.submitted??0)}</strong></button>
            <button type="button" className={workspaceStyles.briefTile} data-color="deadline" onClick={()=>navigate("deadlines")}><small>Terminy w 7 dni</small><strong>{upcomingCount}</strong></button>
          </div>
          <section className={`${styles.panel} ${styles.stack}`} aria-label="Zakres mapy"><div className={workspaceStyles.viewHead}><div><h2>Mapa inwestycji</h2><p>{profile.area_label} + {effectiveProfile.radius_km} km w linii prostej · {radiusChanged?"podgląd nowego promienia":"zapisany zakres profilu"}</p></div><div className={styles.actions}><button type="button" className={styles.button} onClick={()=>navigate("scanner")}>Skaner i ustawienia</button><button type="button" className={styles.button} disabled={busy} onClick={()=>setReload(value=>value+1)}>Odśwież</button></div></div>
            {radiusChanged&&<div className={`${styles.notice} ${styles.toolbar}`}><span>Podgląd: {effectiveProfile.radius_km} km. Zapisany promień skanera: {profile.radius_km} km. {canSettings?"Możesz zapisać ten obszar na kolejne skany.":"Zmiana nie dotyczy profilu skanera."}</span><div className={styles.actions}>{canSettings&&<button type="button" className={styles.primary} disabled={busy} onClick={()=>void mutate("settings",{settings:{...profile,radius_km:effectiveProfile.radius_km}},"Promień skanera zapisany. Obowiązuje od następnego skanu.")}>Zapisz promień skanera</button>}<button type="button" className={styles.button} disabled={busy} onClick={()=>setPreviewRadius(null)}>Przywróć zapisany</button></div></div>}
            <PhaseSelect value={mapPhase} onChange={setMapPhase}/>
          </section>
          <div className={styles.mapDashboard}>
            <TenderRadiusMap lat={profile.center_lat??NaN} lon={profile.center_lon??NaN} radius={effectiveProfile.radius_km} area={profile.area_label} showTiles={true} tenders={mapSyncLocation?mapVisible:mapTenders} selected={selected} onSelect={selectTender} {...{onRadiusChange:(km:number)=>setPreviewRadius(Math.max(1,Math.min(MAX_RADIUS_KM,Math.round(km))))}}/>
            <section className={`${styles.panel} ${styles.locationPanel}`} aria-label="Przegląd lokalizacji">
              <div><h2>Obszar i lokalizacje</h2><p className={styles.muted}>Kliknij kategorię, aby filtrować listę. Każde postępowanie liczymy tylko raz, nawet jeśli ma wiele miejsc robót.</p></div>
              {(["inside","mixed","borderline","unknown","outside"] as LocationBucket[]).map(bucket=><button key={bucket} type="button" className={styles.locationTile} data-location={bucket} aria-pressed={mapLocation===bucket} onClick={()=>setMapLocation(bucket)}><span><b>{LOCATION_LABELS[bucket]}</b><small>{{inside:"Wszystkie znane miejsca i pełny zestaw",mixed:"Pełny zestaw: część w zasięgu, część poza nim",borderline:"Sprawdź dokładność miejsc",unknown:"Brak punktów lub niepełny zestaw",outside:"Wszystkie miejsca poza zasięgiem"}[bucket]}</small></span><strong>{mapCounts[bucket]}</strong></button>)}
              <label className={styles.check}><input type="checkbox" checked={mapSyncLocation} onChange={event=>setMapSyncLocation(event.target.checked)}/> Filtruj również punkty na mapie</label>
              <button type="button" className={styles.button} aria-pressed={mapLocation==="all"} onClick={()=>setMapLocation("all")}>Wszystkie miejsca ({mapTenders.length})</button>
              {(partialCount>0||multiCount>0)&&<div className={styles.worksiteFilters}><small>Filtry dodatkowe (podzbiory, nie nowe postępowania)</small><button type="button" className={styles.button} aria-pressed={mapLocation==="partial"} onClick={()=>setMapLocation("partial")}>Niepełne zestawy ({partialCount})</button><button type="button" className={styles.button} aria-pressed={mapLocation==="multi"} onClick={()=>setMapLocation("multi")}>Wiele miejsc ({multiCount})</button></div>}
              {unknownBreakdown.length>0&&<div className={styles.stack}><h3>Dlaczego nie ma pinezki?</h3><div className={styles.actions}>{unknownBreakdown.map(([label,count])=><span className={styles.chip} key={label}>{label}: {count}</span>)}</div></div>}
              <p className={styles.muted}>Brak punktu na mapie nie oznacza, że przetarg jest poza zasięgiem.</p>
            </section>
          </div>
          <section className={`${styles.panel} ${styles.stack}`} aria-label="Krótka lista pod mapą"><div className={workspaceStyles.viewHead}><div><h2>{LOCATION_LABELS[mapLocation]} ({mapVisible.length})</h2><p>Do 6 postępowań, najbliższe terminy ofert na początku. Miejsca jednego postępowania nie powielają karty.</p></div><button type="button" className={styles.primary} onClick={()=>openCases(mapPhase,mapLocation)}>Pełna lista ({mapVisible.length}) →</button></div>
            {mapVisible.length?<TenderCards {...cardProps} tenders={mapVisible.slice(0,6)}/>:<div className={styles.emptyState}><h3>Brak przetargów w tej kategorii</h3><p>Wybierz inną kategorię lokalizacji lub przejdź do pełnej listy. Nieustalone miejsca nie są automatycznie uznawane za lokalne.</p>{mapCounts.unknown>0&&<button type="button" className={styles.button} onClick={()=>setMapLocation("unknown")}>Sprawdź nieustalone miejsca ({mapCounts.unknown})</button>}</div>}
          </section>
        </>}
        {view==="cases"&&<>
          <div className={styles.overviewStats} aria-label="Podsumowanie etapów postępowań">
            {Object.entries(PHASES).map(([phase,label])=><button type="button" className={styles.stageStat} data-phase={phase} key={phase} aria-pressed={filter===phase} onClick={()=>setFilter(filter===phase?"active":phase)}><small>{label}</small><strong>{counts[phase as Phase]??0}</strong></button>)}
          </div>
          {canWrite && <details className={styles.panel}><summary>Dodaj postępowanie ręcznie</summary><TenderForm busy={busy} onSubmit={(tender) => mutate("create", { tender }, "Dodano postępowanie.")} /></details>}
          <section className={`${styles.panel} ${styles.stack}`} aria-label="Lista postępowań">
            <div className={workspaceStyles.viewHead}><div><h2>{LOCATION_LABELS[locationFilter]} ({visible.length})</h2><p>Przypadki w wybranym filtrze; najbliższe oferty na początku.</p></div><div className={styles.actions}><button type="button" className={styles.button} onClick={()=>navigate("overview")}>← Mapa</button><button type="button" className={styles.button} onClick={()=>{setFilter("active");setLocationFilter("all");setPhrase("");}}>Wyczyść filtry</button></div></div>
            <div className={styles.filters}>
              <Field label="Szukaj w tytule, numerze lub miejscowości"><input type="search" value={phrase} onChange={(event) => setPhrase(event.target.value)} placeholder="np. Łekno, kanalizacja…" /></Field>
              <PhaseSelect value={filter} onChange={setFilter}/>
              <Field label="Lokalizacja"><select value={locationFilter} onChange={event=>setLocationFilter(event.target.value as LocationFilter)}>{Object.entries(LOCATION_LABELS).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></Field>
            </div>
            {radiusChanged&&<p className={styles.notice}>Filtr lokalizacji korzysta z podglądu {effectiveProfile.radius_km} km, nie zapisanego promienia skanera ({profile.radius_km} km).</p>}
            {locationFilter==="unknown"&&<p className={styles.notice}>Kolejka do weryfikacji: brak potwierdzonego miejsca robót lub niepełny zestaw miejsc. Otwórz szczegóły i sprawdź adres w dokumentach przed decyzją.</p>}
            <CaseRows key={filter+":"+locationFilter+":"+phrase+":"+effectiveProfile.radius_km} {...cardProps} tenders={visible}/>
            {!visible.length&&<div className={styles.emptyState}><h3>Brak postępowań w tym widoku</h3><p>Nie kwalifikujemy przetargów bez potwierdzonej lokalizacji do wybranego obszaru.</p>{locationCounts.unknown>0&&<button type="button" className={styles.primary} onClick={()=>setLocationFilter("unknown")}>Sprawdź nieustalone miejsca ({locationCounts.unknown})</button>}{locationCounts.borderline>0&&<button type="button" className={styles.button} onClick={()=>setLocationFilter("borderline")}>Sprawdź graniczne ({locationCounts.borderline})</button>}</div>}
          </section>
        </>}
        {view==="deadlines"&&<Deadlines tenders={tenderRows} onSelect={selectTender} now={now}/>}
        {view==="scanner"&&<>
          <section className={`${styles.panel} ${styles.stack}`}><div className={workspaceStyles.viewHead}><div><h2>Skanowanie źródeł</h2><p>Skaner: {profile.enabled?"włączony":"wyłączony"} · {profile.sources.join(", ").toUpperCase()||"brak źródeł"} · {profile.radius_km} km</p></div><div className={styles.actions}>
            {canWrite && <button className={styles.primary} disabled={busy || !profile.enabled} type="button" onClick={() => void mutate("scan", {}, "Zakończono skan. Zakres i wynik znajdziesz w historii profilu.")}>{busy ? "Operacja w toku…" : "Sprawdź źródła teraz"}</button>}
            <button className={styles.button} disabled={busy} type="button" onClick={() => { setError(""); setReload((count) => count + 1); }}>Odśwież</button>
          </div></div></section>
          {canWrite&&profile.enabled&&profile.sources.includes("bzp")&&<details className={styles.panel}><summary>Uzupełnij starsze ogłoszenia BZP (do 60 dni)</summary><div className={styles.stack}>
            <p className={styles.muted}>Uzupełnienie obejmuje publikacje z jednego wybranego przedziału według województwa siedziby zamawiającego, z przyszłym terminem ofert znanym z ogłoszenia lub znalezionej rewizji. Do promienia kwalifikuje się wyłącznie niezależnie ustalone miejsce robót. Ogólnopolski skaner 36 godzin pozostaje bez zmian.</p>
            <form className={styles.toolbar} onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);const p=String(form.get("province")) as BzpProvince;const window=String(form.get("window")) as RegionalWindow;void mutate("regionalScan",{province:p,window},"Skan regionalny zakończony.");}}>
              <Field label="Województwo zamawiającego"><select name="province" defaultValue={profile.area_label.toLocaleLowerCase("pl").includes("wągrow")?"PL30":""} required><option value="" disabled>Wybierz województwo</option>{Object.entries(BZP_PROVINCES).map(([code,name])=><option key={code} value={code}>{name}</option>)}</select></Field>
              <Field label="Wiek publikacji (jedno okno)"><select name="window" defaultValue={DEFAULT_REGIONAL_WINDOW} required><option value={DEFAULT_REGIONAL_WINDOW}>{REGIONAL_WINDOWS.recent.label}</option>{(["15-30","31-60"] as const).map(group=><optgroup key={group} label={group.replace("-","–")+" dni temu"}>{Object.entries(REGIONAL_WINDOWS).filter(([,item])=>item.group===group).map(([key,item])=><option key={key} value={key}>{item.label}</option>)}</optgroup>)}</select></Field>
              <button type="submit" className={styles.primary} disabled={busy}>Uzupełnij wybrany przedział</button>
            </form>
            <p className={styles.muted}>Między skanami obowiązuje wspólna przerwa co najmniej 2 minut dla tej przestrzeni. Dany przedział i województwo uruchamia się najwyżej raz danego dnia. Wyszukuj kolejne przedziały oddzielnie tego samego dnia; pierwsze starsze okno celowo pokrywa się częściowo z ostatnimi 14 dniami, by uniknąć luk. Nowsze zmiany terminów poza badanym przedziałem mogą wymagać kolejnego skanu; sprawdzaj aktualny termin na oficjalnej karcie zamawiającego. Nie jest to komplet wszystkich platform.</p>
          </div></details>}
          <Profile key={JSON.stringify(profile)} profile={profile} runs={index.runs ?? []} canWrite={canSettings} busy={busy} mutate={mutate} />
          <TenderValueSettings settings={profile} canEdit={canSettings} busy={busy} onSave={thresholds=>mutate("valueThresholds",{thresholds},"Zapisano progi.")}/>
        </>}
        {view==="detail"&&selected&&<section className={styles.detailPane} aria-label="Karta wybranego postępowania"><div className={styles.toolbar}><div className={styles.actions}><button type="button" className={styles.button} onClick={()=>navigate(returnView)}>← {WORKSPACE_VIEWS[returnView].label}</button>{returnView!=="overview"&&<button type="button" className={styles.button} onClick={()=>navigate("overview")}>Mapa</button>}</div><button type="button" className={styles.button} onClick={()=>{setSelected("");setDetail(null);navigate(returnView);}}>Zamknij kartę</button></div>{detail?.tender.id===selected?<TenderDetail key={selected} workspaceId={workspaceId} detail={detail} profile={profile} onEstimateSaved={(revision)=>setDetail(current=>current?.tender.id===detail.tender.id?{...current,estimates:{revision}}:current)} canWrite={canWrite} canApprove={canApprove} busy={busy} mutate={mutate}/>:!error&&<p className={styles.panel} role="status">Wczytuję szczegóły…</p>}</section>}
      </div>
    </>}
  </main>;
}
