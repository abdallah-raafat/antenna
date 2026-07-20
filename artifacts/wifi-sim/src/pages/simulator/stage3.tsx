import { useEffect } from "react";
import { useLocation, useSearch } from "wouter";
import {
  Database,
  ArrowLeft,
  Construction,
  ChevronRight,
  Calculator,
  PieChart,
  Maximize,
} from "lucide-react";
import { useCreateStage3Run } from "@workspace/api-client-react";

import { Button } from "@/components/ui/button";

export default function Stage3() {
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const params = new URLSearchParams(searchString);
  const stage2RunId = params.get("stage2RunId");
  const stage1RunId = params.get("runId");

  const createStage3 = useCreateStage3Run();

  useEffect(() => {
    if (stage2RunId) {
      createStage3.mutate({ data: { stage2RunId, maxNodes: 5 } });
    }
  }, [stage2RunId]);

  const stage3Error = (() => {
    const error = createStage3.error as any;
    const apiError = error?.data?.error;
    if (typeof apiError === "string") return apiError;
    if (typeof apiError?.message === "string") return apiError.message;
    if (typeof error?.message === "string") return error.message;
    return "Stage 3 constraint solver is pending system integration.";
  })();

  return (
    <div className="max-w-5xl space-y-8 pb-20 animate-in fade-in duration-500 mx-auto">
      <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-slate-500 mb-8">
        <button
          onClick={() =>
            setLocation(
              stage1RunId
                ? `/simulator/stage-1?runId=${stage1RunId}`
                : "/simulator/stage-1",
            )
          }
          className="hover:text-primary transition-colors"
        >
          Phase 01
        </button>
        <ChevronRight size={14} className="text-border" />
        <button
          onClick={() =>
            setLocation(
              stage1RunId
                ? `/simulator/stage-2?runId=${stage1RunId}`
                : "/simulator/stage-2",
            )
          }
          className="hover:text-primary transition-colors"
        >
          Phase 02
        </button>
        <ChevronRight size={14} className="text-border" />
        <span className="text-primary font-bold">
          Phase 03: Budget Optimization
        </span>
      </div>

      <div className="text-center space-y-6 py-12 relative">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[300px] bg-accent/5 rounded-full blur-[100px] pointer-events-none" />

        <div className="w-24 h-24 bg-card rounded border border-accent/30 flex items-center justify-center mx-auto relative group">
          <div className="absolute inset-0 bg-accent/10 group-hover:bg-accent/20 transition-colors" />
          <Database size={40} className="text-accent glow-accent" />
        </div>

        <h1 className="text-4xl font-bold tracking-tight text-white uppercase text-glow-accent">
          Constraint Solving
        </h1>
        <p className="text-slate-400 max-w-2xl mx-auto font-light leading-relaxed">
          Filter the ideal candidate set against strict hardware budgets.
          Maximize total area coverage per dollar using combinatorial selection
          algorithms.
        </p>
      </div>

      {!stage2RunId && (
        <div className="relative mx-auto flex max-w-3xl gap-4 overflow-hidden rounded border border-primary/30 bg-primary/10 p-6">
          <div className="absolute left-0 top-0 bottom-0 w-1 bg-primary" />
          <Construction className="shrink-0 text-primary" size={24} />
          <div className="space-y-3">
            <h3 className="text-sm font-bold uppercase tracking-widest text-primary">
              Node placement required
            </h3>
            <p className="text-sm text-slate-300">
              Complete Phase 02 first so Budget Optimization has a valid set of
              antenna candidates to evaluate.
            </p>
            <Button
              variant="outline"
              onClick={() => setLocation("/simulator/stage-2")}
              className="border-primary/40 text-primary hover:bg-primary/10"
            >
              Open Node Placement
            </Button>
          </div>
        </div>
      )}

      {stage2RunId && createStage3.isError && (
        <div className="bg-accent/10 border border-accent/30 rounded p-6 flex gap-4 max-w-3xl mx-auto relative overflow-hidden">
          <div className="absolute left-0 top-0 bottom-0 w-1 bg-accent" />
          <Construction className="text-accent shrink-0" size={24} />
          <div className="space-y-1">
            <h3 className="text-accent font-bold uppercase tracking-widest text-sm">
              Module Offline
            </h3>
            <p className="text-accent/80 text-sm font-mono">{stage3Error}</p>
          </div>
        </div>
      )}

      <div className="grid md:grid-cols-3 gap-6 mt-12">
        <SpecCard
          icon={<Calculator size={20} className="text-primary" />}
          title="Hardware Bounds"
          desc="User inputs maximum allowed AP count (e.g. 5 nodes) based on project budget limitations."
        />
        <SpecCard
          icon={<PieChart size={20} className="text-accent" />}
          title="Combinatorial Search"
          desc="Evaluate subsets of Phase 2 candidates to find the exact combination yielding highest aggregate RF."
        />
        <SpecCard
          icon={<Maximize size={20} className="text-green-500" />}
          title="Final Compositing"
          desc="Produce a unified multi-source FDFD heatmap proving the validity of the chosen layout."
        />
      </div>

      <div className="flex pt-12 border-t border-border mt-12">
        <Button
          variant="outline"
          onClick={() =>
            setLocation(
              stage1RunId
                ? `/simulator/stage-2?runId=${stage1RunId}`
                : "/simulator/stage-2",
            )
          }
          className="gap-2 border-border text-slate-300 hover:bg-secondary hover:text-white uppercase tracking-widest text-xs h-10 rounded"
        >
          <ArrowLeft size={16} /> Return to Phase 02
        </Button>
      </div>
    </div>
  );
}

function SpecCard({
  icon,
  title,
  desc,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <div className="bg-card border border-border rounded p-6 hover:border-primary/30 transition-colors group">
      <div className="w-10 h-10 rounded bg-background border border-border flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
        {icon}
      </div>
      <h4 className="text-sm font-bold text-white uppercase tracking-widest mb-2">
        {title}
      </h4>
      <p className="text-xs text-slate-500 leading-relaxed">{desc}</p>
    </div>
  );
}
