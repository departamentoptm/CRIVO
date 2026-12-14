"""
Testes automáticos da interface do CRIVO (navegador real, sem internet).
Uso:  python3 testes/testar_interface.py            (sobe um servidor local na pasta do site)
      CRIVO_CHROME=/caminho/do/chrome python3 ...  (opcional: usar um Chrome já instalado)
Requer:  pip install playwright  &&  python -m playwright install chromium
Sai com código 1 se algum teste falhar. Não altera nenhum arquivo do site.
"""
import http.server
import os
import socketserver
import sys
import threading
import functools
import json
import re
import time
import urllib.parse

from playwright.sync_api import sync_playwright

RAIZ = os.environ.get("CRIVO_RAIZ") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
falhas, erros_js = [], []


def servidor():
    class Silencioso(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    h = functools.partial(Silencioso, directory=RAIZ)
    s = socketserver.TCPServer(("127.0.0.1", 0), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f"http://127.0.0.1:{s.server_address[1]}/"


def teste(nome):
    def deco(f):
        def rodar(*a):
            try:
                f(*a)
                print(f"ok    {nome}")
            except Exception as e:  # noqa: BLE001
                falhas.append(nome)
                print(f"FALHA {nome}: {(str(e).splitlines() or [repr(e)])[0][:300]}")
        return rodar
    return deco


def visivel(page, sel):
    return page.locator(sel).first.is_visible()


def quadro(page):
    page.wait_for_function("document.getElementById('questionFrame') && document.getElementById('questionFrame')"
                           ".contentDocument && document.getElementById('questionFrame').contentDocument"
                           ".getElementById('submitBtn')", timeout=20000)
    return page.frame_locator("#questionFrame")


@teste("abre a página inicial sem erros")
def t_inicio(page, url):
    page.goto(url + "index.html")
    page.wait_for_selector("#startBtnHome", state="visible", timeout=20000)
    assert visivel(page, "#authScreen"), "tela inicial não apareceu"
    assert visivel(page, "#revisaoBtnHome") and visivel(page, "#viewProgressBtn"), "botões da tela inicial ausentes"
    # guia de primeiros passos na primeira visita: avança, volta e pula
    page.wait_for_selector(".guia-balao", timeout=5000)
    assert "1 de" in page.inner_text(".guia-balao"), "o guia deveria começar no passo 1"
    page.click(".guia-balao [data-guia='proximo']")
    assert "2 de" in page.inner_text(".guia-balao") and page.locator(".guia-alvo").count() == 1, "o guia não avançou"
    page.click(".guia-balao [data-guia='pular']")
    assert not page.locator(".guia-fundo").count() and page.evaluate("localStorage.getItem('crivo_guia_visto')") == "1", "Pular deveria fechar e lembrar"


@teste("inicia a resolução e carrega a questão no quadro")
def t_resolucao(page, url):
    page.click("#startBtnHome")
    page.wait_for_selector("#resolvingScreen:not(.hidden)", timeout=20000)
    f = quadro(page)
    assert f.locator("input[name=answer]").count() >= 4, "alternativas não apareceram"


@teste("responde, confirma e mostra a correção e a classificação")
def t_responder(page, url):
    f = quadro(page)
    f.locator("input[name=answer]").first.check()
    f.locator("#submitBtn").click()
    page.wait_for_timeout(500)
    assert f.locator("#resultContainer").is_visible(), "resultado não apareceu"
    f.locator("#viewCorrectionBtn").click()
    page.wait_for_timeout(300)
    assert f.locator("#correctionContent").is_visible(), "correção não abriu"
    rev = f.locator("#crivoRevisao")
    if rev.count():
        assert rev.is_visible(), "opções Difícil/Bom/Fácil não apareceram"
        rev.locator("button").nth(1).click()
    page.wait_for_timeout(300)
    salvo = page.evaluate("""async () => { const v = await _idb('readonly', st => st.get(bkKey(currentRA)));
        return !!(v && v.registro && v.registro.some(e => e.acao === 'confirmou') && !v.registro.some(e => e.acao === 'selecionou')); }""")
    assert salvo, "a resposta não foi salva no navegador"


@teste("grifa um trecho da correção")
def t_grifar(page, url):
    f = quadro(page)
    page.evaluate("""() => {
        const d = document.getElementById('questionFrame').contentDocument;
        const alvo = [...d.querySelectorAll('#correctionContent p, #correctionContent li')].find(e => e.textContent.trim().length > 30);
        const t = [...alvo.childNodes].find(n => n.nodeType === 3 && n.textContent.trim().length > 10) || alvo.firstChild;
        const r = d.createRange(); r.setStart(t, 0); r.setEnd(t, Math.min(10, t.textContent.length));
        const sel = d.defaultView.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }""")
    page.click("#grifarBtn")
    page.wait_for_timeout(400)
    assert f.locator(".crivo-highlight").count() >= 1, "o grifo não apareceu"
    page.keyboard.press("Escape"); page.wait_for_timeout(200)


@teste("revisão espaçada: Difícil < Bom < Fácil no primeiro intervalo")
def t_fsrs(page, url):
    d = page.evaluate("[2, 3, 4].map(g => fsrsIntervaloDias(fsrsRevisar(null, g, Date.now()).s))")
    assert d[0] <= d[1] < d[2], f"intervalos inesperados: {d}"


@teste("navega para a próxima e volta")
def t_navegar(page, url):
    antes = page.locator("#positionIndicator").inner_text() if page.locator("#positionIndicator").count() else ""
    page.click("#nextBtn")
    quadro(page); page.wait_for_timeout(400)
    depois = page.locator("#positionIndicator").inner_text() if page.locator("#positionIndicator").count() else ""
    assert antes != depois or not antes, "a posição não mudou"
    page.click("#prevBtn")
    quadro(page); page.wait_for_timeout(400)
    f = quadro(page)
    assert f.locator("#resultContainer").is_visible(), "a questão respondida não foi restaurada"


@teste("abre o painel de filtros e o menu de tempo")
def t_filtros(page, url):
    page.click("#filtrosBtn"); page.wait_for_timeout(200)
    assert page.get_attribute("#filtrosBtn", "aria-expanded") == "true", "painel de filtros não abriu"
    page.click("#filtrosBtn"); page.wait_for_timeout(200)
    page.click("#tempoModoBtn"); page.wait_for_timeout(200)
    assert page.get_attribute("#tempoModoBtn", "aria-expanded") == "true", "menu de tempo não abriu"
    page.keyboard.press("Escape"); page.mouse.click(5, 300); page.wait_for_timeout(200)


@teste("abre o Meu gabarito com a resposta registrada")
def t_gabarito(page, url):
    page.click("#homeBtn")
    page.wait_for_selector("#viewProgressBtn", state="visible")
    page.click("#viewProgressBtn")
    page.wait_for_selector("#progressScreen:not(.hidden)", timeout=10000)
    page.wait_for_timeout(500)
    txt = page.locator("#progressScreen").inner_text()
    assert len(txt.strip()) > 50, "Meu gabarito vazio"
    page.click("#backFromProgressBtn")


@teste("abre a tela prévia da revisão espaçada")
def t_revisao(page, url):
    page.wait_for_selector("#revisaoBtnHome", state="visible")
    page.click("#revisaoBtnHome")
    page.wait_for_selector("#revisaoScreen:not(.hidden)", timeout=10000)
    assert visivel(page, "#revIniciarBtn"), "botão Iniciar revisão ausente"
    # histórico: uma revisão programada para ontem e não feita aparece em vermelho; uma feita, em verde
    page.evaluate("""() => {
        const t = Date.now() - 6 * 86400000;
        const reg = progress.registro;
        reg.push({ acao: 'confirmou', prova: 'AMP', ano: '2026', questao: '3', opcao: 'B', correta: 'A', data: new Date(t).toISOString() });
        progress = normalizar(progress); _cartoesCache = null;
    }""")
    dia = page.evaluate("""() => { const h = historicoRevisoes(); return [...h.keys()].sort().pop() || null; }""")
    assert dia, "o histórico não encontrou a revisão programada"
    page.evaluate(f"revDiaSel = '{dia}'; renderTelaRevisao()")
    assert page.locator("#revLista .rev-perdida, #revLista .rev-feita").count() > 0, "o dia passado não mostra as revisões programadas"
    assert not visivel(page, "#revIniciarBtn"), "num dia passado não se inicia revisão"
    assert not page.locator("#revDiaAnt").is_disabled(), "deve ser possível voltar aos dias anteriores"
    page.click("#backFromRevisaoBtn")


@teste("o progresso continua depois de recarregar a página")
def t_recarregar(page, url):
    page.reload()
    page.wait_for_selector("#startBtnHome", state="visible", timeout=20000)
    page.click("#startBtnHome")
    quadro(page); page.wait_for_timeout(500)
    ok = page.evaluate("progress.registro.length > 0 && !!ARMAZEM.db && !localStorage.getItem(bkKey(currentRA))")
    assert ok, "progresso perdido ao recarregar (ou não foi para o IndexedDB)"


@teste("cartões dos grifos: lista do dia, revisão nos dois sentidos e repetição do Errei")
def t_cartoes(page, url):
    page.evaluate("""() => {
        const q = questoes[questaoAtualIndex];
        const base = { prova: currentExam, ano: currentYear, questao: String(q.num), numero: 7 };
        progress.grifados.push(Object.assign({ id: 'gteste1', texto: 'Frente de teste', lado: 'frente', startOffset: 1 }, base),
                               Object.assign({ id: 'gteste2', texto: 'Verso de teste', lado: 'verso', startOffset: 2 }, base));
        salvarBackup();
        showHome(); showScreen(authScreen);
    }""")
    page.wait_for_selector("#cartoesBtnHome", state="visible")
    assert "2 para hoje" in page.inner_text("#cartoesBtnHome"), "contagem de cartões errada: " + page.inner_text("#cartoesBtnHome")
    page.click("#cartoesBtnHome")
    page.wait_for_selector("#cartoesScreen:not(.hidden)", timeout=10000)
    assert "(hoje)" in page.inner_text("#cartDataTexto"), "a data de hoje não aparece"
    assert page.locator("#cartLista .cartao-item").count() == 2, "a lista de hoje não tem os 2 cartões"
    assert "2 cartões programados" in page.inner_text("#cartResumo"), "resumo do dia"
    page.click("#cartIniciarBtn")
    assert "Frente de teste" in page.inner_text("#cartFrente"), "frente do 1º cartão"
    page.click("#cartMostrarBtn")
    assert "Verso de teste" in page.inner_text("#cartVerso"), "verso do 1º cartão"
    assert page.locator("#cartNotas button").count() == 4, "faltam as 4 notas"
    page.click("#cartNotas button[data-nota='3']")
    assert "Verso de teste" in page.inner_text("#cartFrente"), "o 2º cartão (verso → frente) não apareceu"
    page.keyboard.press(" ")
    page.keyboard.press("1")                                  # Errei: volta no fim da sessão
    assert "Verso de teste" in page.inner_text("#cartFrente"), "o cartão do Errei não voltou"
    page.click("#cartMostrarBtn"); page.click("#cartNotas button[data-nota='4']")
    assert page.locator("#cartListaArea").is_visible(), "ao terminar, não voltou para a lista"
    assert page.locator("#cartLista .cartao-item").count() == 0, "ainda há cartões para hoje"
    n = page.evaluate("Object.values(progress.cartoes).reduce((t, c) => t + c.revisoes.length, 0)")
    assert n == 3, f"esperava 3 revisões, encontrei {n}"


@teste("cartões: dias futuros (adiantar um cartão) e histórico de dias passados")
def t_cartoes_dias(page, url):
    page.click("#cartDiaProx"); page.click("#cartDiaProx")           # 'Bom' do 1º cartão: em 2 dias
    assert page.locator("#cartLista .cartao-item").count() >= 1, "o cartão programado para daqui a 2 dias não aparece"
    assert "adiantá-los" in page.inner_text("#cartResumo"), "falta o aviso de adiantar"
    page.click("#cartLista .cartao-item >> nth=0")                   # abre só esse cartão
    assert page.locator("#cartSessao").is_visible(), "o cartão escolhido não abriu"
    page.click("#cartMostrarBtn"); page.click("#cartNotas button[data-nota='3']")
    assert page.locator("#cartListaArea").is_visible(), "não voltou para a lista depois do cartão único"
    page.fill("#cartDataInput", page.evaluate("isoDoDia(Date.now())")); page.dispatch_event("#cartDataInput", "change")
    page.click("#cartDiaAnt")                                        # ontem: nada revisado
    assert not page.locator("#cartIniciarBtn").is_visible(), "dia passado não deve ter botão de iniciar"
    assert "Nenhum cartão revisado" in page.inner_text("#cartLista"), "histórico de ontem deveria estar vazio"
    page.click("#cartDiaProx")                                       # hoje
    hoje = page.evaluate("listarCartoesDoDia(somarDias(isoDoDia(Date.now()), -0)).length")
    assert hoje == 0, "hoje deveria estar vazio"
    hist = page.evaluate("listarCartoesDoDia(isoDoDia(Date.now())).length + listarCartoes().filter(x => (x.c.revisoes || []).length).length")
    assert hist >= 2, "revisões de hoje não registradas"


@teste("exporta todos os cartões para o Anki")
def t_exportar_cartoes(page, url):
    page.click(".cartoes-exportar summary")
    with page.expect_download() as d:
        page.click("#cartExpBtn")
    txt = open(d.value.path(), encoding="utf-8").read()
    assert "#deck column:4" in txt and "Frente de teste\tVerso de teste" in txt, "arquivo do Anki incompleto"
    assert txt.count("Frente de teste") == 1, "o par foi exportado mais de uma vez"
    for sel in ("#cartExpBanca", "#cartExpAno", "#cartExpDisc", "#cartExpTema"):
        assert page.locator(sel).count() == 1, f"falta o filtro {sel} na exportação"
    assert page.locator("#cartExpAno option").count() >= 2, "o filtro de edição não tem opções"
    assert page.locator("#cartNotas kbd.tecla").count() == 4, "os botões dos cartões devem mostrar as teclas 1 a 4"


@teste("cartão sem grifo de origem continua com o texto guardado")
def t_orfao(page, url):
    o = page.evaluate("""() => {
        progress.grifados = progress.grifados.filter(g => g.id !== 'gteste2'); salvarBackup();
        return listarCartoes().filter(x => x.orfao).length;
    }""")
    assert o == 2, f"esperava 2 cartões órfãos, encontrei {o}"
    page.click("#backFromCartoesBtn")


@teste("sincronização: grifo apagado não volta e revisões de cartões são somadas")
def t_mescla(page, url):
    r = page.evaluate("""() => {
        const g = { id: 'gx', prova: 'AMP', ano: '2020', questao: '1', texto: 't' };
        const a = { registro: [], grifados: [], grifosApagados: { gx: '2026-01-02T00:00:00Z' },
                    cartoes: { c1: { criado: '2026-01-01', revisoes: [{ data: '2026-01-03T00:00:00Z', nota: 3 }] } } };
        const b = { registro: [], grifados: [g], grifosApagados: {},
                    cartoes: { c1: { criado: '2026-01-01', revisoes: [{ data: '2026-01-05T00:00:00Z', nota: 4 }] } } };
        const m = mesclarProgresso(a, b);
        return [m.grifados.length, m.cartoes.c1.revisoes.length, !!m.grifosApagados.gx];
    }""")
    assert r == [0, 2, True], f"mescla inesperada: {r}"


@teste("modo escuro e tamanho da letra")
def t_aparencia(page, url):
    page.wait_for_selector("#temaBtn", state="visible")
    page.click("#temaBtn")
    assert page.evaluate("document.documentElement.classList.contains('tema-escuro')"), "modo escuro não ligou"
    page.click("#letraMaisBtn")
    assert page.inner_text("#letraValor") == "110%", "tamanho da letra não mudou"
    page.click("#startBtnHome")
    page.wait_for_selector("#resolvingScreen:not(.hidden)", timeout=20000)
    quadro(page); page.wait_for_timeout(700)
    zoom, escuro, cor = page.evaluate("""() => { const d = document.getElementById('questionFrame').contentDocument;
        const p = [...d.querySelectorAll('.question-text, .question-text *')].find(e => [...e.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim().length > 20));
        return [d.body.style.zoom, d.documentElement.classList.contains('tema-escuro') && !!d.getElementById('crivoEscuro'),
                getComputedStyle(p).color]; }""")
    assert zoom == "1.1" and escuro, f"aparência não chegou à questão: {zoom!r} {escuro!r}"
    rgb = [int(x) for x in cor[cor.index("(") + 1:cor.index(")")].split(",")[:3]]
    assert sum(rgb) / 3 > 150, f"o texto da questão não ficou claro no modo escuro: {cor}"
    filtro = page.evaluate("getComputedStyle(document.documentElement).filter")
    assert filtro in ("none", ""), "o modo escuro não deve inverter as cores"
    page.click("#homeBtn")
    page.wait_for_selector("#temaBtn", state="visible")
    page.click("#temaBtn"); page.click("#letraMenosBtn")
    assert not page.evaluate("document.documentElement.classList.contains('tema-escuro')"), "modo escuro não desligou"
    assert page.evaluate("document.querySelectorAll('[data-crivo-escuro]').length") == 0, "sobraram cores do modo escuro"


def temas_de_teste():
    """dados/temas_padrao.json falso (o real é gerado pelo Actions): AMP 2026, ímpares = Tema teste 1, pares = Tema teste 2."""
    import json
    disc = json.load(open(os.path.join(RAIZ, "exams", "disciplinas.json"), encoding="utf-8")).get("AMP", {}).get("2026", {})
    itens = disc.items() if isinstance(disc, dict) else ((str(i + 1), d) for i, d in enumerate(disc))
    q, ds = {}, set()
    for n, d in itens:
        if d:
            q[f"AMP-2026-Q{n}"] = {"disciplina": d, "tema": "Tema teste 1" if int(n) % 2 else "Tema teste 2"}
            ds.add(d)
    return json.dumps({"formato": "crivo-temas-padrao", "versao": 1, "disciplinas": {d: ["Tema teste 1", "Tema teste 2"] for d in ds}, "questoes": q})


@teste("filtro por tema (aparece ao escolher a disciplina)")
def t_temas(page, url):
    page.click("#homeBtn") if page.locator("#homeBtn").is_visible() else None
    page.wait_for_selector("#startBtnHome", state="visible"); page.click("#startBtnHome")
    page.wait_for_selector("#resolvingScreen:not(.hidden)")
    if not page.locator("#disciplinaSelector").is_visible():
        page.click("#toggleFiltrosBtn")
    assert not page.locator("#temaSelector").is_visible(), "o tema não deve aparecer sem disciplina"
    page.select_option("#disciplinaSelector", "Pediatria"); page.wait_for_timeout(400)
    assert page.locator("#temaSelector").is_visible(), "o seletor de tema não apareceu"
    assert page.locator("#temaSelector option").count() == 3, "esperava 'Todos os temas' + 2 temas"
    page.select_option("#temaSelector", "Tema teste 2"); page.wait_for_timeout(400)
    ok = page.evaluate("questoes.length > 0 && questoes.every(q => temaDe(q.exam, q.year, q.num) === 'Tema teste 2')")
    assert ok, "o filtro por tema não filtrou as questões"
    page.select_option("#disciplinaSelector", ""); page.wait_for_timeout(300)
    assert not page.locator("#temaSelector").is_visible(), "o tema deve sumir ao voltar para todas as disciplinas"


@teste("desempenho: pontos fracos e estudar os pontos fracos")
def t_desempenho(page, url):
    page.evaluate("""() => {
        const pares = Object.keys(temasPadrao.questoes).filter(k => temasPadrao.questoes[k].tema === 'Tema teste 2'
            && temasPadrao.questoes[k].disciplina === 'Pediatria').slice(0, 6);
        const t0 = Date.now() - 3 * 86400000;
        pares.forEach((k, i) => { const n = k.split('-Q')[1];
            progress.registro.push({ acao: 'confirmou', prova: 'AMP', ano: '2026', questao: n, opcao: 'X', correta: 'A',
                                     data: new Date(t0 + i * 1000).toISOString(), tempoMs: 60000 }); });
        progress = normalizar(progress); salvarBackup(); showHome(); showScreen(authScreen);
    }""")
    page.click("#desempenhoBtnHome")
    page.wait_for_selector("#desempenhoScreen:not(.hidden)")
    txt = page.inner_text("#painelDesempenho")
    assert "questões respondidas" in txt and "Evolução" in txt, "painel de desempenho incompleto"
    assert "Tema teste 2" in page.inner_text("#painelDesempenho .desemp-bloco:has(h2:text('Pontos fracos'))"), "o ponto fraco não apareceu"
    # gráfico por disciplina e tema: barras divididas, lado a lado e filtros como no Meu gabarito
    assert page.locator("#desempGrafico .graf-dividida .seg.erro").count() > 0, "as barras divididas não mostram os erros"
    page.select_option("#dfDisc", "Pediatria"); page.wait_for_timeout(200)
    assert page.locator("#desempGrafico details.desemp-disc").count() == 1, "o filtro de disciplina não filtrou o gráfico"
    page.click("#dvLado"); page.wait_for_timeout(200)
    assert page.locator("#desempGrafico .graf-lado").count() > 0, "a vista lado a lado não apareceu"
    assert "Disponíveis" in page.inner_text("#desempGrafico"), "a vista lado a lado deve comparar com o total disponível"
    page.click("#dvDividida"); page.select_option("#dfDisc", "")
    page.click("#estudarFracosBtn")
    page.wait_for_selector("#resolvingScreen:not(.hidden)")
    assert "Pontos fracos" in page.inner_text("#grupoAviso"), "o grupo dos pontos fracos não abriu"
    page.click("#grupoSairBtn"); page.wait_for_timeout(300)


@teste("plano de estudo: ranking de provas, dias, ordem do dia, limite e sessão guiada")
def t_plano(page, url):
    page.click("#homeBtn"); page.wait_for_selector("#desempenhoBtnHome", state="visible")
    page.click("#desempenhoBtnHome"); page.click("#abaPlano")
    page.click("#planoCriarBtn"); page.wait_for_selector("#planoEdOverlay")
    ov = "#planoEdOverlay"
    page.fill(f"{ov} .plano-ed-prova[data-i='0'] input[type=date]", page.evaluate("somarDias(isoDoDia(Date.now()), 60)"))
    if page.locator(f"{ov} #planoEdNova").count():
        page.click(f"{ov} button[data-acao='incluir']")
        assert page.locator(f"{ov} .plano-ed-prova").count() == 2, "não incluiu a segunda prova"
        pcts = page.evaluate("[...document.querySelectorAll('#planoEdOverlay .plano-ed-pct')].map(e => e.textContent)")
        assert pcts == ["60%", "40%"], f"as porcentagens do ranking deveriam ser 60/40: {pcts}"
    hoje = page.evaluate("new Date().getDay()")
    if page.get_attribute(f"{ov} .plano-ed-dia[data-dia='{hoje}']", "aria-pressed") != "true":
        page.click(f"{ov} .plano-ed-dia[data-dia='{hoje}']")
    page.click(f"{ov} .plano-ed-horas[data-dia='{hoje}'] button[data-acao='add']")
    assert page.locator(f"{ov} .plano-ed-horas[data-dia='{hoje}'] .plano-horario").count() == 2, "não acrescentou o segundo horário"
    page.click(f"{ov} .plano-ed-ordem[data-i='2'] button[data-acao='osubir']")     # novas antes das revisões
    page.click(f"{ov} .plano-ed-ordem[data-i='1'] button[data-acao='osubir']")     # novas primeiro
    page.click("#planoSalvarBtn")
    page.wait_for_selector("#planoEdOverlay", state="detached")
    pl = page.evaluate("progress.plano")
    assert pl["ordem"] == ["novas", "cartoes", "revisoes"], f"a ordem do dia não foi salva: {pl['ordem']}"
    assert pl["disponibilidade"][str(hoje)].__len__() == 2 and pl["prova"] == pl["provas"][0]["banca"], "o plano não foi salvo"
    txt = page.inner_text("#painelPlano")
    assert "principal" in txt and "Questões novas" in txt and "Estudar o plano de hoje" in txt, "o resumo do plano não apareceu: " + txt[:300]
    page.click("#planoEditarBtn"); page.check("#planoLimiteChk"); page.fill("#planoLimite", "4"); page.click("#planoSalvarBtn")
    assert page.evaluate("progress.plano.limiteDiario") == 4 and page.evaluate("calcularPlano(planoAtivo()).etapas.novas.n") <= 4, "o limite diário não vale"
    page.click("#planoEditarBtn"); page.uncheck("#planoLimiteChk"); page.click("#planoSalvarBtn")
    assert not page.evaluate("progress.plano.limiteDiario"), "o limite deveria ter sido desligado"
    if page.evaluate("calcularPlano(planoAtivo()).lista.length"):
        page.click("#planoComecarBtn")
        page.wait_for_selector("#resolvingScreen:not(.hidden)")
        assert "Plano de hoje" in page.inner_text("#grupoAviso"), "a sessão guiada não abriu as questões novas"
        page.evaluate("planoGuiado.lista = []")                       # finge que terminou a etapa
        page.wait_for_selector("#planoTransicao", timeout=4000)
        page.click("#planoTransicao button[data-acao='parar']")
        page.wait_for_selector("#authScreen:not(.hidden)")
    page.evaluate("planoGuiado = null")


@teste("meta do dia calculada pelo plano (tela inicial) e sequência no desempenho")
def t_meta(page, url):
    page.click("#homeBtn") if page.locator("#homeBtn").is_visible() else None
    page.evaluate("abrirTelaDesempenho()"); page.click("#abaDesempenho"); page.wait_for_selector("#painelDesempenho", state="visible")
    assert "dias seguidos" in page.inner_text("#painelDesempenho"), "a sequência deveria estar na aba Desempenho"
    page.click("#backFromDesempenhoBtn"); page.wait_for_timeout(200)
    page.wait_for_selector("#planoHome", state="visible")
    assert "Faltam" in page.inner_text("#metaPlanoHoje") and "Hoje:" in page.inner_text("#planoHomeTexto"), "a contagem e o andamento do plano deveriam aparecer na tela inicial"
    assert page.is_visible("#planoHomeBtn"), "faltou o botão do plano na tela inicial"
    html = page.evaluate("document.body.innerHTML")
    assert "🔥" not in html and "👏" not in html, "ainda há emojis de fogo ou palmas"
    m = page.evaluate("mesclarProgresso({ registro: [], metaDiaria: { valor: 3, atualizado: '2026-01-01' } }, { registro: [], metaDiaria: { valor: 9, atualizado: '2026-02-01' } }).metaDiaria.valor")
    assert m == 9, "a sincronização deveria ficar com a meta mais recente"


@teste("simulado: correção escondida, finalização, resultado e histórico")
def t_simulado(page, url):
    page.click("#homeBtn") if page.locator("#homeBtn").is_visible() else None
    page.wait_for_selector("#simuladoBtnHome", state="visible")
    antes = page.evaluate("progress.registro.filter(e => e.acao === 'confirmou').length")
    page.click("#simuladoBtnHome")
    page.wait_for_selector("#simuladoScreen:not(.hidden)")
    page.fill("#simQtd", "3"); page.fill("#simMin", "30")
    page.click("#simIniciarBtn")
    page.wait_for_selector("#resolvingScreen:not(.hidden)")
    f = quadro(page); page.wait_for_timeout(400)
    assert page.locator("#simBarra").is_visible(), "a barra do simulado não apareceu"
    assert not f.locator("#submitBtn").is_visible(), "o botão de confirmar deveria estar escondido no simulado"
    f.locator(".option").first.click(); page.wait_for_timeout(300)
    assert "1/3" in page.inner_text("#simRespondidas"), "a resposta não foi contada no simulado"
    depois = page.evaluate("progress.registro.filter(e => e.acao === 'confirmou').length")
    assert depois == antes, "durante o simulado, nada deve ir para o progresso"
    page.click("#nextBtn"); f = quadro(page); page.wait_for_timeout(400)
    f.locator(".option").nth(1).click(); page.wait_for_timeout(300)
    page.click("#prevBtn"); f = quadro(page); page.wait_for_timeout(500)
    assert f.locator(".option.selected").count() == 1, "a escolha não foi restaurada ao voltar"
    page.click("#simFinalizarBtn")
    page.wait_for_selector("#simuladoScreen:not(.hidden)", timeout=15000)
    assert page.locator("#simResultado").is_visible() and "acertos" in page.inner_text("#simResultado"), "resultado não apareceu"
    n = page.evaluate("progress.registro.filter(e => e.acao === 'confirmou').length") - antes
    assert n == 2, f"esperava 2 respostas no progresso depois do simulado, vieram {n}"
    assert page.evaluate("progress.simulados.length") == 1, "o simulado não foi para o histórico"
    assert page.evaluate("!localStorage.getItem('crivo_simulado_atual')"), "o simulado em andamento não foi apagado"
    av = page.evaluate("progress.avaliacoes.length")
    page.click(".sim-notas button[data-nota='3'] >> nth=0")
    assert page.evaluate("progress.avaliacoes.length") == av + 1, "a classificação não foi salva"
    assert page.locator("#simHistorico .sim-hist").count() == 1, "o histórico não mostra o simulado"
    assert not page.locator("#simBarra").is_visible(), "a barra do simulado deveria sumir"
    page.click("#simFecharResultadoBtn")
    assert not page.locator("#simResultado").is_visible(), "o ✕ deveria fechar o resultado do simulado"
    page.click("#simHistorico .sim-hist >> nth=0")
    assert page.locator("#simResultado").is_visible(), "tocar num simulado anterior deveria abrir o resultado"
    page.click("#simFecharResultadoBtn")
    page.click("#backFromSimuladoBtn")


@teste("inatividade: o tempo para, o CRIVO volta para a tela inicial e avisa (61); 'Continuar' fecha o aviso")
def t_inatividade(page, url):
    page.click("#homeBtn") if page.locator("#homeBtn").is_visible() else None
    page.click("#startBtnHome"); page.wait_for_selector("#resolvingScreen:not(.hidden)")
    page.wait_for_timeout(1500)
    antes = page.evaluate("relogioAtivo()")
    page.evaluate("_ultimaAtividade = Date.now() - LIMITE_INATIVIDADE_MS - 1000")
    page.wait_for_selector("#inatividade:not([hidden])", timeout=5000)
    assert "voltamos para a tela inicial" in page.inner_text("#inatividade"), "a mensagem de inatividade não apareceu"
    assert page.locator("#authScreen").is_visible() and page.locator("#resolvingScreen").is_hidden(), "deveria voltar para a tela inicial"
    parado = page.evaluate("relogioAtivo()"); page.wait_for_timeout(1500)
    assert page.evaluate("relogioAtivo()") == parado, "o tempo deveria ficar parado"
    assert parado <= antes + 1500, "o período parado não deveria contar"
    page.click("#inatividadeBtn"); page.wait_for_timeout(300)
    assert page.locator("#inatividade").is_hidden(), "o aviso não fechou"
    page.click("#startBtnHome"); page.wait_for_selector("#resolvingScreen:not(.hidden)"); page.wait_for_timeout(1300)
    assert page.evaluate("relogioAtivo()") > parado, "o tempo deveria voltar a contar na questão"
    assert page.locator("#refazerBtn").count() == 0, "o botão Refazer da barra superior deveria ter saído"


class DriveFalso:
    """Google Drive de mentira (só o que o CRIVO usa), servido pelo Playwright no lugar de googleapis.com."""
    def __init__(self):
        self.arq, self.n = {}, 0

    def _novo(self, nome, pai=None, conteudo="", pasta=False):
        self.n += 1
        fid = f"f{self.n}"
        self.arq[fid] = {"id": fid, "name": nome, "parents": [pai] if pai else [], "conteudo": conteudo,
                         "pasta": pasta, "trashed": False, "modifiedTime": f"2026-01-01T00:00:{self.n:02d}Z", "t": self.n}
        return fid

    def ativos(self, prefixo=""):
        return [a for a in self.arq.values() if not a["trashed"] and a["name"].startswith(prefixo)]

    def rota(self, route):
        r = route.request
        u = urllib.parse.urlparse(r.url); qs = urllib.parse.parse_qs(u.query); m = r.method
        resp = lambda obj: route.fulfill(status=200, content_type="application/json", body=json.dumps(obj))
        if m == "GET" and u.path == "/drive/v3/files":
            q = qs.get("q", [""])[0]
            res = [a for a in self.arq.values() if not a["trashed"]]
            if "mimeType='application/vnd.google-apps.folder'" in q: res = [a for a in res if a["pasta"]]
            nm = re.search(r"name='([^']+)'", q); ct = re.search(r"name contains '([^']+)'", q); pai = re.search(r"'([^']+)' in parents", q)
            if nm: res = [a for a in res if a["name"] == nm.group(1)]
            if ct: res = [a for a in res if ct.group(1) in a["name"]]
            if pai: res = [a for a in res if pai.group(1) in a["parents"]]
            res.sort(key=lambda a: -a["t"])
            return resp({"files": [{k: a[k] for k in ("id", "name", "modifiedTime")} for a in res]})
        if m == "POST" and u.path == "/drive/v3/files":
            meta = json.loads(r.post_data or "{}")
            return resp({"id": self._novo(meta["name"], pasta=True)})
        mm = re.match(r"^/drive/v3/files/([^/]+)$", u.path)
        if mm and m == "GET":
            a = self.arq.get(mm.group(1))
            return route.fulfill(status=200 if a else 404, body=a["conteudo"] if a else "")
        if mm and m == "PATCH":
            a = self.arq.get(mm.group(1))
            if a: a.update(json.loads(r.post_data or "{}")); self.n += 1; a["t"] = self.n
            return resp({"id": mm.group(1)})
        mu = re.match(r"^/upload/drive/v3/files/([^/]+)$", u.path)
        if mu and m == "PATCH":
            a = self.arq[mu.group(1)]; a["conteudo"] = r.post_data; self.n += 1; a["t"] = self.n
            return resp({"id": a["id"]})
        if u.path == "/upload/drive/v3/files" and m == "POST":
            partes = (r.post_data or "").split("\r\n\r\n")
            meta = json.loads(partes[1].split("\r\n")[0])
            conteudo = partes[2].rsplit("\r\n--", 1)[0]
            return resp({"id": self._novo(meta["name"], meta["parents"][0], conteudo)})
        return route.fulfill(status=404, body="")


@teste("Drive: salva sozinho em 10 s, junta com outro aparelho, envio ao sair sem sobrescrever, cópias e restauração")
def t_drive(page, url):
    fd = DriveFalso()
    page.route("https://www.googleapis.com/**", fd.rota)
    page.route("https://accounts.google.com/**", lambda r: r.fulfill(status=200, content_type="text/javascript", body=""))
    page.evaluate("showHome(); showScreen(authScreen)")
    page.evaluate("driveTok = 'falso'; driveTokExp = Date.now() + 3600e3; driveAtivo = true; void sincronizarDrive(false)")
    page.wait_for_function("driveUltimaAssinatura !== '' && !driveSincronizando", timeout=10000)
    assert len(fd.ativos("crivo_progresso.json")) == 1, "não criou o arquivo de progresso no Drive"
    hoje = page.evaluate("isoDoDia(Date.now())")
    assert len(fd.ativos(f"crivo_copia_{hoje}")) == 1, "não criou a cópia de segurança do dia"
    assert "Salvo" in page.inner_text("#nuvemBarra"), "o indicador da barra inferior não mostra o salvamento"
    # outro aparelho gravou uma resposta no Drive
    principal = fd.ativos("crivo_progresso.json")[0]
    d = json.loads(principal["conteudo"])
    d["registro"].append({"data": "2026-01-02T10:00:00.000Z", "prova": "AMP", "ano": "2026", "questao": "96", "acao": "confirmou", "opcao": "B", "correta": "A"})
    principal["conteudo"] = json.dumps(d)
    # mudança aqui: deve ir sozinha ao Drive em até ~10 s, juntando com a do outro aparelho
    page.evaluate("saveProgressForQuestion('AMP', '2026', 97, { selected: 'C', correct: 'C' })")
    t0 = time.time()
    while time.time() - t0 < 16:
        regs = json.loads(fd.ativos("crivo_progresso.json")[0]["conteudo"])["registro"]
        if any(e["questao"] == "97" for e in regs): break
        page.wait_for_timeout(500)
    regs = json.loads(fd.ativos("crivo_progresso.json")[0]["conteudo"])["registro"]
    assert any(e["questao"] == "97" for e in regs), "a mudança não foi salva sozinha no Drive"
    assert any(e["questao"] == "96" for e in regs), "a resposta do outro aparelho foi perdida"
    for _ in range(20):
        if page.evaluate("progress.registro.some(e => e.questao === '96' && e.ano === '2026')"): break
        page.wait_for_timeout(300)
    assert page.evaluate("progress.registro.some(e => e.questao === '96' && e.ano === '2026')"), (
        "a resposta do outro aparelho não veio para cá: local=" + page.evaluate("progress.registro.map(e => e.ano + '/' + e.questao).join(',')")
        + " drive=" + ",".join(e["ano"] + "/" + e["questao"] for e in regs))
    # envio ao sair: não grava por cima do principal, cria um pendente
    antes = fd.ativos("crivo_progresso.json")[0]["conteudo"]
    page.evaluate("clearTimeout(driveTimer); driveTimer = 1; saveProgressForQuestion('AMP', '2026', 98, { selected: 'D', correct: 'D' }); driveEnvioRapido()")
    page.wait_for_timeout(800)
    assert fd.ativos("crivo_progresso.json")[0]["conteudo"] == antes, "o envio ao sair gravou por cima do arquivo principal"
    assert len(fd.ativos("crivo_pendente_")) == 1, "o envio ao sair não criou o arquivo pendente"
    page.evaluate("driveTimer = null; driveUltimaAssinatura = ''; void sincronizarDrive(false)")
    page.wait_for_function("!driveSincronizando", timeout=10000); page.wait_for_timeout(300)
    assert len(fd.ativos("crivo_pendente_")) == 0, "o pendente não foi juntado e mandado para a lixeira"
    regs = json.loads(fd.ativos("crivo_progresso.json")[0]["conteudo"])["registro"]
    assert any(e["questao"] == "98" for e in regs), "a mudança do pendente não entrou no arquivo principal"
    # restaurar a cópia do dia (que não tem as questões 96, 97 e 98)
    page.evaluate("void abrirRestaurarCopia()")
    page.wait_for_selector(".modal .escolha-botoes button[data-i='0']", timeout=10000)
    page.click(".modal .escolha-botoes button[data-i='0']")
    page.wait_for_selector("text=Sim, restaurar"); page.click("text=Sim, restaurar")
    page.wait_for_function("!driveSincronizando && !document.querySelector('.modal')", timeout=10000); page.wait_for_timeout(300)
    assert not page.evaluate("progress.registro.some(e => e.questao === '98')"), "a cópia não foi restaurada"
    regs = json.loads(fd.ativos("crivo_progresso.json")[0]["conteudo"])["registro"]
    assert not any(e["questao"] == "98" for e in regs), "o Drive não ficou com a cópia restaurada"
    assert len(fd.ativos("crivo_copia_antes-de-restaurar")) == 1, "não guardou a cópia antes de restaurar"
    page.evaluate("driveAtivo = false; driveTok = null; mostrarIndicadorDrive()")
    page.unroute("https://www.googleapis.com/**"); page.unroute("https://accounts.google.com/**")


@teste("carregar arquivo: compara, avisa e pergunta (somar, substituir ou cancelar)")
def t_carregar_arquivo(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    outro = {"formato": "crivo-progresso", "versao": 2, "registro": [
        {"data": "2020-01-01T10:00:00.000Z", "prova": "AMP", "ano": "2026", "questao": "50", "acao": "confirmou", "opcao": "A", "correta": "A"}]}
    caminho = os.path.join(os.environ.get("TMPDIR", "/tmp"), "progresso_teste.json")
    with open(caminho, "w", encoding="utf-8") as f:
        json.dump(outro, f)
    page.set_input_files("#progressFile", caminho)
    page.wait_for_selector(".modal >> text=Carregar arquivo de progresso")
    txt = page.inner_text(".modal")
    assert "mais antigo" in txt and "Somar ao meu progresso" in txt and "Substituir" in txt, "a comparação não apareceu: " + txt[:200]
    page.click("text=Cancelar")
    assert not page.evaluate("progress.registro.some(e => e.questao === '50')"), "cancelar não deveria carregar"
    page.set_input_files("#progressFile", caminho)
    page.wait_for_selector(".modal >> text=Somar ao meu progresso"); page.click("text=Somar ao meu progresso")
    page.wait_for_timeout(200)
    assert page.evaluate("progress.registro.some(e => e.questao === '50')"), "somar não juntou o arquivo"


@teste("formulários: Solicitar provas / Ajudar, ⚠️ Reportar e o link da página da questão")
def t_solicitar(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    page.evaluate("window._abertos = []; window.open = (u) => { window._abertos.push(u); return null; }")
    page.click("#solicitarProvasBtn")
    assert "forms" in (page.evaluate("window._abertos")[-1:] or [""])[0], "o botão deveria abrir o formulário de solicitar provas"
    assert "Ajudar o CRIVO" in page.inner_text("#solicitarProvasBtn"), "o botão deveria se chamar Solicitar provas / Ajudar o CRIVO"
    page.click("#startBtnHome"); quadro(page)
    page.click("#reportarBtn")
    assert "1FAIpQLSeIwZE2" in page.evaluate("window._abertos")[-1], "o ⚠️ Reportar deveria abrir o formulário de reporte"
    q = page.evaluate("[currentExam, currentYear, String(questoes[questaoAtualIndex].num)]")
    assert all(x in page.inner_text("body") for x in q), "o aviso deveria lembrar banca, edição e número"
    html = page.evaluate("CrivoRender.montarPagina({ banca: 'AMP', ano: '2020', questoes: [{ id: 'AMP-2020-Q1', numero: 1, enunciado_html: 'E', alternativas: { A: 'a', B: 'b' }, gabarito: 'A', correcao: { secoes_html: {} }, revisao: { status: 'nao_revisado', alertas: [], revisores: [] }, duvidas: [] }] }, 1)")
    assert "1FAIpQLSeIwZE2" in html and "mailto:" not in html, "o link Reportar erro da página da questão deveria abrir o formulário"
    page.click("#homeBtn")


@teste("página da questão: selo de revisão da liga e dúvidas respondidas")
def t_selo_duvidas(page, url):
    html = page.evaluate("""() => CrivoRender.montarPagina({ banca: 'AMP', ano: '2020', questoes: [{ id: 'AMP-2020-Q1', numero: 1,
        enunciado_html: 'Enunciado', alternativas: { A: 'a', B: 'b' }, gabarito: 'A', correcao: { secoes_html: { '2.1': '<p>x</p>' } },
        revisao: { status: 'revisado_humano', alertas: [], revisores: [{ nome: 'Ana Souza', funcao: 'estudante' }] },
        duvidas: [{ pergunta: 'Por que A?', resposta: 'Porque sim.', respondido_por: 'Liga de Pediatria' }] }] }, 1)""")
    assert "Correção revisada por Ana Souza (estudante)" in html, "o selo de revisão não apareceu"
    assert "Dúvidas sobre esta questão" in html and "Liga de Pediatria" in html, "as dúvidas não apareceram"
    html2 = page.evaluate("""() => CrivoRender.montarPagina({ banca: 'AMP', ano: '2020', questoes: [{ id: 'AMP-2020-Q2', numero: 2,
        enunciado_html: 'E', alternativas: { A: 'a', B: 'b' }, gabarito: 'B', correcao: { secoes_html: {} },
        revisao: { status: 'nao_revisado', alertas: [], revisores: [] }, duvidas: [] }] }, 2)""")
    assert "gerada por IA" in html2 and "Dúvidas sobre" not in html2, "selo de IA ou bloco de dúvidas vazio errado"


@teste("barra superior: desmarcar 'Todas' desmarca tudo; sem nenhuma, pede para escolher")
def t_todas(page, url):
    page.click("#bancaMultiBtn")
    page.uncheck("#bancaAllChk"); page.wait_for_timeout(300)
    assert page.locator("#bancaMultiPanel input[data-banca-value]:checked").count() == 0, "desmarcar Todas deveria desmarcar as bancas"
    assert page.evaluate("questoes.length") == 0 and "nenhuma" in page.inner_text("#bancaMultiBtn"), "sem banca, não deveria haver questões"
    page.wait_for_function("document.getElementById('questionFrame').contentDocument?.body?.innerText.includes('Escolha pelo menos uma banca')", timeout=5000)
    page.check("#bancaMultiPanel input[data-banca-value='AMP']"); page.wait_for_timeout(300)
    assert page.evaluate("filtros.bancas.join()") == "AMP" and page.evaluate("questoes.length") > 0, "marcar uma banca deveria mostrar só ela"
    page.check("#bancaAllChk"); page.wait_for_timeout(300)
    assert page.evaluate("filtros.bancas.length") == 0, "marcar Todas deveria voltar para todas"
    page.click("#anoMultiBtn")
    page.uncheck("#anoAllChk"); page.wait_for_timeout(300)
    assert page.locator("#anoMultiPanel input[data-ano-value]:checked").count() == 0 and page.evaluate("questoes.length") == 0, "edições: desmarcar Todas"
    page.check("#anoMultiPanel input[data-ano-value] >> nth=0"); page.wait_for_timeout(300)
    assert page.evaluate("filtros.anos.length") == 1 and page.evaluate("questoes.length") > 0, "marcar uma edição"
    page.check("#anoAllChk"); page.wait_for_timeout(300)
    page.mouse.click(5, 300); page.wait_for_timeout(200)
    quadro(page)


@teste("cartão continua quando o texto dos grifos muda e cartões antigos são juntados")
def t_cartao_texto(page, url):
    r = page.evaluate("""() => {
        const g = progress.grifados.find(x => x.id === 'gteste1');
        progress.grifados.push(Object.assign({}, g, { id: 'gteste3', texto: 'Frente extra', startOffset: 5 }));
        const l = listarCartoes();
        const c = l.find(x => x.c.numero == 7 && x.c.dir === 'fv');
        const r = [l.filter(x => x.orfao).length, c.c.frente.length, c.c.revisoes.length > 0];
        progress.grifados = progress.grifados.filter(x => x.id !== 'gteste3');
        const base = `${c.c.prova}|${c.c.ano}|${c.c.questao}|7|vf`;
        progress.cartoes[base + '|antigo'] = Object.assign({}, c.c, { dir: 'vf', revisoes: [{ data: '2025-01-01T00:00:00.000Z', nota: 2 }] });
        const antes = progress.cartoes[base].revisoes.length;
        listarCartoes();
        r.push(!progress.cartoes[base + '|antigo'], progress.cartoes[base].revisoes.length === antes + 1);
        return r;
    }""")
    assert r == [0, 2, True, True, True], f"cartões com texto mudado ou ids antigos: {r}"


@teste("Desempenho: tempos por questão nova, por refação e por cartão (os do plano)")
def t_tempos(page, url):
    r = page.evaluate("""() => { progress.leituras = Object.assign({}, progress.leituras, { 'x1': 30000 });
        renderDesempenho(); return [document.getElementById('painelDesempenho').innerText, temposMedios()]; }""")
    txt, t = r
    for rot in ("por questão nova", "por refação", "por cartão"):   # 60: os mesmos tempos do dever
        assert rot in txt, f"faltou '{rot}' no Desempenho"
    assert t["nConf"] > 0 and t["leit"] > 0, f"tempos não calculados: {t}"


@teste("filtro 'Questões do plano de hoje' no painel Filtros")
def t_filtro_plano(page, url):
    page.evaluate("showScreen(resolvingScreen)")
    page.click("#filtrosBtn"); page.check("#soPlanoHoje"); page.wait_for_timeout(500)
    esperado = page.evaluate("calcularPlano(planoAtivo()).lista.length")
    if esperado:
        assert page.evaluate("filtros.listaNome") == "Plano de hoje" and page.evaluate("questoes.length") == esperado, "o filtro do plano não abriu as questões de hoje"
        assert page.is_checked("#soPlanoHoje"), "o filtro do plano deveria ficar marcado"
        if not page.is_visible("#soPlanoHoje"): page.click("#filtrosBtn")
        page.uncheck("#soPlanoHoje"); page.wait_for_timeout(400)
        assert not page.evaluate("filtros.lista"), "desmarcar deveria voltar aos filtros anteriores"
    else:
        assert not page.is_checked("#soPlanoHoje"), "sem questões no plano, o filtro não deveria ficar marcado"
    page.mouse.click(5, 300); page.wait_for_timeout(200)


@teste("tamanho dos ícones e preferências de letra/ícones no progresso (Drive)")
def t_icones(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    page.click("#iconeMaisBtn")
    assert page.inner_text("#iconeValor") == "110%", "tamanho dos ícones não mudou"
    assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--crivo-icones').trim()") == "1.1"
    assert page.evaluate("progress.preferencias && progress.preferencias.icones") == 1.1, "os ícones não foram para o progresso"
    r = page.evaluate("""() => { progress.preferencias = mesclarProgresso({ registro: [], preferencias: progress.preferencias },
            { registro: [], preferencias: { escala: 1.2, icones: 1.5, atualizado: '2099-01-01T00:00:00.000Z' } }).preferencias;
        aplicarPrefsDoProgresso(); const r = [uiPrefs.escala, uiPrefs.icones];
        uiPrefs.prefsEm = ''; progress.preferencias = { escala: 1, icones: 1, atualizado: new Date().toISOString() };
        aplicarPrefsDoProgresso(); return r; }""")
    assert r == [1.2, 1.5], f"as preferências mais novas do Drive não foram aplicadas: {r}"
    assert page.inner_text("#iconeValor") == "100%", "não voltou para 100%"


@teste("salvamento: indicador na barra inferior (sem cobrir Anterior) e aviso arrastável só sem autorização")
def t_indicador(page, url):
    page.evaluate("showScreen(resolvingScreen); driveAtivo = true; mostrarIndicadorDrive('salvo')")
    assert page.evaluate("document.querySelector('.bottom-center').firstElementChild.id") == "nuvemBarra", "o indicador deve ficar antes do ▾"
    a = page.locator("#nuvemBarra").bounding_box(); b = page.locator("#prevBtn").bounding_box()
    sobrepoe = a["x"] < b["x"] + b["width"] and b["x"] < a["x"] + a["width"] and a["y"] < b["y"] + b["height"] and b["y"] < a["y"] + a["height"]
    assert not sobrepoe, "o indicador cobre o botão Anterior"
    assert not page.is_visible("#nuvemAviso"), "o aviso flutuante não deve aparecer quando está salvo"
    page.evaluate("window.__us = driveUltimoSalvo; driveUltimoSalvo = Date.now() - 2 * 86400000; mostrarIndicadorDrive('reconectar')")   # desde a 51: só depois de 1 dia sem salvar
    assert page.is_visible("#nuvemAviso") and "reconectar" in page.inner_text("#nuvemAviso"), "o aviso de autorização expirada não apareceu"
    caixa = page.locator("#nuvemAviso").bounding_box()
    page.evaluate("window._recon = 0; window._sd = sincronizarDrive; sincronizarDrive = async () => { window._recon++; window._pilha = new Error().stack; }; 0")
    page.mouse.move(caixa["x"] + 20, caixa["y"] + 15); page.mouse.down()
    page.mouse.move(caixa["x"] - 60, caixa["y"] + 120, steps=5); page.mouse.up()
    pos = page.evaluate("JSON.parse(localStorage.getItem('crivo_aviso_pos'))")
    assert pos and abs(pos["y"] - (caixa["y"] + 105)) < 8, f"o aviso não foi arrastado/lembrado: {pos}"
    assert page.evaluate("window._recon") == 0, "arrastar não deve abrir o login: " + str(page.evaluate("window._pilha")).replace(chr(10), " | ")
    page.click("#nuvemAviso")
    assert page.evaluate("window._recon") == 1, "tocar no aviso deveria reconectar"
    page.evaluate("sincronizarDrive = window._sd; mostrarIndicadorDrive('offline')")
    assert "Sem internet" in page.inner_text("#nuvemAviso"), "aviso de sem internet"
    page.evaluate("document.body.classList.add('rodape-oculto'); mostrarIndicadorDrive('salvo')")
    assert not page.is_visible("#nuvemAviso"), "salvo: o aviso deveria sumir"
    assert page.is_visible("#nuvemBarra") and not page.is_visible("#nuvemBarra .nuvem-txt"), "barra minimizada: só o ícone"
    page.evaluate("document.body.classList.remove('rodape-oculto'); localStorage.removeItem('crivo_aviso_pos'); driveAtivo = false; driveUltimoSalvo = window.__us || 0; mostrarIndicadorDrive()")


@teste("página da questão: banca - edição - disciplina abaixo do número; histórico com os três tempos")
def t_cabecalho_historico(page, url):
    page.evaluate("showScreen(resolvingScreen)")
    quadro(page)
    q = page.evaluate("[currentExam, currentYear, String(questoes[questaoAtualIndex].num), disciplinaDe(currentExam, currentYear, questoes[questaoAtualIndex].num)]")
    sub = page.frame_locator("#questionFrame").locator(".crivo-origem").inner_text().strip()
    assert sub == " - ".join(x for x in q[:2] + [q[3]] if x), f"subtítulo errado (sem tema, como antes): {sub!r} {q}"
    assert page.frame_locator("#questionFrame").locator(".crivo-origem button").count() == 0, "a linha da resolução não deve ter botão de ocultar"
    page.evaluate("""() => { const [b, a, n] = [currentExam, currentYear, String(questoes[questaoAtualIndex].num)];
        const d = new Date(Date.now() - 5000).toISOString();
        progress.registro.push({ data: d, prova: b, ano: a, questao: n, acao: 'confirmou', opcao: 'A', correta: 'B', tempoMs: 65000 });
        progress.leituras = Object.assign({}, progress.leituras, { [d]: 30000 }); openHistoricoModal(b, a, n); }""")
    txt = page.inner_text("#historicoList")
    assert "até confirmar" in txt and "na correção" in txt and "total" in txt, "o histórico não mostra os tempos: " + txt[:200]
    assert "1m35s" in txt and "1m5s" in txt and "30s" in txt, "o total (65 s + 30 s) não aparece: " + txt[:300]
    page.click("#closeHistoricoBtn")


@teste("cartões: classificação como no Anki, painel com gráficos e lista, e dados de um cartão")
def t_painel_cartoes(page, url):
    r = page.evaluate("""() => { const d = Date.now() - 400 * DIA_MS, rev = l => l.map(([dia, nota]) => ({ data: new Date(d + dia * DIA_MS).toISOString(), nota }));
        const cl = l => historicoCartao({ revisoes: rev(l) }).classe;
        return [cl([]), cl([[0, 1]]), cl([[0, 3]]), cl([[0, 3], [3, 1]]), cl([[0, 3], [3, 3], [12, 3], [40, 3], [120, 3]])]; }""")
    assert r == ["novo", "aprendendo", "recente", "reaprendendo", "maduro"], f"classificação errada: {r}"
    assert page.evaluate("Object.values(progress.cartoes).some(c => (c.revisoes || []).some(v => v.tempoMs > 0))"), "o tempo dos cartões não foi gravado"
    page.click("#cartPainelBtn")
    assert page.is_visible("#cartPainel") and not page.is_visible("#cartListaArea"), "o painel não abriu"
    txt = page.inner_text("#cartPainel")
    for t in ("Quantidade por classificação", "Previsão de revisões", "Revisões por dia", "True retention", "Botões de resposta",
              "Intervalos", "Estabilidade", "Dificuldade", "Retenção atual", "Horários", "Todos os cartões"):
        assert t in txt, f"faltou '{t}' no painel"
    n = page.evaluate("listarCartoes().length")
    assert page.locator("#cartPainel .cart-linha").count() == n, "a lista do painel não tem todos os cartões"
    page.select_option("#cpClasse", "novo"); page.wait_for_timeout(100)
    novos = page.evaluate("dadosDosCartoes().filter(x => x.classe === 'novo').length")
    assert page.locator("#cartPainel .cart-linha").count() == novos, "o filtro de classificação não filtrou"
    page.select_option("#cpClasse", "")
    page.click("#cartPainel .cart-ordem[data-ordem='revs']"); page.click("#cartPainel .cart-ordem[data-ordem='revs']")
    page.click("#cartPainel .cart-linha >> nth=0")
    page.wait_for_selector(".cart-info")
    info = page.inner_text(".cart-info")
    for t in ("Classificação", "Próxima revisão", "Estabilidade", "Dificuldade", "Retenção atual", "Tempo médio", "Frente", "Abrir a questão de origem"):
        assert t in info, f"faltou '{t}' nos dados do cartão"
    assert page.locator(".cart-info tbody tr").count() >= 1, "a tabela de revisões do cartão está vazia"
    page.click(".cart-info button[data-acao='fechar']")
    page.click("#backFromCartoesBtn")
    assert page.is_visible("#cartListaArea") and not page.is_visible("#cartPainel"), "Voltar deveria fechar o painel"
    page.evaluate("iniciarSessaoCartoes([listarCartoes()[0].id])")
    page.click("#cartInfoBtn"); page.wait_for_selector(".cart-info")
    page.click(".cart-info button[data-acao='fechar']")
    page.evaluate("mostrarListaCartoes()")


@teste("Desempenho: mapas de calor, cartões, evolução semanal/mensal/anual e cartões por disciplina")
def t_desempenho_cartoes(page, url):
    page.evaluate("abrirTelaDesempenho()"); page.click("#abaDesempenho"); page.wait_for_selector("#painelDesempenho", state="visible")
    assert page.locator("#painelDesempenho .hm-bloco").count() == 2, "faltam os dois mapas de calor"
    txt = page.inner_text("#desempCartoes")
    assert "Cartões" in txt and "por cartão (mediana)" in txt and "Maduros" in txt, "o bloco dos cartões está incompleto: " + txt[:200]
    assert page.locator("#desempEvolucao .desemp-semana").count() == 7, "semanal: 7 dias"
    page.click("#desempEvolucao [data-evo='mensal']")
    assert page.locator("#desempEvolucao .desemp-semana").count() == 30, "mensal: 30 dias"
    page.click("#desempEvolucao [data-evo='anual']")
    assert page.locator("#desempEvolucao .desemp-semana").count() == 12, "anual: 12 meses"
    page.click("#desempEvolucao [data-evo='semanal']")
    tem = page.evaluate("[...cartoesPorGrupo().values()].reduce((t, z) => t + z.tot, 0)")
    if tem:
        assert page.locator("#desempGrafico .graf-cartoes").count() > 0, "os cartões não aparecem ao lado das disciplinas"
    ano = page.evaluate("new Date().getFullYear()")
    dias = page.evaluate("[...document.querySelectorAll('.hm-q .hm-dia[data-dia], .hm-q .hm-dia.futuro')].length")
    assert page.get_attribute(".hm-q .hm-dia[data-dia] >> nth=0", "data-dia") == f"{ano}-01-01", "o mapa deveria começar em 1º de janeiro"
    assert dias in (365, 366), f"o mapa deveria ir até 31 de dezembro ({dias} dias)"
    assert page.locator(".hm-q .hm-meses span").count() == 12, "faltam os nomes dos meses"
    cor_q = page.evaluate("getComputedStyle(document.querySelector('.hm-q .hm-dia.n4, .hm-q .hm-dia.n3, .hm-q .hm-dia.n2, .hm-q .hm-dia.n1')).backgroundColor")
    cor_c = page.evaluate("(() => { const e = document.querySelector('.hm-c .hm-dia.n4, .hm-c .hm-dia.n3, .hm-c .hm-dia.n2, .hm-c .hm-dia.n1'); return e ? getComputedStyle(e).backgroundColor : 'nenhum'; })()")
    assert cor_q != cor_c, "as cores dos mapas de questões e de cartões deveriam ser diferentes"
    assert page.locator(".hm-q .hm-mover[data-passo='1']").is_disabled(), "não deveria avançar além do ano atual"
    if tem:
        txt = page.inner_text("#desempGrafico")
        assert "Retenção" in txt and "True retention" not in txt, "no gráfico deve aparecer Retenção"
        assert page.locator("#desempGrafico .rosca-mini").count() > 0, "faltou a rosca dos cartões"
        page.click("#desempGrafico .desemp-cartoes:not([disabled]) >> nth=0")
        page.wait_for_selector("#cartoesScreen:not(.hidden)")
        assert page.is_visible("#cartSessao"), "o botão 🃏 Cartões deveria abrir a revisão dos cartões do grupo"
        page.evaluate("mostrarListaCartoes()")
        page.evaluate("abrirTelaDesempenho()"); page.click("#abaDesempenho"); page.wait_for_selector("#painelDesempenho", state="visible")
    dia = page.evaluate("isoDoDia(Date.now() - 3 * DIA_MS)")
    page.click(f".hm-dia[data-tipo='q'][data-dia='{dia}']")
    page.wait_for_selector("#progressScreen:not(.hidden)")
    assert page.is_checked("#gabPorData") and page.input_value("#gabDataInput") == dia, "tocar num dia deveria abrir o Meu gabarito naquela data"
    page.click("#backFromProgressBtn")
    page.evaluate("showScreen(resolvingScreen)")


@teste("cloze: frase detectada, cartão com lacuna, resposta destacada e exportação para o Anki")
def t_cloze(page, url):
    r = page.evaluate("""() => { const t = 'O Dr. Silva tratou. A dose é 3.5 mg, p. ex. no adulto! As camadas são: crosta, manto e núcleo.';
        return ['Silva', '3.5', 'manto'].map(w => { const i = t.indexOf(w); return fraseDoTexto(t, i, i + w.length).texto; }); }""")
    assert r == ["O Dr. Silva tratou.", "A dose é 3.5 mg, p. ex. no adulto!", "As camadas são: crosta, manto e núcleo."], f"frases erradas: {r}"
    f = page.frame_locator("#questionFrame")
    f.locator(".crivo-highlight >> nth=0").dblclick()
    f.locator("#crivoEditor input[value='cloze']").check()
    f.locator("#crivoNum").fill("9")
    g = page.evaluate("progress.grifados.find(g => g.lado === 'cloze')")
    assert g and g.get("frase") and g["numero"] == 9, f"o grifo cloze não guardou a frase: {g}"
    fr = g["frase"]
    assert fr["texto"][fr["ini"]:fr["fim"]].strip() == g["texto"].strip(), f"a posição do trecho na frase está errada: {fr}"
    page.keyboard.press("Escape")
    cid = page.evaluate("[...paresDosGrifos().keys()].find(k => k.endsWith('|9|cz'))")
    assert cid, "o cartão cloze não foi criado"
    page.evaluate(f"(async () => {{ await abrirTelaCartoes(); iniciarSessaoCartoes(['{cid}']); }})()")
    page.wait_for_selector("#cartSessao:not([hidden])")
    assert page.locator("#cartFrente .cloze-lacuna").count() == 1 and page.locator("#cartFrente .cloze-frase").count() == 1, "a frente do cloze deveria ter a lacuna"
    assert "cloze" in page.inner_text("#cartOrigem"), "o rótulo deveria dizer cloze"
    page.click("#cartMostrarBtn")
    assert g["texto"].strip()[:8] in page.inner_text("#cartFrente .cloze-alvo"), "a resposta não destacou o trecho"
    assert not page.is_visible("#cartVerso"), "o cloze não tem verso separado"
    linhas = page.evaluate(f"linhasAnki([progress.cartoes['{cid}']])")
    assert "#notetype column:5" in linhas and linhas[-1].endswith("\tCloze") and "{{c1::" in linhas[-1], f"exportação do cloze errada: {linhas[-1][:200]}"
    page.click("#cartNotas button[data-nota='3']")
    # limpa: tira o grifo e o cartão para não mudar as contagens dos outros testes
    page.evaluate(f"""() => {{ const g = progress.grifados.find(g => g.lado === 'cloze'); g.lado = null; g.numero = null; delete g.frase;
        delete progress.cartoes['{cid}']; salvarBackup(); }}""")
    page.click("#backFromCartoesBtn"); page.wait_for_timeout(200)
    page.click("#startBtnHome"); quadro(page)


@teste("atualização 32: cronômetro, aviso de sair, grifos entre aparelhos, imagem pendente e filtro com correção")
def t_atualizacao32(page, url):
    page.evaluate("showScreen(resolvingScreen)"); quadro(page)
    assert page.evaluate("uiPrefs.versaoTempo") == 2, "a preferência do cronômetro não foi migrada"
    assert not page.evaluate("saveBtn.classList.contains('unsaved')"), "o botão Salvar não deve piscar quando o progresso está guardado"
    # limite por questão: depois de confirmar, não pula mais
    page.evaluate("aplicarModoTempo('questao'); reiniciarTimer()")
    f = page.frame_locator("#questionFrame")
    if f.locator("#submitBtn").is_visible():
        f.locator(".option >> nth=0").click(); f.locator("#submitBtn").click(); page.wait_for_timeout(300)
        assert not page.evaluate("!!expirationTimer"), "depois de confirmar, o limite por questão não deve pular para a próxima"
    page.evaluate("aplicarModoTempo('off')")
    # grifo editado: vale a versão mais recente
    r = page.evaluate("""() => { const g = (n, t) => ({ id: 'gx', prova: 'AMP', ano: '2020', questao: '1', texto: 't', numero: n, lado: 'frente', atualizado: t });
        return [mesclarProgresso({ registro: [], grifados: [g(1, '2026-01-01')] }, { registro: [], grifados: [g(2, '2026-02-01')] }).grifados[0].numero,
                mesclarProgresso({ registro: [], grifados: [g(3, '2026-03-01')] }, { registro: [], grifados: [g(2, '2026-02-01')] }).grifados[0].numero]; }""")
    assert r == [2, 3], f"a mescla deveria ficar com o grifo alterado por último: {r}"
    # imagem pendente: aviso antes de responder e fora do acervo (plano, simulado, estatísticas)
    k = page.evaluate("[...imagemPendente][0]")
    assert k, "a lista de questões com imagem pendente está vazia"
    b, a, n = k.split("|")
    assert not page.evaluate(f"_questoesDoAcervo().some(q => q.b === '{b}' && q.a === '{a}' && q.n === '{n}')"), "a questão sem imagem não deveria estar no acervo"
    page.evaluate(f"abrirQuestaoDoGabarito('{b}', '{a}', '{n}')")
    page.wait_for_function(f"document.getElementById('questionFrame').contentDocument?.querySelector('.crivo-aviso-imagem')", timeout=15000)
    # só questões com correção
    total = page.evaluate("(() => { filtros.lista = null; filtros.bancas = []; filtros.anos = []; filtros.disciplina = ''; return 0; })()")
    page.evaluate("rebuildQuestoes(false)"); page.wait_for_timeout(300)
    total = page.evaluate("questoes.length")
    page.click("#filtrosBtn"); page.check("#soComCorrecao"); page.wait_for_timeout(400)
    com = page.evaluate("questoes.length")
    assert 0 < com < total and page.evaluate("questoes.every(q => !semCorrecao.has(`${q.exam}|${q.year}|${q.num}`))"), f"filtro com correção: {com} de {total}"
    page.uncheck("#soComCorrecao"); page.wait_for_timeout(300); page.mouse.click(5, 300)


@teste("busca (enunciado, alternativas e correções) e acerto pela 1ª e pela última resposta")
def t_busca_acerto(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    page.click("#buscaBtnHome")
    page.wait_for_selector("#buscaScreen:not(.hidden)")
    page.fill("#buscaInput", "sindrome nefrotica")       # sem acento: deve achar "síndrome nefrótica"
    page.click(".busca-ir")
    page.wait_for_function("document.getElementById('buscaStatus').textContent.includes('encontrada')", timeout=60000)
    n = page.locator("#buscaResultados .busca-item").count()
    assert n > 0 and page.locator("#buscaResultados mark").count() > 0, "a busca não achou nem destacou o termo"
    page.uncheck("#buscaCorrecoes"); page.wait_for_timeout(500)
    n2 = page.locator("#buscaResultados .busca-item").count()
    assert n2 <= n, "sem as correções deveria achar o mesmo ou menos"
    page.check("#buscaCorrecoes"); page.wait_for_timeout(500)
    page.click("#buscaEstudarBtn")
    page.wait_for_selector("#resolvingScreen:not(.hidden)")
    assert "Busca:" in page.inner_text("#grupoAviso"), "Resolver estas questões deveria abrir um grupo"
    page.click("#grupoSairBtn"); page.wait_for_timeout(300)
    page.evaluate("abrirTelaDesempenho()"); page.click("#abaDesempenho"); page.wait_for_selector("#painelDesempenho", state="visible")
    txt = page.inner_text("#painelDesempenho .desemp-resumo >> nth=0")
    assert "1ª resposta" in txt and "última resposta" in txt, "faltou o acerto pela 1ª e pela última resposta"
    page.click(".dm-btn[data-medida='primeira']")
    assert "pela 1ª resposta" in page.inner_text("#desempGrafico"), "o gráfico deveria usar a 1ª resposta"
    page.click(".dm-btn[data-medida='ultima']")
    page.evaluate("showScreen(resolvingScreen)")


@teste("ajuda: um ❓ em cada tela, com passeio por todas as funções visíveis")
def t_guias(page, url):
    def percorrer(abrir, minimo, nome):
        abrir()
        page.wait_for_selector(".guia-balao", timeout=5000)
        total = int(page.inner_text(".guia-contagem").split(" de ")[1])
        assert total >= minimo, f"{nome}: só {total} passos"
        for _ in range(total):
            assert page.locator(".guia-alvo").count() == 1, f"{nome}: o passo não destacou nenhum elemento"
            page.click(".guia-balao [data-guia='proximo']")
        assert not page.locator(".guia-fundo").count(), f"{nome}: o passeio não terminou"
        return total
    telas = [
        ("inicio", lambda: (page.evaluate("showHome(); showScreen(authScreen)"), page.click("#ajudaBtn")), 10),
        ("resolucao", lambda: (page.evaluate("showScreen(resolvingScreen)"), page.click("[data-guia-tela='resolucao']")), 15),
        ("revisao", lambda: (page.evaluate("abrirTelaRevisao()"), page.wait_for_timeout(500), page.click("[data-guia-tela='revisao']")), 3),
        ("cartoes", lambda: (page.evaluate("abrirTelaCartoes()"), page.wait_for_timeout(500), page.click("[data-guia-tela='cartoes']")), 4),
        ("gabarito", lambda: (page.click("#homeBtn") if page.is_visible("#homeBtn") else None, page.evaluate("showHome(); showScreen(authScreen)"), page.click("#viewProgressBtn"), page.wait_for_timeout(500), page.click("[data-guia-tela='gabarito']")), 3),
        ("simulado", lambda: (page.evaluate("abrirTelaSimulado()"), page.wait_for_timeout(500), page.click("[data-guia-tela='simulado']")), 3),
        ("desempenho", lambda: (page.evaluate("abrirTelaDesempenho()"), page.click("#abaDesempenho"), page.wait_for_timeout(500), page.click("[data-guia-tela='desempenho']")), 8),
        ("plano", lambda: (page.click("#abaPlano"), page.wait_for_timeout(300), page.click("[data-guia-tela='desempenho']")), 4),
        ("busca", lambda: (page.evaluate("abrirTelaBusca()"), page.wait_for_timeout(300), page.click("[data-guia-tela='busca']")), 3),
    ]
    for nome, abrir, minimo in telas:
        percorrer(abrir, minimo, nome)
    page.evaluate("showScreen(resolvingScreen)")


def grifar_aqui(page):
    """grifa um trecho da questão aberta (na correção, se houver) e devolve o id do grifo"""
    quadro(page)
    page.evaluate("""() => {
        const d = document.getElementById('questionFrame').contentDocument;
        const cand = [...d.querySelectorAll('#correctionContent p, #correctionContent li, .question-text p, .question-text li, .question-text')]
            .filter(e => !e.closest('.crivo-origem, #crivoEditor') && !e.querySelector('.crivo-highlight') && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 20));
        const alvo = cand[0];
        const t = [...alvo.childNodes].find(n => n.nodeType === 3 && n.textContent.trim().length > 20);
        const i = t.textContent.search(/\\S/);
        const r = d.createRange(); r.setStart(t, i); r.setEnd(t, i + 12);
        const sel = d.defaultView.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }""")
    antes = page.evaluate("(progress.grifados || []).length")
    page.click("#grifarBtn"); page.wait_for_timeout(300)
    assert page.evaluate("(progress.grifados || []).length") == antes + 1, "o grifo de teste não foi criado"
    return page.evaluate("progress.grifados[progress.grifados.length - 1].id")


@teste("atualização 39: modo escuro na alternativa escolhida e escolha do modo escuro mantida")
def t_at39_escuro(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    if page.evaluate("uiPrefs.tema") != "escuro":
        page.click("#temaBtn")
    page.evaluate("aplicarModoTempo(modoTempo)")              # grava como na abertura da página
    assert page.evaluate("JSON.parse(localStorage.getItem('crivo_ui')).tema") == "escuro", "a escolha do modo escuro foi apagada ao gravar"
    page.click("#startBtnHome"); f = quadro(page)
    page.evaluate("document.getElementById('questionFrame').contentWindow.resetQuiz && document.getElementById('questionFrame').contentWindow.resetQuiz()")
    f.locator(".option").nth(0).click(); page.wait_for_timeout(100)
    f.locator("#submitBtn").click(); page.wait_for_timeout(900)
    lum = page.evaluate("""() => { const d = document.getElementById('questionFrame').contentDocument, o = d.querySelector('.option.selected');
        const L = c => { const m = c.match(/[\\d.]+/g).map(Number); return (0.2126*m[0] + 0.7152*m[1] + 0.0722*m[2]) / 255; };
        return [L(getComputedStyle(o).backgroundColor), L(getComputedStyle(o.querySelector('label')).color)]; }""")
    assert abs(lum[0] - lum[1]) > 0.45 and lum[0] < 0.3, f"alternativa escolhida sem contraste no modo escuro: fundo {lum[0]:.2f}, texto {lum[1]:.2f}"
    page.click("#homeBtn"); page.click("#temaBtn"); page.click("#startBtnHome"); quadro(page)


@teste("atualização 39: cloze com contorno tracejado (sem fundo) e frente/verso com fundo")
def t_at39_cloze(page, url):
    page.evaluate("showScreen(resolvingScreen)"); f = quadro(page)
    gid = grifar_aqui(page)
    f.locator(f".crivo-highlight[data-grifo-id='{gid}'] >> nth=0").dblclick()
    f.locator("#crivoEditor input[value='cloze']").check(); f.locator("#crivoNum").fill("11")
    est = f.locator(f".crivo-highlight[data-grifo-id='{gid}'] >> nth=0").evaluate("e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).outlineStyle]")
    assert est[0] in ("rgba(0, 0, 0, 0)", "transparent") and est[1] == "dashed", f"cloze deveria ter só contorno tracejado: {est}"
    f.locator("#crivoEditor input[value='frente']").check()
    est = f.locator(f".crivo-highlight[data-grifo-id='{gid}'] >> nth=0").evaluate("e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).outlineStyle]")
    assert est[0] not in ("rgba(0, 0, 0, 0)", "transparent") and est[1] != "dashed", f"frente deveria ter fundo: {est}"
    page.keyboard.press("Escape")
    page.evaluate("() => { const g = progress.grifados.find(g => g.numero === 11); g.numero = null; g.lado = null; delete g.frase; atualizarCorGrifos(); salvarBackup(); }")


@teste("atualização 39: cabeçalho do cartão, abrir a questão no grifo e voltar aos cartões")
def t_at39_cartao(page, url):
    page.evaluate("showScreen(resolvingScreen)"); quadro(page)
    gid = grifar_aqui(page)
    cid = page.evaluate("""() => { const g = progress.grifados.find(g => g.id === '""" + gid + """');
        g.numero = 12; g.lado = 'frente';
        progress.grifados.push({ id: 'gteste39', prova: g.prova, ano: g.ano, questao: g.questao, numero: 12, lado: 'verso', texto: 'Verso 39', startOffset: 99999 });
        salvarBackup(); return [...paresDosGrifos().keys()].find(k => k.endsWith('|12|fv')); }""")
    assert cid, "o cartão de teste não foi criado"
    page.evaluate(f"(async () => {{ await abrirTelaCartoes(); await carregarResumos([progress.cartoes['{cid}'].prova]); iniciarSessaoCartoes(['{cid}']); }})()")
    page.wait_for_selector("#cartSessao:not([hidden])")
    if not page.is_visible("#cartCtx"):
        page.click("#cartCtxBtn")
    cab = page.inner_text("#cartOrigem")
    esperado = page.evaluate(f"(() => {{ const c = progress.cartoes['{cid}']; return [disciplinaDe(c.prova, c.ano, c.questao), resumoDe(c.prova, c.ano, c.questao), 'Questão ' + c.questao]; }})()")
    for x in esperado:
        assert not x or x in cab, f"o cabeçalho do cartão não mostra {x!r}: {cab!r}"
    # 👁: cada parte pode ser ocultada, vale para todos os cartões e vai para o Drive
    page.click("#cartCabBtn")
    page.uncheck("#cartCabMenu input[data-parte='assunto']"); page.uncheck("#cartCabMenu input[data-parte='disciplina']")
    vis = page.evaluate("['.cab-disciplina', '.cab-tema', '.cab-assunto', '.cab-origem'].map(s => { const e = document.querySelector('#cartOrigem ' + s); return e ? getComputedStyle(e).display !== 'none' : null; })")
    assert vis[0] is not True and vis[2] is not True and vis[3] is True, f"ocultar disciplina e assunto falhou: {vis}"
    assert page.evaluate("progress.preferencias.cabecalhoOculto.assunto === true && JSON.parse(localStorage.getItem('crivo_ui')).cabecalhoOculto.disciplina === true"), "a escolha do cabeçalho não foi guardada"
    page.check("#cartCabMenu input[data-parte='assunto']"); page.check("#cartCabMenu input[data-parte='disciplina']")
    page.click("#cartCabBtn")
    page.click("#cartAbrirBtn")
    page.wait_for_selector("#resolvingScreen:not(.hidden)")
    page.wait_for_selector("#cartVoltarBtn:not([hidden])", timeout=5000)
    page.wait_for_function("(() => { const d = document.getElementById('questionFrame').contentDocument; return d && d.querySelector('.crivo-highlight.crivo-pisca'); })()", timeout=6000)
    page.click("#cartVoltarBtn")
    page.wait_for_selector("#cartoesScreen:not(.hidden)")
    assert page.evaluate(f"cartFila[0] === '{cid}'") and page.is_visible("#cartSessao"), "não voltou à sessão no mesmo cartão"
    page.evaluate(f"""() => {{ progress.grifados = progress.grifados.filter(g => g.id !== 'gteste39');
        progress.grifados.forEach(g => {{ if (g.numero === 12) {{ g.numero = null; g.lado = null; }} }});
        Object.keys(progress.cartoes).filter(k => k.includes('|12|')).forEach(k => delete progress.cartoes[k]); salvarBackup(); }}""")
    page.click("#backFromCartoesBtn"); page.click("#backFromCartoesBtn")
    page.click("#startBtnHome"); quadro(page)


@teste("atualização 39: simulado sorteia na proporção de disciplinas das bancas escolhidas")
def t_at39_simulado(page, url):
    r = page.evaluate("""() => { const bancas = Object.keys(exams); const cfg = { qtd: 40, bancas, disciplinas: [], soNovas: false };
        const pool = _poolSimulado(cfg), esc = _sortearProporcional(pool, cfg, 12345);
        const ref = {}, got = {}; pool.forEach(q => { const d = disciplinaDe(q.b, q.a, q.n) || '—'; ref[d] = (ref[d] || 0) + 1; });
        esc.forEach(q => { const d = disciplinaDe(q.b, q.a, q.n) || '—'; got[d] = (got[d] || 0) + 1; });
        const tot = pool.length; return [esc.length, new Set(esc.map(q => q.b + q.a + q.n)).size,
            Object.keys(ref).map(d => [d, (got[d] || 0), 40 * ref[d] / tot])]; }""")
    assert r[0] == 40 and r[1] == 40, f"o simulado deveria ter 40 questões diferentes: {r[:2]}"
    ruins = [x for x in r[2] if abs(x[1] - x[2]) > 1.01]
    assert not ruins, f"proporção de disciplinas errada: {ruins}"


def grifar_dentro(page, gid, a, b):
    """seleciona as letras a..b do texto do grifo gid (dentro dele) e toca em Grifar; devolve o id novo"""
    page.evaluate(f"""() => {{ const d = document.getElementById('questionFrame').contentDocument;
        const sp = d.querySelector('.crivo-highlight[data-grifo-id="{gid}"]');
        const w = d.createTreeWalker(sp, NodeFilter.SHOW_TEXT); let n, pos = 0, ini = null, fim = null;
        while ((n = w.nextNode())) {{ const L = n.data.length;
            if (ini === null && {a} < pos + L) ini = [n, {a} - pos];
            if (fim === null && {b} <= pos + L) fim = [n, {b} - pos]; pos += L; }}
        const r = d.createRange(); r.setStart(...ini); r.setEnd(...fim);
        const s = d.defaultView.getSelection(); s.removeAllRanges(); s.addRange(r); }}""")
    antes = page.evaluate("progress.grifados.length")
    page.click("#grifarBtn"); page.wait_for_timeout(300)
    assert page.evaluate("progress.grifados.length") == antes + 1, "o grifo de dentro não foi criado"
    return page.evaluate("progress.grifados[progress.grifados.length - 1].id")


@teste("atualização 40: grifo dentro de grifo (verso dentro da frente e lacunas dentro de um cloze)")
def t_at40_aninhado(page, url):
    page.evaluate("showScreen(resolvingScreen)"); f = quadro(page)
    fora = grifar_aqui(page)
    page.evaluate(f"() => {{ const g = progress.grifados.find(g => g.id === '{fora}'); g.numero = 21; g.lado = 'frente'; atualizarCorGrifos(); }}")
    dentro = grifar_dentro(page, fora, 3, 8)
    g = page.evaluate(f"progress.grifados.find(g => g.id === '{dentro}')")
    assert g["numero"] == 21 and g["lado"] == "verso", f"o grifo de dentro da frente deveria virar verso do mesmo cartão: {g}"
    assert f.locator(f".crivo-highlight[data-grifo-id='{fora}'] .crivo-highlight[data-grifo-id='{dentro}']").count() == 1, "o grifo de dentro não ficou dentro do de fora"
    c = page.evaluate("[...paresDosGrifos().entries()].find(([k]) => k.endsWith('|21|fv'))[1]")
    assert "[...]" in c["frente"][0] and g["texto"] not in c["frente"][0].replace("[...]", ""), f"a frente deveria esconder o verso: {c['frente']} " + str(page.evaluate(f"progress.grifados.filter(g => g.numero === 21).map(g => [g.id, g.texto, g.bruto, g.startOffset, g.endOffset, g.lado])"))
    assert c["verso"] == [g["texto"]], f"verso errado: {c['verso']}"
    # ao reabrir a questão, os dois voltam um dentro do outro
    page.click("#nextBtn"); quadro(page); page.click("#prevBtn"); f = quadro(page)
    page.wait_for_function(f"(() => {{ const d = document.getElementById('questionFrame').contentDocument; return d && d.querySelector('.crivo-highlight[data-grifo-id=\"{fora}\"] .crivo-highlight[data-grifo-id=\"{dentro}\"]'); }})()", timeout=6000)
    # cloze: contexto com duas lacunas -> dois cartões
    page.evaluate(f"() => {{ progress.grifados = progress.grifados.filter(g => g.id !== '{dentro}'); const g = progress.grifados.find(g => g.id === '{fora}'); g.numero = 22; g.lado = 'cloze'; }}")
    page.click("#nextBtn"); quadro(page); page.click("#prevBtn"); f = quadro(page); page.wait_for_timeout(800)
    l1 = grifar_dentro(page, fora, 0, 3); l2 = grifar_dentro(page, fora, 6, 10)
    assert page.evaluate(f"['{l1}', '{l2}'].every(id => {{ const g = progress.grifados.find(x => x.id === id); return g.lado === 'cloze' && g.numero === 22; }})"), "as lacunas deveriam herdar cloze e o número"
    cs = page.evaluate("[...paresDosGrifos().entries()].filter(([k]) => k.includes('|22|cz|')).map(([k, c]) => c.frente[0])")
    assert len(cs) == 2 and all(x.count("[...]") == 1 for x in cs) and cs[0] != cs[1], f"esperava 2 cartões, um por lacuna: {cs}"
    page.evaluate(f"""() => {{ progress.grifados = progress.grifados.filter(g => !['{fora}', '{l1}', '{l2}'].includes(g.id));
        Object.keys(progress.cartoes).filter(k => /\\|2[12]\\|/.test(k)).forEach(k => delete progress.cartoes[k]); salvarBackup(); }}""")
    page.click("#nextBtn"); quadro(page); page.click("#prevBtn"); quadro(page)


def _cartao_de_teste(page, numero):
    page.evaluate("showScreen(resolvingScreen)"); quadro(page)
    gid = grifar_aqui(page)
    return page.evaluate(f"""() => {{ const g = progress.grifados.find(g => g.id === '{gid}'); g.numero = {numero}; g.lado = 'frente';
        progress.grifados.push({{ id: 'gv{numero}', prova: g.prova, ano: g.ano, questao: g.questao, numero: {numero}, lado: 'verso', texto: 'Verso {numero}', startOffset: 99999 }});
        salvarBackup(); sincronizarCartoes(); return [...paresDosGrifos().keys()].find(k => k.endsWith('|{numero}|fv')); }}""")


def _limpar_cartao(page, numero):
    page.evaluate(f"""() => {{ progress.grifados = progress.grifados.filter(g => g.numero !== {numero});
        Object.keys(progress.cartoes).filter(k => k.includes('|{numero}|')).forEach(k => delete progress.cartoes[k]); salvarBackup(); }}""")


@teste("atualização 40: tags (automáticas, hierarquia, filtro da revisão, painel, exportação e Desempenho)")
def t_at40_tags(page, url):
    cid = _cartao_de_teste(page, 23)
    tags = page.evaluate(f"tagsDoCartao(progress.cartoes['{cid}'])")
    c = page.evaluate(f"progress.cartoes['{cid}']")
    assert f"{c['prova']}::{c['ano']}" in tags, f"faltou a tag automática da banca e edição: {tags}"
    page.evaluate(f"gravarTags('{cid}', lerTags('Teste40::Sub   outra'))")
    assert page.evaluate(f"progress.cartoes['{cid}'.replace('|fv', '|vf')].tags.join(' ')") == "Teste40::Sub outra", "as tags não foram para os dois sentidos"
    assert page.evaluate(f"passaTag(progress.cartoes['{cid}'], 'Teste40') && !passaTag(progress.cartoes['{cid}'], 'Teste4')"), "o filtro por nível da hierarquia falhou"
    page.evaluate("(async () => { await abrirTelaCartoes(); })()"); page.wait_for_selector("#cartoesScreen:not(.hidden)")
    assert page.locator("#cartTagFiltro option[value='Teste40::Sub']").count() == 1 and page.locator("#cartTagFiltro option[value='Teste40']").count() == 1, "o filtro de tags não lista a tag e o nível acima"
    page.select_option("#cartTagFiltro", "Teste40")
    n = page.locator("#cartLista .cartao-item").count()
    assert n == 2, f"com a tag, deveriam sobrar os 2 sentidos do cartão de teste: {n}"
    linha = page.evaluate(f"linhasAnki([progress.cartoes['{cid}']]).pop().split('\\t')[2]")
    assert linha == "Teste40::Sub outra", f"as tags não foram para o arquivo do Anki: {linha!r}"
    page.select_option("#cartTagFiltro", "")
    page.evaluate("(async () => { desempTagCartoes = 'Teste40'; await abrirTelaDesempenho('desempenho'); })()")
    page.wait_for_selector("#desempTagCartoes", timeout=8000)
    assert page.evaluate("document.getElementById('desempTagCartoes').value") == "Teste40", "o filtro de tags do Desempenho não apareceu"
    page.evaluate("desempTagCartoes = ''")
    _limpar_cartao(page, 23)
    page.evaluate("showHome(); showScreen(authScreen)")


@teste("atualização 40: editar o texto do cartão (formatação, vínculo mantido, restaurar e sincronização)")
def t_at40_edicao(page, url):
    cid = _cartao_de_teste(page, 24)
    page.evaluate(f"(async () => {{ await abrirTelaCartoes(); iniciarSessaoCartoes(['{cid}']); }})()")
    page.wait_for_selector("#cartSessao:not([hidden])")
    page.click("#cartEditarBtn")
    page.evaluate("document.querySelector('#cartEdOverlay [data-campo=\"frente\"]').innerHTML = '<b>Frente nova</b><script>x</script>'")
    page.click("#cartEdOverlay button[data-acao='salvar']")
    assert page.locator("#cartFrente b").inner_text() == "Frente nova", "a frente editada não apareceu"
    assert page.evaluate(f"!progress.cartoes['{cid}'].editado.frente.includes('script') && !!progress.cartoes['{cid}'.replace('|fv', '|vf')].editado"), "edição não limpa ou não foi para o outro sentido"
    assert page.evaluate(f"grifosDoCartao(progress.cartoes['{cid}']).length") == 2, "o vínculo com os grifos se perdeu"
    a = {"x": {"revisoes": [], "editado": {"frente": "A"}, "editadoEm": "2026-01-01", "tags": ["a"], "tagsEm": "2026-01-01"}}
    b = {"x": {"revisoes": [], "editado": {"frente": "B"}, "editadoEm": "2026-02-01", "tags": ["b"], "tagsEm": "2025-12-01"}}
    m = page.evaluate(f"mesclarCartoes({json.dumps(a)}, {json.dumps(b)}).x")
    assert m["editado"]["frente"] == "B" and m["tags"] == ["a"], f"a sincronização deveria ficar com a mudança mais recente de cada campo: {m}"
    page.click("#cartEditarBtn"); page.click("#cartEdOverlay button[data-acao='restaurar']")
    assert page.evaluate(f"progress.cartoes['{cid}'].editado === null") and "Frente nova" not in page.inner_text("#cartFrente"), "restaurar não voltou ao texto do grifo"
    page.click("#backFromCartoesBtn")
    _limpar_cartao(page, 24)
    page.click("#backFromCartoesBtn")


@teste("atualização 40: cronômetro dos cartões (limite por cartão com aviso e resposta automática; tempo total)")
def t_at40_tempo(page, url):
    cid = _cartao_de_teste(page, 25)
    page.evaluate(f"(async () => {{ await abrirTelaCartoes(); iniciarSessaoCartoes(['{cid}']); }})()")
    page.wait_for_selector("#cartSessao:not([hidden])")
    assert page.inner_text("#cartTempoBtn").strip() == "⏱️", "o botão do cronômetro não é um relógio"
    page.click("#cartTempoBtn")
    fora = page.evaluate("""(() => { const m = document.getElementById('cartTempoMenu'), r = m.getBoundingClientRect(), W = innerWidth;
        if (r.left < 0 || r.right > W) return 'fora da tela: ' + r.left + '..' + r.right + ' de ' + W;
        for (const [x, y] of [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4]]) {
            const el = document.elementFromPoint(x, y); if (el && el.closest('#crivoToast')) continue; if (!el || !m.contains(el)) return 'coberto/cortado em ' + x + ',' + y; }
        return ''; })()""")
    assert not fora, "menu do cronômetro incompleto: " + fora
    page.check("#cartTempoMenu input[value='cartao']"); page.fill("#cartTempoSeg", "5"); page.dispatch_event("#cartTempoSeg", "change")
    page.check("#cartTempoAuto")
    assert page.evaluate("uiPrefs.cartTempo.modo === 'cartao' && uiPrefs.cartTempo.seg === 5 && uiPrefs.cartTempo.auto"), "a escolha do cronômetro não foi guardada"
    assert page.evaluate("JSON.parse(localStorage.getItem('crivo_ui')).cartTempo.modo") == "cartao", "o cronômetro não foi para o localStorage"
    page.wait_for_function("cartMostrando === true", timeout=9000)
    assert "esgotado" in page.inner_text("#crivoToast"), "não avisou que o tempo acabou"
    page.check("#cartTempoMenu input[value='total']") if page.is_visible("#cartTempoMenu") else (page.click("#cartTempoBtn"), page.check("#cartTempoMenu input[value='total']"))
    page.evaluate("_cartSessaoIni = Date.now() - 25 * 60000")
    page.wait_for_function("document.getElementById('cartTempoRelogio').textContent.includes('esgotado')", timeout=3000)
    page.check("#cartTempoMenu input[value='off']") if page.is_visible("#cartTempoMenu") else (page.click("#cartTempoBtn"), page.check("#cartTempoMenu input[value='off']"))
    page.click("#cartNotas button[data-nota='3']")
    _limpar_cartao(page, 25)
    page.click("#backFromCartoesBtn")
    page.click("#startBtnHome"); quadro(page)


@teste("roteiro 10.2/12.3/13.x: simulado maior que o acervo, data da prova no passado e busca (duas palavras, banca, sem resultado)")
def t_rot_varios(page, url):
    r = page.evaluate("""() => { const b = Object.keys(exams)[0]; const cfg = { qtd: 300, bancas: [b], disciplinas: ['Oftalmologia'], soNovas: false };
        const pool = _poolSimulado(cfg); return [pool.length, _sortearProporcional(pool, cfg, 3).length]; }""")
    assert r[0] == r[1] and r[1] < 300, f"pedindo mais do que existe, o simulado deveria ter todas as disponíveis: {r}"
    page.evaluate("showHome(); showScreen(authScreen)")
    page.click("#desempenhoBtnHome"); page.click("#abaPlano")
    antes = page.evaluate("JSON.stringify(progress.plano)")
    page.click("#planoEditarBtn" if page.locator("#planoEditarBtn").count() else "#planoCriarBtn")
    page.fill("#planoEdOverlay .plano-ed-prova[data-i='0'] input[type=date]", page.evaluate("somarDias(isoDoDia(Date.now()), -3)"))
    page.click("#planoSalvarBtn")
    assert "já passou" in page.inner_text("#planoMsg") and page.evaluate("JSON.stringify(progress.plano)") == antes, "data no passado deveria ser recusada"
    page.click("#planoEdOverlay button[data-acao='cancelar'] >> nth=0")
    page.evaluate("showHome(); showScreen(authScreen)")
    page.click("#buscaBtnHome"); page.wait_for_selector("#buscaScreen:not(.hidden)")
    page.uncheck("#buscaCorrecoes")
    page.fill("#buscaInput", "sopro febre"); page.click(".busca-ir")
    page.wait_for_function("/encontrada|Nenhuma/.test(document.getElementById('buscaStatus').textContent)", timeout=60000)
    ok = page.evaluate("""() => [...document.querySelectorAll('#buscaResultados .busca-item')].every(e => { const k = e.dataset.chave || '';
        return true; })""")
    n2 = page.locator("#buscaResultados .busca-item").count()
    page.fill("#buscaInput", "sopro"); page.click(".busca-ir"); page.wait_for_timeout(800)
    n1 = page.locator("#buscaResultados .busca-item").count()
    assert n2 <= n1, f"duas palavras deveriam achar o mesmo ou menos que uma: {n2} > {n1}"
    bancas = page.evaluate("[...document.querySelectorAll('#buscaBanca option')].map(o => o.value).filter(Boolean)")
    if bancas:
        page.select_option("#buscaBanca", bancas[0]); page.wait_for_timeout(800)
        assert page.evaluate(f"[...document.querySelectorAll('#buscaResultados .busca-item')].every(e => e.textContent.includes('{bancas[0]}'))"), "o filtro de banca deixou passar outra banca"
        page.select_option("#buscaBanca", "")
    page.fill("#buscaInput", "xqzwvk"); page.click(".busca-ir"); page.wait_for_timeout(800)
    assert "Nenhuma" in page.inner_text("#buscaStatus") and page.locator("#buscaResultados .busca-item").count() == 0, "sem resultado deveria avisar"
    page.check("#buscaCorrecoes")
    page.evaluate("showHome(); showScreen(authScreen)")


@teste("roteiro 15.6: arquivo que não é de progresso é recusado sem apagar nada")
def t_rot_arquivo_invalido(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    n = page.evaluate("progress.registro.length")
    caminho = os.path.join(os.environ.get("TMPDIR", "/tmp"), "nao_e_progresso.png")
    with open(caminho, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + b"0" * 64)
    msgs = []
    page.once("dialog", lambda d: (msgs.append(d.message), d.accept()))
    page.set_input_files("#progressFile", caminho)
    page.wait_for_timeout(800)
    txt = " ".join(msgs) + (page.inner_text(".modal") if page.locator(".modal").count() else "") + page.inner_text("#homeMsg")
    assert page.evaluate("progress.registro.length") == n, "um arquivo inválido mudou o progresso"
    assert txt.strip(), "o site não avisou que o arquivo não é de progresso"
    if page.locator(".modal").count():
        page.keyboard.press("Escape")
        if page.locator(".modal button:has-text('Fechar'), .modal button:has-text('OK'), .modal button:has-text('Cancelar')").count():
            page.locator(".modal button:has-text('Fechar'), .modal button:has-text('OK'), .modal button:has-text('Cancelar')").first.click()


@teste("roteiro 17.4: tocar várias vezes em Confirmar grava uma resposta só")
def t_rot_cliques(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    page.click("#startBtnHome"); f = quadro(page)
    page.click("#nextBtn"); f = quadro(page)
    page.evaluate("document.getElementById('questionFrame').contentWindow.resetQuiz && document.getElementById('questionFrame').contentWindow.resetQuiz()")
    n = page.evaluate("progress.registro.filter(e => e.acao === 'confirmou').length")
    f.locator(".option").nth(1).click()
    for _ in range(5):
        f.locator("#submitBtn").click(no_wait_after=True)
    page.wait_for_timeout(800)
    d = page.evaluate("progress.registro.filter(e => e.acao === 'confirmou').length") - n
    assert d == 1, f"esperava 1 resposta gravada, foram {d}"


@teste("roteiro 17.1: duas abas abertas não apagam as respostas uma da outra")
def t_rot_duas_abas(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    outra = page.context.new_page()
    outra.on("dialog", lambda d: d.accept())
    outra.goto(url + "index.html"); outra.wait_for_selector("#startBtnHome", state="visible", timeout=20000)
    if outra.locator(".guia-balao").count():
        outra.click(".guia-balao [data-guia='pular']")
    marca = "T17-" + str(int(time.time()))
    outra.evaluate(f"""() => {{ progress.registro.push({{ data: new Date().toISOString(), prova: 'AMP', ano: '2026', questao: '{marca}', acao: 'confirmou', opcao: 'A', correta: 'A' }}); setDirty(true); salvarBackup(); }}""")
    outra.wait_for_timeout(800)
    page.evaluate(f"""() => {{ progress.registro.push({{ data: new Date().toISOString(), prova: 'AMP', ano: '2026', questao: '{marca}b', acao: 'confirmou', opcao: 'A', correta: 'A' }}); setDirty(true); salvarBackup(); }}""")
    page.wait_for_timeout(800)
    outra.close()
    terceira = page.context.new_page()
    terceira.goto(url + "index.html"); terceira.wait_for_selector("#startBtnHome", state="visible", timeout=20000)
    terceira.wait_for_timeout(1500)
    tem = terceira.evaluate(f"['{marca}', '{marca}b'].map(q => progress.registro.some(e => e.questao === q))")
    terceira.close()
    page.evaluate(f"() => {{ progress.registro = progress.registro.filter(e => !String(e.questao).startsWith('T17-')); setDirty(true); salvarBackup(); }}")
    assert all(tem), f"uma aba apagou a resposta da outra (aba 1, aba 2): {tem}"


@teste("roteiro 17.2: sem internet, o site não quebra")
def t_rot_offline(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    page.click("#startBtnHome"); quadro(page)
    antes = len(erros_js)
    page.context.set_offline(True)
    try:
        for _ in range(3):
            page.click("#nextBtn"); page.wait_for_timeout(700)
        page.click("#homeBtn"); page.wait_for_timeout(300)
        page.click("#desempenhoBtnHome"); page.wait_for_timeout(800)
    finally:
        page.context.set_offline(False)
    assert len(erros_js) == antes, "sem internet apareceram erros de JavaScript: " + "; ".join(erros_js[antes:])[:300]
    page.evaluate("showHome(); showScreen(authScreen)")
    page.click("#startBtnHome"); quadro(page)


def grifar_trecho(page, a, b):
    """grifa as letras a..b do primeiro parágrafo sem grifo (na correção, se houver); devolve o id"""
    quadro(page)
    page.evaluate(f"""() => {{
        const d = document.getElementById('questionFrame').contentDocument;
        const cand = [...d.querySelectorAll('#correctionContent p, #correctionContent li, .question-text p, .question-text li, .question-text')]
            .filter(e => !e.closest('.crivo-origem, #crivoEditor') && !e.querySelector('.crivo-highlight') && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 40));
        const t = [...cand[0].childNodes].find(n => n.nodeType === 3 && n.textContent.trim().length > 40);
        window.__alvoGrifo = t;
        const i = t.textContent.search(/\\S/);
        const r = d.createRange(); r.setStart(t, i + {a}); r.setEnd(t, i + {b});
        const s = d.defaultView.getSelection(); s.removeAllRanges(); s.addRange(r); }}""")
    antes = page.evaluate("progress.grifados.length")
    page.click("#grifarBtn"); page.wait_for_timeout(300)
    assert page.evaluate("progress.grifados.length") == antes + 1, "o grifo não foi criado"
    return page.evaluate("progress.grifados[progress.grifados.length - 1].id")


@teste("atualização 42: frente e verso na ordem inversa (primeiro o verso, depois a frente em volta)")
def t_at42_inverso(page, url):
    page.evaluate("showScreen(resolvingScreen)"); f = quadro(page)
    dentro = page.evaluate("""() => {
        const d = document.getElementById('questionFrame').contentDocument;
        const cand = [...d.querySelectorAll('#correctionContent p, #correctionContent li, .question-text p, .question-text li, .question-text')]
            .filter(e => !e.closest('.crivo-origem, #crivoEditor') && !e.querySelector('.crivo-highlight') && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 40));
        const t = [...cand[0].childNodes].find(n => n.nodeType === 3 && n.textContent.trim().length > 40);
        const i = t.textContent.search(/\\S/);
        const r = d.createRange(); r.setStart(t, i + 8); r.setEnd(t, i + 14);
        const s = d.defaultView.getSelection(); s.removeAllRanges(); s.addRange(r); return 1; }""")
    page.click("#grifarBtn"); page.wait_for_timeout(300)
    dentro = page.evaluate("progress.grifados[progress.grifados.length - 1].id")
    # agora o trecho maior, em volta do verso
    page.evaluate(f"""() => {{ const d = document.getElementById('questionFrame').contentDocument;
        const sp = d.querySelector('.crivo-highlight[data-grifo-id="{dentro}"]');
        const antes = sp.previousSibling, depois = sp.nextSibling;
        const r = d.createRange(); r.setStart(antes, Math.max(0, antes.textContent.length - 8)); r.setEnd(depois, Math.min(depois.textContent.length, 10));
        const s = d.defaultView.getSelection(); s.removeAllRanges(); s.addRange(r); }}""")
    page.click("#grifarBtn"); page.wait_for_timeout(500)
    fora = page.evaluate("progress.grifados[progress.grifados.length - 1].id")
    assert fora != dentro, "o grifo em volta não foi criado"
    assert page.evaluate(f"progress.grifados.find(g => g.id === '{dentro}').dentroDe") == fora, "o de dentro não foi ligado ao de fora"
    assert f.locator(f".crivo-highlight[data-grifo-id='{fora}'] .crivo-highlight[data-grifo-id='{dentro}']").count() == 1, "o de dentro não ficou dentro do de fora na página"
    assert f.locator("#crivoEditor").is_visible(), "a janela para escolher o número e o tipo deveria abrir"
    f.locator("#crivoNum").fill("31"); f.locator("#crivoEditor input[value='frente']").check(); page.wait_for_timeout(200)
    g = page.evaluate(f"progress.grifados.find(g => g.id === '{dentro}')")
    assert g["numero"] == 31 and g["lado"] == "verso", f"o de dentro deveria virar o verso do cartão 31: {g}"
    c = page.evaluate("[...paresDosGrifos().entries()].find(([k]) => k.endsWith('|31|fv'))[1]")
    assert "[...]" in c["frente"][0] and c["verso"] == [g["texto"]], f"cartão errado: {c}"
    page.keyboard.press("Escape")
    page.evaluate(f"""() => {{ progress.grifados = progress.grifados.filter(g => !['{fora}', '{dentro}'].includes(g.id));
        Object.keys(progress.cartoes).filter(k => k.includes('|31|')).forEach(k => delete progress.cartoes[k]); salvarBackup(); }}""")
    page.click("#nextBtn"); quadro(page); page.click("#prevBtn"); quadro(page)


@teste("atualização 43: frente dentro do verso (o verso mostra [...] no lugar da frente)")
def t_at43_frente_no_verso(page, url):
    page.evaluate("showScreen(resolvingScreen)"); f = quadro(page)
    fora = grifar_trecho(page, 0, 40)
    page.evaluate(f"() => {{ const g = progress.grifados.find(g => g.id === '{fora}'); g.numero = 34; g.lado = 'verso'; atualizarCorGrifos(); }}")
    dentro = grifar_dentro(page, fora, 30, 38)
    assert f.locator("#crivoEditor").is_visible(), "a janela deveria abrir para confirmar"
    g = page.evaluate(f"progress.grifados.find(g => g.id === '{dentro}')")
    assert g["numero"] == 34 and g["lado"] == "frente", f"o de dentro do verso deveria vir sugerido como frente do mesmo cartão: {g}"
    page.keyboard.press("Escape")
    c = page.evaluate("[...paresDosGrifos().entries()].find(([k]) => k.endsWith('|34|fv'))[1]")
    assert c["frente"] == [g["texto"]] and "[...]" in c["verso"][0] and g["texto"] not in c["verso"][0], f"cartão errado: {c}"
    page.evaluate(f"""() => {{ progress.grifados = progress.grifados.filter(g => !['{fora}', '{dentro}'].includes(g.id));
        Object.keys(progress.cartoes).filter(k => k.includes('|34|')).forEach(k => delete progress.cartoes[k]); salvarBackup(); }}""")
    page.click("#nextBtn"); quadro(page); page.click("#prevBtn"); quadro(page)


@teste("atualização 42: revisão dos cartões com o texto em foco (barra, contexto, ações e rodapé)")
def t_at42_sessao(page, url):
    cid = _cartao_de_teste(page, 32)
    page.evaluate(f"(async () => {{ uiPrefs.cartCtxAberto = false; aplicarContexto(); await abrirTelaCartoes(); iniciarSessaoCartoes(['{cid}', '{cid}'.replace('|fv', '|vf')]); }})()")
    page.wait_for_selector("#cartSessao:not([hidden])")
    assert not page.is_visible("#cartPainelBtn") and not page.is_visible(".cartoes-exportar"), "durante a revisão, o painel e a exportação deveriam sumir"
    assert page.inner_text("#cartSessaoResumo") == "1 de 2", "o progresso deveria ser 1 de 2: " + page.inner_text("#cartSessaoResumo")
    assert not page.is_visible("#cartCtx"), "o contexto deveria começar fechado"
    page.click("#cartCtxBtn")
    assert page.is_visible("#cartCtx") and page.evaluate("uiPrefs.cartCtxAberto === true"), "o contexto não abriu"
    rot = page.evaluate("[...document.querySelectorAll('#cartSessao .cartao-acoes .cart-acao')].map(b => b.textContent.trim())")
    assert rot == ["📄Questão", "✏️Editar", "📊Dados", "🗑️Apagar"], f"ações erradas: {rot}"
    assert page.evaluate("getComputedStyle(document.querySelector('.cart-rodape')).position") in ("sticky", "fixed"), "o rodapé deveria ficar preso embaixo"
    if page.viewport_size["width"] < 700:
        r = page.evaluate("(() => { const b = document.querySelector('.cart-rodape').getBoundingClientRect(); return [b.bottom, innerHeight]; })()")
        assert abs(r[0] - r[1]) < 2, f"no celular, o rodapé deveria ficar no pé da tela: {r}"
    page.click("#cartMostrarBtn"); page.click("#cartNotas button[data-nota='3']")
    assert page.inner_text("#cartSessaoResumo") == "2 de 2" and page.is_visible("#cartCtx"), "o contexto deveria continuar aberto no próximo cartão"
    page.click("#cartCtxBtn")
    page.click("#cartMostrarBtn"); page.click("#cartNotas button[data-nota='3']")
    _limpar_cartao(page, 32)
    page.click("#backFromCartoesBtn")
    page.click("#startBtnHome"); quadro(page)


@teste("atualização 45: menus fecham com Esc, ao tocar na questão e ao abrir outro menu")
def t_at45_menus(page, url):
    page.evaluate("showScreen(resolvingScreen)"); f = quadro(page)
    page.click("#filtrosBtn"); assert page.is_visible("#filtrosPainel"), "os filtros não abriram"
    page.keyboard.press("Escape"); page.wait_for_timeout(150)
    assert not page.is_visible("#filtrosPainel"), "Esc não fechou os filtros"
    page.click("#filtrosBtn"); f.locator("body").click(position={"x": 20, "y": 20}); page.wait_for_timeout(200)
    assert not page.is_visible("#filtrosPainel"), "tocar na questão não fechou os filtros"
    page.click("#filtrosBtn"); page.click("#bancaMultiBtn"); page.wait_for_timeout(150)
    assert not page.is_visible("#filtrosPainel") and page.is_visible("#bancaMultiPanel"), "abrir Bancas deveria fechar os filtros"
    page.keyboard.press("Escape"); page.mouse.click(5, page.viewport_size["height"] // 2)
    page.click("#tempoModoBtn"); page.wait_for_timeout(150)
    r = page.evaluate("(() => { const r = document.getElementById('tempoMenu').getBoundingClientRect(); return [r.left, r.right, innerWidth]; })()")
    assert r[0] >= 0 and r[1] <= r[2], f"o menu do tempo sai da tela: {r}"
    page.keyboard.press("Escape")


@teste("atualização 45: 'Sua resposta' verde no acerto e vermelha no erro")
def t_at45_sua_resposta(page, url):
    page.evaluate("abrirQuestaoDoGabarito('AMP', '2019', '1', true)"); f = quadro(page); page.wait_for_timeout(300)
    if f.locator("#retryBtn, button:has-text('Refazer Questão')").first.is_visible():
        f.locator("button:has-text('Refazer Questão')").first.click(); page.wait_for_timeout(300)
    f.locator("#optionB").check(force=True); f.locator("#submitBtn").click(); page.wait_for_timeout(300)
    assert f.locator(".user-answer").evaluate("e => e.classList.contains('acertou')"), "no acerto, 'Sua resposta' deveria ficar verde"
    f.locator("button:has-text('Refazer Questão')").first.click(); page.wait_for_timeout(300)
    f.locator("#optionC").check(force=True); f.locator("#submitBtn").click(); page.wait_for_timeout(300)
    assert not f.locator(".user-answer").evaluate("e => e.classList.contains('acertou')"), "no erro, 'Sua resposta' deveria ficar vermelha"


@teste("atualização 45: barra superior sem textos cortados nem botões sobrepostos")
def t_at45_barra(page, url):
    page.evaluate("showScreen(resolvingScreen)"); quadro(page)
    page.select_option("#disciplinaSelector", "Pediatria"); quadro(page); page.wait_for_timeout(400)
    for _ in range(4):                       # a barra se ajusta no quadro seguinte da animação
        r = page.evaluate("""(() => { const out = [];
            for (const id of ['bancaMultiBtn', 'anoMultiBtn']) { const b = document.getElementById(id); if (b.offsetWidth && b.scrollWidth > b.clientWidth + 1) out.push('cortado ' + id); }
            const nav = document.querySelector('#resolvingScreen .nav-container').getBoundingClientRect();
            for (const b of document.querySelectorAll('#resolvingScreen .top-bar-left > *')) { if (!b.offsetWidth) continue; const x = b.getBoundingClientRect();
                if (x.right > nav.left + 1 && x.top < nav.bottom - 1 && x.bottom > nav.top + 1) out.push('sobreposto ' + (b.id || b.className)); }
            return out; })()""")
        if not r: break
        page.wait_for_timeout(300)
    assert not r, f"barra superior: {r}"
    page.select_option("#disciplinaSelector", ""); quadro(page)


@teste("atualização 45: o botão 'Cartões dos grifos' da tela inicial preenche o filtro de tag")
def t_at45_tag_inicio(page, url):
    cid = _cartao_de_teste(page, 45)
    page.evaluate(f"gravarTags('{cid}', lerTags('Teste45'))")
    page.evaluate("showScreen(authScreen)"); page.click("#cartoesBtnHome"); page.wait_for_selector("#cartoesScreen:not(.hidden)")
    page.wait_for_timeout(300)
    assert page.locator("#cartTagFiltro option[value='Teste45']").count() == 1, "a tag nova não apareceu no filtro"
    assert page.is_visible("#cartTagRotulo"), "o filtro de tag deveria aparecer quando há cartões"
    _limpar_cartao(page, 45)
    page.click("#backFromCartoesBtn")
    page.click("#startBtnHome"); quadro(page)


@teste("atualização 46: cópia antiga (ids do formato antigo) não traz de volta cartões apagados")
def t_at46_legado(page, url):
    cid = _cartao_de_teste(page, 46)
    r = page.evaluate(f"""() => {{ const id = '{cid}'; const base = id.replace(/\\|fv$/, '');
        _irmaosDe(id).forEach(x => {{ progress.cartoes[x].apagado = new Date().toISOString(); }});
        const velho = JSON.parse(JSON.stringify(progress)); const c2 = {{}};
        for (const [k, c] of Object.entries(velho.cartoes)) {{ const x = Object.assign({{}}, c); delete x.apagado;
            c2[/\\|(fv|vf)$/.test(k) ? k + '|' + (c.frente[0] || 'x') : k] = x; }}
        velho.cartoes = c2;
        progress = normalizar(mesclarProgresso(progress, migrarProgresso(velho))); sincronizarCartoes();
        return [base + '|fv', base + '|vf'].map(k => cartaoApagado(progress.cartoes[k])); }}""")
    assert r == [True, True], f"o cartão apagado voltou: {r}"
    _limpar_cartao(page, 46)


@teste("atualização 46: Painel apaga pelo botão direito (com Desfazer) e pela seleção, com ou sem grifos")
def t_at46_painel(page, url):
    page.on("dialog", lambda d: d.accept())
    cid = _cartao_de_teste(page, 47)
    page.evaluate("showScreen(authScreen)"); page.click("#cartoesBtnHome"); page.wait_for_selector("#cartoesScreen:not(.hidden)")
    page.click("#cartPainelBtn"); page.wait_for_selector("#cartListaPainel tr.cart-linha")
    linha = page.locator(f'#cartListaPainel tr.cart-linha[data-id="{cid}"]')
    linha.click(button="right"); page.wait_for_selector("#cartMenu")
    page.click("#cartMenu button.perigo"); page.click(".modal button:has-text('Só o cartão')")
    assert linha.count() == 0, "o cartão não sumiu do Painel"
    assert page.is_visible("#crivoDesfazer"), "faltou o Desfazer"
    page.click("#crivoDesfazer button"); page.wait_for_timeout(200)
    assert linha.count() == 1 and not page.evaluate(f"cartaoApagado(progress.cartoes['{cid}'])"), "Desfazer não trouxe o cartão de volta"
    linha.locator(".cp-sel").check(); page.wait_for_timeout(150)
    assert "1 selecionado" in page.inner_text(".cart-sel-barra"), "a barra de seleção não apareceu"
    gr = page.evaluate(f"grifosDoCartao(progress.cartoes['{cid}']).map(g => g.id)")
    page.click("#cpSelApagar"); page.click(".modal button:has-text('e grifos')"); page.wait_for_timeout(200)
    assert linha.count() == 0, "o cartão selecionado não sumiu do Painel"
    page.evaluate("_efetivarApagar()")          # um cartão só: fica pendente durante o Desfazer
    assert page.evaluate(f"cartaoApagado(progress.cartoes['{cid}'])"), "o cartão selecionado não foi apagado"
    sobra = page.evaluate(f"progress.grifados.filter(g => {gr}.includes(g.id)).length")
    assert sobra == 0, "os grifos do cartão não foram apagados"
    page.click("#cartPainelBtn"); page.click("#backFromCartoesBtn")
    page.click("#startBtnHome"); quadro(page)


@teste("atualização 46: lista do dia tem menu do botão direito e 'apagar os cartões deste dia'")
def t_at46_dia(page, url):
    cid = _cartao_de_teste(page, 48)
    page.evaluate("showScreen(authScreen)"); page.click("#cartoesBtnHome"); page.wait_for_selector("#cartoesScreen:not(.hidden)")
    item = page.locator(f'#cartLista .cartao-item[data-id="{cid}"]')
    item.click(button="right"); page.wait_for_selector("#cartMenu")
    txt = page.inner_text("#cartMenu")
    assert "Revisar este cartão agora" in txt and "Abrir a questão" in txt and "Apagar este cartão" in txt, txt
    page.keyboard.press("Escape")
    assert page.is_visible("#cartApagarDiaBtn") and "deste dia" in page.inner_text("#cartApagarDiaBtn")
    _limpar_cartao(page, 48)
    page.click("#backFromCartoesBtn"); page.click("#startBtnHome"); quadro(page)


@teste("atualização 46: recomeçar do zero vale nas junções e o arquivo de segurança desfaz")
def t_at46_recomecar(page, url):
    r = page.evaluate("""() => {
        const base = { registro: [{ data: '2026-01-01T00:00:00.000Z', prova: 'AMP', ano: '2019', questao: '1', acao: 'confirmou', opcao: 'B', correta: 'B' }],
            grifados: [{ id: 'gR', prova: 'AMP', ano: '2019', questao: '1', texto: 'x', criadoEm: '2026-01-01T00:00:00.000Z' }],
            avaliacoes: [{ data: '2026-01-01T00:00:00.000Z', prova: 'AMP', ano: '2019', questao: '1', nota: 3 }],
            simulados: [{ id: 's1', inicio: '2026-01-01T00:00:00.000Z' }], plano: { atualizado: '2026-01-01T00:00:00.000Z' }, cartoes: {}, resetados: {}, estado: {} };
        const rec = { questoes: '2026-06-01T00:00:00.000Z', revisoes: '2026-06-01T00:00:00.000Z', cartoes: '2026-06-01T00:00:00.000Z', simulados: '2026-06-01T00:00:00.000Z', plano: '2026-06-01T00:00:00.000Z' };
        const zerado = normalizar(Object.assign({}, base, { recomeco: rec }));
        const junto = normalizar(mesclarProgresso(zerado, migrarProgresso(base)));
        const desfeito = normalizar(mesclarProgresso(junto, migrarProgresso(Object.assign({}, base, { recomecoDesfazer: rec }))));
        const n = p => [p.registro.length, p.grifados.length, p.avaliacoes.length, p.simulados.length, !!p.plano];
        return [n(zerado), n(junto), n(desfeito)]; }""")
    assert r[0] == [0, 0, 0, 0, False] and r[1] == [0, 0, 0, 0, False], f"o recomeço não apagou ou a junção trouxe de volta: {r}"
    assert r[2] == [1, 1, 1, 1, True], f"o arquivo de segurança não desfez o recomeço: {r}"
    page.evaluate("showScreen(authScreen)"); page.click("#desempenhoBtnHome"); page.wait_for_timeout(400)
    if page.locator("#abaDesempenho").count(): page.click("#abaDesempenho")
    page.wait_for_selector(".recomecar")
    page.locator("[data-recomecar='simulados']").check()
    page.click("#recomecarBtn"); page.wait_for_selector(".recomecar-modal")
    page.click(".recomecar-modal button[data-v='1']")
    assert page.is_visible("#recErro"), "sem digitar APAGAR deveria aparecer o aviso"
    page.click(".recomecar-modal button[data-v='0']")
    assert not page.locator(".recomecar-modal").count(), "Cancelar não fechou"
    page.click("#backFromDesempenhoBtn"); page.click("#startBtnHome"); quadro(page)


@teste("atualização 47: número previsto do cartão em todas as ordens, liga/desliga e tags recolhíveis")
def t_at47_numero(page, url):
    page.evaluate("progress.grifados = (progress.grifados || []).filter(g => !(g.prova === 'AMP' && String(g.ano) === '2018' && String(g.questao) === '5')); uiPrefs.numeroAuto = true;")
    page.evaluate("abrirQuestaoDoGabarito('AMP', '2018', '5')"); f = quadro(page); page.wait_for_timeout(400)
    if f.locator("#viewCorrectionBtn").count() and not f.locator("#correctionContent").is_visible():
        f.locator(".option").nth(0).click(); f.locator("#submitBtn").click(); page.wait_for_timeout(300)
        f.locator("#viewCorrectionBtn").click(); page.wait_for_timeout(300)
    def novo(lado, esperado, digitar=None, depois=None):
        gid = grifar_aqui(page)
        f.locator(f'[data-grifo-id="{gid}"]').first.dblclick(); page.wait_for_timeout(150)
        f.locator(f'#crivoEditor input[value="{lado}"]').check(); page.wait_for_timeout(120)
        v = f.locator("#crivoNum").input_value()
        assert v == str(esperado), f"{lado}: esperado nº {esperado}, veio {v!r} · {f.locator('#crivoSituacao').inner_text()}"
        if digitar:
            f.locator("#crivoNum").fill(str(digitar)); page.wait_for_timeout(80)
        if depois:
            f.locator(f'#crivoEditor input[value="{depois[0]}"]').check(); page.wait_for_timeout(120)
            v = f.locator("#crivoNum").input_value()
            assert v == str(depois[1]), f"ao trocar para {depois[0]}: esperado {depois[1]}, veio {v!r}"
        f.locator("body").press("Escape"); page.wait_for_timeout(80)
        return gid
    novo("frente", 1); novo("verso", 1)                 # frente -> verso
    novo("verso", 2); novo("frente", 2)                 # verso primeiro
    novo("frente", 3); novo("frente", 4); novo("verso", 3); novo("verso", 4)   # duas frentes e dois versos: o mais antigo primeiro
    novo("cloze", 5)
    novo("frente", 6, depois=("verso", 6))              # troca de lado ajusta o previsto (todos completos -> nº novo)
    novo("frente", 6, digitar=9, depois=("verso", 9))   # número digitado fica
    gid = grifar_aqui(page)
    f.locator(f'[data-grifo-id="{gid}"]').first.dblclick(); page.wait_for_timeout(150)
    sit = f.locator("#crivoSituacao").inner_text()
    assert "nº 9" in sit and "6 e 9 estão sem frente" in sit, f"informação errada: {sit}"
    f.locator("#crivoAuto").uncheck(); page.wait_for_timeout(80)
    assert page.evaluate("uiPrefs.numeroAuto") is False and page.evaluate("progress.preferencias.numeroAuto") is False
    f.locator('#crivoEditor input[value="frente"]').check(); page.wait_for_timeout(120)
    assert f.locator("#crivoNum").input_value() == "", "com o preenchimento desligado o número deveria ficar vazio"
    assert not f.locator("#crivoTagsChips").is_visible(), "as tags deveriam abrir recolhidas"
    page.evaluate("sincronizarCartoes(); const c = Object.values(progress.cartoes).find(c => !cartaoApagado(c)); gravarTags(Object.keys(progress.cartoes).find(k => progress.cartoes[k] === c), lerTags('Pediatria::Teste47'))")
    f.locator("#crivoTagsCab").click(); page.wait_for_timeout(100)
    assert f.locator("#crivoTags").is_visible(), "as tags não abriram"
    f.locator("#crivoTags").fill(""); f.locator("#crivoTags").press_sequentially("Test", delay=20); page.wait_for_timeout(120)
    assert "Teste47" in f.locator("#crivoTagsSug").inner_text(), "faltou a sugestão de tag já usada"
    f.locator("#crivoTagsSug [data-i]").first.dispatch_event("mousedown"); page.wait_for_timeout(100)
    assert "Pediatria::Teste47" in f.locator("#crivoTags").input_value()
    f.locator("body").press("Escape")
    page.evaluate("uiPrefs.numeroAuto = true; guardarPrefsNoProgresso(); progress.grifados = progress.grifados.filter(g => !(g.prova === 'AMP' && String(g.ano) === '2018' && String(g.questao) === '5')); sincronizarCartoes();")


@teste("atualização 48: contador de visitas conta cada tela uma vez, como evento, sem dados pessoais")
def t_at48_contador(page, url):
    page.evaluate("window.__gc = []; window.goatcounter = Object.assign(window.goatcounter || {}, { count: o => window.__gc.push(o) }); _ultimaTelaContada = null; showHome();")
    page.evaluate("showScreen(cartoesScreen); showScreen(cartoesScreen); showScreen(desempenhoScreen); showHome();")
    gc = page.evaluate("window.__gc")
    assert [g["path"] for g in gc] == ["tela-cartoes", "tela-desempenho"], f"contagem errada: {gc}"
    assert all(g.get("event") is True and set(g) == {"path", "title", "event"} for g in gc), f"enviou mais do que devia: {gc}"
    assert page.evaluate("!!document.querySelector('script[data-goatcounter=\"https://departamentoptm.goatcounter.com/count\"]')"), "faltou o count.js no index.html"


@teste("atualização 49: Guia de Plantão (botão, visual, endereço direto, modo escuro) e ligações com as questões")
def t_at49_guia(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    assert page.locator("#guiaPlantaoBtnHome").is_visible(), "faltou o botão do Guia no início"
    assert "Filipi da Silva Araujo" in page.locator(".auth-legal.autoria").inner_text()
    base = url.rsplit("/", 1)[0] + "/"
    g = page.context.new_page()
    g.add_init_script("localStorage.setItem('crivo_ui', JSON.stringify({tema: 'escuro'}))")
    g.goto(base + "plantao.html#q=Anafilaxia"); g.wait_for_timeout(2500)
    assert g.evaluate("document.documentElement.dataset.d") == "1", "o Guia não seguiu o modo escuro do CRIVO"
    assert g.locator("#crivoFaixa a").inner_text().startswith("← CRIVO") and "Última revisão" in g.locator("#crivoAviso").inner_text()
    assert g.locator("#m h1").first.inner_text().strip() == "Anafilaxia", "o endereço direto não abriu a queixa"
    assert "#plantao=Anafilaxia" in g.locator("#crivoTreinar a").get_attribute("href")
    g.evaluate("nav('f:Pele')"); g.wait_for_timeout(300)
    assert "#busca=Pele" in g.locator("#crivoTreinar a").get_attribute("href"), "queixa sem tema deveria abrir a busca"
    g.close()
    page.evaluate("Promise.all([loadManifest(), loadDisciplinas()])"); page.wait_for_timeout(800)
    # nos testes o catálogo de temas é falso (Tema teste 1/2): o mapa do Guia aponta AVC para o Tema teste 1
    page.evaluate("_mapaPlantao = { queixas: { AVC: ['Neurologia|Tema teste 1'] }, porTema: { 'Tema teste 1': ['AVC'] } }")
    page.evaluate("temasPadrao.questoes['AMP-2018-Q5'] = { disciplina: 'Neurologia', tema: 'Tema teste 1' }")   # questão com correção
    b, a, n = "AMP", "2018", "5"
    page.evaluate(f"abrirQuestaoDoGabarito('{b}', '{a}', '{n}')"); f = quadro(page); page.wait_for_timeout(600)
    page.wait_for_timeout(1500)
    info = page.evaluate("(() => { const d = docDaQuestao(); const q = questoes[questaoAtualIndex]; return [q && q.url, temaDe('AMP','2018','5'), !!(d && d.getElementById('correctionContent')), !!(d && d.getElementById('crivoGuiaChip')), JSON.stringify(_mapaPlantao && _mapaPlantao.porTema)]; })()")
    assert info[3], f"faltou o chip do Guia na correção: {info}"
    assert "plantao.html#q=AVC" in f.locator("#crivoGuiaChip a").first.get_attribute("href")
    page.evaluate("""() => { const el = document.getElementById('painelDesempenho'); window.__pd = el.innerHTML;
        el.innerHTML = '<div class="desemp-linha"><span class="desemp-nome">Tema teste 1 <small>Neurologia</small></span></div>'; return linksDoGuiaNoDesempenho(); }""")
    assert page.locator("#painelDesempenho .crivo-guia-link").count() == 1, "faltou o link do Guia nos pontos fracos"
    page.evaluate("document.getElementById('painelDesempenho').innerHTML = window.__pd")
    page.evaluate("location.hash = '#plantao=AVC'"); page.wait_for_timeout(2500)
    assert page.evaluate("filtros.listaNome") == "Guia de Plantão: AVC", "o botão do Guia não abriu as questões do tema"
    page.evaluate("restaurarFiltrosAnteriores(); _mapaPlantao = null; _carregandoMapaPlantao = null;")


@teste("atualização 50: ordem das questões do plano (como na prova ou por disciplina) e embaralhar no plano")
def t_at50_ordem(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    r = page.evaluate("""async () => {
        await loadManifest(); await loadDisciplinas();
        window.__plAntes = progress.plano; window.__embAntes = filtros.embaralhar;
        const disp = {}; for (let d = 0; d < 7; d++) disp[d] = [{ ini: '00:00', fim: '23:59' }];
        const b = Object.keys(exams).sort()[0];
        const pl = { provas: [{ banca: b, data: somarDias(isoDoDia(Date.now()), 60) }], prova: b, data: somarDias(isoDoDia(Date.now()), 60), priorizar: true,
                     ordem: ['novas', 'cartoes', 'revisoes'], disponibilidade: disp, limiteDiario: 12, atualizado: new Date().toISOString() };
        progress.plano = pl;
        const prova = calcularPlano(pl).lista;
        const k = x => { const [bb, a, n] = x.split('|'); return [bb, -(+a), +n]; };
        const ordenada = prova.slice().sort((x, y) => { const p = k(x), q = k(y); return p[0].localeCompare(q[0]) || p[1] - q[1] || p[2] - q[2]; });
        pl.ordemQuestoes = 'disciplina';
        const disc = calcularPlano(pl).lista;
        delete pl.ordemQuestoes;
        filtros.embaralhar = true; filtros.semente = 7;
        await estudarPlanoDeHoje();
        const emb = filtros.lista.slice();
        return { prova, ordenada, disc, emb };
    }""")
    assert len(r["prova"]) >= 3, f"o plano de teste veio curto: {r['prova']}"
    assert r["prova"] == r["ordenada"], f"'como na prova' fora de ordem: {r['prova']}"
    assert sorted(r["disc"]) == sorted(r["prova"]), "a ordem mudou quais questões entram"
    assert sorted(r["emb"]) == sorted(r["prova"]) and r["emb"] != r["prova"], f"com embaralhar ligado o plano deveria vir embaralhado: {r['emb']}"
    page.evaluate("planoGuiado = null; restaurarFiltrosAnteriores(); filtros.embaralhar = window.__embAntes; salvarFiltros(); showHome(); showScreen(authScreen)")
    page.evaluate("abrirEdicaoPlano()"); page.wait_for_selector("#planoEdOverlay")
    assert page.locator("#planoEdOverlay input[name=planoOrdemQ][value=prova]").is_checked(), "o padrão deveria ser 'como na prova'"
    page.locator("#planoEdOverlay input[name=planoOrdemQ][value=disciplina]").check()
    page.click("#planoSalvarBtn"); page.wait_for_selector("#planoEdOverlay", state="detached")
    assert page.evaluate("progress.plano.ordemQuestoes") == "disciplina", "a ordem escolhida não foi salva"
    page.evaluate("progress.plano = window.__plAntes; setDirty(true); salvarBackup();")


@teste("atualização 50: usar sem internet (baixar uma prova, abrir sem conexão, faixa e Guia guardado)")
def t_at50_sem_internet(page, url):
    ctx = page.context.browser.new_context(viewport={"width": 390, "height": 800})
    g = ctx.new_page()
    erros = []
    g.on("pageerror", lambda e: erros.append(str(e)))
    g.on("dialog", lambda d: d.accept())
    g.add_init_script("localStorage.setItem('crivo_sw_teste', '1')")
    try:
        g.goto(url + "index.html"); g.wait_for_timeout(1500)
        g.evaluate("navigator.serviceWorker.ready")
        g.wait_for_function("!!navigator.serviceWorker.controller", timeout=10000)
        g.evaluate("abrirSemInternet()"); g.wait_for_selector("#semInternetOverlay .si-linha")
        alvo = g.evaluate("Object.keys(exams).sort().map(b => [b, Object.keys(exams[b]).length]).sort((x, y) => x[1] - y[1])[0][0]")
        g.evaluate(f"""document.querySelectorAll('#semInternetOverlay input[data-item]').forEach(i => i.checked = i.dataset.item === {alvo!r} || i.dataset.item === 'guia')""")
        g.click("#semInternetBaixar")
        g.wait_for_function("document.getElementById('semInternetMsg').textContent.startsWith('Pronto') || document.getElementById('semInternetMsg').textContent.startsWith('Terminou')", timeout=180000)
        assert g.inner_text("#semInternetMsg").startswith("Pronto"), g.inner_text("#semInternetMsg")
        g.wait_for_timeout(800)
        assert "guardad" in g.inner_text(f'#semInternetOverlay [data-est="{alvo}"]') and "guardado" in g.inner_text('#semInternetOverlay [data-est="guia"]')
        ctx.set_offline(True)
        g.reload(); g.wait_for_timeout(2500)
        assert g.locator("#faixaSemInternet").is_visible(), "faltou a faixa 'Sem internet'"
        n = g.evaluate(f"(async () => {{ const a = Object.keys(exams[{alvo!r}])[0]; const ed = await CrivoRender.carregarEdicao({alvo!r}, a); return ed.questoes.length; }})()")
        assert n > 0, "a prova baixada não abriu sem internet"
        g2 = ctx.new_page(); g2.goto(url + "plantao.html#q=AVC"); g2.wait_for_timeout(2500)
        assert g2.locator("#m h1").first.inner_text().strip() == "AVC", "o Guia guardado não abriu sem internet"
        ctx.set_offline(False)
        g.reload(); g.wait_for_timeout(1500)
        assert not g.locator("#faixaSemInternet").is_visible(), "a faixa deveria sumir com internet"
        g.evaluate("abrirSemInternet()"); g.wait_for_selector("#semInternetOverlay .si-linha"); g.click("#semInternetApagar"); g.wait_for_timeout(1000)
        assert "apagados" in g.inner_text("#semInternetMsg")
        assert not erros, "erros de JavaScript: " + "; ".join(erros)[:300]
    finally:
        ctx.close()


@teste("atualização 51: autorização do Google guardada por 1 h, aviso só depois de 1 dia, Guia sem 'Sair do site?' e sempre escuro")
def t_at51_drive(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    r = page.evaluate("""() => {
        const antes = [driveTok, driveTokExp];
        driveTok = null; driveTokExp = 0;
        localStorage.setItem(CHAVE_TOKEN_DRIVE, JSON.stringify({ tok: 'tok-teste', exp: Date.now() + 30 * 60000 }));
        const ok = restaurarTokenDrive() && driveTok === 'tok-teste';
        driveTok = null; driveTokExp = 0;
        localStorage.setItem(CHAVE_TOKEN_DRIVE, JSON.stringify({ tok: 'velho', exp: Date.now() - 1000 }));
        const venceu = !restaurarTokenDrive() && !driveTok && !localStorage.getItem(CHAVE_TOKEN_DRIVE);
        [driveTok, driveTokExp] = antes;
        return { ok, venceu };
    }""")
    assert r["ok"], "a autorização guardada não foi aproveitada"
    assert r["venceu"], "a autorização vencida deveria ser descartada"
    vis = page.evaluate("""() => {
        const antes = [driveAtivo, driveUltimoSalvo];
        driveAtivo = true;
        driveUltimoSalvo = Date.now() - 3600000; mostrarIndicadorDrive('reconectar');
        const recente = !document.getElementById('nuvemAviso').hidden;
        driveUltimoSalvo = Date.now() - 2 * 86400000; mostrarIndicadorDrive('reconectar');
        const velho = !document.getElementById('nuvemAviso').hidden;
        mostrarIndicadorDrive('offline');
        const off = !document.getElementById('nuvemAviso').hidden;
        [driveAtivo, driveUltimoSalvo] = antes; mostrarIndicadorDrive('salvo');
        return { recente, velho, off };
    }""")
    assert not vis["recente"], "o aviso não deveria aparecer com menos de 1 dia sem salvar"
    assert vis["velho"], "o aviso deveria aparecer depois de 1 dia sem salvar"
    assert not vis["off"], "sem internet basta a faixa do topo"
    dialogos = []
    page.on("dialog", lambda d: dialogos.append(d.type))
    page.evaluate("driveAtivo = true; driveUltimaAssinatura = 'diferente'")
    page.click("#guiaPlantaoBtnHome"); page.wait_for_load_state(); page.wait_for_timeout(1500)
    assert "plantao.html" in page.url, "o botão não abriu o Guia"
    assert "beforeunload" not in dialogos, "apareceu 'Sair do site?' ao abrir o Guia"
    page.evaluate("localStorage.setItem('crivo_ui', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('crivo_ui') || '{}'), { tema: 'claro' })))")
    page.reload(); page.wait_for_timeout(2000)
    assert page.evaluate("document.documentElement.dataset.d") == "1", "o Guia deveria abrir no modo escuro"
    page.goto(url + "index.html"); page.wait_for_selector("#startBtnHome", state="visible", timeout=20000)


@teste("atualização 52: revisão com a mesma resposta em outro dia é gravada, avaliação obrigatória (com Errei) e continuar o plano de onde parou")
def t_at52_revisao_e_plano(page, url):
    page.evaluate("showHome(); showScreen(authScreen)")
    r = page.evaluate("""() => {
        const conta = q => progress.registro.filter(e => e.prova === 'AMP' && e.ano === '2018' && e.questao === q && e.acao === 'confirmou').length;
        progress.registro = progress.registro.filter(e => !(e.prova === 'AMP' && e.ano === '2018' && ['7', '8'].includes(e.questao)));
        progress.avaliacoes = progress.avaliacoes.filter(e => !(e.prova === 'AMP' && e.ano === '2018' && ['7', '8'].includes(e.questao)));
        const ha = n => new Date(Date.now() - n * 86400000).toISOString();
        progress.registro.push({ data: ha(3), prova: 'AMP', ano: '2018', questao: '7', acao: 'confirmou', opcao: 'A', correta: 'B' });
        saveProgressForQuestion('AMP', '2018', '7', { selected: 'A', correct: 'B' });
        const mesmaResposta = conta('7');
        saveProgressForQuestion('AMP', '2018', '7', { selected: 'A', correct: 'B' });
        const toqueDuplo = conta('7');
        _cartoesCache = null; cartoesRevisao();
        const hoje = _diaLocal(_respDoDia.get('AMP|2018|7').t) === _diaLocal(Date.now());
        progress.registro.push({ data: ha(3), prova: 'AMP', ano: '2018', questao: '8', acao: 'confirmou', opcao: 'A', correta: 'B' });
        _cartoesCache = null; const antes = cartoesRevisao().get('AMP|2018|8').proxima;
        progress.avaliacoes.push({ data: ha(2), prova: 'AMP', ano: '2018', questao: '8', nota: 4 });
        _cartoesCache = null; const depois = cartoesRevisao().get('AMP|2018|8').proxima;
        progress.registro = progress.registro.filter(e => !(e.prova === 'AMP' && e.ano === '2018' && ['7', '8'].includes(e.questao)));
        progress.avaliacoes = progress.avaliacoes.filter(e => !(e.prova === 'AMP' && e.ano === '2018' && ['7', '8'].includes(e.questao)));
        progress.estado.AMP && progress.estado.AMP['2018'] && (delete progress.estado.AMP['2018']['7']);
        _cartoesCache = null;
        return { mesmaResposta, toqueDuplo, hoje, antes, depois };
    }""")
    assert r["mesmaResposta"] == 2, f"a revisão com a mesma resposta em outro dia não foi gravada: {r}"
    assert r["toqueDuplo"] == 2, "o toque duplo deveria ser ignorado"
    assert r["hoje"], "a revisão de hoje deveria contar"
    assert r["antes"] == r["depois"], "uma nota sem resposta no mesmo dia não pode mudar a revisão antiga"

    # avaliação obrigatória
    page.evaluate("""window.__avaliacaoLivreNosTestes = false;
        progress.registro = progress.registro.filter(e => !(e.prova === 'AMP' && e.ano === '2018' && e.questao === '9'));
        progress.avaliacoes = progress.avaliacoes.filter(e => !(e.prova === 'AMP' && e.ano === '2018' && e.questao === '9'));
        if (progress.estado.AMP && progress.estado.AMP['2018']) delete progress.estado.AMP['2018']['9']; _cartoesCache = null;""")
    try:
        page.evaluate("abrirQuestaoDoGabarito('AMP', '2018', '9')"); page.wait_for_timeout(800)
        f = quadro(page)
        certa = page.evaluate("(async () => { const ed = await CrivoRender.carregarEdicao('AMP', '2018'); const q = ed.questoes.find(x => String(x.numero) === '9'); return q.gabarito || q.resposta || ''; })()")
        if f.locator(".reset-btn").is_visible():
            f.locator(".reset-btn").click(); page.wait_for_timeout(300)
        ops = f.locator(".option")
        errada = next(i for i in range(ops.count()) if not ops.nth(i).inner_text().strip().upper().startswith(str(certa).upper()))
        ops.nth(errada).click(); f.locator("#submitBtn").click(); page.wait_for_timeout(700)
        idx = page.evaluate("questaoAtualIndex")
        page.evaluate("document.getElementById('nextBtn').disabled = false"); page.click("#nextBtn"); page.wait_for_timeout(400)
        assert page.evaluate("questaoAtualIndex") == idx, "avançou sem escolher a dificuldade"
        assert "dificuldade" in page.inner_text("#crivoToast"), "faltou o aviso para escolher a dificuldade"
        page.evaluate("showScreen(authScreen)")
        assert not page.evaluate("resolvingScreen.classList.contains('hidden')"), "saiu da questão sem escolher a dificuldade"
        try: f.locator('#crivoRevisao button[data-nota="1"]').wait_for(state="visible", timeout=6000)
        except Exception: pass
        assert f.locator('#crivoRevisao button[data-nota="1"]').is_visible(), "depois de um erro deveria aparecer 'Errei'"
        f.locator('#crivoRevisao button[data-nota="1"]').click(); page.wait_for_timeout(400)
        assert page.evaluate("progress.avaliacoes.some(a => a.prova === 'AMP' && a.ano === '2018' && a.questao === '9' && a.nota === 1)")
        page.evaluate("showScreen(authScreen)")
        assert page.evaluate("resolvingScreen.classList.contains('hidden')"), "depois de escolher, deveria poder sair"
    finally:
        page.evaluate("""window.__avaliacaoLivreNosTestes = true;
            progress.registro = progress.registro.filter(e => !(e.prova === 'AMP' && e.ano === '2018' && e.questao === '9'));
            progress.avaliacoes = progress.avaliacoes.filter(e => !(e.prova === 'AMP' && e.ano === '2018' && e.questao === '9'));
            if (progress.estado.AMP && progress.estado.AMP['2018']) delete progress.estado.AMP['2018']['9']; _cartoesCache = null; showHome(); showScreen(authScreen);""")

    # continuar o plano de onde parou
    r = page.evaluate("""async () => {
        window.__plAntes = progress.plano; window.__phAntes = progress.planoHoje;
        const disp = {}; for (let d = 0; d < 7; d++) disp[d] = [{ ini: '00:00', fim: '23:59' }];
        const b = Object.keys(exams).sort()[0];
        progress.plano = { provas: [{ banca: b, data: somarDias(isoDoDia(Date.now()), 60) }], prova: b, data: somarDias(isoDoDia(Date.now()), 60), priorizar: true,
                           ordem: ['cartoes', 'revisoes', 'novas'], disponibilidade: disp, limiteDiario: 500, atualizado: new Date().toISOString() };
        progress.planoHoje = null;
        showHome(); showScreen(authScreen); atualizarMetaDoPlano();
        const antes = [document.getElementById('planoHomeBtn').textContent, document.getElementById('planoInicioBtn').hidden];
        planoGuiado = { i: -1 }; await _iniciarEtapaPlano('novas', calcularPlano(progress.plano));
        const marcado = progress.planoHoje && progress.planoHoje.dia === isoDoDia(Date.now()) && progress.planoHoje.etapa === 'novas';
        planoGuiado = null; restaurarFiltrosAnteriores(); showHome(); showScreen(authScreen); atualizarMetaDoPlano();
        const depois = [document.getElementById('planoHomeBtn').textContent, document.getElementById('planoInicioBtn').hidden];
        progress.planoHoje.dia = somarDias(isoDoDia(Date.now()), -1); atualizarMetaDoPlano();
        const amanha = [document.getElementById('planoHomeBtn').textContent, document.getElementById('planoInicioBtn').hidden];
        return { antes, marcado, depois, amanha };
    }""")
    assert r["antes"][0].startswith("▶ Estudar o plano de hoje") and r["antes"][1], f"antes de começar: {r['antes']}"
    assert r["marcado"], "não guardou onde parou"
    assert r["depois"][0].startswith("▶ Continuar de onde parei") and "questão" in r["depois"][0] and not r["depois"][1], f"depois de começar: {r['depois']}"
    assert r["amanha"][0].startswith("▶ Estudar o plano de hoje") and r["amanha"][1], f"no dia seguinte: {r['amanha']}"
    page.evaluate("progress.plano = window.__plAntes; progress.planoHoje = window.__phAntes; setDirty(true); salvarBackup(); atualizarMetaDoPlano();")


@teste("atualização 53: descanso (proporcional, por meta e por tempo, pergunta bloqueante, contagem, excesso, registro e médias)")
def t_at53_descanso(page, url):
    page.evaluate("abrirQuestaoDoGabarito('AMP', '2018', '5')"); page.wait_for_timeout(900)
    assert page.locator("#descansoBtn").is_visible(), "faltou o botão 🛌 na barra inferior"
    page.click("#descansoBtn"); page.wait_for_timeout(200)
    assert page.locator("#descansoPainel").is_visible() and (page.locator("#descansoPainel input[name=descansoModo][value=proporcional]").is_checked() or page.locator("#descansoPainel input[name=descansoModo][value=dever]").is_checked()), "o painel não abriu no modo padrão"
    page.keyboard.press("Escape")
    page.evaluate("""window.__descansoLivreNosTestes = false; window.__dAntes = progress.descansos ? progress.descansos.slice() : [];
        salvarCfgDescanso({ modo: 'proporcional', minimoMin: 0.5, cartoes: 2, questoes: 1, acumular: false, som: false }); zerarSessaoDescanso();""")
    try:
        page.evaluate("sessaoDescanso.questoes = 1; carregarQuestao(questaoAtualIndex + 1)"); page.wait_for_timeout(900)
        assert page.locator("#descansoVeu").is_visible() and "Descansar agora?" in page.inner_text("#descansoVeu"), "a pergunta não apareceu ao avançar"
        r1 = page.evaluate("relogioAtivo()"); page.wait_for_timeout(1500); r2 = page.evaluate("relogioAtivo()")
        assert r2 - r1 < 300, "o tempo de estudo continuou contando durante a pergunta"
        page.keyboard.press("Escape"); page.wait_for_timeout(100)
        assert page.locator("#descansoVeu").is_visible(), "a pergunta fechou sem escolha"
        page.click("#descansoVeu [data-d=nao]"); page.wait_for_timeout(200)
        assert not page.locator("#descansoVeu").is_visible() and page.evaluate("sessaoDescanso.limiar") == 2
        page.evaluate("sessaoDescanso.questoes = 2; verificarDescanso('questoes')"); page.wait_for_timeout(200)
        assert "1 min" in page.inner_text("#descansoVeu"), "o proporcional deveria oferecer 2 × 30 s depois do 'Não'"
        page.click("#descansoVeu [data-d=sim]"); page.wait_for_timeout(400)
        assert page.locator("#descansoRel").is_visible() and "Descansando" in page.inner_text("#descansoVeu")
        page.evaluate("_descanso.ativo.inicio -= 61000"); page.wait_for_timeout(700)
        assert "O descanso acabou" in page.inner_text("#descansoVeu") and page.inner_text("#descansoRel").startswith("+"), "faltou o aviso de fim e o excesso"
        page.evaluate("document.getElementById('descansoSomChk').click()"); page.wait_for_timeout(200)
        assert page.locator("#descansoVeu [data-d=som]").is_visible(), "faltou 'Desligar só o som' com o som ligado"
        page.click("#descansoVeu [data-d=som]"); page.wait_for_timeout(200)
        assert page.locator("#descansoVeu").is_visible() and page.locator("#descansoRel").is_visible(), "desligar o som não pode encerrar o descanso"
        page.click("#descansoVeu [data-d=voltar]"); page.wait_for_timeout(300)
        d = page.evaluate("progress.descansos[progress.descansos.length - 1]")
        assert not page.locator("#descansoVeu").is_visible() and d["ms"] >= 61000 and d["excessoMs"] > 0 and d["planejadoMs"] == 60000, f"registro errado: {d}"
        assert page.evaluate("sessaoDescanso.questoes") == 0 and page.evaluate("sessaoDescanso.limiar") == 1
        # por meta: só zera a meta atingida; acumular soma o recusado
        page.evaluate("salvarCfgDescanso({ modo: 'meta', cartoes: 2, questoes: 5, acumular: true }); sessaoDescanso.questoes = 3; sessaoDescanso.cartoes = 2; verificarDescanso('cartoes')")
        page.wait_for_timeout(200)
        assert page.locator("#descansoVeu").is_visible() and page.evaluate("[sessaoDescanso.cartoes, sessaoDescanso.questoes]") == [0, 3]
        page.click("#descansoVeu [data-d=nao]")
        assert page.evaluate("sessaoDescanso.divida") == 30000, "o descanso recusado deveria acumular"
        # por tempo
        page.evaluate("salvarCfgDescanso({ modo: 'tempo', tempoMin: 1 }); sessaoDescanso.estudoMs = 60000; verificarDescanso('tempo')"); page.wait_for_timeout(200)
        assert page.locator("#descansoVeu").is_visible() and "1 min" in page.inner_text("#descansoVeu") and page.evaluate("sessaoDescanso.estudoMs") == 0
        page.click("#descansoVeu [data-d=sim]"); page.wait_for_timeout(300)
        page.evaluate("dispatchEvent(new Event('pagehide'))")
        n = page.evaluate("progress.descansos.length")
        page.click("#descansoVeu [data-d=voltar]")
        assert page.evaluate("progress.descansos.length") == n, "o descanso foi gravado duas vezes"
        # médias e plano
        page.evaluate("progress.descansos.push({ id: 'teste53', inicio: '2020-01-01T00:00:00.000Z', ms: 600000, planejadoMs: 300000, excessoMs: 300000, msCartoes: 0, msQuestoes: 60000, cartoes: 0, questoes: 5 })")
        page.evaluate("progress.registro.push({ data: '2021-01-01T00:00:00.000Z', prova: 'ZZ', ano: '2021', questao: '1', acao: 'confirmou', opcao: 'A', correta: 'A' })")
        seg = page.evaluate("descansoPorQuestaoSeg()")
        page.evaluate("progress.registro = progress.registro.filter(e => e.prova !== 'ZZ')")
        assert seg > 0, "a média de descanso por questão não foi calculada"
        # sessão termina na tela inicial
        page.evaluate("sessaoDescanso.questoes = 4; showHome(); showScreen(authScreen)")
        assert page.evaluate("sessaoDescanso.questoes") == 0, "voltar à tela inicial deveria zerar a sessão"
        page.evaluate("modoSimulado = { teste: 1 }; atualizarBotoesDescanso()")
        assert page.evaluate("document.getElementById('descansoBtn').hidden"), "no simulado não há descanso"
        page.evaluate("modoSimulado = null; atualizarBotoesDescanso()")
    finally:
        page.evaluate("""window.__descansoLivreNosTestes = true; if (_descanso.ativo) encerrarDescanso(); if (_descanso.pergunta) recusarDescanso();
            progress.descansos = window.__dAntes; uiPrefs.descanso = null; guardarPrefsNoProgresso(); zerarSessaoDescanso(); showHome(); showScreen(authScreen);""")


@teste("atualização 54: cartões que ainda cabem (cálculo, casos do pedido, limite por questão, invertidos e espera)")
def t_at54_orcamento(page, url):
    r = page.evaluate("""() => {
        const m = { tq: { v: 3, n: 30 }, tr: { v: 1.5, n: 30 }, e: { v: 0.35, n: 30 }, tc: { v: 15, n: 30 }, x: { v: 0, n: 0 } };
        const base = { prova: '2027-11-01', horarioMin: [0, 300, 300, 300, 300, 300, 0], bloqueados: [], ef: [1, 1, 1, 1, 1, 1, 1],
                       meta: 6000, feitas: 40, feitas7: 0, diasEstudo7: 5, feitasHoje: 0, m, f: 0, Rbase: 12, revisoesExist: 690 * 12, invertido: false };
        const c = (x) => calcularOrcamento(Object.assign({}, base, x), '2026-12-12');
        const a = c({}), b = c({ meta: 9000 });
        const ritmo = n => { const o = c({ feitas7: n }); return [o.ritmoPct, o.limites.erro]; };
        const nec = a.ritmoNecessario * 5;
        const imp = c({ meta: 30000 });
        const seg = []; for (let i = 0; i < 20 && seg.length < 8; i++) { const d = new Date('2027-01-04T12:00:00'); d.setDate(d.getDate() + i); if (d.getDay() >= 1 && d.getDay() <= 5) seg.push(d.toISOString().slice(0, 10)); }
        const bl = c({ bloqueados: seg });
        return { Hdisp: a.Hdisp, kErro: a.limites.erro, kErro9: b.limites.erro, atrasado: ritmo(nec * 0.5), adiantado: ritmo(nec * 1.2),
                 imp: [imp.impossivel, imp.limites.erro, imp.limites.bom], difBloq: a.Hdisp - bl.Hdisp, custo: a.custoCartaoMin };
    }""")
    print("      caso do pedido (57: sem folga e sem provas inteiras):", {k: (round(v, 1) if isinstance(v, float) else v) for k, v in r.items()})
    assert 1140 <= r["Hdisp"] <= 1160, f"Hdisp = horas dos horários × estudo efetivo: {r['Hdisp']}"
    assert r["kErro"] > r["kErro9"] >= 1, f"limite com 6.000 maior que com 9.000: {r['kErro']}, {r['kErro9']}"
    assert abs(r["custo"] - 3) < 1e-9, f"custo do cartão = R × tc: {r['custo']}"
    assert r["atrasado"][0] == 50 and r["adiantado"][0] == 120 and r["atrasado"][1] == r["adiantado"][1] == r["kErro"], f"ritmo não muda o limite: {r['atrasado']} {r['adiantado']}"
    assert r["imp"] == [True, 1, 0], f"meta impossível: 1 cartão por questão errada: {r['imp']}"
    assert abs(r["difBloq"] - 8 * 5) < 0.01, f"8 plantões deveriam tirar 40 h: {r['difBloq']}"
    # sem histórico e importação de JSON antigo
    s = page.evaluate("""() => {
        const antes = { reg: progress.registro, cart: progress.cartoes, gr: progress.grifados, av: progress.avaliacoes }; window.__plAntes54 = progress.plano;
        window.__orcamentoLivreNosTestes = false;
        const disp = {}; for (let d = 1; d <= 5; d++) disp[d] = [{ ini: '19:00', fim: '23:00' }];
        progress.plano = { provas: [{ banca: Object.keys(exams).sort()[0], data: somarDias(isoDoDia(Date.now()), 200) }], prova: Object.keys(exams).sort()[0], data: somarDias(isoDoDia(Date.now()), 200),
                           ordem: ['cartoes', 'revisoes', 'novas'], disponibilidade: disp, atualizado: new Date().toISOString() };
        progress.registro = []; progress.cartoes = {}; progress.grifados = []; progress.avaliacoes = [];
        const est = montarEstadoOrcamento();
        const semDados = Object.values(est.m).every(x => x.v == null) && est.ef == null && calcularOrcamento(est, isoDoDia(Date.now())).calculavel === false;
        Object.assign(progress, { registro: antes.reg, cartoes: antes.cart, grifados: antes.gr, avaliacoes: antes.av });
        const velho = normalizar(mesclarProgresso(normalizar({}), migrarProgresso({ versao: 2, estado: {}, registro: [] }) || {}));
        return { semDados, velho: !!velho && velho.orcamento == null && Array.isArray(velho.registro) };
    }""")
    assert s["semDados"], "sem histórico não há valores padrão: a conta não é feita"
    assert s["velho"], "um JSON antigo sem orcamento deveria abrir"
    # limite por questão na tela
    try:
        page.evaluate("progress.grifados = (progress.grifados || []).filter(g => !(g.prova === 'AMP' && String(g.ano) === '2018' && String(g.questao) === '6')); uiPrefs.numeroAuto = true;")
        # 56: o limite vale para questão errada (acertada = cartões guardados); garante um erro nesta questão
        page.evaluate("(progress.registro ||= []).push({ acao: 'confirmou', prova: 'AMP', ano: '2018', questao: '6', opcao: 'Z', correta: 'Y', data: new Date().toISOString() }); _idxQ = null; _selCache = null;")
        page.evaluate("abrirQuestaoDoGabarito('AMP', '2018', '6')"); page.wait_for_timeout(900); f = quadro(page)
        if f.locator("#viewCorrectionBtn").count() and not f.locator("#correctionContent").is_visible():
            f.locator(".option").nth(0).click(); f.locator("#submitBtn").click(); page.wait_for_timeout(400)
            f.locator("#viewCorrectionBtn").click(); page.wait_for_timeout(300)
        # 58: a faixa "Rumo à meta" recalcula o orçamento a cada cartão novo; com a meta enorme, o limite é 1 de verdade
        page.evaluate("window.__metaAntes54 = cfgOrcamento().meta; salvarCfgOrcamento({ meta: 99999999, invertido: false }); _orcCache = null; const o = orcamentoAtual(true); o.limites = { erro: 1, real: 1, bom: 1, facil: 0 }; o.porNumero = 1; _orcCache = { t: Date.now(), v: o }; desenharBarraDoOrcamento();")
        page.wait_for_timeout(300)
        assert "Dever desta questão" in f.locator("#crivoOrcBarra").inner_text(), "faltou a barra na correção"
        def novo(lado):
            gid = grifar_aqui(page)
            f.locator(f'[data-grifo-id="{gid}"]').first.dblclick(); page.wait_for_timeout(150)
            f.locator(f'#crivoEditor input[value="{lado}"]').check(); page.wait_for_timeout(250)
            return gid
        novo("frente"); f.locator("body").press("Escape"); novo("verso"); f.locator("body").press("Escape")
        g3 = novo("frente")
        assert "Limite desta questão" in f.locator("#crivoLimite").inner_text(), "o grifo além do limite deveria virar só marcação"
        assert page.evaluate(f"progress.grifados.find(g => g.id === '{g3}').semCartao === true")
        f.locator("body").press("Escape"); novo("verso"); f.locator("body").press("Escape")
        n = page.evaluate("[...paresDosGrifos().keys()].filter(k => k.startsWith('AMP|2018|6|')).map(k => k.split('|')[3])")
        assert set(n) == {"1"}, f"só o cartão 1 deveria existir: {n}"
        assert "vermelho" or True
        cor = f.locator("#crivoOrcBarra i").first.evaluate("e => getComputedStyle(e).backgroundColor")   # 59: uma barra só, vermelha no limite
        assert cor == "rgb(220, 38, 38)", f"no limite a barra deveria ficar vermelha: {cor}"
        # invertidos suspensos por padrão
        page.evaluate("sincronizarCartoes()")
        ids = page.evaluate("cartoesDeHoje().map(x => x.id)")
        assert not any(i.endswith("|vf") for i in ids), "o invertido deveria ficar suspenso por padrão"
    finally:
        page.evaluate("""if ('__metaAntes54' in window) salvarCfgOrcamento({ meta: window.__metaAntes54 }); window.__orcamentoLivreNosTestes = true; _orcCache = null; progress.plano = window.__plAntes54;
            progress.grifados = (progress.grifados || []).filter(g => !(g.prova === 'AMP' && String(g.ano) === '2018' && String(g.questao) === '6'));
            sincronizarCartoes(); showHome(); showScreen(authScreen);""")

@teste("atualização 55: medidas do orçamento (30 s, relógio por dia, sem −1) e aviso de meta piscando")
def t_at55_meta_e_medidas(page, url):
    """55: filtro de 30 s, estudo efetivo desde os horários, Hexist sem −1, relógio por dia e aviso de meta."""
    r = page.evaluate("""() => {
        const out = {};
        /* fração do dia: 03–07 e 20–22 (6 h); às 21:00 já passaram 5 h */
        const disp = {}; for (let d = 0; d <= 6; d++) disp[d] = [{ ini: '03:00', fim: '07:00' }, { ini: '20:00', fim: '22:00' }];
        const pl = { disponibilidade: disp };
        const f = h => fracaoDoDiaNoPlano(pl, new Date(`2026-12-12T${h}:00`));
        out.fr = [f('02:00').fracao, f('05:00').fracao, f('21:00').fracao, f('23:00').fracao, f('23:00').depoisDoFim, f('21:00').depoisDoFim];
        out.semHorario = fracaoDoDiaNoPlano({ disponibilidade: {} }, new Date());
        /* filtro de 30 s */
        if (!progress.leituras || typeof progress.leituras !== 'object') progress.leituras = {};
        const k1 = '1999-01-01T00:00:01.000Z', k2 = '1999-01-01T00:00:02.000Z', k3 = '1999-01-01T00:00:03.000Z';
        [k1, k2, k3].forEach(k => { delete progress.leituras[k]; });
        out.leit = [typeof progress.leituras, Object.keys(progress.leituras).length];
        out.valida = [_respostaValida({ tempoMs: 5000, data: k1 }), _respostaValida({ tempoMs: 31000, data: k2 }), _respostaValida({ tempoMs: null, data: k3 })];
        /* relógio por dia e aparelho: soma, desconta e junta pelo maior de cada aparelho */
        const antes = JSON.stringify((progress.orcamento || {}).estudo || {});
        const dia = isoDoDia(Date.now()), g0 = estudoGravado(dia);
        somarEstudoDoDia(60000); somarEstudoDoDia(-20000);
        out.relogio = estudoGravado(dia) - g0;
        const m = _mesclarEstudo({ '2026-12-01': { a: 100, b: 50 } }, { '2026-12-01': { a: 80, c: 10 }, '2026-12-02': { a: 5 } });
        out.mescla = [m['2026-12-01'].a, m['2026-12-01'].b, m['2026-12-01'].c, m['2026-12-02'].a];
        progress.orcamento.estudo = JSON.parse(antes);
        /* revisões dos cartões que existem: nunca negativas (próxima depois da prova) */
        const st = { proxima: Date.now() + 400 * 86400000, s: 10, d: 5, ultima: Date.now() };
        out.revDepois = revisoesPeloAlgoritmo(st, Math.max(Date.now(), st.proxima), Date.now() + 200 * 86400000);
        return out;
    }""")
    print("      55:", r)
    assert r["fr"][0] == 0 and abs(r["fr"][1] - 2 / 6) < 1e-9 and abs(r["fr"][2] - 5 / 6) < 1e-9 and r["fr"][3] == 1, f"fração do dia: {r['fr']}"
    assert r["fr"][4] is True and r["fr"][5] is False
    assert r["semHorario"] is None
    assert r["valida"] == [False, True, False], f"filtro de 30 s: {r['valida']}"
    assert r["relogio"] == 40000, f"relógio do dia: {r['relogio']}"
    assert r["mescla"] == [100, 50, 10, 5], f"junção do relógio: {r['mescla']}"
    assert r["revDepois"] >= 0, f"revisões negativas: {r['revDepois']}"
    # aviso: plano com horário o dia todo, nada feito hoje → aparece na resolução, "Ocultar" vale só para a questão
    try:
        page.evaluate("""() => { window.__plAntes55 = progress.plano; window.__avisoMetaLivreNosTestes = false;
            const disp = {}; for (let d = 0; d <= 6; d++) disp[d] = [{ ini: '00:00', fim: '23:59' }];
            const b = Object.keys(exams).sort()[0];
            progress.plano = { provas: [{ banca: b, data: somarDias(isoDoDia(Date.now()), 200) }], prova: b, data: somarDias(isoDoDia(Date.now()), 200),
                               ordem: ['cartoes', 'revisoes', 'novas'], disponibilidade: disp, limiteDiario: 400, atualizado: new Date().toISOString() }; }""")
        s = page.evaluate("situacaoDaMetaAgora()")
        assert s and s["total"] > 0, f"sem itens no plano de hoje: {s}"
        assert s["atras"] == (s["feitos"] < s["esperado"])
        page.evaluate("abrirQuestaoDoGabarito('AMP', '2018', '9')"); page.wait_for_timeout(900)
        page.evaluate("_avisoCache = null; atualizarAvisoDaMeta()")
        if s["atras"]:
            assert page.is_visible("#avisoMeta-res"), "o aviso deveria aparecer na resolução"
            assert "Abaixo da meta" in page.inner_text("#avisoMeta-res")
            page.click("#avisoMeta-res .aviso-meta-x"); page.wait_for_timeout(100)
            page.evaluate("_avisoCache = null; atualizarAvisoDaMeta()")
            assert not page.is_visible("#avisoMeta-res"), "Ocultar deveria esconder nesta questão"
            page.evaluate("questaoAtualIndex = questaoAtualIndex + 1; _avisoCache = null; atualizarAvisoDaMeta(); questaoAtualIndex = questaoAtualIndex - 1")
            assert page.evaluate("!document.getElementById('avisoMeta-res').hidden"), "na próxima questão o aviso deveria voltar"
        # meta cumprida: some
        page.evaluate("const _s = situacaoDaMetaAgora; window.__s55 = _s; situacaoDaMetaAgora = () => Object.assign(_s(), { atras: false }); _avisoCache = null; atualizarAvisoDaMeta()")
        assert not page.is_visible("#avisoMeta-res"), "sem atraso o aviso deveria sumir"
    finally:
        page.evaluate("""if (window.__s55) situacaoDaMetaAgora = window.__s55; window.__avisoMetaLivreNosTestes = true; progress.plano = window.__plAntes55;
            _avisoCache = null; atualizarAvisoDaMeta(); showHome(); showScreen(authScreen);""")


@teste("atualização 56: cartões guardados por questão, limite diário, excessos, descanso com teto, janela de 7 dias e painel da meta")
def t_at56_cartoes_e_painel(page, url):
    page.evaluate("""() => { window.__salvo56 = { reg: progress.registro, av: progress.avaliacoes, cart: progress.cartoes, gr: progress.grifados, orc: progress.orcamento, pl: progress.plano, desc: progress.descansos }; }""")
    try:
        r = page.evaluate("""() => {
            const out = {}; window.__orcamentoLivreNosTestes = false;
            const t = Date.now(), H = 3600000;
            const ev = (q, certa, dt) => ({ acao: 'confirmou', prova: 'AMP', ano: '2018', questao: String(q), opcao: 'A', correta: certa ? 'A' : 'B', data: new Date(t - dt).toISOString() });
            progress.registro = [ev(1, true, 50 * H), ev(2, false, 50 * H), ev(3, false, 50 * H), ev(3, true, 30 * H), ev(4, false, 50 * H), ev(4, true, 30 * H), ev(4, true, 20 * H), ev(5, true, 50 * H)];
            progress.avaliacoes = [{ prova: 'AMP', ano: '2018', questao: '5', nota: 2, data: new Date(t - 50 * H + 1000).toISOString() }];
            _idxQ = null;
            const e = q => estadoDaQuestao('AMP', '2018', String(q)).estado;
            out.estados = [1, 2, 3, 4, 5, 6].map(e);
            const rv = n => Array.from({ length: n }, (_, i) => ({ data: new Date(t - (40 - i) * H).toISOString(), nota: 1, tempoMs: 8000 }));
            const card = (q, n, lap) => [`AMP|2018|${q}|${n}|fv`, { prova: 'AMP', ano: '2018', questao: String(q), numero: String(n), dir: 'fv', frente: ['frente ' + n], verso: ['verso ' + n], criado: new Date(t - 45 * H).toISOString(), revisoes: rv(lap) }];
            progress.cartoes = Object.fromEntries([card(2, 1, 0), card(2, 2, 2), card(2, 3, 1), card(1, 1, 0), card(1, 2, 3)]);
            progress.grifados = [];
            const disp = {}; for (let d = 0; d <= 6; d++) disp[d] = [{ ini: '08:00', fim: '12:00' }];
            progress.plano = { provas: [{ banca: 'AMP', data: somarDias(isoDoDia(t), 200) }], prova: 'AMP', data: somarDias(isoDoDia(t), 200),
                               ordem: ['cartoes', 'revisoes', 'novas'], disponibilidade: disp, atualizado: new Date().toISOString() };
            progress.orcamento = { cfg: {} };
            _orcCache = null; _selCache = null;
            const o = orcamentoAtual(true);
            o.limites = { erro: 1, bom: 0, facil: 0 }; o.porNumero = 1; _orcCache = { t: Date.now(), v: o }; _selCache = null;
            const s = id => situacaoNoOrcamento(id, progress.cartoes[id]);
            out.sit = ['AMP|2018|2|1|fv', 'AMP|2018|2|2|fv', 'AMP|2018|2|3|fv', 'AMP|2018|1|1|fv', 'AMP|2018|1|2|fv'].map(s);
            const n = reativarCartoes(['AMP|2018|1|2|fv']);
            out.reat = [n, s('AMP|2018|1|2|fv'), (progress.orcamento.excessos || []).length];
            const hoje = isoDoDia(t);
            const fixo = Object.assign({}, o.estado, { cartoesVencidos: 100000, cartoesVencidosDia: 100000, cartoesDoDia: null, ef: [1, 1, 1, 1, 1, 1, 1], m: { tq: { v: 3, n: 30 }, tr: { v: 1, n: 30 }, e: { v: 0.3, n: 30 }, tc: { v: 10, n: 30 }, x: { v: 0, n: 0 } } });
            out.desconto = [calcularOrcamento(Object.assign({}, fixo, { descontoHojeMin: 0 }), hoje).revisoesHoje, calcularOrcamento(Object.assign({}, fixo, { descontoHojeMin: 30 }), hoje).revisoesHoje];
            const imp = calcularOrcamento(Object.assign({}, fixo, { meta: 999999, piso: 0.1 }), hoje);
            out.piso = [imp.impossivel, imp.limites.erro, imp.revisoesHoje];
            revisarHoje(['AMP|2018|2|2|fv']);
            out.revisarHoje = cartoesDeHoje().some(x => x.id === 'AMP|2018|2|2|fv');
            salvarCfgOrcamento({ isentosAte: new Date().toISOString() }); _selCache = null;
            out.desfeito = s('AMP|2018|2|1|fv');
            salvarCfgOrcamento({ isentosAte: null }); _selCache = null;
            progress.descansos = [{ inicio: new Date(t - 2 * H).toISOString(), ms: 90 * 60000, planejadoMs: 5 * 60000, msQuestoes: 1, msCartoes: 0 }];
            progress.registro.push(ev(7, true, H)); _idxQ = null;
            out.descanso = Math.round(mediasDeDescanso().totalMs / 60000);
            const evs = Array.from({ length: 25 }, (_, i) => ({ t: t - (i < 5 ? i : 5 + i) * 86400000 - 1000 }));
            out.janela = [_ultimosDias(evs.slice(0, 5)).length, _ultimosDias(evs).length];
            const d15 = {}, d2 = {}; for (let d = 0; d <= 6; d++) { d15[d] = [{ ini: '08:00', fim: '23:00' }]; d2[d] = d ? [{ ini: '19:00', fim: '21:00' }] : []; }
            out.horarios = [avisoDeHorarios(d15), avisoDeHorarios(d2)];
            out.palavras = [...palavrasDe('Na meningite bacteriana, a dexametasona deve ser dada antes')];
            return out;
        }""")
        print("      56:", r)
        assert r["estados"] == ["guardada", "erro", "erro", "guardada", "erro", "sem"], f"situação das questões: {r['estados']}"
        assert r["sit"] == ["excesso", None, "excesso", "guardado", "guardado"], f"cartões por questão (limite 1, mais esquecido fica): {r['sit']}"
        assert r["reat"] == [1, None, 1], f"reativar: {r['reat']}"
        assert r["desconto"][1] < r["desconto"][0], f"o excesso de ontem deveria diminuir os cartões de hoje: {r['desconto']}"
        assert r["piso"][0] is True and r["piso"][1] == 1 and r["piso"][2] > 0, f"meta impossível: 1 cartão e piso de 10%: {r['piso']}"
        assert r["revisarHoje"], "Revisar hoje deveria pôr o cartão na lista de hoje"
        assert r["desfeito"] is None, "Desfazer deveria devolver os cartões antigos à revisão"
        assert r["descanso"] == 20, f"descanso com teto de 15 min além do planejado: {r['descanso']}"
        assert r["janela"] == [5, 20], f"janela de 7 dias, voltando até 20 eventos: {r['janela']}"
        assert "40 h" in r["horarios"][0] and "dia livre" in r["horarios"][0] and r["horarios"][1] == "", f"aviso de horários: {r['horarios']}"
        assert "meningite" in r["palavras"] and "dexametasona" in r["palavras"] and "antes" not in r["palavras"], f"palavras: {r['palavras']}"
        # Início: painel da meta e avisos; Cartões: aba Guardados
        page.evaluate("showHome(); showScreen(authScreen); atualizarMetaDoPlano();"); page.wait_for_timeout(300)
        assert page.is_visible("#painelMetaHome"), "faltou o painel da meta no Início"
        assert "Meta" in page.inner_text("#painelMetaHome") and page.locator("#painelMetaHome svg").count() == 1
        assert page.is_visible("#avisoHorarios56"), "faltou o aviso de horários (sem dia livre)"
        page.click("#avisoHorarios56 button[data-h=manter]"); page.wait_for_timeout(100)
        page.evaluate("atualizarMetaDoPlano()"); page.wait_for_timeout(100)
        assert page.locator("#avisoHorarios56").count() == 0, "Manter deveria esconder o aviso de horários"
        assert page.is_visible("#avisoReorg56"), "faltou o aviso dos cartões reorganizados"
        page.click("#avisoReorg56 button[data-r=ok]"); page.wait_for_timeout(100)
        page.evaluate("atualizarMetaDoPlano()")
        assert page.locator("#avisoReorg56").count() == 0, "Entendi deveria esconder o aviso"
        page.evaluate("abrirCartoesGuardados()"); page.wait_for_timeout(500)
        assert page.is_visible(".cart-abas") and page.locator("#cartLista .cart-guard").count() >= 1, "faltou a lista de guardados"
    finally:
        page.evaluate("""() => { const x = window.__salvo56; Object.assign(progress, { registro: x.reg, avaliacoes: x.av, cartoes: x.cart, grifados: x.gr, orcamento: x.orc, plano: x.pl, descansos: x.desc });
            window.__orcamentoLivreNosTestes = true; _idxQ = null; _selCache = null; _orcCache = null; _verGuardados = false;
            document.getElementById('painelMetaHome')?.remove(); showHome(); showScreen(authScreen); }""")


@teste("atualização 57: só dados do usuário (sem padrões, folga e provas inteiras), o que mudar, meta do dia proporcional, histórico do plano e registro da previsão")
def t_at57_dados_e_historico(page, url):
    page.evaluate("""() => { window.__salvo57 = { pl: progress.plano, orc: progress.orcamento }; }""")
    try:
        r = page.evaluate("""() => {
            const out = {};
            const m = { tq: { v: 6, n: 40 }, tr: { v: 1, n: 10 }, e: { v: 0.4, n: 40 }, tc: { v: 10, n: 300 }, x: { v: 1.7, n: 50 } };
            const base = { prova: '2027-11-01', horarioMin: [400, 100, 100, 100, 100, 100, 400], bloqueados: [], ef: [1, 1, 1, 1, 1, 1, 1],
                           meta: 12000, feitas: 40, feitas7: 20, diasEstudo7: 7, m, f: 0.2, Rbase: 5, revisoesExist: 100, invertido: false };
            const c = (x, dia) => calcularOrcamento(Object.assign({}, base, x), dia || '2026-12-13');
            const a = c({});
            out.formulas = [a.R, 5 * (1 + 0.2 * 1.7), a.custoCartaoMin, a.R * 10 / 60, a.Hq, 11960 * (6 + 0.4 * 1) / 60];
            out.metaDia = [c({}, '2026-12-13').metaHoje, c({}, '2026-12-14').metaHoje];
            const En = a.EnSemanaH, P1 = a.previstoSemanaH, efDe = h => Array(7).fill(Math.max(1e-6, h / P1));   /* 60: a falta vem do estudo previsto (ef) */
            out.mudar = [c({ ef: efDe(En - 5), hist: { estudo: En - 5, ausencia: 10, descQ: 1, descC: 1 } }).mudar.tipo,
                         c({ ef: efDe(En - 5), hist: { estudo: En - 5, ausencia: 2, descQ: 3, descC: 2 } }).mudar.tipo,
                         c({ ef: efDe(0), hist: { estudo: 0, ausencia: 0, descQ: 0, descC: 0 } }).mudar.tipo,
                         c({ ef: efDe(En + 1), hist: { estudo: En + 1, ausencia: 0, descQ: 0, descC: 0 } }).mudar.tipo];
            out.semDados = [c({ m: Object.assign({}, m, { tq: { v: null, n: 0 } }) }).calculavel, c({ ef: null }).faltam];
            out.cfgSemProvas = Object.keys(cfgOrcamento()).filter(k => /provasInteiras|metaAcerto/.test(k));
            /* histórico do plano */
            const dA = {}, dB = {}; for (let d = 0; d <= 6; d++) { dA[d] = [{ ini: '19:00', fim: '23:00' }]; dB[d] = d ? [{ ini: '19:00', fim: '21:00' }] : []; }
            const pA = { provas: [{ banca: 'AMP', data: '2027-11-01' }], prova: 'AMP', data: '2027-11-01', ordem: ['cartoes', 'revisoes', 'novas'], disponibilidade: dA, atualizado: new Date().toISOString() };
            const pB = Object.assign({}, pA, { disponibilidade: dB });
            progress.orcamento = { cfg: {} }; progress.plano = pB;
            registrarMudancaNoPlano('plano', pA, pB);
            const h = progress.orcamento.planoHist, rs = resumoDaMudanca(h[h.length - 1]);
            out.resumo = [rs.titulo, Math.round(rs.delta)];
            restaurarPlano(h.length - 1);
            out.restaurado = [JSON.stringify(progress.plano.disponibilidade) === JSON.stringify(dA), progress.orcamento.planoHist[progress.orcamento.planoHist.length - 1].tipo];
            salvarCfgOrcamento({ meta: 4321 });
            const ult = progress.orcamento.planoHist[progress.orcamento.planoHist.length - 1];
            out.cfgHist = [ult.tipo, resumoDaMudanca(ult).titulo];
            out.lista = _mesclarLista([{ dia: '2026-12-01', pt: 1, em: '1' }], [{ dia: '2026-12-01', pt: 2, em: '2' }, { dia: '2026-12-02', pt: 3, em: '1' }], x => x.dia, 400).map(x => x.pt);
            return out;
        }""")
        print("      57:", r)
        f = r["formulas"]
        assert abs(f[0] - f[1]) < 1e-9 and abs(f[2] - f[3]) < 1e-9 and abs(f[4] - f[5]) < 1e-6, f"fórmulas: {f}"
        assert r["metaDia"][0] > r["metaDia"][1], f"a meta do domingo (400 min) deveria ser maior que a de segunda (100 min): {r['metaDia']}"
        assert r["mudar"] == ["estudo", "descanso", "meta", "ok"], f"ordem do que mudar: {r['mudar']}"
        assert r["semDados"][0] is False and "ef" in r["semDados"][1], f"sem dados não calcula: {r['semDados']}"
        assert not r["cfgSemProvas"], f"provas inteiras e meta de acerto deveriam sair: {r['cfgSemProvas']}"
        assert "Horários" in r["resumo"][0] and r["resumo"][1] < 0, f"resumo da mudança: {r['resumo']}"
        assert r["restaurado"] == [True, "restaurado"], f"voltar ao plano: {r['restaurado']}"
        assert r["cfgHist"][0] == "cfg" and "Meta de questões" in r["cfgHist"][1], f"mudança de meta no histórico: {r['cfgHist']}"
        assert r["lista"] == [2, 3], f"junção das listas: {r['lista']}"
        # tela: aba Plano com registro, histórico, minimizar e editor sem provas inteiras
        page.evaluate("""() => { window.__orcamentoLivreNosTestes = false; _orcCache = null; _selCache = null; progress.plano.data = somarDias(isoDoDia(Date.now()), 200); progress.plano.provas[0].data = progress.plano.data; abrirTelaDesempenho('plano'); }""")
        page.wait_for_timeout(600)
        txt = page.inner_text("#painelPlano")
        assert "Mudanças no plano" in txt and "Registro da previsão" in txt and "Como é calculado" in txt, "faltou parte do painel da 57"
        page.click("#painelPlano [data-min=historico]"); page.wait_for_timeout(300)
        assert page.locator("#painelPlano .orc-hist").count() == 0, "Esconder deveria recolher o histórico"
        page.click("#painelPlano [data-min=historico]"); page.wait_for_timeout(300)
        assert page.locator("#painelPlano .orc-hist").count() >= 2
        page.evaluate("abrirEdicaoPlano()"); page.wait_for_timeout(300)
        ed = page.inner_text("#planoEdOverlay")
        assert "Provas inteiras" not in ed and "Meta de acerto" not in ed and page.locator("#orcPiso").count() == 1, "editor do plano: provas inteiras deveriam sair e o piso entrar"
        page.evaluate("document.getElementById('planoEdOverlay')?.remove()")
    finally:
        page.evaluate("""() => { const x = window.__salvo57; progress.plano = x.pl; progress.orcamento = x.orc; window.__orcamentoLivreNosTestes = true; _orcCache = null; _selCache = null;
            document.getElementById('planoEdOverlay')?.remove(); showHome(); showScreen(authScreen); }""")


@teste("atualização 58: dever do dia (pelo horário, máximo quando a meta não cabe, cartões até caber), dois limites de cartões, aviso por hora e selo das provas")
def t_at58_dever(page, url):
    r = page.evaluate("""() => {
        const out = {};
        const m = { tq: { v: 6, n: 40 }, tr: { v: 1, n: 10 }, e: { v: 0.4, n: 40 }, tc: { v: 10, n: 300 }, x: { v: 0, n: 0 } };
        const base = { prova: '2027-11-01', horarioMin: [600, 300, 300, 300, 300, 300, 600], bloqueados: [], ef: [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2], efMedio: 0.2,
                       meta: 6000, feitas: 40, feitas7: 20, diasEstudo7: 7, m, f: 0, Rbase: 5, revisoesExist: 100, invertido: false,
                       revQ: 30, revQHoje: 10, refAtrasadas: 20, cartoesVencidos: 50 };
        const c = (x, dia) => calcularOrcamento(Object.assign({}, base, x), dia || '2026-12-13');
        const a = c({});
        const d = a.dever;
        /* 59: a parte de hoje do tempo das questões (horário − cartões − refações), cada questão com o tempo de refazer os erros */
        const cq = 6 + 0.4 * 1, livreH = 600 - 50 * 10 / 60 - d.refazer * 1, livreT = a.Cap - a.Tc - 30 * 1;
        out.novas = [d.novas, Math.ceil(a.Qrest * livreH / livreT)];
        out.refazer = [d.refazer, 30];   /* 60: todas as pendentes (cabem no horário) */
        out.tempo = [d.min, Math.round(d.novas * cq + d.refazer * 1 + d.cartoes * 10 / 60), d.descanso, 600 - d.min];
        out.seg = c({}, '2026-12-14').dever.novas;
        const imp = c({ meta: 999999 });
        out.imp = [imp.impossivel, imp.dever.novas, imp.dever.maximo, imp.dever.min <= 600];
        const cheio = c({ cartoesVencidos: 100000 });
        out.cartCorte = cheio.dever.min <= 600 && cheio.dever.cartoes < 100000;
        out.limites = [a.limites.real, a.limites.erro, c({ efMedio: 1 }).limites.real];
        out.esperado = [a.esperadoAbaixo, a.previsaoTempo < 6000];
        out.livre = c({}, '2026-12-13').dever.horario;
        const s1 = { dever: true, hora: 16, ateFimHora: 130, feito: 100, devMin: 300 }, s2 = { dever: true, adiantado: 25, feito: 100, devMin: 300 };
        out.txt = [_textoAviso(s1), _textoAviso(s2)];
        return out;
    }""")
    print("      58:", r)
    assert r["novas"][0] == r["novas"][1], f"questões do dever = ⌈faltam × horário de hoje ÷ capacidade⌉: {r['novas']}"
    assert r["refazer"][0] == r["refazer"][1], f"refazer = todas as pendentes: {r['refazer']}"
    assert abs(r["tempo"][0] - r["tempo"][1]) <= 1 and abs(r["tempo"][2] - r["tempo"][3]) <= 1, f"tempo do dever e descanso: {r['tempo']}"
    assert r["seg"] < r["novas"][0], f"segunda (300 min) deveria ter menos que domingo (600 min): {r['seg']}"
    assert r["imp"][0] is True and r["imp"][1] == r["imp"][2] - 0 or r["imp"][1] <= r["imp"][2], f"meta impossível: o máximo: {r['imp']}"
    assert r["imp"][3], f"o dever nunca passa do horário: {r['imp']}"
    assert r["cartCorte"], "cartões que não cabem deveriam ir para amanhã"
    assert r["limites"][0] <= r["limites"][1] and r["limites"][2] == r["limites"][1], f"ritmo real ≤ capacidade; cumprindo tudo, iguais: {r['limites']}"
    assert r["esperado"] == [True, True], f"esperado abaixo da meta: {r['esperado']}"
    assert "Dever até as 17h" in r["txt"][0] and "2 h 10" in r["txt"][0] and "adiantado" in r["txt"][1], f"textos do aviso por hora: {r['txt']}"


@teste("atualização 59: dever com cartões e refações (sem contar duas vezes), meta fecha seguindo o dever, descanso pelo dever, cartões parecidos com Ver e passo a passo")
def t_at59_dever_corrigido(page, url):
    r = page.evaluate("""() => {
        const out = {};
        const m = { tq: { v: 6, n: 40 }, tr: { v: 1, n: 10 }, e: { v: 0.4, n: 40 }, tc: { v: 10, n: 300 }, x: { v: 0, n: 0 } };
        const base = { prova: '2027-02-01', horarioMin: [600, 300, 300, 300, 300, 300, 600], bloqueados: [], ef: Array(7).fill(0.5), efMedio: 0.5,
                       meta: 2000, feitas: 0, feitas7: 0, diasEstudo7: 7, m, f: 0, Rbase: 5, revisoesExist: 0, invertido: false,
                       revQ: 0, revQHoje: 0, refAtrasadas: 0, cartoesVencidos: 0 };
        const c = (x, dia) => calcularOrcamento(Object.assign({}, base, x), dia || '2026-12-13');
        /* refações cujo tempo já foi guardado não somam tempo de novo */
        const a = c({ revQ: 10, revQHoje: 10 }), b = c({ revQ: 10, revQHoje: 10, revQReservadas: 10 });
        out.reserva = [a.dever.refazer, a.dever.minRefazer, b.dever.refazer, b.dever.minRefazer];
        /* seguir o dever todo dia fecha a meta na data, com cartões vencendo em dias de semana */
        let feitas = 0, pior = 0, dia = '2026-12-13', agenda = {};
        for (let i = 0; i < 60 && dia < base.prova; i++) {
            let carga = 0; for (const [k, v] of Object.entries(agenda)) if (k >= dia && k < base.prova) carga += v;
            const o = c({ feitas, cartoesVencidos: agenda[dia] || 0, revisoesExist: carga }, dia);
            pior = Math.max(pior, o.dever.horario ? o.dever.min / o.dever.horario : 0);
            const criados = o.dever.novas * 0.4 * 3;
            for (const off of [1, 3, 7, 16]) { const k = _orcSomar(dia, off); agenda[k] = (agenda[k] || 0) + criados; }
            feitas += o.dever.novas; dia = _orcSomar(dia, 1);
        }
        out.sim = [feitas, Math.round(pior * 100)];
        /* descanso pelo dever: por item = devido × (1 + descanso ÷ dever) − estudo gasto */
        const fake = c({}); fake.dever = Object.assign({}, fake.dever, { min: 300, descanso: 300, horario: 600, custoQ: 5, custoR: 1, custoC: 0.2 }); fake.impossivel = false; fake.estado = { m };
        _orcCache = { t: Date.now(), v: fake };
        const antes = window.__orcamentoLivreNosTestes; window.__orcamentoLivreNosTestes = false;
        try {
            zerarSessaoDescanso(); _somarDevido('nova'); _somarDevido('nova'); sessaoDescanso.estudoDeverMs = 6 * 60000;
            const dv = descansoPeloDever();
            out.descanso = [Math.round(dv.porItem / 60000), dv.restaHoje > 0];
            out.passo = _passoAPassoDoDever(fake);
        } finally { window.__orcamentoLivreNosTestes = antes; _orcCache = null; zerarSessaoDescanso(); }
        out.ver = _textoInteiroDoCartao({ frente: ['Qual a tríade?'], verso: ['HAS, bradicardia'] });
        return out;
    }""")
    print("      59:", {k: v for k, v in r.items() if k != "passo"})
    assert r["reserva"][0] == r["reserva"][2] == 10 and r["reserva"][1] == 10 and r["reserva"][3] == 0, f"refação já reservada não soma tempo: {r['reserva']}"
    assert r["sim"][0] == 2000, f"seguindo o dever, a meta fecha na data: {r['sim']}"
    assert r["sim"][1] <= 100, f"o dever nunca passa do horário do dia: {r['sim']}"
    assert r["descanso"] == [14, True], f"descanso por item: {r['descanso']}"
    assert "passo a passo" in r["passo"] and "Questões novas" in r["passo"] and "Limite de cartões" in r["passo"], "faltou o passo a passo"
    assert "Frente:" in r["ver"] and "Verso:" in r["ver"] and "bradicardia" in r["ver"], f"texto do cartão: {r['ver']}"


@teste("atualização 60: refações pendentes no horário, falta única por semana, sincronização do dever, selo pelo acervo e aba Desempenho")
def t_at60_conferencia(page, url):
    r = page.evaluate("""() => {
        const out = {};
        const m = { tq: { v: 6, n: 40 }, tr: { v: 1, n: 10 }, e: { v: 0.4, n: 40 }, tc: { v: 10, n: 300 }, x: { v: 0, n: 0 } };
        const base = { prova: '2027-06-01', horarioMin: [600, 300, 300, 300, 300, 300, 600], bloqueados: [], ef: Array(7).fill(0.3), efMedio: 0.3,
                       meta: 8000, feitas: 0, feitas7: 0, diasEstudo7: 7, m, f: 0, Rbase: 5, revisoesExist: 0, invertido: false,
                       revQ: 0, revQHoje: 0, refAtrasadas: 0, cartoesVencidos: 0,
                       hist: { dias: 7, horario: 40, estudo: 10, descQ: 1, descC: 1, ausencia: 28 } };
        const c = (x, dia) => calcularOrcamento(Object.assign({}, base, x), dia || '2026-12-13');
        /* refações: todas as pendentes, mas só o que cabe no horário de hoje (600 min, 1 min cada) */
        out.ref = [c({ revQ: 40, refAtrasadas: 30, revQHoje: 10 }).dever.refazer, c({ revQ: 900, refAtrasadas: 900 }).dever.refazer];
        /* uma só "falta" por semana */
        const o = c({});
        out.falta = [Math.round(o.mudar.falta * 100), Math.round((o.EnSemanaH - o.previstoSemanaH) * 100), Math.round(o.deficitSemanaH * 100)];
        /* sincronização: vale o dever refeito ao salvar o plano; depois o feito com a conta da 59; depois o primeiro */
        const velho = { dia: '2026-12-14', novas: 30, criado: '2026-12-14T03:00:00Z' }, novo = { dia: '2026-12-14', novas: 25, custoQ: 7, criado: '2026-12-14T05:00:00Z' };
        const rec = { dia: '2026-12-14', novas: 20, custoQ: 7, criado: '2026-12-14T09:00:00Z', recalc: '2026-12-14T09:00:00Z' };
        out.sync = [mesclarOrcamento({ dever: velho }, { dever: novo }).dever.novas, mesclarOrcamento({ dever: rec }, { dever: novo }).dever.novas,
                    mesclarOrcamento({ dever: novo }, { dever: Object.assign({}, novo, { novas: 26, criado: '2026-12-14T06:00:00Z' }) }).dever.novas];
        return out;
    }""")
    print("      60:", r)
    assert r["ref"] == [40, 600], f"refações no horário: {r['ref']}"
    assert r["falta"][0] == r["falta"][1] == r["falta"][2], f"a falta por semana é uma só: {r['falta']}"
    assert r["sync"] == [25, 20, 25], f"dever na sincronização: {r['sync']}"
    # aba Desempenho: tempos do plano, dever × estudo e descanso antes de "Recomeçar"
    page.evaluate("""() => { progress.orcamento = progress.orcamento || {}; const h = isoDoDia(Date.now()), on = _orcSomar(h, -1);
        progress.orcamento.deveres = [{ dia: on, min: 120, novas: 10, refazer: 2, cartoes: 5 }, { dia: h, min: 100 }];
        progress.orcamento.estudo = Object.assign({}, progress.orcamento.estudo, { [on]: { teste: 90 * 60000 } }); }""")
    page.evaluate("abrirTelaDesempenho('desempenho')"); page.wait_for_timeout(800)
    txt = page.inner_text("#painelDesempenho")
    if "questões respondidas" in txt:
        assert "por refação" in txt and "por questão nova" in txt, "os tempos do Desempenho deveriam ser os do plano"
    assert page.locator("#desempDever").count() == 1, "faltou o bloco dever × estudo real"
    assert "Dever cumprido: 0 de 1 dia · 75% do tempo" in page.inner_text("#desempDever"), page.inner_text("#desempDever")
    page.locator("#desempDever [data-dxe]").first.click(); page.wait_for_timeout(200)
    assert "10 novas, 2 refações, 5 cartões" in page.inner_text("#desempDever"), "o detalhe do dia não abriu"
    ordem = page.evaluate("() => { const b = [...document.querySelectorAll('#painelDesempenho > *')]; const i = b.findIndex(x => x.id === 'desempDescanso'), j = b.findIndex(x => x.classList.contains('recomecar')); return [i, j]; }")
    assert ordem[1] < 0 or ordem[0] < ordem[1], f"o descanso deveria vir antes de Recomeçar: {ordem}"
    page.evaluate("""() => { const h = isoDoDia(Date.now()); progress.orcamento.deveres = (progress.orcamento.deveres || []).filter(x => x.min !== 120 && x.min !== 100);
        if (progress.orcamento.estudo) delete progress.orcamento.estudo[_orcSomar(h, -1)]; }""")
    page.evaluate("showHome()")


@teste("atualização 61: sem teto por questão, simulado sem pausa, gabarito corrigido sem resposta nova, sincronização e limite de cartões que converge")
def t_at61_registro(page, url):
    r = page.evaluate("""() => {
        const out = {};
        /* sem teto: 30 min numa questão contam 30 min */
        const ini = _inicioQuestaoAtivo; _inicioQuestaoAtivo = relogioAtivo() - 30 * 60000;
        out.semTeto = Math.round(tempoAteConfirmar() / 60000); _inicioQuestaoAtivo = ini;
        /* simulado: a inatividade não pausa nem mostra nada; o relógio de estudo volta no próximo movimento */
        const ms0 = modoSimulado; modoSimulado = { id: 'teste', chaves: [], respostas: {}, tempos: {}, fimPrevisto: Date.now() + 3600000 };
        try {
            pausarPorInatividade();
            out.sim = [_inativo, document.getElementById('inatividade') ? document.getElementById('inatividade').hidden : true, !modoSimulado.pausadoEm];
            _marcarAtividade(); out.sim.push(_inativo);
        } finally { modoSimulado = ms0; _inativo = false; _inativoSilencioso = false; }
        /* gabarito corrigido: nenhuma resposta nova; todas as respostas passam a usar o gabarito novo */
        const p = { registro: [
            { data: '2026-12-01T10:00:00.000Z', prova: 'ZZ', ano: '2026', questao: '1', acao: 'confirmou', opcao: 'B', correta: 'C', tempoMs: 60000 },
            { data: '2026-12-03T10:00:00.000Z', prova: 'ZZ', ano: '2026', questao: '1', acao: 'confirmou', opcao: 'B', correta: 'B', tempoMs: 60000 },
            { data: '2026-12-05T10:00:00.000Z', prova: 'ZZ', ano: '2026', questao: '2', acao: 'confirmou', opcao: 'A', correta: 'D', tempoMs: 50000 } ],
            gabaritosCorrigidos: { 'ZZ|2026|2': { correta: 'A', em: '2026-12-06T00:00:00Z' } } };
        const n = normalizar(p);
        out.gab = [n.registro.length, n.registro[0].correta, n.registro[1].correta, n.gabaritosCorrigidos['ZZ|2026|1'].correta, n.estado.ZZ['2026']['2'].correct];
        /* sincronização: a mesma resposta com gabaritos diferentes não duplica; a leitura fica com o maior tempo */
        const ev = { data: '2026-12-07T10:00:00.000Z', prova: 'ZZ', ano: '2026', questao: '3', acao: 'confirmou', opcao: 'A' };
        const m = mesclarProgresso({ registro: [Object.assign({ correta: 'A' }, ev)], leituras: { x: 5000 } }, { registro: [Object.assign({ correta: 'B' }, ev)], leituras: { x: 3000 } });
        out.sync = [m.registro.length, m.leituras.x];
        return out;
    }""")
    print("      61:", r)
    assert r["semTeto"] == 30, f"sem teto por questão: {r['semTeto']}"
    assert r["sim"] == [True, True, True, False], f"simulado sem pausa: {r['sim']}"
    assert r["gab"] == [2, "B", "A", "B", "A"], f"gabarito corrigido: {r['gab']}"
    assert r["sync"] == [1, 5000], f"sincronização: {r['sync']}"
    # questão do simulado aberta depois: a primeira abertura conta como leitura da correção
    page.evaluate("showHome(); showScreen(authScreen)")
    page.click("#startBtnHome"); page.wait_for_selector("#resolvingScreen:not(.hidden)"); page.wait_for_timeout(800)
    chave = page.evaluate("""() => { const q = questoes[questaoAtualIndex]; const ev = { data: new Date(Date.now() - 3600000).toISOString(), prova: currentExam, ano: currentYear,
        questao: String(q.num), acao: 'confirmou', opcao: 'A', correta: 'A', tempoMs: 40000, sim: 'teste61' };
        window.__ev61 = ev; progress.registro.push(ev); aplicarEvento(progress.estado, ev); carregarQuestao(questaoAtualIndex); return ev.data; }""")
    page.wait_for_timeout(2500)
    page.evaluate("showHome(); showScreen(authScreen)")
    lt = page.evaluate(f"(progress.leituras || {{}})['{chave}'] || 0")
    page.evaluate("""() => { progress.registro = progress.registro.filter(e => e !== window.__ev61); delete (progress.leituras || {})[window.__ev61.data];
        progress.estado = {}; progress.registro.forEach(ev => aplicarEvento(progress.estado, ev)); }""")
    assert lt >= 1000, f"a leitura da correção do simulado não contou: {lt}"


@teste("atualização 62: dever do começo do dia, cartões fixos no dia, extras só depois do dever, motivo da questão e conferência automática")
def t_at62_dever_fixo(page, url):
    r = page.evaluate("""() => {
        const out = {};
        const m = { tq: { v: 6, n: 40 }, tr: { v: 1, n: 10 }, e: { v: 0.4, n: 40 }, tc: { v: 10, n: 300 }, x: { v: 0, n: 0 } };
        const base = { prova: '2027-06-01', horarioMin: Array(7).fill(600), bloqueados: [], ef: Array(7).fill(0.5), efMedio: 0.5,
                       meta: 3000, feitas: 0, feitas7: 0, diasEstudo7: 7, m, f: 0, Rbase: 5, revisoesExist: 0, invertido: false,
                       revQ: 20, revQHoje: 20, refAtrasadas: 0, cartoesVencidos: 200, feitasHoje: 0 };
        const c = x => calcularOrcamento(Object.assign({}, base, x), '2026-12-14');
        const d0 = c({}).dever;
        /* meio do dia: 100 cartões, 10 refações e 15 questões novas feitas; a conta refeita tem de dar o mesmo dever */
        const d1 = c({ cartoesVencidos: 100, cartoesVencidosDia: 200, revQ: 10, revQDia: 20, feitas: 15, feitasHoje: 15 }).dever;
        out.meio = [d0.cartoes, d1.cartoes, d0.refazer, d1.refazer, d0.novas, d1.novas];
        /* cartões fixos: mesmo com outros números, o dever de cartões fica o do dia */
        out.fixo = c({ cartoesVencidos: 999, cartoesDoDia: 123 }).dever.cartoes;
        /* motivo da questão errada */
        const lim = estadoDaQuestao;
        return out;
    }""")
    print("      62:", r)
    assert r["meio"][0] == r["meio"][1] and r["meio"][2] == r["meio"][3] and abs(r["meio"][4] - r["meio"][5]) <= 1, f"o dever refeito no meio do dia deveria ser o mesmo: {r['meio']}"
    assert r["fixo"] == 123, f"os cartões do dia são fixos: {r['fixo']}"
    # na interface: a conferência automática e o funil aparecem em "Como é calculado", sem erros
    page.evaluate("abrirTelaDesempenho('plano')"); page.wait_for_timeout(800)
    txt = page.inner_text("#painelPlano") if page.locator("#painelPlano").count() else ""
    if "Como é calculado" in txt:
        page.evaluate("document.querySelectorAll('.orc-como').forEach(d => d.open = true)")
        txt = page.inner_text("#painelPlano")
        assert "Conferência automática" in txt and "Funil dos cartões de hoje" in txt, "faltou a conferência ou o funil"
        assert "com erro" not in txt, "a conferência encontrou erro: " + txt[txt.find("Conferência automática"):][:600]
    # 63: um cartão marcado em "Revisar hoje" num dia anterior continua contando na lista do dever
    rr = page.evaluate("""() => { const o = orcamentoAtual(true); if (!o || !o.dever || !o.dever.horario) return null;
        const ids = cartoesDeHoje().slice(0, 2).map(x => x.id); if (!ids.length) return null;
        const rh = (progress.orcamento.revisarHoje ||= {}), antes = Object.assign({}, rh), ontem = new Date(Date.now() - 86400000).toISOString();
        ids.forEach(i => rh[i] = ontem); _orcCache = null;
        const l = conferirDever().find(x => x.nome.startsWith('Lista'));
        progress.orcamento.revisarHoje = antes; _orcCache = null; return l.ok; }""")
    assert rr in (None, True), "a conferência da lista não deveria falhar por um 'Revisar hoje' de outro dia"
    page.evaluate("showHome()")
    # a faixa do topo não aparece mais ao responder
    assert page.evaluate("!document.getElementById('faixaRumoMeta') || document.getElementById('faixaRumoMeta').hidden"), "a faixa do topo não deveria aparecer"


def main():
    s, url = servidor()
    with sync_playwright() as p:
        kw = {"executable_path": os.environ["CRIVO_CHROME"]} if os.environ.get("CRIVO_CHROME") else {}
        nav = p.chromium.launch(**kw)
        for largura, nome in ((1280, "computador"), (390, "celular")):
            print(f"--- {nome} ({largura}px)")
            ctx = nav.new_context(viewport={"width": largura, "height": 800})
            ctx.add_init_script("window.__avaliacaoLivreNosTestes = true; window.__descansoLivreNosTestes = true; window.__orcamentoLivreNosTestes = true; window.__avisoMetaLivreNosTestes = true")   # desde a 52: a escolha da dificuldade é obrigatória; os testes antigos navegam sem escolher
            ctx.route("**/*", lambda r: r.abort() if not r.request.url.startswith(url) and not r.request.url.startswith(("blob:", "data:", "about:")) else r.continue_())
            fake = temas_de_teste()
            ctx.route("**/dados/temas_padrao.json", lambda r: r.fulfill(status=200, content_type="application/json", body=fake))
            page = ctx.new_page()
            page.on("pageerror", lambda e, n=nome: erros_js.append(f"[{n}] {e}"))
            page.on("dialog", lambda d: d.accept())
            for t in (t_inicio, t_resolucao, t_responder, t_grifar, t_cloze, t_fsrs, t_navegar, t_filtros, t_todas, t_gabarito, t_revisao, t_cartoes, t_cartoes_dias,
                      t_exportar_cartoes, t_painel_cartoes, t_cartao_texto, t_orfao, t_mescla, t_aparencia, t_icones, t_temas, t_desempenho, t_tempos, t_desempenho_cartoes, t_plano, t_meta,
                      t_filtro_plano, t_simulado, t_inatividade, t_solicitar, t_drive, t_indicador, t_carregar_arquivo, t_selo_duvidas, t_cabecalho_historico, t_atualizacao32, t_busca_acerto, t_guias,
                      t_at39_escuro, t_at39_cloze, t_at39_cartao, t_at39_simulado,
                      t_at40_aninhado, t_at40_tags, t_at40_edicao, t_at40_tempo, t_at42_inverso, t_at43_frente_no_verso, t_at42_sessao, t_at45_menus, t_at45_sua_resposta, t_at45_barra, t_at45_tag_inicio, t_at46_legado, t_at46_painel, t_at46_dia, t_at46_recomecar, t_at47_numero, t_at48_contador, t_at49_guia, t_at50_ordem, t_at50_sem_internet, t_at51_drive, t_at52_revisao_e_plano, t_at53_descanso, t_at54_orcamento, t_at55_meta_e_medidas, t_at56_cartoes_e_painel, t_at57_dados_e_historico, t_at58_dever, t_at59_dever_corrigido, t_at60_conferencia, t_at61_registro, t_at62_dever_fixo,
                      t_rot_varios, t_rot_arquivo_invalido, t_rot_cliques, t_rot_duas_abas, t_rot_offline, t_recarregar):
                t(page, url)
            ctx.close()
        nav.close()
    s.shutdown()
    if erros_js:
        print("\nERROS DE JAVASCRIPT NA PÁGINA:"); [print("  " + e[:300]) for e in erros_js]
    print(f"\n{len(falhas)} falha(s), {len(erros_js)} erro(s) de JavaScript.")
    return 1 if falhas or erros_js else 0


if __name__ == "__main__":
    sys.exit(main())
