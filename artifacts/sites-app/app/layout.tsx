import type { ReactNode } from "react";
import "../../wifi-sim/src/index.css";

export const metadata = {
  title: "Spark Squad Antenna Simulator",
  description: "A secure, animated antenna and wireless-coverage simulation workspace.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body>{children}</body>
    </html>
  );
}
