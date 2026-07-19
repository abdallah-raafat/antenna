import type { ReactNode } from "react";

export function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return <section className="rounded-xl border border-border bg-card/65 p-5 shadow-xl backdrop-blur-md">
    <div className="mb-5"><h2 className="text-lg font-semibold text-white">{title}</h2>{subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}</div>{children}
  </section>;
}
export const field = "w-full rounded-md border border-border bg-background/80 px-3 py-2.5 text-sm text-foreground outline-none transition focus:border-primary";
export const button = "inline-flex items-center justify-center rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50";
export const subtleButton = "inline-flex items-center justify-center rounded-md border border-border bg-secondary px-3 py-2 text-sm text-foreground transition hover:border-primary/50";
export function ErrorText({ error }: { error: unknown }) { return error ? <p className="rounded border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error instanceof Error ? error.message : String(error)}</p> : null; }
export function Empty({ children }: { children: ReactNode }) { return <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{children}</div>; }
