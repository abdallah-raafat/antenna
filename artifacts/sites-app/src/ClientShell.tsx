"use client";

import dynamic from "next/dynamic";

if (typeof window !== "undefined") window.__SPARK_SITES_RUNTIME__ = true;

const AntennaApp = dynamic(() => import("@/App"), {
  ssr: false,
  loading: () => (
    <main className="min-h-screen bg-background text-foreground grid place-items-center">
      <div className="text-center" role="status" aria-live="polite">
        <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <p className="font-mono text-xs uppercase tracking-[0.25em] text-muted-foreground">Loading antenna workspace</p>
      </div>
    </main>
  ),
});

export default function ClientShell() {
  return <AntennaApp />;
}
