import type { MetadataRoute } from "next";

// Permite instalar o painel na tela inicial do celular (no iPhone, os avisos só funcionam assim).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Painel @lourivaltpneto",
    short_name: "Painel",
    description: "Pauta, artes e assistente do perfil @lourivaltpneto",
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "pt-BR",
    background_color: "#F4F1E8",
    theme_color: "#0D5131",
    icons: [
      { src: "/icone-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icone-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icone-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
