import React from "react";

export const metadata = {
  title: "Sovereign AI FinOps Control Plane",
  description: "Executive FinOps & Governance Console",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
