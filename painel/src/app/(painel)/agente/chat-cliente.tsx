"use client";

import dynamic from "next/dynamic";

// O histórico da conversa fica no sessionStorage do navegador: renderiza só no cliente.
export const ChatCliente = dynamic(() => import("./chat").then((m) => m.Chat), { ssr: false });
