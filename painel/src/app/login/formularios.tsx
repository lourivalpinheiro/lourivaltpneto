"use client";

import { useActionState } from "react";
import { LoaderCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampoCodigo } from "@/components/campo-codigo";
import { confirmarCodigo, entrar } from "./actions";

function Erro({ msg }: { msg?: string }) {
  if (!msg) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>{msg}</AlertDescription>
    </Alert>
  );
}

export function FormLogin() {
  const [estado, acao, enviando] = useActionState(entrar, undefined);
  return (
    <form action={acao} className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="email">E-mail</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus={!estado?.email} defaultValue={estado?.email} key={estado?.email ?? ""} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="senha">Senha</Label>
        <Input id="senha" name="senha" type="password" autoComplete="current-password" required autoFocus={!!estado?.email} />
      </div>
      <Erro msg={estado?.erro} />
      <Button type="submit" size="lg" disabled={enviando}>
        {enviando && <LoaderCircle className="animate-spin" />} Entrar
      </Button>
    </form>
  );
}

export function FormCodigo({ rotulo = "Confirmar" }: { rotulo?: string }) {
  const [estado, acao, enviando] = useActionState(confirmarCodigo, undefined);
  return (
    <form action={acao} className="grid gap-4">
      <CampoCodigo />
      <Erro msg={estado?.erro} />
      <Button type="submit" size="lg" disabled={enviando}>
        {enviando && <LoaderCircle className="animate-spin" />} {rotulo}
      </Button>
    </form>
  );
}
