import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Open Business Application Framework (OBAF)",
    short_name: "OBAF",
    description: "Quantum-safe, capability-driven modular business operations platform.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#0f766e",
    orientation: "portrait-primary",
  };
}
