"use client"; // Error boundaries must be Client Components

import { Inter } from "next/font/google";
import { PageError } from "@/components/page-error";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });

// Only when the root layout itself fails. It replaces the whole document, so it brings its own
// <html>, <body>, styles and font, matching app/layout.tsx.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full">
        <title>Last Row</title>
        <PageError error={error} retry={retry} />
      </body>
    </html>
  );
}
