export default function BootScreen({ id }: { id?: string }) {
  return (
    <main
      id={id}
      className="fixed inset-0 z-[100] grid min-h-[100dvh] place-items-center overflow-hidden bg-[#080b12] text-white"
      role="status"
      aria-live="polite"
      aria-label="Opening Spark Squad"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(0,174,255,0.11),transparent_42%)]" />
      <div className="pointer-events-none absolute h-64 w-64 animate-pulse rounded-full border border-sky-500/20 shadow-[0_0_80px_rgba(0,174,255,0.12)]" />
      <section className="relative flex flex-col items-center px-6 text-center">
        <div className="relative mb-5">
          <span className="absolute -inset-3 animate-pulse rounded-2xl bg-sky-500/15 blur-xl" />
          <img
            src="/spark-squad-logo.jpeg"
            alt="Spark Squad"
            className="relative h-20 w-20 rounded-2xl border border-sky-400/25 object-cover shadow-2xl"
          />
        </div>
        <h1 className="text-lg font-bold tracking-[0.28em]">SPARK SQUAD</h1>
        <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.3em] text-sky-400">
          Antenna Simulator
        </p>
        <div className="mt-7 h-1 w-44 overflow-hidden rounded-full bg-white/10">
          <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-transparent via-sky-400 to-transparent" />
        </div>
        <p className="mt-3 text-xs text-slate-400">Opening your workspace…</p>
        <noscript>
          <p className="mt-4 text-sm text-amber-300">
            JavaScript must be enabled to use the simulator.
          </p>
        </noscript>
      </section>
    </main>
  );
}
