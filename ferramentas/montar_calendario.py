"""Monta os calendários (CSV + visão em Markdown) de dez/2026 e de 2027.

Dias de postagem: terça, quinta e domingo (+ algumas datas maiores fora disso).
As datas comemorativas vêm do Calendário Oficial de Datas Comemorativas da IPB 2027.

Uso:
    python ferramentas/montar_calendario.py              # cria só o que não existe
    python ferramentas/montar_calendario.py --sobrescrever

Depois de criado, o CSV é seu: pode editar no Excel (separador ;).
"""
import csv
import sys
from datetime import date, timedelta
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PASTA = RAIZ / "calendario"
COLUNAS = ["data", "dia", "formato", "serie", "tema", "base", "ocasiao_ipb", "notas"]
DIAS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]

# ---------------------------------------------------------------- séries 2027
# Terça — "Palavra da semana" (post único). (referência, tema)
TERCA = [
    ("Mc 1.1", "O começo do evangelho de Jesus Cristo"),
    ("Mc 1.15", "Arrependei-vos e crede no evangelho"),
    ("Mc 2.17", "Jesus veio chamar pecadores"),
    ("Mc 3.35", "A família de Jesus"),
    ("Mc 4.41", "Quem é este que até o vento e o mar lhe obedecem?"),
    ("Mc 5.36", "Não temas, crê somente"),
    ("Mc 6.34", "Ovelhas sem pastor e um Pastor compassivo"),
    ("Mc 8.34", "Negar-se a si mesmo e seguir Jesus"),
    ("Mc 8.36", "De que adianta ganhar o mundo inteiro?"),
    ("Mc 9.24", "Ajuda-me na minha falta de fé"),
    ("Mc 10.45", "O Filho do Homem veio para servir e dar a sua vida"),
    ("Mc 12.30", "Amar a Deus de todo o coração"),
    ("Mc 14.36", "Não o que eu quero, mas o que tu queres"),
    ("Mc 15.39", "Verdadeiramente este homem era o Filho de Deus"),
    ("Mc 16.6", "Ele ressuscitou, não está aqui"),
    ("Sl 1.1-2", "O homem bem-aventurado e a lei do Senhor"),
    ("Sl 8.3-4", "Que é o homem para que dele te lembres?"),
    ("Sl 23.1", "O Senhor é o meu pastor"),
    ("Sl 27.1", "O Senhor é a minha luz e a minha salvação"),
    ("Sl 32.1", "A felicidade do perdão"),
    ("Sl 34.8", "Provai e vede que o Senhor é bom"),
    ("Sl 42.1", "A alma que tem sede de Deus"),
    ("Sl 46.1", "Deus é o nosso refúgio e fortaleza"),
    ("Sl 51.10", "Cria em mim um coração puro"),
    ("Sl 103.2-3", "Não te esqueças de nem um só de seus benefícios"),
    ("Sl 119.105", "Lâmpada para os meus pés"),
    ("Sl 139.23-24", "Sonda-me, ó Deus"),
    ("Rm 1.16", "Não me envergonho do evangelho"),
    ("Rm 3.23-24", "Todos pecaram, justificados gratuitamente"),
    ("Rm 5.1", "Paz com Deus pela fé"),
    ("Rm 5.8", "Cristo morreu por nós sendo nós ainda pecadores"),
    ("Rm 6.23", "O salário do pecado e o dom gratuito de Deus"),
    ("Rm 8.1", "Nenhuma condenação para os que estão em Cristo"),
    ("Rm 8.28", "Todas as coisas cooperam para o bem"),
    ("Rm 8.38-39", "Nada nos separará do amor de Deus"),
    ("Rm 10.9", "Confessar e crer"),
    ("Rm 12.1", "Culto racional: a vida como sacrifício vivo"),
    ("Rm 12.2", "Não vos conformeis com este século"),
    ("Ef 1.3", "Abençoados com toda sorte de bênção espiritual"),
    ("Ef 1.4", "Escolhidos nele antes da fundação do mundo"),
    ("Ef 2.8-9", "Pela graça sois salvos, mediante a fé"),
    ("Ef 2.10", "Criados em Cristo Jesus para boas obras"),
    ("Ef 4.32", "Perdoando-vos uns aos outros"),
    ("Ef 6.10-11", "Toda a armadura de Deus"),
    ("Jo 6.35", "Eu sou o pão da vida"),
    ("Jo 8.12", "Eu sou a luz do mundo"),
    ("Jo 10.11", "Eu sou o bom pastor"),
    ("Jo 11.25", "Eu sou a ressurreição e a vida"),
    ("Jo 14.6", "Eu sou o caminho, a verdade e a vida"),
    ("Jo 15.5", "Eu sou a videira"),
]

