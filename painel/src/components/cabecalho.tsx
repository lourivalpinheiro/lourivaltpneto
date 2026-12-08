"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarCheck, LogOut, MessageSquareText, Monitor, Moon, Sun, UserRound } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sino } from "@/components/avisos";
import { BotaoTema, useTemaEscolhido } from "@/components/tema";
import { cn } from "@/lib/utils";
import { sair } from "@/app/login/actions";

const LINKS = [
  { href: "/", rotulo: "Pauta", icone: CalendarCheck },
  { href: "/agente", rotulo: "Assistente", icone: MessageSquareText },
  { href: "/perfil", rotulo: "Perfil", icone: UserRound },
];

function ativo(caminho: string, href: string) {
  return href === "/" ? caminho === "/" || caminho.startsWith("/post") : caminho.startsWith(href);
}

export function Cabecalho({ email, foto }: { email: string; foto: string | null }) {
  const caminho = usePathname();
  const { tema, escolher } = useTemaEscolhido();
  return (
    <>
      <header className="sticky top-0 z-30 bg-[#0D5131] pt-[env(safe-area-inset-top)] dark:bg-[#0A3A24] text-[#F4F1E8] shadow-sm">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-4 md:px-6">
          <Link href="/" className="font-heading text-lg font-bold whitespace-nowrap">
            Painel <span className="hidden text-[#B9D532] italic min-[400px]:inline">@lourivaltpneto</span>
          </Link>
          {/* navegação no topo só a partir do tablet; no celular ela fica embaixo */}
          <nav className="hidden flex-1 items-center gap-1 md:flex">
            {LINKS.slice(0, 2).map(({ href, rotulo, icone: Icone }) => (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors hover:bg-white/10",
                  ativo(caminho, href) && "bg-white/15 text-[#B9D532]",
                )}
              >
                <Icone className="size-4" /> {rotulo}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1 md:gap-2">
            <Sino />
            <BotaoTema />
            <DropdownMenu>
              <DropdownMenuTrigger className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#B9D532]" aria-label="Menu da conta">
                <Avatar className="size-9 border-2 border-[#B9D532]">
                  {foto && <AvatarImage src={foto} alt="Foto de perfil" className="object-cover" />}
                  <AvatarFallback className="bg-[#063A23] text-[#B9D532]">{email[0]?.toUpperCase()}</AvatarFallback>
                </Avatar>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="truncate">{email}</DropdownMenuLabel>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Aparência</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={tema} onValueChange={(v) => escolher(String(v))}>
                    <DropdownMenuRadioItem value="light"><Sun /> Claro</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="dark"><Moon /> Escuro</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="system"><Monitor /> Igual ao aparelho</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem render={<Link href="/perfil" />}>
                  <UserRound /> Perfil
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => sair()}>
                  <LogOut /> Sair
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* barra inferior no celular, ao alcance do polegar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <div className="grid grid-cols-3">
          {LINKS.map(({ href, rotulo, icone: Icone }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground",
                ativo(caminho, href) && "text-primary",
              )}
            >
              <Icone className={cn("size-5", ativo(caminho, href) && "stroke-[2.5]")} />
              {rotulo}
            </Link>
          ))}
        </div>
      </nav>
    </>
  );
}
