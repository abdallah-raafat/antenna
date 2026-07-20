export default function BootScreen({ id }: { id?: string }) {
  return (
    <main
      id={id}
      className="fixed inset-0 z-[100] grid min-h-[100dvh] place-items-center overflow-hidden bg-background text-foreground"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100,
        display: "grid",
        minHeight: "100dvh",
        placeItems: "center",
        overflow: "hidden",
        background: "hsl(var(--background))",
        color: "hsl(var(--foreground))",
        fontFamily: "Arial, sans-serif",
      }}
      role="status"
      aria-live="polite"
      aria-label="Opening Spark Squad"
    >
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(0,174,255,0.11),transparent_42%)]"
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(circle at center, rgba(0,174,255,0.11), transparent 42%)",
        }}
      />
      <div
        className="pointer-events-none absolute h-64 w-64 animate-pulse rounded-full border border-sky-500/20 shadow-[0_0_80px_rgba(0,174,255,0.12)]"
        style={{
          position: "absolute",
          width: 256,
          height: 256,
          borderRadius: "50%",
          border: "1px solid rgba(14,165,233,0.2)",
          boxShadow: "0 0 80px rgba(0,174,255,0.12)",
        }}
      />
      <section
        className="relative flex flex-col items-center px-6 text-center"
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          padding: "0 24px",
          textAlign: "center",
        }}
      >
        <div
          className="relative mb-5"
          style={{ position: "relative", marginBottom: 20 }}
        >
          <span className="absolute -inset-3 animate-pulse rounded-2xl bg-sky-500/15 blur-xl" />
          <img
            src="/spark-squad-logo.jpeg"
            alt="Spark Squad"
            className="relative h-20 w-20 rounded-2xl border border-sky-400/25 object-cover shadow-2xl"
            width="80"
            height="80"
            style={{
              position: "relative",
              display: "block",
              width: 80,
              height: 80,
              borderRadius: 16,
              border: "1px solid rgba(56,189,248,0.25)",
              objectFit: "cover",
              boxShadow: "0 20px 45px rgba(0,0,0,0.45)",
            }}
          />
        </div>
        <h1
          className="text-lg font-bold tracking-[0.28em]"
          style={{
            margin: 0,
            fontSize: 18,
            fontWeight: 700,
            letterSpacing: "0.28em",
          }}
        >
          SPARK SQUAD
        </h1>
        <p
          className="mt-2 font-mono text-[11px] uppercase tracking-[0.3em] text-sky-400"
          style={{
            margin: "8px 0 0",
            color: "#38bdf8",
            fontFamily: "monospace",
            fontSize: 11,
            letterSpacing: "0.3em",
            textTransform: "uppercase",
          }}
        >
          Antenna Simulator
        </p>
        <div
          className="mt-7 h-1 w-44 overflow-hidden rounded-full bg-white/10"
          style={{
            width: 176,
            height: 4,
            marginTop: 28,
            overflow: "hidden",
            borderRadius: 999,
            background: "hsl(var(--muted))",
          }}
        >
          <div
            className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-transparent via-sky-400 to-transparent"
            style={{
              width: "66.666%",
              height: "100%",
              borderRadius: 999,
              background:
                "linear-gradient(90deg, transparent, #38bdf8, transparent)",
            }}
          />
        </div>
        <p
          className="mt-3 text-xs text-slate-400"
          style={{
            margin: "12px 0 0",
            color: "hsl(var(--muted-foreground))",
            fontSize: 12,
          }}
        >
          Opening your workspace…
        </p>
        <noscript>
          <p className="mt-4 text-sm text-amber-300">
            JavaScript must be enabled to use the simulator.
          </p>
        </noscript>
      </section>
    </main>
  );
}
