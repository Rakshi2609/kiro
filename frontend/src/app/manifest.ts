import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kiro OrderDesk — WhatsApp Distributor Copilot",
    short_name: "OrderDesk",
    description:
      "Multilingual B2B WhatsApp Order Desk powered by SIE, Gemini & Baileys",
    start_url: "/",
    display: "standalone",
    background_color: "#F7F6F2",
    theme_color: "#1B4D3E",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
