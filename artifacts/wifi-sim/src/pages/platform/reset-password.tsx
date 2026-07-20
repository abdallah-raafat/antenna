import { useState } from "react";
import { Link } from "wouter";
import AnimatedBackground from "@/components/AnimatedBackground";
import { AuthService } from "@/services/platform";
import { ErrorText, button, field } from "./shared";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>();
  const token = new URLSearchParams(location.search).get("token") ?? "";

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center p-4">
      <AnimatedBackground />
      <section className="relative z-10 w-full max-w-md rounded-xl border border-border bg-card/90 p-8 backdrop-blur-xl">
        <h1 className="text-xl font-bold text-white">
          {done ? "Password changed" : "Choose a new password"}
        </h1>
        {done ? (
          <>
            <p className="my-4 text-sm text-muted-foreground">
              Your password is updated and all previous sessions have been
              signed out.
            </p>
            <Link className={button} href="/">
              Sign in
            </Link>
          </>
        ) : (
          <form
            className="mt-5 space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              setError(undefined);
              if (!token)
                return setError(
                  new Error("The confirmation token is missing."),
                );
              if (password !== confirmation)
                return setError(new Error("The passwords do not match."));
              setBusy(true);
              try {
                await AuthService.confirmPasswordChange(token, password);
                setDone(true);
              } catch (cause) {
                setError(cause);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="block text-sm text-muted-foreground">
              New password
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
              {busy ? "Updating…" : "Update password"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
