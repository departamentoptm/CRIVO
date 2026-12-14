# Guia de manutenção do CRIVO (para quem nunca programou)

Este guia explica, passo a passo, como manter o CRIVO funcionando. Quase tudo é feito por botões no site do
GitHub, sem escrever código. Os detalhes técnicos estão no `LEIAME.md`.

## 1. Como o CRIVO funciona, em uma página

- **O site** (https://departamentoptm.github.io/CRIVO/) é um conjunto de arquivos guardados neste repositório.
  Toda vez que algo muda na branch `main`, o GitHub publica o site sozinho em poucos minutos.
- **As questões** ficam em `dados/<BANCA>/<ANO>/questoes.json`, e as **correções** em `correcoes.json`, na mesma pasta.
- **As correções são escritas por IA** (DeepSeek), por um robô que roda no próprio GitHub (o "Actions"). Ele
  nunca muda o enunciado, as alternativas nem o gabarito oficial.
- **Cada aluno guarda o próprio progresso** no navegador e, se quiser, no Google Drive dele. O projeto não
  guarda dados dos alunos.
- **Tudo o que o robô faz vira um "pull request" (PR)**: uma proposta de mudança.
  - Os PRs de **correções** (Gerar correções) são **aprovados sozinhos** depois da validação automática (as
    correções reprovadas pela revisão automática não entram). Se a validação falhar, o PR fica aberto para você.
  - Os PRs de **importação de prova** e de **formulários** (reportes, revisões, dúvidas e doações) ficam
    esperando alguém da equipe conferir e aprovar.

## 2. Regras de ouro

1. **Nunca** coloque a chave da API (a senha do DeepSeek) em nenhum arquivo. Ela fica só em
   Settings → Secrets → `DEEPSEEK_API_KEY`.
2. **Nunca** coloque dados pessoais de alunos (nome, RA, e-mail) no repositório.
3. Antes de aprovar um PR, leia o resumo dele. Na dúvida, não aprove e pergunte.
4. Se um botão do Actions ficar **vermelho**, abra a execução e leia o resumo (Summary): as mensagens dizem o
   que ajustar. Nada é publicado quando há erro.
5. O teto de gastos com a IA está em `dados/gastos.json` (`teto_usd`). O robô para sozinho ao atingir o teto.

## 3. Onde ficam os botões

No GitHub, aba **Actions**, à esquerda:

| Botão | Para que serve | Custa? |
|---|---|---|
| **Gerar correções** | escreve correções com IA (ação `gerar`); outras ações: `temas-padrao`, `catalogar`, `atualizar-referencias`, `amostra` | sim, poucos centavos por questão |
| **Importar formulários (reportes, revisões e dúvidas)** | traz os formulários do Google para o site | não |
| **Importar prova** | transforma o PDF de uma prova nova em questões | não |
| **Validar dados** | confere tudo a cada mudança (roda sozinho) | não |
| **Publicar site** | publica o site (roda sozinho) | não |

Para rodar um botão: clique nele → **Run workflow** → preencha os campos → **Run workflow**.

## 4. Rotina semanal (15 minutos)

1. **Importar formulários** → Run workflow. Ele abre um PR com os erros reportados, as revisões da liga e as
   dúvidas respondidas. Leia e aprove (**Merge pull request**).
2. **Gerar correções**, ação `gerar`, modo `pendentes`, banca `AMP` (e depois `ENAMED`), orçamento `1.00`.
   Isso refaz as correções apontadas com erro. Aprove o PR.
3. Abra `relatorios/revisoes.md` e `relatorios/duvidas.md` (no PR ou no repositório):
   - **CRMs a conferir**: confira cada um no site do CFM; se estiver certo, acrescente o médico em
     `dados/revisores.json` (botão de lápis no GitHub para editar) e rode **Importar formulários** de novo.
   - **Dúvidas aguardando resposta**: avise a liga para responder na planilha.

## 5. Tarefas de vez em quando

**Gerar mais correções** (enquanto houver orçamento): Gerar correções → ação `gerar`, banca, edições
(ex.: `2024`), modo `pendentes`, limite `20`, orçamento `1.00`. O relatório mostra o custo; o PR é aprovado sozinho
depois da validação (se ficar aberto, leia o aviso na execução e aprove à mão).

**Prova nova** (ex.: AMP 2027): siga a seção "Adicionar provas novas" do `LEIAME.md`. Depois de aprovar,
rode **Gerar correções** → ação `temas-padrao` para classificar os temas das questões novas.

**Amostra de conferência**: a cada 50 correções, uma é sorteada para alguém conferir. Gerar correções → ação
`amostra` gera um arquivo para conferir numa conversa com o Claude.

**Correção escrita à mão ou na conversa com o Claude**: siga "Correções escritas na conversa com o Claude"
no `LEIAME.md` (comando `inserir-manual`).

## 6. Aplicar uma atualização recebida como arquivo `.patch`

No computador (Linux ou Mac), dentro da pasta do projeto:

```bash
git pull                                       # sempre primeiro, para ficar igual ao GitHub
git apply --index ~/Downloads/atualizacaoNN.patch
git commit -m "Atualização NN"
git push
```

Se o `git pull` disser "local changes would be overwritten", **pare** e peça ajuda: há mudanças no computador
que ainda não foram para o GitHub. Depois do `push`, confira em Actions se **Validar dados** ficou verde.

## 7. Configurações guardadas no GitHub

Settings → Secrets and variables → Actions:

| Nome | Tipo | O que é |
|---|---|---|
| `DEEPSEEK_API_KEY` | Secret | chave da API da IA (nunca em arquivo) |
| `URL_REPORTES_CSV` | Variable | link CSV da planilha de "reportar erro" |
| `URL_REVISOES_CSV` | Variable | link CSV da planilha de revisões da liga |
| `URL_DUVIDAS_CSV` | Variable | link CSV da planilha de dúvidas |

Os links dos formulários (para o site) ficam no começo de `js/crivo-render.js` (`urlReportarErro`,
`urlRevisarLiga`, `urlEnviarDuvida`), o formulário "Solicitar novas provas" em `js/app/10-inicio-filtros-e-grupos.js`
(`URL_SOLICITAR_PROVAS`) e o login do Google Drive em `js/app/08-google-drive.js` (`DRIVE_CLIENT_ID`; para liberar a
sincronização a todos, siga `GUIA-GOOGLE-DRIVE.md`).

## 8. Quando algo dá errado

| Sintoma | O que fazer |
|---|---|
| Site fora do ar ou sem mudanças | Actions → Publicar site: veja se a última execução ficou verde; se não, abra e leia o erro |
| "Validar dados" vermelho | o último PR quebrou algo; não aprove novos PRs e peça ajuda com o link da execução |
| Gerar correções parou em "teto" | o orçamento acabou (`dados/gastos.json`); é preciso decidir se aumenta o teto |
| Gerar correções "parou no limite de tempo" | normal em filas longas: o que foi feito já entrou no site; rode de novo para continuar |
| Gerar correções cancelada ("The operation was canceled") | Actions → Gerar correções → ação `recuperar`: traz para o site o que a execução já tinha feito (guardado a cada 15 min nos ramos `rede/…`) e soma o gasto dela ao teto. Não apague os ramos `rede/…` à mão: a recuperação os apaga sozinha |
| Questão com erro na correção | o aluno usa "Reportar erro"; ou a liga marca "Tem erro" no formulário de revisão |
| Aluno perdeu o progresso | se ele usava o Google Drive, basta entrar de novo; se não, só o arquivo salvo por ele recupera |

## 9. Passagem de bastão

Ao sair da gestão, transfira ao próximo responsável: acesso de administrador ao repositório no GitHub, à conta
do DeepSeek (e ao saldo), aos três formulários e planilhas do Google, e a este guia. Combine uma sessão de 1 hora
para rodar juntos a rotina semanal.


## Guia de Plantão (plantao.html)

O Guia é editado fora do repositório, num arquivo HTML único. Para publicar uma versão nova:

```
python3 ferramentas/publicar_guia.py ~/Downloads/Guia_de_Plantao.html
git add -A && git commit -m "Guia de Plantão: nova versão" && git push
```

O script grava `plantao.html` com o visual do CRIVO, a faixa de volta, a autoria, o aviso (com a data do dia), o contador de visitas e as ligações com as questões; troca a versão do `sw.js` (os aparelhos baixam o Guia novo e o guardam para uso sem internet) e atualiza a lista de fontes no `sobre.html`. As partes acrescentadas ficam em `ferramentas/guia/`. A ligação de cada queixa com os temas das questões fica em `dados/plantao-temas.json` e pode ser editada à mão (o nome da queixa precisa ser igual ao do Guia; o tema, igual ao de `dados/temas_padrao.json`).

## Cartões que ainda cabem (orçamento de cartões)

O cálculo fica em `js/app/29-orcamento-de-cartoes.js`, na função pura `calcularOrcamento(estado, hoje)`; `montarEstadoOrcamento()` junta os dados do progresso. Os valores iniciais (usados enquanto não há 20 eventos nos últimos 14 dias com dados) ficam em `ORC_PADRAO`, no início do arquivo: tempo por questão 3 min, refazer uma errada 1,5 min, taxa de erro 35%, revisão de cartão 15 s, criar um cartão 30 s, folga de 15% e limite máximo de 6 cartões por questão. As revisões por cartão até a prova começam por `ORC_R_INICIAL(d) = min(12, 4 + 1,5·log2(max(d,7)/7))` e, com dados, passam a ser contadas pelo próprio algoritmo de revisão espaçada. Os ajustes do aluno (meta, dias bloqueados, provas inteiras, cartão invertido) ficam em `progress.orcamento.cfg`; o histórico diário do cálculo, em `progress.orcamento.historico`.

Desde a atualização 55: respostas com menos de 30 s (`ORC_PADRAO.minRespostaSeg`, tempo até confirmar + leitura da correção) ficam fora das medidas de tempo por questão, tempo para refazer e taxa de erro. O estudo efetivo usa, por dia, o maior entre o relógio de estudo gravado (`progress.orcamento.estudo[dia][aparelho]`, em ms; o mesmo relógio que pausa com a aba escondida, a inatividade e o descanso) e a estimativa pelas sessões (atividades a menos de 10 min uma da outra, `ORC_PADRAO.pausaSessaoMin`), e só conta os dias depois de `plano.horariosDesde` (a data em que os horários atuais foram definidos). O aviso "Abaixo da meta agora" fica em `js/app/30-aviso-da-meta.js` (`situacaoDaMetaAgora()`).


Desde a atualização 56 (seção 3 do `js/app/29`): cada questão tem uma situação (`estadoDaQuestao`): guardada (acertou na 1ª tentativa e nunca errou, ou 2 acertos seguidos depois do último erro; Errei/Difícil contam como erro), erro ou sem resposta. Questão guardada: cartões fora da revisão até você errar. Questão errada: ficam na revisão até o limite do dia (`numerosPorQuestao`, recalculado todo dia; com a meta impossível, 1), os números com mais esquecimentos primeiro; o resto fica guardado como "excesso". `selecaoDosCartoes()` faz essa conta (com cache); `situacaoNoOrcamento` devolve 'invertido', 'guardado', 'excesso' ou null. Ficam sempre na revisão os de "Criar mesmo assim" (`grifo.forcado`), os reativados (`progress.orcamento.reativados`, até a questão mudar de situação) e, depois de "Desfazer" no aviso da 56, os cartões criados até `cfg.isentosAte`. "Revisar hoje" grava `progress.orcamento.revisarHoje`. O que passa do limite fica em `progress.orcamento.excessos` e sai do tempo de cartões do dia seguinte (`descontoHojeMin`). Medidas: últimos 7 dias, voltando até juntar 20 eventos (máx. 30 dias, `ORC_PADRAO.janelaDias`/`janelaMaxDias`); estudo efetivo = horas reais ÷ horários atuais nos últimos 7 dias com horário; descanso com teto de 15 min além do planejado; piso de 10% do tempo do dia para cartões (`ORC_PADRAO.pisoCartoes`). O plano usa as medidas e a meta de questões novas do orçamento. O aviso piscando pesa cada item pelo tempo.

Desde a atualização 57 (seções 1, 2 e 7 do `js/app/29`): as estimativas usam só dados do usuário. Não há valores padrão, folga nem provas inteiras (os campos antigos `provasInteiras` e `metaAcerto` de um JSON antigo são ignorados). Cada medida (`m.tq`, `m.tr`, `m.e`, `m.tc`, `m.x`) é a mediana ou média do que houver nos últimos 7 dias (até 30 para juntar 20 casos); com zero casos fica `null` e `calcularOrcamento` devolve `calculavel: false` com a lista `faltam`. O descanso não entra nos tempos: o estudo efetivo (`estado.ef`, um por dia da semana, desde o primeiro dia com atividade) já mede só o tempo estudando. `estado.hist` divide os horários em estudo, descanso nas questões, descanso nos cartões e ausência (horas por semana), e `mudar` diz a primeira mudança que fecha a meta (estudo, descanso, cartões, refações, meta). A meta do dia é proporcional ao tempo real esperado do dia. O registro diário da previsão fica em `progress.orcamento.registroPrev` e o histórico do plano em `progress.orcamento.planoHist` (planos salvos, restaurados e mudanças de meta, dias bloqueados, invertido e piso); `cfg.min` guarda as partes minimizadas. As fórmulas, com os valores do dia, aparecem em "Como é calculado" na aba Plano.

Desde a atualização 58: meta (o que você pretende), esperado (`previsaoTempo`, o que acontece no ritmo atual) e dever (o que fazer hoje). `calcularOrcamento` devolve `dever` = a parte de hoje do que falta até a meta pelo horário de hoje (questões novas = ⌈faltam × horário de hoje ÷ capacidade⌉, capacidade = todo o horário até a prova; refazer = as de hoje + a parte de hoje das atrasadas, divididas pelos próximos 7 dias; cartões = os que vencem hoje, até caber no horário; descanso = o que sobra). Se a meta não cabe nem com todo o horário, o dever é o máximo. O dever fica fixo no dia (`progress.orcamento.dever`, sincronizado; salvar o plano chama `recalcularDeverDeHoje`). Limites de cartões por questão errada: `limites.erro` (capacidade, acima disso só marcação) e `limites.real` (capacidade × `cumprimento`, a parte do dever que você cumpre desde o início; acima disso, aviso). O aviso por hora (`situacaoDoDeverAgora` no `js/app/30`) compara o relógio de estudo de hoje com o dever × parte do horário até o fim da hora. Depois do dever, o plano oferece o extra (`calcularPlano().extra`). O selo das provas compara a velocidade real (novas da banca nos últimos 7 dias) com a necessária.

Desde a atualização 59: o dever de hoje divide o tempo das questões, não o horário inteiro. Questões novas = ⌈faltam × (horário de hoje − cartões que vencem hoje − refações de hoje − excesso de ontem) ÷ (horário até a prova − cartões até a prova − refações pendentes)⌉, e cada questão nova conta `tq + e·tr` (já guarda o tempo de refazer as que errar). A primeira refação de uma questão errada desde `progress.orcamento.reserva59` não soma tempo de novo (`estado.revQReservadas`). O dever guarda os números da conta (`minNovas`, `minRefazer`, `minCartoes`, `custoQ`, `custoR`, `custoC`, `livreHoje`, `livreTotal`...), mostrados passo a passo em "Como é calculado" (`_passoAPassoDoDever`); um dever de hoje sem `custoQ` (feito antes da 59) é refeito. Na resolução só aparece o dever: barra única "Dever desta questão: até K cartões" (`limites.erro`; verde até 80%, amarela até 100%, vermelha no limite), faixa do dever de hoje (`mostrarFaixaRumoAMeta`, ao responder e ao criar um cartão) e aviso por hora "Dever até as Hh". `limites.real` continua calculado, mas não aparece. Os cartões de "Revisar hoje" entram além do dever (fora do limite do dia em `cartoesDeHoje` e fora de `feitosDoDiaNoDever`). Cartões parecidos: botão "Ver" (frente e verso) e situação ("vence em X dias", guardado). Descanso: novo modo padrão "Pelo dever" (`descansoPeloDever` no `js/app/28`): por item = tempo das tarefas no dever × (1 + descanso ÷ dever) − estudo gasto desde o último descanso; por hora = o quanto está adiantado; oferece o maior, até o descanso que resta hoje e o fim do horário; sem dever, funciona como o proporcional.

Desde a atualização 60: as refações do dever são todas as pendentes (as de hoje e as atrasadas), até onde couberem no horário de hoje (`N` também conta todas). Quando o dever pede mais questões novas do que o CRIVO tem, ele continua pedindo o número cheio e mostra o aviso "Faltam questões novas no CRIVO" (`calcularPlano().faltamNoCrivo`). O selo das provas usa como necessário o menor entre a parte da prova na meta e as questões dela no CRIVO. As horas por semana (`estado.hist`) são uma semana média (a média de cada dia da semana, somadas), e a falta por semana é uma só: estudo necessário − estudo previsto (`previstoSemanaH` = Td ÷ semanas), usada no "o que mudar". Sincronização do dever do mesmo dia: vale o refeito ao salvar o plano (`deverRecalc`, `dever.recalc`), depois o feito com a conta da 59 (`custoQ`), depois o primeiro (`_ordemDever`). O aviso de cartões no painel conta só os que estão na revisão acima do limite por escolha do usuário ("Criar mesmo assim" e reativados). Aba Desempenho: tempos = `medidasDeTempo()` (as medianas do dever), bloco "Dever × estudo real" (`blocoDeverXEstudo`, 7 ou 30 dias, de `progress.orcamento.deveres`, que guarda também novas, refações e cartões), descanso antes de "Recomeçar do zero", tempos acima de 1 h em horas e o mapa das questões contando respostas.

Desde a atualização 61: o tempo de cada questão não tem mais teto (o tempo parado já sai pela inatividade) e a leitura da correção fica com o maior valor na sincronização. Inatividade (20 min): fora do simulado, o CRIVO volta para a tela inicial e avisa (a questão não confirmada fica sem resposta; a sessão de cartões termina); no simulado nada para, como numa prova real, e só o relógio de estudo deixa de contar até o próximo movimento. As respostas do simulado guardam `sim` (id do simulado) e um milissegundo diferente cada uma; a primeira abertura da questão depois do simulado conta como leitura da correção. Gabarito oficial corrigido: `corrigirGabarito` guarda `progress.gabaritosCorrigidos` e todas as respostas da questão passam a usar o gabarito novo, sem resposta nova; ajustes antigos (mesma alternativa e mesmo tempo da resposta anterior) viram correções (`js/app/32-gabarito-corrigido-e-sincronizacao.js`). A chave da resposta na sincronização não usa mais o gabarito. O limite de cartões por questão errada é calculado de novo até parar de mudar (`_kMontagem`, no máximo 4 vezes), e o dever guarda o limite usado (`dever.k`); um dever sem `k` é refeito uma vez.

Desde a atualização 62: o dever parte sempre do começo do dia: ao calcular (ou refazer, ao salvar o plano), o que já foi feito hoje volta para a conta (`estado.cartoesVencidosDia` = vencidos agora ∪ revisados hoje pelo dever, `revQDia`, `Qrest + feitasHoje`), e a lista do dia desconta o que foi feito (`cartoesFeitosHojeNoDever`, cada cartão uma vez). Os cartões do dever são fixados uma vez por dia em `progress.orcamento.cartoesDia` ({ dia, n, criado, v: 62 }; na sincronização vale o da 62 fixado primeiro) e não mudam até amanhã. Cumprido o dever inteiro (`deverDeHojeCumprido`: questões novas, refações e cartões), os cartões vencidos que ficaram de fora e os de "Revisar hoje" são liberados (os mais esquecidos primeiro); antes disso, adiantar dias futuros fica bloqueado. A faixa do topo ao responder/criar cartão saiu. O motivo de uma questão contar como errada aparece na barra ("errou antes · falta 1 acerto seguido", "classificou como Difícil"...). `js/app/33-conferencia-do-dever.js`: `funilDosCartoes()` e `conferirDever()` (11 regras), mostrados em Plano › Como é calculado; erro aparece também no painel do Início e no console. Desde a 63, a regra "Lista de hoje" só tira da conta os cartões de "Revisar hoje" pedidos hoje (um pedido de outro dia não conta como extra).

