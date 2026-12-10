import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Illini Solar Car — Finance",
  description: "Financial dashboard with an isolated fictional Expenses connection.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
