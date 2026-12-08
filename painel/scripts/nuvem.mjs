// Gerador na nuvem: roda no GitHub Actions (.github/workflows/gerar-video.yml) e faz, sem o PC ligado,
// a narração e o vídeo dos reels animados que o painel ou o assistente pediram.
//
//   node painel/scripts/nuvem.mjs                executa os pedidos de vídeo/áudio marcados para a nuvem
//   node painel/scripts/nuvem.mjs --tarefa 123   começa por este pedido (depois segue a fila)
//   node painel/scripts/nuvem.mjs --conferir     só conta os pedidos na fila (o workflow decide se sobe a máquina pesada)
//   node painel/scripts/nuvem.mjs --varrer       também pede vídeo para as animações dos próximos dias que estão sem vídeo
//                                                ou com vídeo velho (texto das cenas mudou)
//
// Fluxo: lê o conteudo.json do banco, baixa do R2 a amostra da voz (privado/voz/referencia.wav, nunca no git)
// e os áudios de cena já narrados (cache/voz/), roda ferramentas/gerar_video.py, sobe o resultado para
// midia/<pasta>/ e marca as mídias com "nuvem": true. O sincronizador do PC baixa esses arquivos para a pasta
// do post quando ligar (o PC continua sendo a fonte da verdade).
//
// O repositório é público e os logs do Actions também: este script não imprime textos dos posts nem segredos.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { RAIZ, TIPOS, banco, carregarEnv, r2 } from "./_comum.mjs";

carregarEnv();
const sql = banco();
const arm = r2();
if (!arm) throw new Error("Faltam as chaves do R2 (R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY).");

const arg = (nome) => { const i = process.argv.indexOf(nome); return i > 0 ? process.argv[i + 1] : undefined; };
const PRIMEIRA = Number(arg("--tarefa")) || null;
const VARRER = process.argv.includes("--varrer");
const CONFERIR = process.argv.includes("--conferir");
const TRAB = path.join(RAIZ, ".nuvem");
const REFERENCIA = path.join(RAIZ, "privado", "voz", "referencia.wav");
const CHAVE_REFERENCIA = "privado/voz/referencia.wav";
const RE_PASTA = /^(posts|reels)\/\d{4}-\d{2}-\d{2}_[a-z0-9-]+$/;
const RE_CACHE = /^[0-9a-f]{16}\.wav$/;
const EXECUCAO = process.env.GITHUB_RUN_ID
  ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : "local";
const DIAS_VARRER = 14;

