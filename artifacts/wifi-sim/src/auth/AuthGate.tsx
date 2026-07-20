import { useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useAuth } from "./AuthProvider";
import AuthPage from "@/pages/platform/auth";
import { AuthService, ProfileService } from "@/services/platform";
import VerifyPage from "@/pages/platform/verify";
import ResetPasswordPage from "@/pages/platform/reset-password";
import AnimatedBackground from "@/components/AnimatedBackground";
import BootScreen from "@/components/BootScreen";
import { ErrorText, button, field } from "@/pages/platform/shared";

function InitialPasswordSetup() {
  const { session, refresh } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center p-4">
      <AnimatedBackground />
      <section className="relative z-10 w-full max-w-md rounded-xl border border-primary/20 bg-card/90 p-8 backdrop-blur-xl">
        <h1 className="text-xl font-bold text-white">
          Create your sign-in password
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Google verified {session?.user?.email}. Create a password so you can
          sign in later without opening Google.
        </p>
        <form
          className="mt-5 space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            setError(undefined);
            if (password !== confirmation)
              return setError(new Error("The passwords do not match."));
            setBusy(true);
            try {
              await ProfileService.setInitialPassword(password);
              await refresh();
            } catch (cause) {
              setError(cause);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="block text-sm text-muted-foreground">
            Password
            <input
              className={`${field} mt-1`}
              type="password"
              minLength={10}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          <label className="block text-sm text-muted-foreground">
            Confirm password
            <input
              className={`${field} mt-1`}
              type="password"
              minLength={10}
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              required
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Use at least 10 characters with a letter and number.
          </p>
          <ErrorText error={error} />
          <button className={`${button} w-full`} disabled={busy}>
            {busy ? "Saving…" : "Create password"}
          </button>
        </form>
      </section>
    </main>
  );
}

export default function AuthGate({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const [path] = useLocation();
  const [verificationError, setVerificationError] = useState<unknown>();
  const [verificationBusy, setVerificationBusy] = useState(false);
  if (path === "/google-bridge") return <AuthPage />;
  if (path === "/google-complete") return <AuthPage />;
  if (path === "/verify") return <VerifyPage />;
  if (path === "/reset-password") return <ResetPasswordPage />;
  if (path === "/privacy" || path === "/terms") return <>{children}</>;
  if (loading) return <BootScreen />;
  if (!session?.authenticated) return <AuthPage />;
  if (session.blocked)
    return (
      <div className="relative flex min-h-[100dvh] items-center justify-center p-4">
        <AnimatedBackground />
        <div className="relative z-10 max-w-lg rounded-xl border border-red-500/30 bg-card/90 p-8 text-center">
          <h1 className="text-xl text-red-300">Account blocked</h1>
          <p className="mt-3 text-muted-foreground">
            {session.blockReason || "Contact support for assistance."}
          </p>
        </div>
      </div>
    );
  if (!session.user?.emailVerified)
    return (
      <div className="relative flex min-h-[100dvh] items-center justify-center p-4">
        <AnimatedBackground />
        <div className="relative z-10 max-w-lg rounded-xl border border-border bg-card/90 p-8 text-center">
          <h1 className="text-xl font-bold text-white">Verify your email</h1>
          <p className="my-4 text-sm text-muted-foreground">
            We sent a verification link to {session.user?.email}. Verified email
            is required before simulator access.
          </p>
          <button
            className="rounded bg-primary px-4 py-2 text-primary-foreground"
            disabled={verificationBusy}
            onClick={async () => {
              setVerificationBusy(true);
              setVerificationError(undefined);
              try {
                await AuthService.resendVerification();
              } catch (cause) {
                setVerificationError(cause);
              } finally {
                setVerificationBusy(false);
              }
            }}
          >
            {verificationBusy ? "Sending…" : "Send another link"}
          </button>
          {verificationError instanceof Error && (
            <p className="mt-3 text-sm text-red-300">
              {verificationError.message}
            </p>
          )}
        </div>
      </div>
    );
  if (!session.hasPassword) return <InitialPasswordSetup />;
  return <>{children}</>;
}
