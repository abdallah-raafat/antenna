"use client";

import AntennaApp from "@/App";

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
  return <AntennaApp />;
}