# Quinta — "Catecismo em 2027" (carrossel). (perguntas do Breve Catecismo, tema, referências bíblicas)
QUINTA = [
    ("BCW 2", "A Bíblia é a nossa única regra de fé e prática", "2Tm 3.16; Ef 2.20"),
    ("BCW 3", "O que as Escrituras ensinam principalmente", "Mq 6.8; Jo 20.31"),
    ("BCW 4", "Quem é Deus?", "Jo 4.24; Ex 34.6-7"),
    ("BCW 5-6", "Um só Deus em três pessoas", "Dt 6.4; Mt 28.19"),
    ("BCW 7-8", "Os decretos de Deus", "Ef 1.11; Rm 11.36"),
    ("BCW 9", "A criação", "Gn 1.1; Hb 11.3"),
    ("BCW 10", "O homem criado à imagem de Deus", "Gn 1.27; Ef 4.24"),
    ("BCW 11", "A providência de Deus", "Mt 10.29-30; Sl 145.17"),
    ("BCW 12", "O pacto de vida (pacto de obras)", "Gn 2.16-17; Os 6.7"),
    ("BCW 13-15", "A queda", "Gn 3.6; Ec 7.29"),
    ("BCW 16-17", "Toda a humanidade caiu em Adão", "Rm 5.12; 1Co 15.22"),
    ("BCW 18-19", "A miséria do estado de pecado", "Rm 3.10-12; Ef 2.1-3"),
    ("BCW 20", "O pacto da graça", "Ef 1.4-5; Gn 3.15"),
    ("BCW 22", "Como Cristo, sendo o Filho de Deus, se fez homem", "Hb 2.14-17; Hb 4.15"),
    ("BCW 23-26", "Os três ofícios de Cristo: profeta, sacerdote e rei", "Dt 18.15; Hb 9.28; Sl 2.6"),
    ("BCW 27-28", "Humilhação e exaltação de Cristo", "Fp 2.6-11"),
    ("BCW 29-30", "O Espírito Santo nos une a Cristo", "Jo 3.5-6; Ef 3.17"),
    ("BCW 31", "A vocação eficaz", "2Tm 1.9; Ez 36.26-27"),
    ("BCW 32-33", "Justificação: declarados justos em Cristo", "Rm 3.24; 2Co 5.21"),
    ("BCW 34", "Adoção: filhos de Deus", "1Jo 3.1; Gl 4.4-7"),
    ("BCW 35", "Santificação", "2Ts 2.13; Fp 2.12-13"),
    ("BCW 36-38", "Benefícios na vida, na morte e na ressurreição", "Rm 5.1-5; Fp 1.23; 1Ts 4.17"),
    ("BCW 39-42", "A lei moral e o seu resumo", "Mt 22.37-40; Rm 2.14-15"),
    ("BCW 43-48", "1º mandamento: nenhum outro deus", "Ex 20.3; Mt 4.10"),
    ("BCW 49-52", "2º mandamento: o culto que Deus ordena", "Ex 20.4-6; Jo 4.24"),
    ("BCW 53-56", "3º mandamento: o nome de Deus", "Ex 20.7; Mt 6.9"),
    ("BCW 57-62", "4º mandamento: o Dia do Senhor", "Ex 20.8-11; Ap 1.10"),
    ("BCW 63-66", "5º mandamento: honra pai e mãe", "Ex 20.12; Ef 6.1-3"),
    ("BCW 67-69", "6º mandamento: não matarás", "Ex 20.13; Mt 5.21-22"),
    ("BCW 70-72", "7º mandamento: pureza", "Ex 20.14; 1Ts 4.3-5"),
    ("BCW 73-75", "8º mandamento: não furtarás", "Ex 20.15; Ef 4.28"),
    ("BCW 76-78", "9º mandamento: a verdade", "Ex 20.16; Ef 4.25"),
    ("BCW 79-81", "10º mandamento: contentamento", "Ex 20.17; Hb 13.5"),
    ("BCW 82-84", "Ninguém guarda a lei perfeitamente", "Tg 2.10; Gl 3.10"),
    ("BCW 85-86", "Fé em Jesus Cristo", "At 20.21; Jo 1.12"),
    ("BCW 87", "Arrependimento para a vida", "At 11.18; Jl 2.12-13"),
    ("BCW 88-90", "Os meios de graça e a Palavra", "At 2.41-42; Sl 119.11"),
    ("BCW 91-93", "Os sacramentos", "1Co 12.13; Rm 4.11"),
    ("BCW 94-95", "O batismo", "Mt 28.19; At 2.38-39"),
    ("BCW 96-97", "A Ceia do Senhor", "1Co 11.23-29"),
    ("BCW 98-99", "A oração", "Fp 4.6; 1Jo 5.14"),
    ("BCW 100", "Pai nosso, que estás nos céus", "Mt 6.9; Rm 8.15"),
    ("BCW 101-102", "Santificado seja o teu nome; venha o teu reino", "Mt 6.9-10; Sl 67.1-3"),
    ("BCW 103-104", "Seja feita a tua vontade; o pão de cada dia", "Mt 6.10-11; Pv 30.8"),
    ("BCW 105-106", "Perdoa-nos as nossas dívidas; livra-nos do mal", "Mt 6.12-13; 1Co 10.13"),
    ("BCW 107", "Pois teu é o reino, o poder e a glória", "Mt 6.13; 1Cr 29.11"),
    ("BCW 21", "Natal: o único Redentor, Deus e homem", "Jo 1.14; Gl 4.4-5"),
    ("BCW 1", "Revisão do ano: para que você existe?", "1Co 10.31; Sl 73.25-26"),
]

