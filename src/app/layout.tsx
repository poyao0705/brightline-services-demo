import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Brightline Commission Hub — Nov 2026",
  description:
    "Deterministic sales commission reconciliation, exception resolution, approval workflow, and Xero Payroll export for Brightline Services.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-AU">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
