"use server";

import { revalidatePath } from "next/cache";
import { apagarArquivo, enviarArquivo } from "@/lib/server/r2";
import { conferirCodigo, conferirSenha, gerarHash, problemaNaSenha, salvarConta } from "@/lib/server/conta";
import { bloqueio, registrarFalha, zerarFalhas } from "@/lib/server/limite";
import { exigirSessao, iniciarSessao } from "@/lib/server/sessao";

export type Estado = { ok?: string; erro?: string } | undefined;

// identifica o tipo pelo conteúdo do arquivo, não pelo nome
function tipoImagem(b: Buffer): string | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ".png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ".jpg";
  if (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") return ".webp";
  return null;
}

export async function trocarFoto(_: Estado, form: FormData): Promise<Estado> {
  const { conta } = await exigirSessao();
  const arquivo = form.get("foto");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { erro: "Escolha uma imagem." };
  if (arquivo.size > 3 * 1024 * 1024) return { erro: "A imagem deve ter até 3 MB." };
  const dados = Buffer.from(await arquivo.arrayBuffer());
  const ext = tipoImagem(dados);
  if (!ext) return { erro: "Use uma imagem PNG, JPG ou WEBP." };

  const chave = `perfil/foto-${Date.now()}${ext}`;
  try {
    await enviarArquivo(chave, dados, { ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp" }[ext]!);
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Não consegui enviar a imagem." };
  }
  if (conta.foto) await apagarArquivo(conta.foto).catch(() => {});
  conta.foto = chave;
  await salvarConta(conta);
  revalidatePath("/", "layout");
  return { ok: "Foto atualizada." };
}

export async function removerFoto(): Promise<Estado> {
  const { conta } = await exigirSessao();
  if (conta.foto) await apagarArquivo(conta.foto).catch(() => {});
  conta.foto = null;
  await salvarConta(conta);
  revalidatePath("/", "layout");
  return { ok: "Foto removida." };
}

export async function trocarSenha(_: Estado, form: FormData): Promise<Estado> {
  const { conta } = await exigirSessao();
  const espera = await bloqueio();
  if (espera) return { erro: `Muitas tentativas. Tente de novo em ${espera} minuto(s).` };

  const atual = String(form.get("atual") ?? "");
  const nova = String(form.get("nova") ?? "");
  const confirmar = String(form.get("confirmar") ?? "");
  const codigo = String(form.get("codigo") ?? "").replace(/\D/g, "");

  if (!(await conferirSenha(atual, conta.senha))) {
    await registrarFalha();
    return { erro: "A senha atual está incorreta." };
  }
  const passo = conta.totp?.ativo ? conferirCodigo(conta.totp.segredo, conta.email, codigo, conta.totp.ultimoPasso) : 0;
  if (passo === null) {
    await registrarFalha();
    return { erro: "Código de verificação inválido ou já usado." };
  }
  if (nova !== confirmar) return { erro: "A confirmação não confere com a nova senha." };
  if (nova === atual) return { erro: "A nova senha deve ser diferente da atual." };
  const problema = problemaNaSenha(nova);
  if (problema) return { erro: problema };

  conta.senha = await gerarHash(nova);
  conta.versaoSessao += 1; // encerra as sessões abertas em outros navegadores
  if (conta.totp && passo) conta.totp.ultimoPasso = passo;
  await salvarConta(conta);
  await zerarFalhas();
  await iniciarSessao("ok", conta.versaoSessao); // mantém esta sessão
  return { ok: "Senha alterada. Outras sessões abertas foram encerradas." };
}