# Domingo — alterna "Quem é Deus?" (post) e reels (você grava).
DOMINGO_POST = [
    ("Deus é espírito", "Jo 4.24"),
    ("Deus é infinito", "1Rs 8.27"),
    ("Deus é eterno", "Sl 90.2"),
    ("Deus é imutável", "Ml 3.6; Tg 1.17"),
    ("Deus é sábio", "Rm 11.33"),
    ("Deus é todo-poderoso", "Jr 32.17"),
    ("Deus é santo", "Is 6.3"),
    ("Deus é justo", "Dt 32.4"),
    ("Deus é bom", "Sl 145.9"),
    ("Deus é verdadeiro", "Nm 23.19"),
    ("Deus conhece todas as coisas", "Sl 139.1-4"),
    ("Deus está em todo lugar", "Sl 139.7-10"),
    ("Deus é soberano", "Sl 115.3"),
    ("Deus é fiel", "2Tm 2.13"),
    ("Deus é rico em misericórdia", "Ef 2.4-5"),
    ("Deus é amor", "1Jo 4.9-10"),
    ("Deus é paciente", "2Pe 3.9"),
    ("Deus é glorioso", "Is 42.8"),
    ("Deus é trino", "Mt 28.19; 2Co 13.13"),
]
DOMINGO_REELS = [
    ("O que é ser presbiteriano?", "At 20.28; 1Tm 3.15"),
    ("O que é a UMP e por que participar", "1Tm 4.12; Ec 12.1"),
    ("Se a Bíblia basta, por que confissões de fé?", "Jd 3; 2Tm 1.13"),
    ("Como eu leio a Bíblia (rotina simples, sem perfeccionismo)", "Sl 1.1-3"),
    ("Como orar quando não tenho vontade", "Rm 8.26"),
    ("O que é a graça em 60 segundos", "Ef 2.8-9"),
    ("Ansiedade e a fé cristã", "Fp 4.6-7; 1Pe 5.7"),
    ("Por que vou à igreja todo domingo", "Hb 10.24-25"),
    ("O que acontece na Ceia do Senhor", "1Co 11.23-26"),
    ("Por que a IPB batiza os filhos dos crentes", "At 2.39; Cl 2.11-12"),
    ("Quem foi João Calvino", "Rm 11.36"),
    ("Quem foi Ashbel Green Simonton", "Mt 28.19-20"),
    ("Pecado é mais do que um erro", "Rm 3.23; Sl 51.4"),
    ("Como conhecer a vontade de Deus", "Rm 12.2; Sl 119.105"),
    ("Fé, estudo e trabalho: vocação", "Cl 3.23-24"),
    ("Amizades que me aproximam de Cristo", "Pv 13.20"),
    ("Por que perdoar se dói", "Cl 3.13"),
    ("Salmo 23 lido em voz alta", "Sl 23"),
    ("Por que cantamos no culto", "Cl 3.16"),
    ("Testemunho: o que Deus fez neste ano", "1Sm 7.12"),
]

