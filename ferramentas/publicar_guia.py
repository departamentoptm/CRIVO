#!/usr/bin/env python3
"""Publica uma nova versão do Guia de Plantão no CRIVO (atualização 49).

Uso (na pasta do repositório):
    python3 ferramentas/publicar_guia.py ~/Downloads/Guia_de_Plantao.html
    git add -A && git commit -m "Guia de Plantão: nova versão" && git push

O script não muda o conteúdo do Guia. Ele grava plantao.html com:
  - o visual do CRIVO (ferramentas/guia/tema.css), a faixa "← CRIVO", a autoria e o aviso com a data de hoje;
  - o modo escuro do CRIVO (ferramentas/guia/inicio.js);
  - o botão "Questões sobre isso no CRIVO", o endereço direto de cada queixa e o uso sem internet (ferramentas/guia/fim.js);
  - o contador de visitas.
Também atualiza a versão do sw.js (para os aparelhos baixarem o Guia novo) e a lista de fontes no sobre.html.
"""
import hashlib, html, json, re, sys
from datetime import date
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PASTA = RAIZ / 'ferramentas' / 'guia'
MESES = 'jan fev mar abr mai jun jul ago set out nov dez'.split()


def queixas_do_guia(codigo):
    nomes = re.findall(r'\{"n": "([^"]+)", "ic": "[^"]*", "g": "[^"]+"', codigo)
    return set(nomes) | ({'Cetoacidose'} if "'Cetoacidose'" in codigo else set())


def _objeto(codigo, nome):
    m = re.search(nome + r'=(\{.*?\}),\s*\w+=', codigo, flags=re.S)
    try:
        return json.loads(m.group(1)) if m else {}
    except ValueError:
        return {}


def fontes_do_guia(codigo):
    """referências completas (AB) de cada documento citado (DOC); sem AB, o nome curto"""
    doc, ab = _objeto(codigo, 'DOC'), _objeto(codigo, 'AB')
    itens = {}
    for k, v in doc.items():
        if isinstance(v, list) and v:
            ref = ab.get(k) or html.escape(v[0])
            itens[re.sub(r'<[^>]+>', '', ref).strip().lower()] = ref
    return [itens[k] for k in sorted(itens)]


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    origem = Path(sys.argv[1]).expanduser()
    s = origem.read_text(encoding='utf-8')
    if 'id="crivoTema"' in s:
        sys.exit('Este arquivo já é o plantao.html publicado. Use o arquivo original do Guia.')
    if '<body>' not in s or '</head>' not in s or '</body>' not in s:
        sys.exit('Não parece o arquivo do Guia de Plantão (faltam <head> ou <body>).')
    codigo = (re.findall(r'<script>(.*?)</script>', s, flags=re.S) or [''])[-1]
    queixas = queixas_do_guia(codigo)
    mapa = json.loads((RAIZ / 'dados' / 'plantao-temas.json').read_text(encoding='utf-8'))['queixas']
    sobrando = sorted(set(mapa) - queixas)
    if sobrando:
        print('Aviso: estas queixas de dados/plantao-temas.json não existem mais no Guia (o botão delas não aparece):', ', '.join(sobrando))
    hoje = date.today()
    data = f'{MESES[hoje.month - 1]}/{hoje.year}'
    css = (PASTA / 'tema.css').read_text(encoding='utf-8')
    inicio = (PASTA / 'inicio.js').read_text(encoding='utf-8')
    fim = (PASTA / 'fim.js').read_text(encoding='utf-8').replace('__MAPA__', json.dumps(mapa, ensure_ascii=False))
    faixa = ('<div id="crivoFaixa"><a href="./">← CRIVO</a><span class="autor">Guia de Plantão · por Filipi da Silva Araujo</span></div>'
             '<div id="crivoAviso"><div>Material de apoio para estudantes e profissionais de saúde. Não substitui o julgamento clínico '
             f'nem os protocolos do seu serviço. Última revisão: {data}.</div></div>')
    contador = '<script data-goatcounter="https://departamentoptm.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>'
    s = s.replace('</head>', f'<style id="crivoTema">{css}</style>\n<script>{inicio}</script>\n</head>', 1)
    s = s.replace('<body>', '<body>\n' + faixa, 1)
    i = s.rfind('</body>')
    s = s[:i] + f'<script>{fim}</script>\n{contador}\n' + s[i:]
    (RAIZ / 'plantao.html').write_text(s, encoding='utf-8')

    versao = hashlib.sha256(s.encode('utf-8')).hexdigest()[:12]
    sw = RAIZ / 'sw.js'
    sw.write_text(re.sub(r"const VERSAO_GUIA = 'guia-[^']*';", f"const VERSAO_GUIA = 'guia-{versao}';", sw.read_text(encoding='utf-8')), encoding='utf-8')

    fontes = fontes_do_guia(codigo)
    sobre = RAIZ / 'sobre.html'
    t = sobre.read_text(encoding='utf-8')
    lista = ''.join(f'<li>{f}</li>' for f in fontes) or '<li>(lista indisponível)</li>'
    t = re.sub(r'(<!-- fontes do guia -->).*?(<!-- /fontes do guia -->)', lambda m: m.group(1) + f'<ul class="fontes-guia">{lista}</ul>' + m.group(2), t, flags=re.S)
    sobre.write_text(t, encoding='utf-8')
    print(f'Pronto: plantao.html ({len(s) / 1e6:.1f} MB), {len(queixas)} queixas, {len(fontes)} fontes, versão {versao}, revisão {data}.')


if __name__ == '__main__':
    main()
