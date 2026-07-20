import { useState } from "react";
import { Activity, Cpu, LibraryBig, Sparkles } from "lucide-react";

const NODE_TOOL_URL = "/tools/heatmap-generator.html?section=nodes";

export default function Stage2() {
  const [loaded, setLoaded] = useState(false);

  return (
    <section className="flex min-h-[calc(100dvh-8rem)] flex-col gap-4">
      <header className="flex flex-col gap-3 border-b border-border pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">
            <Cpu size={16} /> Node Placement
          </div>
          <h1 className="text-2xl font-black uppercase tracking-[0.12em] text-foreground">
            AI-Assisted Node Optimization
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
            Place nodes manually or run full-grid automatic optimization,
            remove redundant hardware, compare real device profiles, and add
            custom node models without leaving the coverage map.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-[10px] font-bold uppercase tracking-widest">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-3 py-1.5 text-primary">
            <Sparkles size={13} /> Greedy set cover + exact repair
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary px-3 py-1.5 text-secondary-foreground">
            <LibraryBig size={13} /> Built-in + custom hardware
          </span>
        </div>
      </header>

      <div className="relative min-h-[760px] flex-1 overflow-hidden rounded-xl border border-border bg-[#070a0f] shadow-2xl">
        {!loaded && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/95">
            <div className="flex items-center gap-3 font-mono text-xs uppercase tracking-widest text-primary">
              <Activity size={18} className="animate-pulse" />
              Starting node optimizer…
            </div>
          </div>
        )}
        <iframe
          src={NODE_TOOL_URL}
          title="Spark Squad AI-assisted node placement"
          className="h-full min-h-[760px] w-full border-0 bg-[#070a0f]"
          allow="clipboard-write"
          onLoad={() => setLoaded(true)}
        />
      </div>
    </section>
  );
}