# ------------------------------------------------- Calendário Oficial IPB 2027
# data -> (formato, serie, tema, base, ocasiao_ipb, notas)
IPB_2027 = {
    "2027-01-01": ("post", "Datas", "Ano novo: misericórdias que se renovam", "Lm 3.22-23", "", ""),
    "2027-01-03": ("post", "Calendário IPB", "Semana Mundial de Oração: Senhor, ensina-nos a orar", "Lc 11.1; BCW 98", "03 a 09/01 — Semana Mundial de Oração", "Convidar para as reuniões de oração da igreja durante a semana."),
    "2027-02-07": ("post", "Calendário IPB", "O homem presbiteriano: firmes na fé", "1Co 16.13-14; Ef 5.25", "1º domingo de fevereiro — Dia do Homem Presbiteriano", "Homenagem à UPH (União Presbiteriana de Homens)."),
    "2027-02-14": ("post", "Calendário IPB", "A mulher que teme ao Senhor", "Pv 31.30", "2º domingo de fevereiro — Dia da Mulher Presbiteriana · 14/02 — Dia do Capelão Presbiteriano", "Homenagem à SAF (Sociedade Auxiliadora Feminina). Story extra: oração pelos capelães."),
    "2027-03-10": ("carrossel", "Calendário IPB", "1557: o primeiro culto protestante no Brasil", "Sl 27.4", "10/03 — Primeiro Culto Protestante no Brasil", "Em 10 de março de 1557, huguenotes (protestantes franceses) vindos de Genebra celebraram, na Baía de Guanabara (Rio de Janeiro), o primeiro culto protestante registrado no Brasil. O pastor Pierre Richier pregou sobre o Salmo 27.4. Em 1558, alguns deles escreveram a Confissão de Fé da Guanabara e foram mortos por causa da fé."),
    "2027-03-11": ("carrossel", "Calendário IPB", "Educação cristã: ensinar a próxima geração", "Dt 6.6-7; 2Tm 3.14-15", "11/03 — Dia da Educação Cristã", ""),
    "2027-03-26": ("post", "Calendário IPB", "Sexta-feira da Paixão: ferido pelas nossas transgressões", "Is 53.5", "26/03 — Dia da Paixão de Cristo", ""),
    "2027-03-28": ("post", "Calendário IPB", "Páscoa: ele não está aqui, ressuscitou", "Mt 28.6; 1Co 15.20", "28/03 — Páscoa", ""),
    "2027-03-27": ("story", "Calendário IPB", "Dia da Casa Editora Presbiteriana", "", "27/03 — Dia da Casa Editora Presbiteriana", "Story apresentando a editora da IPB."),
    "2027-05-02": ("post", "Calendário IPB", "Cantai ao Senhor um cântico novo", "Sl 96.1; Cl 3.16", "1º domingo de maio — Dia do Músico Presbiteriano", "Agradecer aos músicos da igreja."),
    "2027-05-09": ("post", "Calendário IPB", "Mães que transmitem uma fé sem fingimento", "2Tm 1.5; Pv 31.28", "2º domingo de maio — Dia das Mães", ""),
    "2027-05-16": ("carrossel", "Calendário IPB", "Jovem, lembra-te do teu Criador", "Ec 12.1; 1Tm 4.12", "3º domingo de maio — Dia do Jovem Presbiteriano", "Data da UMP: convidar os jovens para a programação da mocidade. Neste ano coincide com o domingo de Pentecostes."),
    "2027-06-10": ("story", "Calendário IPB", "Sociedade Bíblica do Brasil", "", "10/06 — Instalada a Sociedade Bíblica do Brasil", "Fundada em 10 de junho de 1948. Story com agradecimento pela tradução e distribuição da Bíblia."),
    "2027-07-04": ("post", "Calendário IPB", "Lembrai-vos dos vossos guias", "Hb 13.7; 1Tm 5.17", "Julho — Mês dos Pastores Jubilados e Viúvas de Pastores", "Honra aos pastores jubilados e cuidado com as viúvas de pastores."),
    "2027-07-09": ("carrossel", "Calendário IPB", "O que faz um diácono?", "At 6.1-6; 1Tm 3.8-13", "09/07 — Dia do Diácono Presbiteriano", "Diáconos cuidam da assistência e da ordem, servindo à mesa como em Atos 6."),
    "2027-07-25": ("post", "Calendário IPB", "Ninguém despreze a tua mocidade", "1Tm 4.12; Sl 119.9", "4º domingo de julho — Dia do Adolescente Presbiteriano", "Homenagem à UPA (União Presbiteriana de Adolescentes)."),
    "2027-08-01": ("post", "Calendário IPB", "Pastoreai o rebanho de Deus", "1Pe 5.2-4; At 20.28", "1º domingo de agosto — Dia do Presbítero Presbiteriano", ""),
    "2027-08-02": ("story", "Calendário IPB", "Dia do Doador de Sangue Presbiteriano", "", "02/08 — Dia do Doador de Sangue Presbiteriano", "Story incentivando a doação de sangue."),
    "2027-08-08": ("post", "Calendário IPB", "Pais que criam filhos na disciplina e admoestação do Senhor", "Ef 6.4; Sl 103.13", "2º domingo de agosto — Dia dos Pais", ""),
    "2027-08-12": ("carrossel", "Calendário IPB", "12 de agosto: o presbiterianismo chega ao Brasil", "Mt 28.19-20; Rm 10.14-15", "12/08 — Dia do Presbiterianismo Nacional e Dia das Missões", "Ashbel Green Simonton, missionário presbiteriano norte-americano, chegou ao Rio de Janeiro em 12 de agosto de 1859. Em 12 de janeiro de 1862 organizou a Igreja Presbiteriana do Rio de Janeiro. Também é o Dia das Missões: chamada para orar e contribuir com missões."),
    "2027-09-05": ("story", "Calendário IPB", "Mês do Brasil Presbiteriano", "", "Setembro — Mês de aniversário do Jornal Brasil Presbiteriano", "Story apresentando o jornal oficial da IPB."),
    "2027-09-08": ("post", "Calendário IPB", "Orai ao Senhor da seara: seminaristas", "Mt 9.37-38; 2Tm 2.2", "08/09 — Dia dos Seminários e Seminaristas", ""),
    "2027-09-19": ("carrossel", "Calendário IPB", "Por que ir à Escola Dominical", "Ne 8.8; At 17.11", "3º domingo de setembro — Dia da Escola Dominical", ""),
    "2027-10-12": ("post", "Calendário IPB", "Deixai vir a mim os pequeninos", "Mc 10.14", "12/10 — Dia das Crianças e Dia Nacional das Crianças Presbiterianas", "Homenagem à UCP (União de Crianças Presbiterianas)."),
    "2027-10-11": ("story", "Calendário IPB", "Dia da SAF em Revista", "", "11/10 — Dia da SAF em Revista", "Story apresentando a revista da SAF."),
    "2027-10-17": ("post", "Calendário IPB", "Professores que ensinam e praticam a Palavra", "Ed 7.10; Tg 3.1", "3º domingo de outubro — Dia do Professor da Escola Bíblica Dominical", ""),
    "2027-10-31": ("carrossel", "Calendário IPB", "510 anos da Reforma Protestante: as cinco Solas", "Rm 1.17; Ef 2.8-9; Rm 11.36", "31/10 — Dia da Reforma Protestante", "Em 31 de outubro de 1517 Martinho Lutero afixou as 95 teses em Wittenberg. Cinco Solas: Sola Scriptura, Sola Gratia, Sola Fide, Solus Christus, Soli Deo Gloria."),
    "2027-11-05": ("story", "Calendário IPB", "Imprensa Evangélica", "", "05/11 — Circula pela primeira vez o Imprensa Evangélica", "Primeiro número em 5 de novembro de 1864, jornal fundado por Simonton."),
    "2027-11-11": ("post", "Calendário IPB", "Mulheres notáveis pelas boas obras", "At 9.36; Pv 31.30", "11/11 — Dia Nacional da SAF", ""),
    "2027-11-25": ("post", "Calendário IPB", "Em tudo, dai graças", "1Ts 5.18; Sl 103.2", "4ª quinta-feira de novembro — Dia Nacional de Ação de Graças · 25/11 — Dia Nacional da UPH", ""),
    "2027-11-30": ("post", "Calendário IPB", "Todo cristão é um teólogo", "Pv 9.10; 2Pe 3.18", "30/11 — Dia do Teólogo", ""),
    "2027-12-08": ("post", "Calendário IPB", "Eu e a minha casa serviremos ao Senhor", "Js 24.15; Dt 6.6-7", "08/12 — Dia Nacional da Família", ""),
    "2027-12-12": ("post", "Calendário IPB", "Dia da Bíblia: a palavra de nosso Deus permanece para sempre", "Is 40.8", "2º domingo de dezembro — Dia da Bíblia e Dia da Esposa do Pastor Presbiteriano", "Story extra: homenagem às esposas de pastores."),
    "2027-12-17": ("carrossel", "Calendário IPB", "Orem pelo seu pastor", "Jr 3.15; Ef 4.11-12; Hb 13.17", "17/12 — Dia do Pastor Presbiteriano", ""),
    "2027-12-25": ("post", "Calendário IPB", "Natal: ele salvará o seu povo dos pecados deles", "Mt 1.21; Is 9.6", "25/12 — Natal", ""),
    "2027-12-31": ("post", "Calendário IPB", "Até aqui nos ajudou o Senhor", "1Sm 7.12; Sl 90.1-2", "31/12 — Ano Novo", ""),
}

