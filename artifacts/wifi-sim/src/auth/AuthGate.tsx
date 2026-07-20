import type { ReactNode } from "react";
import { useLocation } from "wouter";
import { useAuth } from "./AuthProvider";
import AuthPage from "@/pages/platform/auth";
import { AuthService } from "@/services/platform";
import VerifyPage from "@/pages/platform/verify";
import AnimatedBackground from "@/components/AnimatedBackground";

export default function AuthGate({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const [path] = useLocation();
  if (path === "/verify") return <VerifyPage />;
  if (path === "/privacy" || path === "/terms") return <>{children}</>;
  if (loading)
    return (
      <div
        className="min-h-[100dvh] bg-background"
        aria-label="Opening application"
      />
    );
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
  if (!session.user?.emailVerified && session.provider !== "password")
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
            onClick={() => void AuthService.resendVerification()}
          >
            Send another link
          </button>
        </div>
      </div>
    );
  return <>{children}</>;
}
