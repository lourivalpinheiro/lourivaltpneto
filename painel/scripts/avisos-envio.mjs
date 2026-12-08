// Envio dos avisos ("ficou pronto") para os celulares inscritos, por Web Push.
// Os avisos nascem no banco (gatilhos em db/esquema.sql); esta função só entrega os que ainda não saíram.
// É chamada pelo sincronizador do PC (sincronizar.mjs), pelo gerador da nuvem (nuvem.mjs) e pelo painel na Vercel,
// então não importa quem concluiu o pedido: quem passar primeiro entrega (a reserva no banco evita aviso repetido).
//
// Variáveis (no .env da raiz e na Vercel; nunca no git): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e, opcional, VAPID_CONTATO.
// Sem elas, os avisos continuam aparecendo no sino do painel; só não vão para o celular.
import webpush from "web-push";

const VELHO_MIN = 6 * 60; // aviso que esperou mais que isso (ex.: chaves configuradas depois) não vai para o celular

export const temChavesPush = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

/**
 * Entrega os avisos pendentes. `sql` é uma conexão postgres.js. Devolve quantos avisos saíram.
 * Nunca lança erro: aviso é bom de ter, mas não pode derrubar quem chamou.
 */
export async function enviarAvisos(sql, log = () => {}) {
  try {
    if (!temChavesPush()) return 0;
    webpush.setVapidDetails(
      process.env.VAPID_CONTATO || "https://lourivaltpneto-painel.vercel.app",
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY,
    );
    // reserva os avisos (marca como enviados) numa só instrução: dois processos não entregam o mesmo
    const avisos = await sql`
      update painel.avisos set enviado_em = now()
      where id in (select id from painel.avisos where enviado_em is null order by id limit 20 for update skip locked)
      returning id::int, tipo, ok, titulo, corpo, url, criado_em`;
    if (!avisos.length) return 0;
    const novos = avisos.filter((a) => Date.now() - new Date(a.criado_em).getTime() < VELHO_MIN * 60_000);
    const inscricoes = novos.length ? await sql`select endpoint, chaves from painel.inscricoes_push` : [];
    let entregues = 0;
    for (const a of novos) {
      const corpo = JSON.stringify({ id: a.id, titulo: a.titulo, corpo: a.corpo, url: a.url, ok: a.ok, tipo: a.tipo });
      for (const i of inscricoes) {
        try {
          await webpush.sendNotification({ endpoint: i.endpoint, keys: i.chaves }, corpo, { TTL: 24 * 3600, urgency: "normal" });
          await sql`update painel.inscricoes_push set ultimo_envio = now(), falhas = 0 where endpoint = ${i.endpoint}`;
          entregues++;
        } catch (e) {
          // 404/410: o aparelho cancelou a inscrição (ou o navegador foi reinstalado)
          if (e?.statusCode === 404 || e?.statusCode === 410) await sql`delete from painel.inscricoes_push where endpoint = ${i.endpoint}`;
          else await sql`update painel.inscricoes_push set falhas = falhas + 1 where endpoint = ${i.endpoint}`;
          log(`aviso #${a.id}: falha ao entregar (${e?.statusCode ?? e?.message ?? "erro"})`);
        }
      }
    }
    if (entregues) log(`avisos: ${novos.length} enviado(s) ao celular`);
    return novos.length;
  } catch (e) {
    log(`avisos: ${e?.message ?? e}`);
    return 0;
  }
}

/** Par de chaves VAPID novo (para `npm run avisos -- chaves`). */
export const gerarChaves = () => webpush.generateVAPIDKeys();