# ------------------------------------------------------- dezembro de 2026
DEZ_2026 = [
    ("2026-12-08", "post", "Apresentação", "Ide por todo o mundo e pregai o evangelho", "Mc 16.15", "", "Primeiro post: por que este perfil existe."),
    ("2026-12-10", "carrossel", "Breve Catecismo", "Para que você existe?", "BCW 1; 1Co 10.31; Sl 73.25", "", ""),
    ("2026-12-13", "post", "Calendário IPB", "Dia da Bíblia", "2Tm 3.16-17", "2º domingo de dezembro — Dia da Bíblia", ""),
    ("2026-12-15", "post", "Advento", "O Verbo se fez carne", "Jo 1.14", "", ""),
    ("2026-12-17", "carrossel", "Breve Catecismo", "Por que Jesus precisava ser Deus e homem?", "BCW 21; Hb 2.14-17", "", ""),
    ("2026-12-20", "reels", "Testemunho", "Eu era batizado e estava longe", "Lc 15.20; Mc 16.15", "", "Story extra: convite para o culto de Natal da IPB Bairro Universitário."),
    ("2026-12-22", "post", "Advento", "Vindo a plenitude do tempo", "Gl 4.4-5", "", ""),
    ("2026-12-24", "carrossel", "Natal", "O Natal não começa no presépio: de Gênesis a Belém", "Gn 3.15; Is 7.14; Mq 5.2; Lc 2.11", "", ""),
    ("2026-12-25", "post", "Natal", "Hoje vos nasceu o Salvador", "Lc 2.10-11", "25/12 — Natal", ""),
    ("2026-12-27", "post", "Ano novo", "Ensina-nos a contar os nossos dias", "Sl 90.12", "", ""),
    ("2026-12-29", "post", "Ano novo", "Até aqui nos ajudou o Senhor", "1Sm 7.12", "", ""),
    ("2026-12-31", "carrossel", "Breve Catecismo", "Como Deus faz você crescer em 2027: os meios de graça", "BCW 88; At 2.42", "31/12 — Ano Novo", ""),
]


