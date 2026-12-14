# Código do site (js/app)

O `index.html` contém só a estrutura da página. O estilo está em `css/crivo-app.css` e o código, nestes
arquivos, carregados **nesta ordem** pelo `index.html`:

| Arquivo | O que faz |
|---|---|
| `01-estado-dom-utilitarios.js` | variáveis globais, referências aos elementos da página e funções utilitárias |
| `02-progresso-e-identificacao.js` | progresso no navegador, filtros salvos, refazer/resetar, salvar em arquivo, identificação local |
| `03-telas-provas-e-filtros.js` | telas, disciplinas, lista de provas, montagem da lista de questões e seletores de banca/edição/disciplina |
| `04-resolucao-e-navegacao.js` | início da resolução, ponte com a página da questão (iframe), cronômetro, mensagens, navegação, Refazer/Histórico |
| `05-meu-gabarito.js` | tela "Meu gabarito", estatísticas e menu dos grupos |
| `06-grifos-e-anki.js` | grifos e exportação para o Anki |
| `07-compatibilidade-e-interface.js` | compatibilidade com versões antigas do progresso, inicialização, modos do tempo, teclado, ajustes do texto da correção |
| `08-google-drive.js` | sincronização com o Google Drive |
| `09-revisao-espacada-fsrs.js` | revisão espaçada (FSRS-6) e embaralhar |
| `10-inicio-filtros-e-grupos.js` | abertura sem identificação, filtros anteriores, painel "Filtros", tela prévia da revisão, filtro por data e "Refazer grupo" |
| `11-cartoes-dos-grifos.js` | cartões criados a partir dos grifos (frente/verso com o mesmo número): tela com data e calendário (hoje, dias futuros e histórico), revisão com FSRS e exportação de todos para o Anki |
| `13-desempenho-e-plano.js` | tela "Desempenho e plano": gráficos por disciplina e tema com os filtros do Meu gabarito, pontos fracos, evolução semanal e dias seguidos; plano por dias e horários, ritmo até a prova e meta do dia (também na tela inicial) |
| `14-simulado.js` | simulado montado pelo aluno (correção escondida; o relógio só para na pausa por inatividade), resultado com classificação para a revisão e histórico |
| `15-tempo-e-inatividade.js` | relógio de estudo (só com a aba visível), tempo de cada questão (até confirmar + leitura da correção, máx. 20 min), média para o plano e pausa por inatividade (20 min) com a tela embaçada |
| `16-drive-seguranca.js` | aviso flutuante do salvamento na nuvem, restaurar uma cópia do Drive e "Carregar arquivo" com comparação e confirmação (somar, substituir ou cancelar) |
| `17-estatisticas-dos-cartoes.js` | classificação dos cartões como no Anki (novo, aprendendo, reaprendendo, recente, maduro), painel dos cartões (gráficos, True retention e lista), dados de cada cartão e, no Desempenho, mapas de calor, bloco dos cartões e cartões por disciplina e tema |
| `19-cartoes-tags-edicao-tempo.js` | tags dos cartões (automáticas e do usuário, com hierarquia `::`; filtram a revisão, o painel, a exportação e o Desempenho), edição do texto do cartão (o vínculo com o grifo continua) e cronômetro dos cartões |
| `20-ajustes-da-apresentacao.js` | revisão antes da apresentação: menus flutuantes (só um aberto, fecham com Esc e ao tocar na questão), botão "Cartões dos grifos" da tela inicial com a versão completa da tela e barra superior da resolução que se compacta em etapas para nada ser cortado nem sobreposto |
| `21-apagar-e-recomecar.js` | apagar cartões no Painel (botão direito, seleção, todos os filtrados) e na lista do dia, com "só o cartão" ou "cartão e grifos" e Desfazer; a exclusão mais recente vence ao juntar ids antigos; "Recomeçar do zero" em Desempenho (data do recomeço vale em todas as junções; o arquivo de segurança desfaz) |
| `22-numero-previsto-e-tags.js` | na caixinha do grifo: número do cartão previsto pelo lado (frente/verso completam o cartão mais antigo incompleto; cloze usa o próximo livre), "Último cartão" e cartões incompletos, liga/desliga "Preencher o número sozinho" (vai para o Drive); tags recolhidas com sugestões das já usadas |
| `23-contador-de-visitas.js` | conta, como evento anônimo no GoatCounter, cada tela interna aberta (a visita à página é contada pelo count.js no index.html); nunca envia dados pessoais nem progresso |
| `24-guia-de-plantao.js` | ligações com o Guia de Plantão (plantao.html) pelo mapa `dados/plantao-temas.json`: chip na correção, link nos pontos fracos e `index.html#plantao=…` / `#busca=…` vindos do Guia |
| `25-sem-internet.js` | liga o `sw.js` (guarda o que é aberto e usa a cópia sem internet), guarda a estrutura do site, faixa "Sem internet" e janela "📥 Usar sem internet" (baixa provas, correções, imagens e o Guia; apaga o que foi guardado) |
| `26-drive-sem-sustos.js` | guarda a autorização do Google no aparelho enquanto vale (1 h), aviso flutuante "Não salvo na nuvem" só depois de 1 dia sem salvar, e o botão do Guia sem janela do Google nem "Sair do site?" |
| `27-plano-continuar-e-avaliacao.js` | quadro do plano com "Continuar de onde parei" e "Começar do início" depois de começar o plano do dia (`progress.planoHoje`, vai para o Drive); escolha da dificuldade obrigatória depois de responder (fora do simulado) |
| `28-descanso.js` | botão 🛌 Descanso (resolução e cartões): modos pelo dever (padrão desde a 59: por item e por hora, o maior), proporcional, por meta e por tempo, pergunta bloqueante, contagem regressiva com som contínuo e excesso, registro em `progress.descansos` (Drive), médias no Desempenho e pausas programadas no plano; sem descanso no simulado |
| `29-orcamento-de-cartoes.js` | cartões que ainda cabem: `calcularOrcamento(estado, hoje)` (cálculo puro) e `montarEstadoOrcamento()`; limite de cartões por questão (erro/Difícil, Bom; Fácil em espera), grifo além do limite só como marcação, "Criar mesmo assim", barra "Dever desta questão" na correção, faixa do dever de hoje (59), dever passo a passo em "Como é calculado", ajustes 6–10 no editor do plano, painel na aba Plano, invertidos suspensos e revisão do dia limitada ao orçamento (`progress.orcamento`, vai para o Drive) |
| `30-aviso-da-meta.js` | aviso por hora do dever (58/59: "Dever até as Hh", "Dever em dia") e `feitosDoDiaNoDever`; antes do dever, aviso "Abaixo da meta agora": feito hoje (cartões revisados, revisões de questões, questões novas) × itens do plano de hoje proporcionais à parte dos horários que já passou (depois do último horário, o plano inteiro, até a meia-noite); topo da resolução, topo dos cartões e quadro do plano no Início; "Ocultar" vale só para aquela questão/cartão/visita ao Início |
| `33-conferencia-do-dever.js` | atualização 62: funil dos cartões do dever e conferência automática das regras do cálculo (Plano › Como é calculado; aviso no Início se algo falhar) |
| `32-gabarito-corrigido-e-sincronizacao.js` | atualização 61: gabarito oficial corrigido sem resposta nova (`progress.gabaritosCorrigidos`), chave da sincronização sem o gabarito, leitura com o maior tempo e relógio de estudo na assinatura do Drive |
| `31-painel-da-meta-e-cartoes-parecidos.js` | atualização 56: painel da meta no Início (questões novas de hoje, tempo por questão contra o que cabe, tempo em cartões contra o teto, estudo real nos 7 dias e gráfico de questões acumuladas); "Você já tem cartões sobre <tema>" na correção e aviso de cartão parecido ao grifar ("Revisar hoje em vez de criar"); botão "Ver" com frente e verso e a situação de cada cartão (59); na aba Desempenho, o bloco "Dever × estudo real" (60); aba "Guardados" na lista de cartões, com "Reativar"; avisos do Início (cartões reorganizados, com "Desfazer"; horários acima de 40 h ou sem dia livre) |
| `18-busca-e-guia.js` | busca por palavras no enunciado, nas alternativas e nas correções (as edições são baixadas uma vez) e ajuda: um ❓ em cada tela com um passeio por todas as funções dela (o da tela inicial aparece sozinho na primeira visita) |
| `12-aparencia.js` | modo escuro (fundos brancos viram escuros e letras pretas viram claras; as outras cores ficam) e tamanho da letra |

