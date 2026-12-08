"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Camera, LoaderCircle, Trash2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampoCodigo } from "@/components/campo-codigo";
import { removerFoto, trocarFoto, trocarSenha, type Estado } from "./acoes";

function useAviso(estado: Estado) {
  useEffect(() => {
    if (estado?.ok) toast.success(estado.ok);
    if (estado?.erro) toast.error(estado.erro);
  }, [estado]);
}

export function FormFoto({ foto, inicial }: { foto: string | null; inicial: string }) {
  const [estado, acao, enviando] = useActionState(trocarFoto, undefined);
  // a prévia vale só para a foto que estava salva quando foi escolhida: ao salvar, a foto muda e a prévia some
  const [escolhida, setEscolhida] = useState<{ url: string; sobre: string | null } | null>(null);
  const previa = escolhida && escolhida.sobre === foto ? escolhida.url : null;
  const setPrevia = (url: string | null) => setEscolhida(url ? { url, sobre: foto } : null);
  const [removendo, iniciar] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  useAviso(estado);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Foto de perfil</CardTitle>
        <CardDescription>PNG, JPG ou WEBP, até 3 MB.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={acao} className="flex flex-wrap items-center gap-5">
          <Avatar className="size-24 border-4 border-[#B9D532]">
            {(previa ?? foto) && <AvatarImage src={previa ?? foto!} alt="Foto de perfil" className="object-cover" />}
            <AvatarFallback className="bg-[#0D5131] text-3xl text-[#B9D532]">{inicial}</AvatarFallback>
          </Avatar>
          <input
            ref={input}
            type="file"
            name="foto"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              setPrevia(f ? URL.createObjectURL(f) : null);
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => input.current?.click()}>
              <Camera /> Escolher imagem
            </Button>
            {previa && (
              <Button type="submit" disabled={enviando}>
                {enviando && <LoaderCircle className="animate-spin" />} Salvar foto
              </Button>
            )}
            {foto && !previa && (
              <Button
                type="button"
                variant="ghost"
                disabled={removendo}
                onClick={() => iniciar(async () => { const r = await removerFoto(); if (r?.ok) toast.success(r.ok); })}
              >
                <Trash2 /> Remover
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function FormSenha() {
  const [estado, acao, enviando] = useActionState(trocarSenha, undefined);
  const form = useRef<HTMLFormElement>(null);
  useAviso(estado);
  useEffect(() => { if (estado?.ok) form.current?.reset(); }, [estado]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Trocar senha</CardTitle>
        <CardDescription>Mínimo de 10 caracteres, com pelo menos três tipos entre minúsculas, maiúsculas, números e símbolos.</CardDescription>
      </CardHeader>
      <CardContent>
        <form ref={form} action={acao} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="atual">Senha atual</Label>
            <Input id="atual" name="atual" type="password" autoComplete="current-password" required />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="nova">Nova senha</Label>
              <Input id="nova" name="nova" type="password" autoComplete="new-password" minLength={10} required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="confirmar">Confirmar nova senha</Label>
              <Input id="confirmar" name="confirmar" type="password" autoComplete="new-password" minLength={10} required />
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Código do app autenticador</Label>
            <CampoCodigo autoEnviar={false} key={estado?.ok ?? "codigo"} />
          </div>
          <Button type="submit" disabled={enviando} className="justify-self-start">
            {enviando && <LoaderCircle className="animate-spin" />} Trocar senha
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