const sha1 = (b) => createHash("sha1").update(b).digest("hex");
const log = (m) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`);

function python(args, aoLer = () => {}) {
  return new Promise((ok) => {
    let saida = "";
    const p = spawn(process.env.PYTHON || "python", ["-u", ...args], { cwd: RAIZ, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    const ler = (d) => { saida += d; aoLer(saida); };
    p.stdout.on("data", ler);
    p.stderr.on("data", ler);
    p.on("close", (c) => ok({ ok: c === 0, saida }));
  });
}

let baixouReferencia = false;
async function prepararVoz() {
  if (existsSync(REFERENCIA)) return true; // rodando no PC: usa a amostra que já está lá
  const corpo = await arm.baixar(CHAVE_REFERENCIA);
  if (!corpo) { log("amostra da voz não está no R2: só a voz de reserva (Gemini) vai funcionar"); return false; }
  mkdirSync(path.dirname(REFERENCIA), { recursive: true });
  writeFileSync(REFERENCIA, corpo);
  baixouReferencia = true;
  return true;
}

// pedidos travados (o runner caiu): voltam para a fila depois de 4 horas
async function destravar() {
  const r = await sql`
    update painel.tarefas set status = 'pendente', iniciado_em = null
    where status = 'rodando' and tipo in ('gerar_video', 'gerar_audio') and args->>'onde' = 'nuvem'
      and iniciado_em < now() - interval '4 hours'
    returning id`;
  if (r.length) log(`${r.length} pedido(s) travado(s) voltaram para a fila`);
}

async function pegar(id) {
  const [t] = await sql`
    update painel.tarefas set status = 'rodando', iniciado_em = now(),
      resultado = ${`Gerando no GitHub Actions: ${EXECUCAO}`}
    where id = (
      select id from painel.tarefas
      where status = 'pendente' and tipo in ('gerar_video', 'gerar_audio') and args->>'onde' = 'nuvem'
        and (${id}::bigint is null or id = ${id})
      order by id limit 1 for update skip locked)
    returning id::int, tipo, data::text, args`;
  return t;
}

/** Junta as mídias novas às do post sem apagar as outras (o PC pode estar sincronizando ao mesmo tempo). */
async function registrarMidias(data, novas, remover) {
  const nomes = [...novas.map((m) => m.nome), ...remover];
  const [antes] = await sql`select coalesce(midias, '[]'::jsonb) as midias from painel.posts where data = ${data}`;
  await sql`
    update painel.posts set atualizado_em = now(), midias =
      coalesce((select jsonb_agg(m) from jsonb_array_elements(coalesce(midias, '[]'::jsonb)) m where not (m->>'nome' = any(${nomes}::text[]))), '[]'::jsonb)
      || ${sql.json(novas)}
    where data = ${data}`;
  // cópias antigas em outra chave (pasta remarcada) ou removidas
  for (const m of antes?.midias ?? []) {
    if (!nomes.includes(m.nome)) continue;
    if (!novas.some((n) => n.chave === m.chave)) await arm.apagar(m.chave).catch(() => {});
  }
}

async function executar(t) {
  const soAudio = t.tipo === "gerar_audio";
  const [post] = await sql`select pasta, conteudo from painel.posts where data = ${t.data}`;
  if (!post?.conteudo?.cenas?.length) throw new Error("O post ainda não tem texto (cenas).");
  if (post.conteudo.formato !== "animacao") throw new Error("Só reels animados têm vídeo gerado.");
  if (!RE_PASTA.test(post.pasta ?? "")) throw new Error(`Pasta inválida: ${post.pasta}`);

  const dir = path.join(TRAB, post.pasta);
  rmSync(dir, { recursive: true, force: true });
  const cache = path.join(dir, ".html", "video", "voz");
  mkdirSync(cache, { recursive: true });
  writeFileSync(path.join(dir, "conteudo.json"), JSON.stringify({ ...post.conteudo, data: t.data }, null, 2));

  // áudios de cena já narrados antes: só as cenas mudadas são narradas de novo
  const r0 = await python(["ferramentas/gerar_video.py", dir, "--chaves"]);
  if (!r0.ok) throw new Error(`Não consegui ler o conteúdo: ${r0.saida.slice(-500)}`);
  const nomes = JSON.parse(r0.saida.trim().split("\n").at(-1));
  let reaproveitados = 0;
  for (const n of nomes) {
    const corpo = RE_CACHE.test(n) ? await arm.baixar(`cache/voz/${n}`) : null;
    if (corpo) { writeFileSync(path.join(cache, n), corpo); reaproveitados++; }
  }
  const antes = new Set(readdirSync(cache));
  log(`#${t.id}: ${soAudio ? "narração" : "vídeo"} de ${t.data} (${post.conteudo.cenas.length} cenas, ${reaproveitados} áudio(s) de cena reaproveitado(s))`);

  // progresso no painel a cada 30 s (só a etapa, sem o texto)
  let ultimo = 0;
  const progresso = (saida) => {
    if (Date.now() - ultimo < 30_000) return;
    ultimo = Date.now();
    const etapa = saida.trim().split("\n").filter((l) => /narrando|renderizando|cena \d|quadro|voz/.test(l)).at(-1)?.trim() ?? "";
    sql`update painel.tarefas set resultado = ${`Gerando no GitHub Actions (${EXECUCAO}). ${etapa}`.slice(0, 500)} where id = ${t.id}`.catch(() => {});
  };
  const args = ["ferramentas/gerar_video.py", dir, ...(soAudio ? ["--so-audio"] : [])];
  const r = await python(args, (s) => { progresso(s); });
  for (const linha of r.saida.split("\n").filter((l) => /narrando|narrada|renderizando|falhou|AVISO|quadros em|Space|PC\)/.test(l))) log(`  ${linha.trim().slice(0, 160)}`);

  // guarda os áudios de cena novos, mesmo se o vídeo falhar depois (a próxima tentativa aproveita)
  for (const n of readdirSync(cache)) {
    if (!antes.has(n) && RE_CACHE.test(n)) await arm.enviar(`cache/voz/${n}`, readFileSync(path.join(cache, n)), "audio/wav");
  }
  if (!r.ok) {
    // a última linha de erro do Python diz o motivo; o rastro completo fica no log do Actions
    const linhas = r.saida.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const motivo = linhas.filter((l) => /^[\w.]*(Error|Exception):/.test(l)).at(-1)?.replace(/^[\w.]*(Error|Exception):\s*/, "");
    console.error(linhas.slice(-15).join("\n"));
    throw new Error(motivo || linhas.slice(-3).join(" "));
  }

  const ler = (arq) => (existsSync(arq) ? readFileSync(arq, "utf-8").trim() : "");
  const info = JSON.parse(ler(soAudio ? path.join(dir, ".html", "video", "narracao.json") : path.join(dir, "video.json")) || "{}");
  const assinatura = soAudio ? "" : ler(path.join(dir, ".html", "assinatura.txt"));
  const arquivos = soAudio ? ["narracao.m4a"] : ["video.mp4", "capa.png"];

  // a pasta pode ter mudado de nome enquanto gerava (remarcação): vale a de agora
  const [atual] = await sql`select pasta from painel.posts where data = ${t.data}`;
  const pasta = RE_PASTA.test(atual?.pasta ?? "") ? atual.pasta : post.pasta;
  const novas = [];
  for (const nome of arquivos) {
    const corpo = readFileSync(path.join(dir, nome));
    const chave = `midia/${pasta}/${nome}`;
    await arm.enviar(chave, corpo, TIPOS[path.extname(nome)]);
    const m = { nome, chave, tamanho: corpo.length, mtime: Math.floor(statSync(path.join(dir, nome)).mtimeMs), versao: sha1(corpo).slice(0, 10), nuvem: true };
    if (nome === "video.mp4") Object.assign(m, { info, assinatura });
    if (nome === "narracao.m4a") m.info = info;
    novas.push(m);
  }
  await registrarMidias(t.data, novas, soAudio ? [] : ["narracao.m4a"]);
  rmSync(dir, { recursive: true, force: true });

  const pediuGemini = post.conteudo.voz?.motor === "gemini";
  const voz = info.voz === "clone" ? "com a sua voz clonada"
    : info.voz === "gravada" ? "com a sua voz gravada"
    : pediuGemini ? "com a voz do Gemini (pedida)" : "com a voz de reserva (Gemini), porque a voz clonada não funcionou agora";
  return `${soAudio ? "Narração" : "Vídeo"} de ${Math.round(info.duracao ?? 0)} s gerado no GitHub Actions ${voz}` +
    ` (${info.cenas ?? "?"} cenas, ${reaproveitados} reaproveitada(s)). O computador baixa o arquivo para a pasta do post quando estiver ligado.`;
}

