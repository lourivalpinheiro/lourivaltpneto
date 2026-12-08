// Acha referências bíblicas e confessionais num texto e monta links para conferir na fonte.
// Bíblia: Almeida Revista e Atualizada no Bíblia Online. Símbolos de Westminster: textos em português do site
// Educação Clássica Reformada (traduções variam um pouco; o autor confere com a edição da igreja).

export type Fonte = { rotulo: string; url: string };

// [slug do bibliaonline.com.br, nome por extenso, outros nomes e abreviações aceitos]
const LIVROS: [string, string, string[]][] = [
  ["gn", "Gênesis", ["gn", "gen", "genesis"]], ["ex", "Êxodo", ["ex", "exo", "exodo"]], ["lv", "Levítico", ["lv", "lev", "levitico"]],
  ["nm", "Números", ["nm", "num", "numeros"]], ["dt", "Deuteronômio", ["dt", "deut", "deuteronomio"]], ["js", "Josué", ["js", "jos", "josue"]],
  ["jz", "Juízes", ["jz", "juizes"]], ["rt", "Rute", ["rt"]], ["1sm", "1 Samuel", ["1sm", "1samuel"]], ["2sm", "2 Samuel", ["2sm", "2samuel"]],
  ["1rs", "1 Reis", ["1rs", "1reis"]], ["2rs", "2 Reis", ["2rs", "2reis"]], ["1cr", "1 Crônicas", ["1cr", "1cronicas"]], ["2cr", "2 Crônicas", ["2cr", "2cronicas"]],
  ["ed", "Esdras", ["ed", "esd"]], ["ne", "Neemias", ["ne", "nee"]], ["et", "Ester", ["et", "est"]], ["jó", "Jó", ["jó"]],
  ["sl", "Salmos", ["sl", "salmo", "sal"]], ["pv", "Provérbios", ["pv", "prov", "proverbios"]], ["ec", "Eclesiastes", ["ec", "ecl"]],
  ["ct", "Cantares", ["ct", "cantico", "canticos", "canticodoscanticos"]], ["is", "Isaías", ["is", "isa", "isaias"]], ["jr", "Jeremias", ["jr", "jer"]],
  ["lm", "Lamentações", ["lm", "lam", "lamentacoes"]], ["ez", "Ezequiel", ["ez", "eze"]], ["dn", "Daniel", ["dn", "dan"]], ["os", "Oseias", ["os", "oséias"]],
  ["jl", "Joel", ["jl"]], ["am", "Amós", ["am", "amos"]], ["ob", "Obadias", ["ob", "obd"]], ["jn", "Jonas", ["jn"]], ["mq", "Miqueias", ["mq", "miquéias"]],
  ["na", "Naum", ["na"]], ["hc", "Habacuque", ["hc", "hab"]], ["sf", "Sofonias", ["sf"]], ["ag", "Ageu", ["ag"]], ["zc", "Zacarias", ["zc", "zac"]],
  ["ml", "Malaquias", ["ml", "mal"]], ["mt", "Mateus", ["mt"]], ["mc", "Marcos", ["mc", "mr"]], ["lc", "Lucas", ["lc"]], ["jo", "João", ["jo", "joao"]],
  ["at", "Atos", ["at"]], ["rm", "Romanos", ["rm", "rom"]], ["1co", "1 Coríntios", ["1co", "1cor", "1corintios"]], ["2co", "2 Coríntios", ["2co", "2cor", "2corintios"]],
  ["gl", "Gálatas", ["gl", "gal", "galatas"]], ["ef", "Efésios", ["ef", "efe", "efesios"]], ["fp", "Filipenses", ["fp", "fil"]], ["cl", "Colossenses", ["cl", "col"]],
  ["1ts", "1 Tessalonicenses", ["1ts", "1tes"]], ["2ts", "2 Tessalonicenses", ["2ts", "2tes"]], ["1tm", "1 Timóteo", ["1tm", "1tim", "1timoteo"]],
  ["2tm", "2 Timóteo", ["2tm", "2tim", "2timoteo"]], ["tt", "Tito", ["tt", "tit"]], ["fm", "Filemom", ["fm", "flm"]], ["hb", "Hebreus", ["hb", "heb"]],
  ["tg", "Tiago", ["tg"]], ["1pe", "1 Pedro", ["1pe", "1pd", "1pedro"]], ["2pe", "2 Pedro", ["2pe", "2pd", "2pedro"]], ["1jo", "1 João", ["1jo", "1joao"]],
  ["2jo", "2 João", ["2jo", "2joao"]], ["3jo", "3 João", ["3jo", "3joao"]], ["jd", "Judas", ["jd"]], ["ap", "Apocalipse", ["ap", "apc"]],
];

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[\s.]/g, "");
const PELO_NOME = new Map<string, [string, string]>();
for (const [slug, nome, outros] of LIVROS) {
  for (const n of [nome, ...outros]) PELO_NOME.set(n === "jó" ? "jó" : semAcento(n), [slug, nome]);
}
PELO_NOME.set("jó", ["jó", "Jó"]); // Jó ≠ João (jo): o acento decide

const SITE = "https://sites.google.com/view/educaoclassicareformada";
const SIMBOLOS: [RegExp, string, string][] = [
  [/\b(?:Breve Catecismo(?: de Westminster)?|BCW)\b[^\d\n]{0,25}?(\d{1,3})/gi, "Breve Catecismo, pergunta", `${SITE}/breve-catecismo-de-westminster`],
  [/\b(?:Catecismo Maior(?: de Westminster)?|CMW)\b[^\d\n]{0,25}?(\d{1,3})/gi, "Catecismo Maior, pergunta", `${SITE}/catecismo-maior-de-westminster`],
  [/\b(?:Confiss[ãa]o de F[ée](?: de Westminster)?|CFW)\b[^\d\n]{0,25}?([IVXLC]+|\d{1,2})\b/gi, "Confissão de Fé, capítulo", `${SITE}/confiss%C3%A3o-de-f%C3%A9-de-westminster`],
];

// "Filipenses 4.6", "Fp 4.6-7", "1 Coríntios 10:31", "Jo 1.14", "Sl 73.25-26"
const RE_BIBLIA = /\b([1-3]\s?)?([A-Za-zÀ-ÿ]{2,}(?:\s(?:dos|de)\s[A-Za-zÀ-ÿ]+)?)\.?\s(\d{1,3})(?:[.:](\d{1,3})(?:\s?[-–]\s?(\d{1,3}))?)?\b/g;

export function referencias(texto: string): Fonte[] {
  const vistos = new Map<string, Fonte>();
  for (const m of texto.matchAll(RE_BIBLIA)) {
    const [, num, livro, cap, vers, ate] = m;
    if (!vers) continue; // só capítulo.versículo: evita confundir números soltos com livros
    const chave = livro === "Jó" ? "jó" : semAcento(`${num ?? ""}${livro}`);
    const achado = PELO_NOME.get(chave);
    if (!achado) continue;
    const [slug, nome] = achado;
    const rotulo = `${nome} ${cap}.${vers}${ate ? `-${ate}` : ""}`;
    vistos.set(rotulo, { rotulo: `${rotulo} (ARA)`, url: `https://www.bibliaonline.com.br/ara/${encodeURI(slug)}/${cap}/${vers}` });
  }
  for (const [re, nome, url] of SIMBOLOS) {
    for (const m of texto.matchAll(re)) {
      const rotulo = `${nome} ${m[1]}`;
      vistos.set(rotulo, { rotulo, url });
    }
  }
  return [...vistos.values()];
}
