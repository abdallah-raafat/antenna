import type { ReactNode } from "react";
import "../../wifi-sim/src/index.css";

export const metadata = {
  title: "Spark Squad Antenna Simulator",
  description:
    "A secure, animated antenna and wireless-coverage simulation workspace.",
};

const themeScript = `
  try {
    var theme = localStorage.getItem("spark_squad_theme");
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme === "dark" ? "dark" : "light";
  } catch (_) {}
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#f8fafc" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
