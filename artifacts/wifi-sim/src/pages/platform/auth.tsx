import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ShieldCheck } from "lucide-react";
import AnimatedBackground from "@/components/AnimatedBackground";
import { AuthService, PublicService } from "@/services/platform";
import { useAuth } from "@/auth/AuthProvider";
import { ErrorText } from "./shared";

declare global {
  interface Window {
    google?: any;
  }
}

const logoUrl = "/spark-squad-logo.jpeg";

function loadGoogleScript() {
  if (document.querySelector('script[src="https://accounts.google.com/gsi/client"]')) return;
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.async = true;
  script.defer = true;
  document.head.appendChild(script);
}

export default function AuthPage() {
  const { refresh } = useAuth();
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

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-4 py-10">
      <AnimatedBackground />
      <motion.section
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: "easeOut" }}
        className="relative z-10 w-full max-w-md rounded-2xl border border-primary/20 bg-card/85 p-6 shadow-2xl backdrop-blur-xl sm:p-8"
        aria-labelledby="sign-in-title"
      >
        <div className="mb-8 flex items-center gap-4">
          <img
            src={logoUrl}
            alt="Spark Squad"
            className="h-14 w-14 rounded-xl border border-white/10 object-cover shadow-lg"
          />
          <div>
            <h1 id="sign-in-title" className="font-bold tracking-[0.18em] text-white">
              SPARK SQUAD
            </h1>
            <p className="mt-1 font-mono text-xs uppercase tracking-wider text-primary">
              Antenna Simulator
            </p>
          </div>
        </div>

        <div className="mb-6 rounded-xl border border-primary/15 bg-background/45 p-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 shrink-0 text-primary" size={20} />
            <div>
              <h2 className="font-semibold text-white">Secure Google sign-in</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Continue with your Google account. Only your basic profile and verified email are requested.
              </p>
            </div>
          </div>
        </div>

        <ErrorText error={error} />
        {config === undefined ? (
          <div className="h-11 animate-pulse rounded-md bg-secondary" aria-label="Loading sign-in" />
        ) : config.googleClientId ? (
          <div className={busy ? "pointer-events-none opacity-60" : ""}>
            <div ref={googleRef} className="flex min-h-11 justify-center" />
            {busy && <p className="mt-3 text-center text-xs text-muted-foreground">Signing you in…</p>}
          </div>
        ) : (
          <p className="rounded-lg border border-amber-400/25 bg-amber-400/10 p-4 text-sm text-amber-100">
            Google sign-in is awaiting its production OAuth Client ID.
          </p>
        )}

        <p className="mt-7 text-center text-xs leading-5 text-muted-foreground">
          By continuing, you agree to the <a className="text-primary hover:underline" href="/terms">Terms</a> and <a className="text-primary hover:underline" href="/privacy">Privacy Policy</a>.
        </p>
      </motion.section>
    </main>
  );
}
