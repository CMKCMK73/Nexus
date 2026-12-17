import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Nexus · Club workspace",
    short_name: "Nexus",
    description: "Club conversations, collaboration and events",
    start_url: "/",
    scope: "/",
    id: "/",
    display: "standalone",
    background_color: "#17181c",
    theme_color: "#5145bc",
    icons: [192, 512].map((n) => ({
      src: "/app-icon/" + n,
      sizes: n + "x" + n,
      type: "image/png",
      purpose: "any" as const,
    })),
  };
}
