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
      googleRef.current.replaceChildren();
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
        text: mode === "register" ? "signup_with" : "signin_with",
        width: 320,
      });
    }, 150);
    return () => window.clearInterval(timer);
  }, [config?.googleClientId, mode, refresh]);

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

        {mode === "register" && (
          <p className="mb-4 text-center text-sm text-muted-foreground">
            Use Google for the quickest setup, or create an account directly
            with your email and password.
          </p>
        )}

        {config?.googleClientId ? (
          <div className={busy ? "pointer-events-none opacity-60" : ""}>
            <div ref={googleRef} className="flex min-h-11 justify-center" />
          </div>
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
