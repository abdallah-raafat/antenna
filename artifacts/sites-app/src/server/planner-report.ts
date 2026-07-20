import { bindings } from "./core";

type PlannerNode = {
  vendor: string;
  model: string;
  count: number;
  unitPrice: number;
  watts: number;
  txDbm: number;
  gainDbi: number;
};

type PlannerFacts = {
  projectName: string;
  generatedAt: string;
  map: { widthMeters: number; heightMeters: number };
  radio: { model: string; frequencyGHz: number; thresholdDbm: number };
  performance: { coveragePct: number; weakestDbm: number; peakDbm: number };
  nodes: PlannerNode[];
  totals: {
    nodeCount: number;
    currency: string;
    equipmentCost: number;
    installationCost: number;
    capex: number;
    ratedWatts: number;
    averageWatts: number;
    annualKwh: number;
    annualEnergyCost: number;
    projectYears: number;
    lifecycleCost: number;
  };
};

function number(value: unknown, minimum: number, maximum: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed)
    ? Math.min(maximum, Math.max(minimum, parsed))
    : minimum;
}

function text(value: unknown, fallback: string, maximum = 80): string {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, maximum)
    : fallback;
}

function sanitize(input: Record<string, unknown>): PlannerFacts {
  const map = (input.map ?? {}) as Record<string, unknown>;
  const radio = (input.radio ?? {}) as Record<string, unknown>;
  const performance = (input.performance ?? {}) as Record<string, unknown>;
  const totals = (input.totals ?? {}) as Record<string, unknown>;
  const nodes = Array.isArray(input.nodes)
    ? input.nodes.slice(0, 100).map((candidate) => {
        const node = (candidate ?? {}) as Record<string, unknown>;
        return {
          vendor: text(node.vendor, "Generic", 50),
          model: text(node.model, "Network node", 80),
          count: Math.round(number(node.count, 0, 100)),
          unitPrice: number(node.unitPrice, 0, 1_000_000_000),
          watts: number(node.watts, 0, 100_000),
          txDbm: number(node.txDbm, -100, 100),
          gainDbi: number(node.gainDbi, -100, 100),
        };
      })
    : [];

  return {
    projectName: text(input.projectName, "Spark Squad antenna plan"),
    generatedAt: new Date().toISOString(),
    map: {
      widthMeters: number(map.widthMeters, 1, 10_000),
      heightMeters: number(map.heightMeters, 1, 10_000),
    },
    radio: {
      model: text(radio.model, "material-aware ray tracing", 80),
      frequencyGHz: number(radio.frequencyGHz, 0.01, 300),
      thresholdDbm: number(radio.thresholdDbm, -160, 0),
    },
    performance: {
      coveragePct: number(performance.coveragePct, 0, 100),
      weakestDbm: number(performance.weakestDbm, -200, 100),
      peakDbm: number(performance.peakDbm, -200, 100),
    },
    nodes,
    totals: {
      nodeCount: Math.round(number(totals.nodeCount, 0, 100)),
      currency: text(totals.currency, "USD", 6).toUpperCase(),
      equipmentCost: number(totals.equipmentCost, 0, 100_000_000_000),
      installationCost: number(
        totals.installationCost,
        0,
        100_000_000_000,
      ),
      capex: number(totals.capex, 0, 100_000_000_000),
      ratedWatts: number(totals.ratedWatts, 0, 10_000_000),
      averageWatts: number(totals.averageWatts, 0, 10_000_000),
      annualKwh: number(totals.annualKwh, 0, 1_000_000_000),
      annualEnergyCost: number(
        totals.annualEnergyCost,
        0,
        100_000_000_000,
      ),
      projectYears: number(totals.projectYears, 1, 50),
      lifecycleCost: number(totals.lifecycleCost, 0, 100_000_000_000),
    },
  };
}