def linha(d: date, formato, serie, tema, base, ocasiao="", notas=""):
    if d.weekday() == 3 and formato in ("carrossel", "post"):
        formato = "animacao"  # quinta: reels animado narrado (pedido do autor)
    return {"data": d.isoformat(), "dia": DIAS[d.weekday()], "formato": formato, "serie": serie,
            "tema": tema, "base": base, "ocasiao_ipb": ocasiao, "notas": notas}


def montar_2027() -> list[dict]:
    ter, qui, dpost, dreels = iter(TERCA), iter(QUINTA), iter(DOMINGO_POST), iter(DOMINGO_REELS)
    dom_alterna = 0
    linhas = []
    d = date(2027, 1, 1)
    while d.year == 2027:
        chave = d.isoformat()
        wd = d.weekday()
        if chave in IPB_2027:
            formato, serie, tema, base, ocasiao, notas = IPB_2027[chave]
            linhas.append(linha(d, formato, serie, tema, base, ocasiao, notas))
            # story em dia de postagem não toma o lugar da série
            if formato != "story" or wd not in (1, 3, 6):
                d += timedelta(days=1)
                continue
        if wd == 1:  # terça
            ref, tema = next(ter, ("", "Palavra da semana"))
            linhas.append(linha(d, "post", "Palavra da semana", tema, ref))
        elif wd == 3:  # quinta
            p, tema, refs = next(qui, ("", "Revisão do Catecismo", ""))
            linhas.append(linha(d, "carrossel", "Catecismo em 2027", tema, f"{p}; {refs}".strip("; ")))
        elif wd == 6:  # domingo
            if dom_alterna % 2 == 0:
                tema, ref = next(dpost, ("Dia do Senhor", "Sl 118.24"))
                linhas.append(linha(d, "post", "Quem é Deus? (BCW 4)", tema, ref))
            else:
                tema, ref = next(dreels, ("Dia do Senhor", "Sl 122.1"))
                linhas.append(linha(d, "reels", "Reels", tema, ref))
            dom_alterna += 1
        d += timedelta(days=1)
    return linhas


