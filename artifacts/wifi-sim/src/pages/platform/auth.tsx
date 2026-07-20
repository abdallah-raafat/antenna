import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import AnimatedBackground from "@/components/AnimatedBackground";
import { AuthService, PublicService } from "@/services/platform";
import { useAuth } from "@/auth/AuthProvider";
import { ErrorText, button, field } from "./shared";

declare global {
  interface Window {
    google?: any;
  }
}

const logoUrl = "/spark-squad-logo.jpeg";

function loadGoogleScript() {
  if (
    document.querySelector(
      'script[src="https://accounts.google.com/gsi/client"]',
    )
  )
    return;
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.async = true;
  script.defer = true;
  document.head.appendChild(script);
}

export default function AuthPage() {
  const { refresh } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [form, setForm] = useState({
    email: "",
    password: "",
    displayName: "",
    ownerSetupCode: "",
  });
  const [config, setConfig] = useState<any>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const googleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void PublicService.config()
      .then((value) => {
        setConfig(value);
        if (value.googleClientId) loadGoogleScript();
      })
      .catch(setError);
  }, []);

  useEffect(() => {
    if (!config?.googleClientId) return;
    const timer = window.setInterval(() => {
      if (!window.google || !googleRef.current) return;
      window.clearInterval(timer);
      window.google.accounts.id.initialize({
        client_id: config.googleClientId,
        ux_mode: "popup",
        auto_select: false,
        cancel_on_tap_outside: true,
        callback: async ({ credential }: { credential: string }) => {
          try {
            setBusy(true);
            setError(undefined);
            await AuthService.google(credential);
            await refresh();
          } catch (cause) {
            setError(cause);
          } finally {
            setBusy(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleRef.current, {
        type: "standard",
        theme: "filled_black",
        size: "large",
        shape: "rectangular",
        text: "signin_with",
        width: 320,
      });
    }, 150);
    return () => window.clearInterval(timer);
  }, [config?.googleClientId, refresh]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      if (mode === "register") await AuthService.register(form);
      else
        await AuthService.login({ email: form.email, password: form.password });
      await refresh();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-x-hidden px-4 py-10">
      <AnimatedBackground />
      <motion.section
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: "easeOut" }}
        className="relative z-10 w-full max-w-md rounded-2xl border border-primary/20 bg-card/85 p-6 shadow-2xl backdrop-blur-xl sm:p-8"
        aria-labelledby="sign-in-title"
      >
        <div className="mb-7 flex items-center gap-4">
          <img
            src={logoUrl}
            alt="Spark Squad"
            className="h-14 w-14 rounded-xl border border-white/10 object-cover shadow-lg"
          />
          <div>
            <h1
              id="sign-in-title"
              className="font-bold tracking-[0.18em] text-white"
            >
              SPARK SQUAD
            </h1>
            <p className="mt-1 font-mono text-xs uppercase tracking-wider text-primary">
              Antenna Simulator
            </p>
          </div>
        </div>

        <div
          className="mb-5 flex rounded-lg border border-border bg-background/55 p-1"
          role="tablist"
          aria-label="Account access"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => {
              setMode("login");
              setError(undefined);
            }}
            className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition ${mode === "login" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-white"}`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            onClick={() => {
              setMode("register");
              setError(undefined);
            }}
            className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition ${mode === "register" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-white"}`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          {mode === "register" && (
            <div>
              <label
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
                htmlFor="display-name"
              >
                Full name
              </label>
              <input
                id="display-name"
                className={field}
                value={form.displayName}
                onChange={(event) =>
                  setForm({ ...form, displayName: event.target.value })
                }
                autoComplete="name"
                required
                minLength={2}
              />
            </div>
          )}
          <div>
            <label
              className="mb-1.5 block text-xs font-medium text-muted-foreground"
              htmlFor="email"
            >
              Email
            </label>
            <input
              id="email"
              className={field}
              type="email"
              value={form.email}
              onChange={(event) =>
                setForm({ ...form, email: event.target.value })
              }
              autoComplete="email"
              required
            />
          </div>
          <div>
            <label
              className="mb-1.5 block text-xs font-medium text-muted-foreground"
              htmlFor="password"
            >
              Password
            </label>
            <input
              id="password"
              className={field}
              type="password"
              value={form.password}
              onChange={(event) =>
                setForm({ ...form, password: event.target.value })
              }
              autoComplete={
                mode === "register" ? "new-password" : "current-password"
              }
              required
              minLength={mode === "register" ? 10 : 1}
            />
            {mode === "register" && (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Use at least 10 characters with a letter and number.
              </p>
            )}
          </div>
          {mode === "register" && config?.ownerSetupEnabled && (
            <div>
              <label
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
                htmlFor="owner-code"
              >
                Owner setup code{" "}
                <span className="font-normal">(owner only)</span>
              </label>
              <input
                id="owner-code"
                className={field}
                type="password"
                value={form.ownerSetupCode}
                onChange={(event) =>
                  setForm({ ...form, ownerSetupCode: event.target.value })
                }
                autoComplete="off"
              />
            </div>
          )}
          <ErrorText error={error} />
          {mode === "register" && config && !config.emailDeliveryEnabled && (
            <p className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-5 text-amber-200">
              Email account creation is temporarily unavailable until
              confirmation-email delivery is configured. Google sign-in remains
              available.
            </p>
          )}
          <button
            className={`${button} w-full`}
            disabled={
              busy ||
              config === undefined ||
              (mode === "register" &&
                !config?.emailDeliveryEnabled &&
                !config?.ownerSetupEnabled)
            }
          >
            {busy
              ? "Please wait…"
              : mode === "register"
                ? "Create Account"
                : "Sign In"}
          </button>
        </form>

        {config?.googleClientId && (
          <>
            <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              or
              <span className="h-px flex-1 bg-border" />
            </div>
            <div className={busy ? "pointer-events-none opacity-60" : ""}>
              <div ref={googleRef} className="flex min-h-11 justify-center" />
            </div>
          </>
        )}

        <p className="mt-6 text-center text-xs leading-5 text-muted-foreground">
          By continuing, you agree to the{" "}
          <a className="text-primary hover:underline" href="/terms">
            Terms
          </a>{" "}
          and{" "}
          <a className="text-primary hover:underline" href="/privacy">
            Privacy Policy
          </a>
          .
        </p>
      </motion.section>
    </main>
  );
}
