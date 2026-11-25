import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MediTrack — Clinical Biomarker & Lab Report Tracker",
  description:
    "Local single-user lab report breakdown and longitudinal biomarker trend tracker.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-[#090608] text-[#F8FAFC] font-sans flex flex-col">
        {children}
      </body>
    </html>
  );
}
