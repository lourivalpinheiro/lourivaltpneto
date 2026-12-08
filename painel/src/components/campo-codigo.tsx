"use client";

import { useState } from "react";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp";

/** Campo de 6 dígitos que envia o formulário sozinho ao completar. */
export function CampoCodigo({ name = "codigo", autoEnviar = true }: { name?: string; autoEnviar?: boolean }) {
  const [valor, setValor] = useState("");
  return (
    <div className="flex justify-center">
      <InputOTP
        name={name}
        maxLength={6}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={valor}
        onChange={setValor}
        onComplete={(v: string) => {
          if (!autoEnviar || v.length !== 6) return;
          (document.activeElement as HTMLInputElement | null)?.form?.requestSubmit();
        }}
        aria-label="Código de 6 dígitos do aplicativo autenticador"
      >
        <InputOTPGroup>
          {[0, 1, 2].map((i) => <InputOTPSlot key={i} index={i} className="size-11 text-lg" />)}
        </InputOTPGroup>
        <InputOTPSeparator />
        <InputOTPGroup>
          {[3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} className="size-11 text-lg" />)}
        </InputOTPGroup>
      </InputOTP>
    </div>
  );
}
