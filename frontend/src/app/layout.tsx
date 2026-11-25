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
      <body className="min-h-full bg-[#FAFAFA] text-[#111111] font-sans flex flex-col">
        {children}
      </body>
    </html>
  );
}
