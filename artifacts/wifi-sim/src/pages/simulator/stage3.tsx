import { useState } from "react";
import { Activity, Calculator, FileText, WalletCards } from "lucide-react";

const BUDGET_TOOL_URL = "/tools/heatmap-generator.html?section=budget";

export default function Stage3() {
  const [loaded, setLoaded] = useState(false);

  return (
    <section className="flex min-h-[calc(100dvh-8rem)] flex-col gap-4">
      <header className="flex flex-col gap-3 border-b border-border pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">
            <WalletCards size={16} /> Budget Optimization
          </div>
          <h1 className="text-2xl font-black uppercase tracking-[0.12em] text-foreground">
            Hardware, Energy & AI Reporting
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
            Calculate equipment, installation, energy, and lifecycle ownership
            from the exact node models in the design, then generate a complete
            RF engineering report with Cloudflare-hosted AI.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-[10px] font-bold uppercase tracking-widest">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-3 py-1.5 text-primary">
            <Calculator size={13} /> Per-model lifecycle costing
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary px-3 py-1.5 text-secondary-foreground">
            <FileText size={13} /> AI engineering report
          </span>
        </div>
      </header>

      <div className="relative min-h-[760px] flex-1 overflow-hidden rounded-xl border border-border bg-[#070a0f] shadow-2xl">
        {!loaded && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/95">
            <div className="flex items-center gap-3 font-mono text-xs uppercase tracking-widest text-primary">
              <Activity size={18} className="animate-pulse" />
              Starting budget engine…
            </div>
          </div>
        )}
        <iframe
          src={BUDGET_TOOL_URL}
          title="Spark Squad budget optimization and AI reporting"
          className="h-full min-h-[760px] w-full border-0 bg-[#070a0f]"
          allow="clipboard-write"
          onLoad={() => setLoaded(true)}
        />
      </div>
    </section>
  );
}