def montar_dez_2026() -> list[dict]:
    return [linha(date.fromisoformat(a), b, c, t, base, o, n) for a, b, c, t, base, o, n in DEZ_2026]


MESES = ["", "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho",
         "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"]


def markdown(titulo: str, linhas: list[dict]) -> str:
    out = [f"# {titulo}", "",
           "Gerado a partir do CSV de mesmo nome. Para mudar algo, edite o CSV e rode "
           "`python ferramentas/montar_calendario.py --so-markdown`.", "",
           "Datas em **negrito** vêm do Calendário Oficial de Datas Comemorativas da IPB.", ""]
    mes = None
    for l in linhas:
        m = int(l["data"][5:7])
        if m != mes:
            mes = m
            out += ["", f"## {MESES[m]}", "", "| Data | Formato | Série | Tema | Base |", "|---|---|---|---|---|"]
        dd = f'{l["dia"]} {l["data"][8:10]}/{l["data"][5:7]}'
        tema = f'**{l["tema"]}**' if l["ocasiao_ipb"] else l["tema"]
        if l["ocasiao_ipb"]:
            tema += f'<br><sub>{l["ocasiao_ipb"]}</sub>'
        out.append(f'| {dd} | {l["formato"]} | {l["serie"]} | {tema} | {l["base"]} |')
    return "\n".join(out) + "\n"


def ler_csv(caminho: Path) -> list[dict]:
    with caminho.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f, delimiter=";"))


def salvar(nome: str, titulo: str, linhas: list[dict], sobrescrever: bool, so_md: bool) -> None:
    PASTA.mkdir(exist_ok=True)
    arq_csv = PASTA / f"{nome}.csv"
    if so_md and arq_csv.exists():
        linhas = ler_csv(arq_csv)
    elif arq_csv.exists() and not sobrescrever:
        print("mantido (já existe):", arq_csv.relative_to(RAIZ))
        linhas = ler_csv(arq_csv)
    else:
        with arq_csv.open("w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=COLUNAS, delimiter=";")
            w.writeheader()
            w.writerows(linhas)
        print("ok", arq_csv.relative_to(RAIZ), f"({len(linhas)} entradas)")
    (PASTA / f"{nome}.md").write_text(markdown(titulo, linhas), encoding="utf-8")
    print("ok", (PASTA / f"{nome}.md").relative_to(RAIZ))


if __name__ == "__main__":
    sob = "--sobrescrever" in sys.argv
    so_md = "--so-markdown" in sys.argv
    salvar("2026-12", "Calendário — dezembro de 2026", montar_dez_2026(), sob, so_md)
    salvar("2027", "Calendário — 2027", montar_2027(), sob, so_md)
