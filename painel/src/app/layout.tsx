import type { Metadata, Viewport } from "next";
import { Geist, Playfair_Display } from "next/font/google";
import { ProvedorTema } from "@/components/tema";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const sans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const serif = Playfair_Display({ variable: "--font-serif", subsets: ["latin"], weight: ["600", "700"] });

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0D5131" },
    { media: "(prefers-color-scheme: dark)", color: "#0A3A24" },
  ],
};

export const metadata: Metadata = {
  title: "Painel · @lourivaltpneto",
  description: "Aprovação de postagens e assistente de conteúdo",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Painel", statusBarStyle: "black-translucent" },
  icons: { apple: "/icone-180.png" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className={`${sans.variable} ${serif.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <ProvedorTema>
          {children}
          <Toaster richColors position="top-center" />
        </ProvedorTema>
      </body>
    </html>
  );
}
