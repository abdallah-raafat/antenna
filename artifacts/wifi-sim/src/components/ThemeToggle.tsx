import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

export default function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const dark = mounted && resolvedTheme === "dark";
  const nextTheme = dark ? "light" : "dark";
  const label = dark ? "Light mode" : "Dark mode";

  return (
    <button
      type="button"
      onClick={() => setTheme(nextTheme)}
      aria-label={`Switch to ${nextTheme} mode`}
      aria-pressed={dark}
      title={`Switch to ${nextTheme} mode`}
      className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border bg-secondary px-2.5 text-xs font-semibold text-secondary-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary sm:px-3"
    >
      {dark ? <Sun size={15} /> : <Moon size={15} />}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