Dados no progresso (`progress`, salvo no navegador, no arquivo e no Drive): `registro` (respostas), `avaliacoes`
(Difícil/Bom/Fácil das questões), `grifados` (grifos), `grifosApagados` (grifos apagados, para não voltarem ao
sincronizar), `cartoes` (texto e revisões de cada cartão), `plano` (plano de estudo), `metaDiaria`, `simulados` (histórico) e `resetados`. O simulado em andamento fica só no navegador (`crivo_simulado_atual`).

Temas: o filtro por tema e o desempenho por tema usam `dados/temas_padrao.json` (lista fixa de temas por
disciplina e o tema de cada questão), gerado pelo Actions > Gerar correções > ação `temas-padrao`. Sem esse
arquivo, o site funciona normalmente, só sem os temas.

## Regras para quem for mexer

- São scripts comuns (não módulos): todos compartilham as mesmas variáveis e funções globais, como se fossem um
  arquivo só. Não há compilação: basta editar e enviar.
- **A ordem importa.** Código que roda no carregamento (fora de funções) só pode usar funções e variáveis dos
  arquivos anteriores ou do próprio arquivo. Dentro de funções chamadas por cliques e eventos, pode usar qualquer
  arquivo.
- Alguns arquivos substituem funções de arquivos anteriores (por exemplo, `salvarBackup = function () {...}`) para
  acrescentar comportamento. Ao mudar uma função, procure (`grep`) se ela é substituída mais adiante.
- Arquivo novo: crie com o próximo número e acrescente a linha `<script src="js/app/NN-nome.js?v=dev"></script>`
  no fim do `index.html`. O `?v=dev` é trocado pelo número do commit na publicação, para os navegadores não
  usarem uma versão velha guardada.

## Testes

`testes/testar_interface.py` abre o site num navegador de verdade (computador e celular) e confere: página inicial,
resolução, resposta e correção, classificação Difícil/Bom/Fácil, grifo, intervalos do FSRS, navegação, painel de
filtros, menu do tempo, Meu gabarito, tela da revisão, cartões dos grifos (revisão nos dois sentidos, Errei,
exportação, cartão sem grifo de origem), mescla da sincronização, modo escuro, tamanho da letra e progresso após
recarregar. Ele roda sozinho no GitHub
(Actions > Validar dados) a cada mudança no site. No computador:

```bash
pip install playwright && python3 -m playwright install chromium
python3 testes/testar_interface.py
```
