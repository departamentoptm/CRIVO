#!/usr/bin/env python3
"""
Resolve o conflito de um correcoes.json entre o ramo do robô e o main (duas execuções que mexeram na mesma
edição): junta as duas versões questão por questão. Quando a mesma questão está nas duas, fica a gerada por
último (campo gerado_em); reportes e revisões humanas nunca se perdem, porque a versão revisada por pessoas
("revisado_humano") sempre ganha de uma gerada por IA. Usado pelo workflow "Gerar correções" durante o merge.

Uso (dentro de um merge com conflito): python ferramentas/juntar_correcoes.py dados/AMP/2016/correcoes.json [...]
"""
import json
import subprocess
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from crivo_comum import gravar_json


def versao(estagio, caminho):
    """:2: = nosso lado (o ramo), :3: = o outro (o main)"""
    try:
        return json.loads(subprocess.check_output(["git", "show", f":{estagio}:{caminho}"]))
    except subprocess.CalledProcessError:
        return None


def melhor(a, b):
    humano = lambda c: (c.get("revisao") or {}).get("status") == "revisado_humano"
    if humano(a) != humano(b):
        return a if humano(a) else b
    return a if str(a.get("gerado_em") or "") >= str(b.get("gerado_em") or "") else b


def main():
    for caminho in sys.argv[1:]:
        nosso, deles = versao(2, caminho), versao(3, caminho)
        if not nosso or not deles:
            print(f"ERRO: {caminho} não tem as duas versões do conflito"); return 1
        junto = dict(deles["correcoes"])
        for k, c in nosso["correcoes"].items():
            junto[k] = melhor(c, junto[k]) if k in junto else c
        num = lambda k: int(k.rsplit("-Q", 1)[1]) if "-Q" in k and k.rsplit("-Q", 1)[1].isdigit() else 0
        resultado = dict(deles, correcoes=dict(sorted(junto.items(), key=lambda kv: num(kv[0]))))
        gravar_json(caminho, resultado)
        subprocess.check_call(["git", "add", caminho])
        print(f"{caminho}: {len(junto)} correções depois de juntar")
    return 0


if __name__ == "__main__":
    sys.exit(main())
