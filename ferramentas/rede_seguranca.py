#!/usr/bin/env python3
"""
Rede de segurança das execuções do "Gerar correções".

salvar     Durante a execução (a cada 15 minutos e mais uma vez se o GitHub cancelar o trabalho): guarda tudo o que
           já mudou em dados/ e exams/ num ramo rede/<número da execução>, sem mexer no que está sendo gerado.
           A mensagem do commit leva o custo até ali, para o gasto não se perder.
recuperar  Ação "recuperar" do workflow: junta ao main o que está nos ramos rede/* que sobraram de execuções
           canceladas. Correções: questão por questão (fica a gerada por último; revisão humana sempre ganha).
           Outros arquivos (catálogo de temas): só se o main não mudou o arquivo desde então; senão, avisa.
           O gasto da execução cancelada entra em dados/gastos.json, a não ser que ela já o tenha registrado.

  python ferramentas/rede_seguranca.py salvar --execucao 123 --saida saida.txt --acao "gerar AMP"
  python ferramentas/rede_seguranca.py recuperar --dados dados --lista ramos_recuperados.txt
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from crivo_comum import gravar_json
from juntar_correcoes import melhor

AUTOR = {"GIT_AUTHOR_NAME": "crivo-bot", "GIT_AUTHOR_EMAIL": "crivo-bot@users.noreply.github.com",
         "GIT_COMMITTER_NAME": "crivo-bot", "GIT_COMMITTER_EMAIL": "crivo-bot@users.noreply.github.com"}


def git(*a, env=None, entrada=None):
    return subprocess.run(["git", *a], check=True, capture_output=True, text=True, input=entrada,
                          env={**os.environ, **(env or {})}).stdout.strip()


def custo_do_log(caminho):
    """último custo que a saída mostrou (resumo final, se houver; senão, o custo ao começar a última questão)"""
    try:
        t = open(caminho, encoding="utf-8", errors="replace").read()
    except OSError:
        return 0.0
    achados = re.findall(r"custo (?:estimado|até agora)[^$]*US\$ ([0-9.]+)", t)
    return float(achados[-1]) if achados else 0.0


def json_valido(caminho):
    try:
        with open(caminho, encoding="utf-8") as f:
            json.load(f)
        return True
    except (OSError, ValueError):
        return False


def salvar(a):
    bruto = subprocess.run(["git", "status", "--porcelain", "-z", "-uall", "--", "dados", "exams"],
                           check=True, capture_output=True, text=True).stdout
    mudados = [l[3:] for l in bruto.split("\0") if len(l) > 3 and not l.endswith(".tmp")]
    # um JSON que estava sendo gravado no instante exato fica para a próxima vez (gravar_json é atômico, mas confere)
    mudados = [p for p in mudados if os.path.isfile(p) and (not p.endswith(".json") or json_valido(p))]
    if not mudados:
        print("rede: nada novo para guardar"); return 0
    with tempfile.TemporaryDirectory() as tmp:
        env = {"GIT_INDEX_FILE": os.path.join(tmp, "indice")}   # índice à parte: não mexe no trabalho em andamento
        git("read-tree", "HEAD", env=env)
        git("add", "--", *mudados, env=env)
        arvore = git("write-tree", env=env)
    msg = (f"Rede de segurança da execução {a.execucao}\n\nexecucao={a.execucao}\ncusto_usd={custo_do_log(a.saida):.4f}\n"
           f"acao={a.acao}\ndata={dt.datetime.now(dt.timezone.utc):%Y-%m-%dT%H:%MZ}\n")
    commit = git("commit-tree", arvore, "-p", "HEAD", "-F", "-", env=AUTOR, entrada=msg)
    git("push", "-q", "-f", "origin", f"{commit}:refs/heads/rede/{a.execucao}")
    print(f"rede: {len(mudados)} arquivo(s) guardado(s) no ramo rede/{a.execucao}")
    return 0


def ler_no_commit(commit, caminho):
    try:
        return json.loads(git("show", f"{commit}:{caminho}"))
    except (subprocess.CalledProcessError, ValueError):
        return None


def recuperar(a):
    git("fetch", "-q", "origin", "+refs/heads/rede/*:refs/remotes/origin/rede/*")
    ramos = [r for r in git("for-each-ref", "--format=%(refname:short)", "refs/remotes/origin/rede/").splitlines() if r]
    if not ramos:
        print("Nenhum ramo rede/* para recuperar: nenhuma execução cancelada deixou trabalho guardado."); return 1
    gastos_p = os.path.join(a.dados, "gastos.json")
    gastos = json.load(open(gastos_p, encoding="utf-8")) if os.path.isfile(gastos_p) else None
    recuperados, total = [], 0
    for ramo in ramos:
        commit, base = git("rev-parse", ramo), git("rev-parse", f"{ramo}^")
        info = dict(re.findall(r"^(\w+)=(.*)$", git("log", "-1", "--format=%B", commit), re.M))
        execucao = info.get("execucao", ramo.rsplit("/", 1)[-1])
        print(f"\n{ramo} (execução {execucao}, {info.get('acao', '?')}, {info.get('data', '?')})")
        for caminho in git("diff", "--name-only", base, commit, "--", "dados", "exams").splitlines():
            if caminho == "dados/gastos.json" or caminho == "dados/indice.json":
                continue
            novo = ler_no_commit(commit, caminho)
            if novo is None:
                continue
            if caminho.endswith("/correcoes.json"):
                atual = json.load(open(caminho, encoding="utf-8")) if os.path.isfile(caminho) else dict(novo, correcoes={})
                junto, n = dict(atual.get("correcoes", {})), 0
                antes = (ler_no_commit(base, caminho) or {}).get("correcoes", {})
                for k, c in novo.get("correcoes", {}).items():
                    if antes.get(k) == c:
                        continue                        # a execução não mexeu nesta questão: fica a do main
                    escolhida = melhor(c, junto[k]) if k in junto else c
                    if escolhida is c and junto.get(k) != c:
                        n += 1
                    junto[k] = escolhida
                num = lambda k: int(k.rsplit("-Q", 1)[1]) if k.rsplit("-Q", 1)[-1].isdigit() else 0
                gravar_json(caminho, dict(atual, correcoes=dict(sorted(junto.items(), key=lambda kv: num(kv[0])))))
                print(f"   {caminho}: {n} correção(ões) recuperada(s)"); total += n
            elif ler_no_commit("HEAD", caminho) == ler_no_commit(base, caminho):
                gravar_json(caminho, novo); print(f"   {caminho}: recuperado")
            else:
                print(f"   AVISO: {caminho} mudou no main depois da execução; mantido o do main (rode a ação de novo se preciso)")
        custo = float(info.get("custo_usd") or 0)
        marca = f"[execução {execucao}]"
        if gastos is not None and custo > 0 and not any(marca in str(e.get("acao")) for e in gastos.get("execucoes", [])):
            gastos.setdefault("execucoes", []).append({"data": info.get("data") or f"{dt.datetime.now(dt.timezone.utc):%Y-%m-%dT%H:%MZ}",
                                                       "acao": f"recuperado: {info.get('acao', '')} {marca}".strip(),
                                                       "custo_usd": round(custo, 4), "chamadas": 0})
            gastos["gasto_usd"] = round(float(gastos.get("gasto_usd", 0)) + custo, 4)
            print(f"   gasto da execução cancelada: US$ {custo:.4f} (somado ao teto)")
        recuperados.append(ramo.split("/", 1)[1])
    if gastos is not None:
        gravar_json(gastos_p, gastos)
    with open(a.lista, "w", encoding="utf-8") as f:
        f.write("\n".join(recuperados) + "\n")
    print(f"\nRecuperadas {total} correção(ões) de {len(recuperados)} execução(ões) cancelada(s).")
    return 0


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("salvar")
    s.add_argument("--execucao", required=True); s.add_argument("--saida", default="saida.txt"); s.add_argument("--acao", default="")
    r = sub.add_parser("recuperar")
    r.add_argument("--dados", default="dados"); r.add_argument("--lista", required=True)
    a = ap.parse_args()
    return salvar(a) if a.cmd == "salvar" else recuperar(a)


if __name__ == "__main__":
    sys.exit(main())
