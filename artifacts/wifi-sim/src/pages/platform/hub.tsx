import { useEffect, useState, type ComponentType } from "react";
import { Link } from "wouter";
import {
  Activity,
  BadgeCheck,
  Cloud,
  Database,
  LifeBuoy,
  LockKeyhole,
  MessagesSquare,
  Network,
  ShieldCheck,
  UserCircle,
} from "lucide-react";
import { motion } from "framer-motion";
import { useAuth } from "@/auth/AuthProvider";
import { PublicService } from "@/services/platform";

type Feature = {
  title: string;
  description: string;
  href: string;
  icon: ComponentType<{ size?: number; className?: string }>;
  access: "all" | "admin";
};

const FEATURES: Feature[] = [
  {
    title: "Account & profile",
    description:
      "Identity, editable profile, usage counters, and account security.",
    href: "/account",
    icon: UserCircle,
    access: "all",
  },
  {
    title: "Cloud workspace",
    description:
      "Save simulation state, review activity history, share records, and delete saved work.",
    href: "/workspace",
    icon: Cloud,
    access: "all",
  },
  {
    title: "Community",
    description:
      "Exact-email friend requests, direct and group messaging, sharing, and notifications.",
    href: "/community",
    icon: MessagesSquare,
    access: "all",
  },
  {
    title: "Sessions & network",
    description:
      "Live sessions, recent access, device details, and approximate network diagnostics.",
    href: "/sessions",
    icon: Network,
    access: "all",
  },
  {
    title: "Support center",
    description:
      "Submit support requests and follow their real status from the private support queue.",
    href: "/support",
    icon: LifeBuoy,
    access: "all",
  },
  {
    title: "Administration",
    description:
      "Users, access control, support, diagnostics, and audit trails.",
    href: "/admin",
    icon: ShieldCheck,
    access: "admin",
  },
];

function hasAccess(access: Feature["access"], role?: string) {
  if (access === "all") return true;
  return role === "Owner" || role === "Administrator";
}

function accessLabel(access: Feature["access"]) {
  if (access === "all") return "Included";
  return "Admin";
}

export default function PlatformHubPage() {
  const { session } = useAuth();
  const [backend, setBackend] = useState<"checking" | "online" | "offline">(
    "checking",
  );

  useEffect(() => {
    void PublicService.config()
      .then(() => setBackend("online"))
      .catch(() => setBackend("offline"));
  }, []);

  const available = FEATURES.filter((feature) =>
    hasAccess(feature.access, session?.role),
  ).length;

  return (
    <div className="space-y-7">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.25em] text-primary">
            <Database size={14} /> Secure platform
          </div>
          <h1 className="text-3xl font-black uppercase tracking-[0.12em] text-white">
            Backend Control Hub
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            The simulator, account, cloud data, collaboration, support,
            sessions, and administrator controls are connected to the production
            backend.
          </p>
        </div>
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-2 font-mono text-xs uppercase tracking-widest ${backend === "online" ? "border-green-500/30 bg-green-500/10 text-green-300" : backend === "offline" ? "border-red-500/30 bg-red-500/10 text-red-300" : "border-border bg-card/60 text-muted-foreground"}`}
        >
          <Activity
            size={14}
            className={backend === "checking" ? "animate-pulse" : ""}
          />
          {backend === "checking" ? "Checking backend" : `Backend ${backend}`}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Identity", session?.user?.email ?? "Verified account"],
          ["Role", session?.role ?? "User"],
          ["Access", "All features included"],
          ["Modules", `${available}/${FEATURES.length} available`],
        ].map(([label, value], index) => (
          <motion.div
            key={label}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.05 }}
            className="rounded-xl border border-border bg-card/70 p-5 backdrop-blur"
          >
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              {label}
            </p>
            <p className="mt-2 truncate text-sm font-semibold capitalize text-white">
              {value}
            </p>
          </motion.div>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {FEATURES.map((feature, index) => {
          const unlocked = hasAccess(feature.access, session?.role);
          return (
            <motion.div
              key={feature.title}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + index * 0.05 }}
              whileHover={{ y: -3 }}
              className="group flex min-h-56 flex-col rounded-xl border border-border bg-card/70 p-5 backdrop-blur transition-colors hover:border-primary/35"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="grid h-11 w-11 place-items-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
                  <feature.icon size={21} />
                </div>
                <span
                  className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[9px] font-bold uppercase tracking-widest ${unlocked ? "border-green-500/25 bg-green-500/10 text-green-300" : "border-amber-500/25 bg-amber-500/10 text-amber-300"}`}
                >
                  {unlocked ? (
                    <BadgeCheck size={11} />
                  ) : (
                    <LockKeyhole size={11} />
                  )}
                  {unlocked ? "Ready" : accessLabel(feature.access)}
                </span>
              </div>
              <h2 className="mt-5 text-lg font-bold text-white">
                {feature.title}
              </h2>
              <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">
                {feature.description}
              </p>
              <Link
                href={unlocked ? feature.href : "/"}
                className="mt-5 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary transition-colors group-hover:text-white"
              >
                {unlocked ? "Open module" : "Administrator only"}{" "}
                <span aria-hidden>→</span>
              </Link>
            </motion.div>
          );
        })}
      </div>

      <div className="rounded-xl border border-primary/20 bg-primary/5 p-5 text-sm text-muted-foreground">
        <span className="font-semibold text-white">
          Production persistence is active.
        </span>{" "}
        Account data, saves, activity, messages, support requests, sessions, and
        privileged audit events are stored by the backend rather than in the
        browser.
      </div>
    </div>
  );
}
