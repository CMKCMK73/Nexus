import "./style.css";
import type { ReactNode } from "react";
export const metadata = {
  title: "nexus · Club workspace",
  referrer: "no-referrer",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
