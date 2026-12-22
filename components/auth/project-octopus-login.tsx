"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { OctopusLivingLogo } from "./octopus-living-logo";
import { buildLogo, COLS, ROWS } from "./octopus-logo-model";

type ProjectOctopusLoginProps = {
  configReady: boolean;
};

type ActiveDrag = {
  pointerId: number;
  tentacleId: string;
  startX: number;
  startY: number;
  triggered: boolean;
};

export function ProjectOctopusLogin({ configReady }: ProjectOctopusLoginProps) {
  const router = useRouter();
  const loginInputRef = useRef<HTMLInputElement>(null);
  const activeDrag = useRef<ActiveDrag | null>(null);
  const handleRefs = useRef(new Map<string, HTMLButtonElement>());
  const hideTimer = useRef<number | null>(null);
  const focusTimer = useRef<number | null>(null);
  const logo = useMemo(() => buildLogo(), []);
  const [loginMounted, setLoginMounted] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [drag, setDrag] = useState<{ tentacleId: string; x: number; y: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function openLogin() {
    if (loginOpen) {
      return;
    }

    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
    }

    setLoginMounted(true);
    window.requestAnimationFrame(() => setLoginOpen(true));

    focusTimer.current = window.setTimeout(() => {
      loginInputRef.current?.focus();
    }, 180);
  }

  function endDrag(pointerId?: number) {
    const current = activeDrag.current;

    if (!current || (pointerId !== undefined && pointerId !== current.pointerId)) {
      return;
    }

    activeDrag.current = null;
    setDrag(null);
  }

  function beginDrag(event: React.PointerEvent<HTMLButtonElement>, tentacleId: string) {
    if (loginOpen) {
      return;
    }

    activeDrag.current = {
      pointerId: event.pointerId,
      tentacleId,
      startX: event.clientX,
      startY: event.clientY,
      triggered: false
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function moveDrag(event: React.PointerEvent<HTMLButtonElement>) {
    const current = activeDrag.current;

    if (!current || event.pointerId !== current.pointerId) {
      return;
    }

    const rawX = event.clientX - current.startX;
    const rawY = event.clientY - current.startY;
    const distance = Math.hypot(rawX, rawY);
    const limited = Math.min(distance, 58);
    const ratio = distance > 0 ? limited / distance : 0;
    const moveX = rawX * ratio;
    const moveY = rawY * ratio;

    setDrag({
      tentacleId: current.tentacleId,
      x: moveX,
      y: moveY
    });

    if (distance >= 34 && !current.triggered) {
      current.triggered = true;
      openLogin();
      activeDrag.current = null;
      window.setTimeout(() => setDrag(null), 20);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = email.trim();

    if (!normalizedEmail || !password) {
      setInvalid(true);
      window.setTimeout(() => setInvalid(false), 380);
      (normalizedEmail ? undefined : loginInputRef.current)?.focus();
      return;
    }

    if (!configReady) {
      setMessage("Brakuje publicznej konfiguracji Supabase.");
      return;
    }

    setBusy(true);
    setMessage(null);

    try {
      let authEmail = normalizedEmail;
      let authPassword = password;

      if (!normalizedEmail.includes("@")) {
        const guestResponse = await fetch("/api/auth/guest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ login: normalizedEmail, password })
        });
        const guestPayload = await guestResponse.json().catch(() => ({})) as { email?: string; password?: string; error?: string };
        if (!guestResponse.ok || !guestPayload.email || !guestPayload.password) {
          setMessage(guestPayload.error ?? "Nieprawidłowy login lub hasło.");
          return;
        }
        authEmail = guestPayload.email;
        authPassword = guestPayload.password;
      }

      const supabase = createBrowserSupabaseClient();
      const result = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: authPassword
      });

      if (result.error) {
        setMessage(result.error.message);
        return;
      }

      router.replace("/workspace");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Nie udało się połączyć z Supabase.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (focusTimer.current) {
          clearTimeout(focusTimer.current);
        }

        setLoginOpen(false);
        hideTimer.current = window.setTimeout(() => {
          setLoginMounted(false);
        }, 300);
      }
    };
    const handleVisibilityChange = () => {
      setPaused(document.hidden);
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("visibilitychange", handleVisibilityChange);

      if (hideTimer.current) {
        clearTimeout(hideTimer.current);
      }

      if (focusTimer.current) {
        clearTimeout(focusTimer.current);
      }
    };
  }, []);

  return (
    <main className={`octopus-login ${loginOpen ? "octopus-login--open" : ""}`}>
      <h1 className="v27-brand">
        <small>Project</small>
        <strong>Octopus</strong>
      </h1>
      <p className="v27-login-hint">Kliknij lub pociągnij mackę, aby się zalogować</p>

      <div className="v27-board-shell">
        <section className={`v27-board ${paused ? "paused" : ""}`} aria-label="Animowane logo Project Octopus w 3D na oryginalnej siatce kwadratów">
          <div className="v27-circuit" aria-hidden="true">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none">
              <path d="M6 24H18L24 30" fill="none" stroke="rgba(90,170,255,.14)" strokeWidth=".25" />
              <path d="M94 24H82L76 30" fill="none" stroke="rgba(90,170,255,.14)" strokeWidth=".25" />
              <path d="M6 76H18L24 70" fill="none" stroke="rgba(90,170,255,.14)" strokeWidth=".25" />
              <path d="M94 76H82L76 70" fill="none" stroke="rgba(90,170,255,.14)" strokeWidth=".25" />
            </svg>
          </div>

          <div className="v27-grid-layer" aria-hidden="true" />

          <OctopusLivingLogo points={logo.points} handles={logo.handles} handleRefs={handleRefs} drag={drag} paused={paused} />
          <div className="v27-logo-layer" aria-hidden="true">
            {logo.points.map((point) => {
              const isDragged = point.tentacleId && drag?.tentacleId === point.tentacleId;

              return (
                <span
                  key={point.key}
                  className={[
                    "v27-logo-cell",
                    "on",
                    point.core ? "core" : "",
                    point.pulse ? "v27-logo-cell--pulse" : "",
                    point.tentacleId ? "v27-logo-cell--tentacle" : "",
                    isDragged ? "is-dragging is-grabbed" : ""
                  ].join(" ")}
                  style={
                    {
                      gridColumn: point.x + 1,
                      gridRow: point.y + 1,
                      backgroundColor: point.color,
                      "--glow": point.glow,
                      "--lamp-delay": point.delay,
                      "--lamp-duration": point.duration,
                      translate: isDragged ? `${drag.x.toFixed(1)}px ${drag.y.toFixed(1)}px` : "0px 0px"
                    } as React.CSSProperties
                  }
                />
              );
            })}
          </div>

          <div className="v27-grid-shimmer" aria-hidden="true" />

          <div className="v27-interaction-layer" aria-label="Interaktywne macki ośmiornicy">
            {logo.handles.map((handle) => (
              <button
                key={handle.id}
                ref={(button) => { if (button) handleRefs.current.set(handle.id, button); else handleRefs.current.delete(handle.id); }}
                type="button"
                className="v27-tentacle-handle"
                aria-label={handle.id === "upper-left" ? "Otwórz logowanie" : `Pociągnij mackę ${handle.id.replaceAll("-", " ")}, aby otworzyć logowanie`}
                onClick={openLogin}
                onPointerDown={(event) => beginDrag(event, handle.id)}
                onPointerMove={moveDrag}
                onPointerUp={(event) => endDrag(event.pointerId)}
                onPointerCancel={(event) => endDrag(event.pointerId)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openLogin();
                  }
                }}
                style={{
                  left: `${((handle.x + 0.5) / COLS) * 100}%`,
                  top: `${((handle.y + 0.5) / ROWS) * 100}%`
                }}
              />
            ))}
          </div>
        </section>
      </div>

      {loginMounted ? (
        <div className={`v27-login-wrap ${loginOpen ? "revealing" : "hiding"}`} aria-hidden={!loginOpen}>
          <form className={`v27-login-panel ${invalid ? "invalid" : ""}`} onSubmit={handleSubmit} noValidate>
            <div className="v27-panel-head">Witaj ponownie</div>

            <label className="v27-field">
              <UserRound aria-hidden="true" />
              <span className="ux-sr-only">Login</span>
              <input
                ref={loginInputRef}
                type="email"
                autoComplete="username"
                placeholder="Login"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>

            <label className="v27-field">
              <LockKeyhole aria-hidden="true" />
              <span className="ux-sr-only">Hasło</span>
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Hasło"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                className="v27-toggle-password"
                type="button"
                aria-label={showPassword ? "Ukryj hasło" : "Pokaż hasło"}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              </button>
            </label>

            <button className="v27-login-button" type="submit" disabled={busy || !configReady}>
              {busy ? "Logowanie..." : "Zaloguj się"}
            </button>

            {message ? <p className="v27-form-message">{message}</p> : null}
            {!configReady ? <p className="v27-form-message">Deployment wymaga publicznych zmiennych Supabase.</p> : null}
          </form>
        </div>
      ) : null}

      <footer className="v27-footer">
        <small>System rozwijany</small>
        <span className="brand-line">
          by{" "}
          <a href="https://pure-invest.pl/" target="_blank" rel="noopener noreferrer">
            PureInvest
          </a>
        </span>
        <span className="author">Wiktor Purczyński</span>
      </footer>
    </main>
  );
}