/** Pede vídeo para as animações dos próximos dias sem vídeo ou com vídeo velho (mesma regra da rotina do PC). */
async function varrer() {
  const posts = await sql`
    select p.data::text, p.pasta, p.conteudo, p.midias from painel.posts p
    where p.formato = 'animacao' and p.status <> 'publicado'
      and p.data between current_date and current_date + ${DIAS_VARRER}::int
      and not exists (select 1 from painel.tarefas t where t.data = p.data and t.tipo = 'gerar_video' and t.status in ('pendente', 'rodando'))`;
  let pedidos = 0;
  for (const p of posts) {
    if (!p.conteudo?.cenas?.length || !RE_PASTA.test(p.pasta ?? "")) continue;
    const video = (p.midias ?? []).find((m) => m.nome === "video.mp4");
    let velho = !video;
    if (video?.assinatura) {
      const dir = path.join(TRAB, "assinaturas", p.data);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, "conteudo.json"), JSON.stringify(p.conteudo));
      const r = await python(["ferramentas/assinatura.py", dir]);
      velho = r.ok && r.saida.trim() !== video.assinatura;
    }
    if (!velho) continue;
    await sql`insert into painel.tarefas (tipo, data, args) values ('gerar_video', ${p.data}, ${sql.json({ onde: "nuvem", origem: "varredura" })})`;
    log(`varredura: vídeo pedido para ${p.data} (${video ? "texto das cenas mudou" : "sem vídeo"})`);
    pedidos++;
  }
  rmSync(path.join(TRAB, "assinaturas"), { recursive: true, force: true });
  return pedidos;
}

try {
  await destravar();
  if (VARRER) await varrer();
  if (CONFERIR) {
    const [{ n }] = await sql`
      select count(*)::int as n from painel.tarefas
      where status = 'pendente' and tipo in ('gerar_video', 'gerar_audio') and args->>'onde' = 'nuvem'`;
    log(`${n} pedido(s) de vídeo ou narração na fila da nuvem`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `pendentes=${n}
`);
    process.exit(0);
  }
  let feitos = 0, primeira = PRIMEIRA, vozPronta = null;
  for (;;) {
    const t = (primeira && (await pegar(primeira))) || (await pegar(null));
    primeira = null;
    if (!t) break;
    vozPronta ??= await prepararVoz();
    let r;
    try { r = { ok: true, saida: await executar(t) }; } catch (e) { r = { ok: false, saida: String(e?.message || e) }; }
    log(`#${t.id} ${r.ok ? "concluído" : "com erro"}`);
    if (!r.ok) console.error(r.saida.slice(-1500));
    await sql`update painel.tarefas set status = ${r.ok ? "feito" : "erro"}, resultado = ${r.saida.slice(-3000)}, concluido_em = now() where id = ${t.id}`;
    feitos++;
  }
  if (feitos) {
    // avisa no celular que ficou pronto (o aviso nasce no banco pelo gatilho; sem web-push ou sem chaves, o PC ou o painel entregam)
    try { const { enviarAvisos } = await import("./avisos-envio.mjs"); await enviarAvisos(sql, log); } catch { /* fica para depois */ }
  }
  log(feitos ? `${feitos} pedido(s) processado(s)` : "nenhum pedido de vídeo ou áudio na fila da nuvem");
} finally {
  if (baixouReferencia) rmSync(REFERENCIA, { force: true }); // a amostra baixada não fica no runner
  await sql.end({ timeout: 5 });
}
