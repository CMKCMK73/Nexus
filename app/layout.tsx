import { Install } from "./install";
import "./style.css";
import type { ReactNode } from "react";
export const metadata = {
  title: "nexus · Club workspace",
  referrer: "no-referrer",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Install /> {children}
      </body>
    </html>
  );
}
