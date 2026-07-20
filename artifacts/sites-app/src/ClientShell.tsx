"use client";

import { useEffect, useState, type ComponentType } from "react";
import BootScreen from "@/components/BootScreen";

if (typeof window !== "undefined") {
  window.__SPARK_SITES_RUNTIME__ = true;
  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    if (sessionStorage.getItem("spark_chunk_reload") === "true") return;
    sessionStorage.setItem("spark_chunk_reload", "true");
    location.reload();
  });
  window.addEventListener(
    "load",
    () => sessionStorage.removeItem("spark_chunk_reload"),
    { once: true },
  );
}

export default function ClientShell() {
  const [AntennaApp, setAntennaApp] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const recoveryKey = "spark_startup_recovery_5c01be4";
    const loadingLimit = window.setTimeout(() => {
      if (!active) return;
      if (sessionStorage.getItem(recoveryKey) !== "true") {
        sessionStorage.setItem(recoveryKey, "true");
        const url = new URL(window.location.href);
        url.searchParams.set("recovery", Date.now().toString());
        window.location.replace(url);
        return;
      }
      setFailed(true);
    }, 4500);

    void import("@/App")
      .then((module) => {
        if (!active) return;
        window.clearTimeout(loadingLimit);
        sessionStorage.removeItem(recoveryKey);
        setAntennaApp(() => module.default);
      })
      .catch(() => {
        if (!active) return;
        window.clearTimeout(loadingLimit);
        if (sessionStorage.getItem(recoveryKey) !== "true") {
          sessionStorage.setItem(recoveryKey, "true");
          const url = new URL(window.location.href);
          url.searchParams.set("recovery", Date.now().toString());
          window.location.replace(url);
          return;
        }
        setFailed(true);
      });

    return () => {
      active = false;
      window.clearTimeout(loadingLimit);
    };
  }, []);

  if (AntennaApp) return <AntennaApp />;
  if (failed)
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-[#070b14] p-5 text-white">
        <section className="w-full max-w-md rounded-2xl border border-sky-500/30 bg-[#11141c] p-7 text-center shadow-2xl">
          <img
            src="/spark-squad-logo.jpeg"
            alt="Spark Squad"
            className="mx-auto h-16 w-16 rounded-xl object-cover"
          />
          <h1 className="mt-5 text-xl font-bold">Connection interrupted</h1>
          <p className="mt-2 text-sm text-slate-400">
            The application files did not finish downloading.
          </p>
          <button
            type="button"
            className="mt-5 w-full rounded-lg bg-sky-500 px-4 py-3 font-semibold text-slate-950"
            onClick={() => {
              sessionStorage.clear();
              window.location.replace(`/?recovery=${Date.now()}`);
            }}
          >
            Open the site
          </button>
        </section>
      </main>
    );
  return <BootScreen />;
}
