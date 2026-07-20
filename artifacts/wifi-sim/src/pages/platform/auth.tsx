import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import AnimatedBackground from "@/components/AnimatedBackground";
import { AuthService, PublicService } from "@/services/platform";
import { useAuth } from "@/auth/AuthProvider";
import { ErrorText, button, field } from "./shared";
import ThemeToggle from "@/components/ThemeToggle";

declare global {
  interface Window {
    google?: any;
  }
}

const logoUrl = "/spark-squad-logo.jpeg";
const GOOGLE_AUTH_ORIGIN = "https://antenna.abdallahrafat73.workers.dev";
const LIVE_APP_ORIGIN = "https://antenna-online.abdallahrafat73.workers.dev";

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
  const browserOrigin = window.location.origin;
  const isLiveApp = browserOrigin === LIVE_APP_ORIGIN;
  const isGoogleBridge =
    browserOrigin === GOOGLE_AUTH_ORIGIN &&
    window.location.pathname === "/google-bridge" &&
    new URLSearchParams(window.location.search).get("target") ===
      LIVE_APP_ORIGIN;
  const isGoogleComplete =
    browserOrigin === LIVE_APP_ORIGIN &&
    window.location.pathname === "/google-complete";
  const { refresh } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [form, setForm] = useState({ email: "", password: "" });
  const [registration, setRegistration] = useState({
    displayName: "",
    email: "",
    password: "",
    confirmation: "",
  });
  const [config, setConfig] = useState<any>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [bridgeComplete, setBridgeComplete] = useState(false);
  const googleRef = useRef<HTMLDivElement>(null);
  const googleCredentialHandledRef = useRef(false);

  const finishGoogleSignIn = useCallback(
    async (credential: string) => {
      try {
        setBusy(true);
        setError(undefined);
        await AuthService.google(credential);
        await refresh();
        return true;
      } catch (cause) {
        setError(cause);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  useEffect(() => {
    void PublicService.config()
      .then((value) => {
        setConfig(value);
        if (value.googleClientId && !isLiveApp) loadGoogleScript();
      })
      .catch(setError);
  }, [isLiveApp]);

  useEffect(() => {
    if (!isGoogleComplete || googleCredentialHandledRef.current) return;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const credential = hash.get("credential");
    window.history.replaceState(null, "", "/google-complete");
    if (!credential || credential.length < 100) {
      setError(
        new Error("Google did not return a valid sign-in. Please try again."),
      );
      return;
    }
    googleCredentialHandledRef.current = true;
    void finishGoogleSignIn(credential).then((succeeded) => {
      if (succeeded) {
        window.location.replace("/");
        return;
      }
      googleCredentialHandledRef.current = false;
    });
  }, [finishGoogleSignIn, isGoogleComplete]);

  useEffect(() => {
    if (!config?.googleClientId || isLiveApp) return;
    const timer = window.setInterval(() => {
      if (!window.google || !googleRef.current) return;
      window.clearInterval(timer);
      googleRef.current.replaceChildren();
      window.google.accounts.id.initialize({
        client_id: config.googleClientId,
        ux_mode: "popup",
        auto_select: false,
        cancel_on_tap_outside: true,
        callback: async ({ credential }: { credential: string }) => {
          if (isGoogleBridge) {
            setBridgeComplete(true);
            window.location.replace(
              `${LIVE_APP_ORIGIN}/google-complete#credential=${encodeURIComponent(credential)}`,
            );
            return;
          }
          await finishGoogleSignIn(credential);
        },
      });
      window.google.accounts.id.renderButton(googleRef.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        shape: "rectangular",
        text: mode === "register" ? "signup_with" : "signin_with",
        width: 320,
      });
    }, 150);
    return () => window.clearInterval(timer);
  }, [
    config?.googleClientId,
    finishGoogleSignIn,
    isGoogleBridge,
    isLiveApp,
    mode,
  ]);

  const openGoogleBridge = () => {
    setError(undefined);
    const bridgeUrl = `${GOOGLE_AUTH_ORIGIN}/google-bridge?target=${encodeURIComponent(LIVE_APP_ORIGIN)}`;
    setBusy(true);
    window.location.assign(bridgeUrl);
  };

  const login = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await AuthService.login(form);
      await refresh();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  const register = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(undefined);
    if (registration.password !== registration.confirmation) {
      setError(new Error("The passwords do not match."));
      return;
    }
    setBusy(true);
    try {
      await AuthService.register({
        displayName: registration.displayName,
        email: registration.email,
        password: registration.password,
      });
      await refresh();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  if (isGoogleBridge) {
    return (
      <main className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-4 py-10">
        <AnimatedBackground />
        <div className="fixed right-4 top-4 z-20">
          <ThemeToggle />
        </div>
        <section className="relative z-10 w-full max-w-sm rounded-2xl border border-primary/20 bg-card/90 p-7 text-center shadow-2xl backdrop-blur-xl">
          <img
            src={logoUrl}
            alt="Spark Squad"
            className="mx-auto h-16 w-16 rounded-xl border border-white/10 object-cover shadow-lg"
          />
          <h1 className="mt-5 text-xl font-bold tracking-wide text-white">
            Continue to Spark Squad
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Choose your Google account to finish signing in to the antenna
            simulator.
          </p>
          {bridgeComplete ? (
            <p className="mt-6 rounded-lg border border-green-500/30 bg-green-500/10 p-3 text-sm text-green-300">
              Google verified your account. Returning to the simulator...
            </p>
          ) : config?.googleClientId ? (
            <div className={busy ? "pointer-events-none opacity-60" : ""}>
              <div
                ref={googleRef}
                className="mt-6 flex min-h-11 justify-center"
              />
            </div>
          ) : (
            <p className="mt-6 text-sm text-muted-foreground">
              Preparing Google sign-in...
            </p>
          )}
          <ErrorText error={error} />
        </section>
      </main>
    );
  }

  if (isGoogleComplete) {
    return (
      <main className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-4 py-10">
        <AnimatedBackground />
        <section className="relative z-10 w-full max-w-sm rounded-2xl border border-primary/20 bg-card/90 p-7 text-center shadow-2xl backdrop-blur-xl">
          <img
            src={logoUrl}
            alt="Spark Squad"
            className="mx-auto h-16 w-16 rounded-xl border border-border object-cover shadow-lg"
          />
          <h1 className="mt-5 text-xl font-bold text-foreground">
            Finishing Google sign-in
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Your verified Google account is being connected securely.
          </p>
          {!error && (
            <div className="mx-auto mt-6 h-8 w-8 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
          )}
          <ErrorText error={error} />
          {Boolean(error) && (
            <button
              type="button"
              className={`${button} mt-4 w-full`}
              onClick={openGoogleBridge}
            >
              Try Google again
            </button>
          )}
        </section>
      </main>
    );
  }

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-x-hidden px-4 py-10">
      <AnimatedBackground />
      <div className="fixed right-4 top-4 z-20">
        <ThemeToggle />
      </div>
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

        {mode === "register" && (
          <p className="mb-4 text-center text-sm text-muted-foreground">
            Use Google for the quickest setup, or create an account directly
            with your email and password.
          </p>
        )}

        {config?.googleClientId ? (
          isLiveApp ? (
            <button
              type="button"
              onClick={openGoogleBridge}
              disabled={busy}
              className="flex min-h-11 w-full items-center justify-center gap-3 rounded-md border border-white/20 bg-white px-4 text-sm font-semibold text-slate-800 shadow transition hover:bg-slate-100 disabled:cursor-wait disabled:opacity-60"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5">
                <path
                  fill="#4285F4"
                  d="M21.6 12.23c0-.71-.06-1.4-.18-2.07H12v3.92h5.38a4.6 4.6 0 0 1-2 3.02v2.54h3.24c1.9-1.75 2.98-4.33 2.98-7.41Z"
                />
                <path
                  fill="#34A853"
                  d="M12 22c2.7 0 4.98-.9 6.63-2.43l-3.24-2.54c-.9.6-2.05.96-3.39.96-2.61 0-4.82-1.76-5.61-4.13H3.04v2.62A10 10 0 0 0 12 22Z"
                />
                <path
                  fill="#FBBC05"
                  d="M6.39 13.86A6.02 6.02 0 0 1 6.07 12c0-.65.11-1.28.32-1.86V7.52H3.04A10 10 0 0 0 2 12c0 1.61.38 3.14 1.04 4.48l3.35-2.62Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 6.01c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.96 5.52l3.35 2.62C7.18 7.77 9.39 6.01 12 6.01Z"
                />
              </svg>
              {mode === "register"
                ? "Sign up with Google"
                : "Sign in with Google"}
            </button>
          ) : (
            <div className={busy ? "pointer-events-none opacity-60" : ""}>
              <div ref={googleRef} className="flex min-h-11 justify-center" />
            </div>
          )
        ) : (
          <p className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-center text-xs leading-5 text-amber-200">
            Google sign-in is awaiting its Google OAuth Client ID.
          </p>
        )}

        {mode === "login" && (
          <>
            <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              or use your password
              <span className="h-px flex-1 bg-border" />
            </div>
            <form onSubmit={login} className="space-y-3">
              <label
                className="block text-xs font-medium text-muted-foreground"
                htmlFor="email"
              >
                Email
                <input
                  id="email"
                  className={`${field} mt-1.5`}
                  type="email"
                  value={form.email}
                  onChange={(event) =>
                    setForm({ ...form, email: event.target.value })
                  }
                  autoComplete="email"
                  required
                />
              </label>
              <label
                className="block text-xs font-medium text-muted-foreground"
                htmlFor="password"
              >
                Password
                <input
                  id="password"
                  className={`${field} mt-1.5`}
                  type="password"
                  value={form.password}
                  onChange={(event) =>
                    setForm({ ...form, password: event.target.value })
                  }
                  autoComplete="current-password"
                  required
                />
              </label>
              <button className={`${button} w-full`} disabled={busy}>
                {busy ? "Please wait…" : "Sign In with Password"}
              </button>
            </form>
          </>
        )}

        {mode === "register" && (
          <>
            <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              or create with email
              <span className="h-px flex-1 bg-border" />
            </div>
            <form onSubmit={register} className="space-y-3">
              <label
                className="block text-xs font-medium text-muted-foreground"
                htmlFor="register-name"
              >
                Display name
                <input
                  id="register-name"
                  className={`${field} mt-1.5`}
                  type="text"
                  minLength={2}
                  maxLength={80}
                  value={registration.displayName}
                  onChange={(event) =>
                    setRegistration({
                      ...registration,
                      displayName: event.target.value,
                    })
                  }
                  autoComplete="name"
                  required
                />
              </label>
              <label
                className="block text-xs font-medium text-muted-foreground"
                htmlFor="register-email"
              >
                Email
                <input
                  id="register-email"
                  className={`${field} mt-1.5`}
                  type="email"
                  value={registration.email}
                  onChange={(event) =>
                    setRegistration({
                      ...registration,
                      email: event.target.value,
                    })
                  }
                  autoComplete="email"
                  required
                />
              </label>
              <label
                className="block text-xs font-medium text-muted-foreground"
                htmlFor="register-password"
              >
                Password
                <input
                  id="register-password"
                  className={`${field} mt-1.5`}
                  type="password"
                  minLength={10}
                  value={registration.password}
                  onChange={(event) =>
                    setRegistration({
                      ...registration,
                      password: event.target.value,
                    })
                  }
                  autoComplete="new-password"
                  required
                />
              </label>
              <label
                className="block text-xs font-medium text-muted-foreground"
                htmlFor="register-confirmation"
              >
                Confirm password
                <input
                  id="register-confirmation"
                  className={`${field} mt-1.5`}
                  type="password"
                  minLength={10}
                  value={registration.confirmation}
                  onChange={(event) =>
                    setRegistration({
                      ...registration,
                      confirmation: event.target.value,
                    })
                  }
                  autoComplete="new-password"
                  required
                />
              </label>
              <p className="text-xs text-muted-foreground">
                Use at least 10 characters with a letter and number.
              </p>
              <button className={`${button} w-full`} disabled={busy}>
                {busy ? "Creating account..." : "Create Account"}
              </button>
            </form>
          </>
        )}

        <ErrorText error={error} />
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