function fallbackReport(facts: PlannerFacts): string {
  const money = (value: number) =>
    `${facts.totals.currency} ${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  const bill = facts.nodes.length
    ? facts.nodes
        .map(
          (node) =>
            `- ${node.count} × ${node.vendor} ${node.model}: ${money(node.count * node.unitPrice)}, ${node.watts.toFixed(1)} W each, ${node.txDbm.toFixed(1)} dBm TX, ${node.gainDbi.toFixed(1)} dBi gain`,
        )
        .join("\n")
    : "- No relay nodes are currently selected; the primary antenna remains the only source.";
  const coverageAssessment =
    facts.performance.coveragePct >= 99
      ? "The modeled free-space coverage meets the target almost everywhere."
      : facts.performance.coveragePct >= 95
        ? "Coverage is strong, but the remaining weak cells should be surveyed before installation."
        : "The current design leaves a material weak-signal area and should be revised before procurement.";

  return `# ${facts.projectName} — RF Deployment Report

## Executive summary
The ${facts.map.widthMeters.toFixed(1)} × ${facts.map.heightMeters.toFixed(1)} m design uses ${facts.totals.nodeCount} relay/access nodes at ${facts.radio.frequencyGHz.toFixed(2)} GHz. Modeled coverage at the ${facts.radio.thresholdDbm.toFixed(1)} dBm service threshold is ${facts.performance.coveragePct.toFixed(2)}%. ${coverageAssessment}

## RF performance
- Propagation model: ${facts.radio.model}
- Peak received signal: ${facts.performance.peakDbm.toFixed(1)} dBm
- Weakest modeled free-space signal: ${facts.performance.weakestDbm.toFixed(1)} dBm
- Coverage at or above threshold: ${facts.performance.coveragePct.toFixed(2)}%
- Planning note: predictions should be confirmed with an on-site RF survey after installation.

## Selected hardware and node layout
${bill}

## Budget and lifecycle cost
- Equipment: ${money(facts.totals.equipmentCost)}
- Installation: ${money(facts.totals.installationCost)}
- Initial capital cost: ${money(facts.totals.capex)}
- Annual energy: ${facts.totals.annualKwh.toFixed(1)} kWh (${money(facts.totals.annualEnergyCost)})
- ${facts.totals.projectYears}-year ownership estimate: ${money(facts.totals.lifecycleCost)}
- Installed rated input: ${facts.totals.ratedWatts.toFixed(1)} W; modeled average input: ${facts.totals.averageWatts.toFixed(1)} W

## Engineering recommendations
1. Validate every proposed mounting point, power source, backhaul path, and local regulatory limit.
2. Survey the weakest modeled locations and high-loss material boundaries after installation.
3. Keep a contingency allowance for cabling, PoE equipment, mounting hardware, taxes, and replacement stock.
4. Re-run optimization whenever antenna height, wall materials, node type, unit price, or service threshold changes.

## Limitations
This is a planning estimate derived from the simulator inputs. Actual performance depends on installation height, client radios, interference, occupancy, furniture, weather for outdoor links, firmware, channel planning, and measured material losses.`;
}

export async function generatePlannerReport(
  input: Record<string, unknown>,
): Promise<{ report: string; generatedBy: string; facts: PlannerFacts }> {
  const facts = sanitize(input);
  const fallback = fallbackReport(facts);
  const ai = bindings().AI;
  if (!ai) return { report: fallback, generatedBy: "engineering-fallback", facts };

  try {
    const result = await ai.run("@cf/zai-org/glm-4.7-flash", {
      messages: [
        {
          role: "system",
          content:
            "You are a senior RF network engineer. Produce a professional Markdown deployment report using only the supplied facts. Never invent prices, coverage, standards compliance, measurements, or hardware. Include: executive summary, design assumptions, RF performance, node-by-node hardware bill, budget and lifecycle analysis, risks, commissioning checklist, recommendations, and limitations. State clearly that simulation is not a substitute for an on-site survey.",
        },
        {
          role: "user",
          content: `Create the final engineering report from this validated planner JSON:\n${JSON.stringify(facts)}`,
        },
      ],
      temperature: 0.2,
      max_completion_tokens: 2200,
      reasoning_effort: "low",
    });
    const report = result.choices[0]?.message.content?.trim();
    if (report && report.length >= 100) {
      const complete = [
        "executive",
        "budget",
        "recommend",
        "limitation",
      ].every((heading) => report.toLowerCase().includes(heading));
      return {
        report:
          complete && report.length >= 900
            ? report
            : `# AI Executive Analysis\n\n${report}\n\n---\n\n${fallback}`,
        generatedBy:
          complete && report.length >= 900
            ? "@cf/zai-org/glm-4.7-flash"
            : "@cf/zai-org/glm-4.7-flash + validated engineering analysis",
        facts,
      };
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "planner_report_ai_failed",
        message: error instanceof Error ? error.message : "Unknown AI error",
      }),
    );
  }
  return { report: fallback, generatedBy: "engineering-fallback", facts };
}
