import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function Moldura({ titulo, descricao, children }: { titulo: string; descricao: ReactNode; children: ReactNode }) {
  return (
    <main className="relative flex min-h-svh items-center justify-center overflow-hidden bg-[radial-gradient(120%_90%_at_15%_10%,#13643f_0%,#0D5131_45%,#063A23_100%)] p-4">
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1080 1350" preserveAspectRatio="none" aria-hidden>
        <path d="M-40 1180 C 300 1000, 620 1320, 1120 1040" fill="none" stroke="#B9D532" strokeWidth="3" opacity=".5" />
      </svg>
      <Card className="relative w-full max-w-sm">
        <CardHeader className="text-center">
          <p className="text-xs font-semibold tracking-[0.14em] text-primary uppercase">@lourivaltpneto</p>
          <CardTitle className="font-heading text-2xl">{titulo}</CardTitle>
          <CardDescription>{descricao}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </main>
  );
}
