/* ============================================================
   CRIVO - Renderizador de questões a partir dos JSONs de prova
   ------------------------------------------------------------
   Lê  dados/indice.json                      (quais bancas/edições existem)
       dados/<BANCA>/<ANO>/questoes.json      (enunciado, alternativas, gabarito - fixo)
       dados/<BANCA>/<ANO>/correcoes.json     (correções - geradas por IA e corrigíveis)
   junta os dois e monta, para cada questão, a MESMA página do template
   (mesmo CSS, mesmos IDs, mesmas funções selectOption/checkAnswer
   e o mesmo protocolo postMessage usado pelo index.html).

   Para mudar o visual de TODAS as questões, edite só este arquivo.
   O bloco CSS abaixo é copiado do "TAMPLATE RESOLUTOR DE QUESTÕES.html".
   ============================================================ */
(function (global) {
    'use strict';

    /* ---------- Configurações (podem ser alteradas sem mexer no resto) ---------- */
    const CONFIG = {
        pastaDados: 'dados',
        // Link do Google Forms para "Reportar erro". Use {id} onde deve entrar o ID da questão
        // (ex.: '...viewform?usp=pp_url&entry.123456={id}'). Vazio = usa e-mail.
        urlReportarErro: 'https://docs.google.com/forms/d/e/1FAIpQLSeIwZE2_9nRz6wGghnsRKAcd44bMdZOneZcL-hcbGNhbs2aiw/viewform',
        // Formulário de revisão da liga e formulário de dúvidas (também com {id}). Vazio = o link não aparece.
        urlRevisarLiga: '',
        urlEnviarDuvida: '',
        emailContato: 'departamento.ptm@gmail.com',
    };

    const TITULOS_SECOES = {
        '2.1': 'Tema Central e Contextualização',
        '2.2': 'Conceito-Chave e Fisiopatologia',
        '2.3': 'Justificativa da Resposta Correta',
        '2.4': 'Análise dos Distratores',
        '2.5': 'Palavras-Chave e "Pistas" no Enunciado',
        '2.6': 'Algoritmo de Decisão (Raciocínio Clínico Passo a Passo)',
        '2.7': 'Dados para Memorizar (com Contexto)',
        '2.8': 'Near-Neighbours e Diagnósticos Diferenciais',
        '2.9': 'Variações de Abordagem em Provas',
        '2.10': 'Histórico do Tema nas Provas Anteriores',
        '2.11': 'Conexão com Outros Temas',
        '2.12': 'Erro do Usuário e Estratégia de Correção',
        '2.13': 'Conexão com a Prática',
        '2.14': 'Conceitos Relacionados para Revisar',
        '2.15': 'Listagem das Referências',
    };

    const AVISOS_ALERTA = {
        correcao_contradiz_gabarito: 'A explicação abaixo foi escrita para outra alternativa e não corresponde ao gabarito oficial. Ela está na fila para ser refeita: considere apenas o gabarito oficial.',
        ia_discorda_do_gabarito: 'Ao resolver esta questão sem ver o gabarito, a IA chegou a outra alternativa. Pode haver ambiguidade no enunciado ou mudança de conduta desde a prova. Confira com cuidado e reporte se encontrar erro.',
        texto_da_questao_mudou: 'O texto desta questão foi corrigido para ficar igual à prova oficial, e a explicação abaixo foi escrita para a versão antiga. Ela está na fila para ser refeita.',
        gabarito_preliminar: 'O gabarito desta prova ainda é o preliminar divulgado pela banca e pode mudar depois dos recursos.',
        aguardando_imagem: 'Esta questão depende de uma imagem que ainda não foi adicionada. A correção pode estar incompleta.',
    };

    /* ---------- Higienização: só tags simples entram na página ---------- */
    const TAGS_OK = new Set(['P', 'STRONG', 'B', 'EM', 'I', 'U', 'BR', 'UL', 'OL', 'LI', 'TABLE', 'THEAD',
        'TBODY', 'TR', 'TH', 'TD', 'SUB', 'SUP', 'SPAN', 'DIV', 'IMG', 'H5', 'A']);
    const ATRIBUTOS_OK = { IMG: ['src', 'alt'], TABLE: ['class'], DIV: ['class'], SPAN: ['class'],
        TD: ['colspan', 'rowspan'], TH: ['colspan', 'rowspan'], A: ['href'] };

    function higienizar(html) {
        if (!html) return '';
        const doc = new DOMParser().parseFromString('<div>' + String(html) + '</div>', 'text/html');
        const raiz = doc.body.firstChild;
        (function limpar(no) {
            for (const filho of Array.from(no.childNodes)) {
                if (filho.nodeType === 3) continue;                       // texto
                if (filho.nodeType !== 1) { filho.remove(); continue; }   // comentários etc.
                if (!TAGS_OK.has(filho.tagName)) {
                    if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED'].includes(filho.tagName)) { filho.remove(); continue; }
                    limpar(filho);
                    filho.replaceWith(...Array.from(filho.childNodes));   // mantém o texto, tira a tag
                    continue;
                }
                const ok = ATRIBUTOS_OK[filho.tagName] || [];
                for (const a of Array.from(filho.attributes)) {
                    const v = (a.value || '').trim().toLowerCase();
                    if (!ok.includes(a.name) || v.startsWith('javascript:') || v.startsWith('data:text')) filho.removeAttribute(a.name);
                }
                if (filho.tagName === 'IMG') filho.setAttribute('style', 'max-width:100%; height:auto;');
                if (filho.tagName === 'A') {
                    if (!/^https?:\/\//i.test(filho.getAttribute('href') || '')) filho.removeAttribute('href');
                    filho.setAttribute('target', '_blank'); filho.setAttribute('rel', 'noopener');
                }
                limpar(filho);
            }
        })(raiz);
        return raiz.innerHTML;
    }

    function esc(t) {
        return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    /* ---------- Carregamento dos dados (com cache por edição) ---------- */
    const cacheEdicoes = new Map();

    async function carregarIndice() {
        const r = await fetch(`${CONFIG.pastaDados}/indice.json`, { cache: 'no-store' });
        if (!r.ok) throw new Error(`HTTP ${r.status} em ${CONFIG.pastaDados}/indice.json`);
        return r.json();
    }

    /* dúvidas respondidas pela liga (dados/duvidas.json, opcional) */
    let promessaDuvidas = null;
    function carregarDuvidas() {
        if (!promessaDuvidas) promessaDuvidas = fetch(`${CONFIG.pastaDados}/duvidas.json`, { cache: 'no-cache' })
            .then(r => r.ok ? r.json() : null).then(d => (d && d.duvidas) || {}).catch(() => ({}));
        return promessaDuvidas;
    }

    async function carregarEdicao(banca, ano) {
        const chave = `${banca}/${ano}`;
        if (!cacheEdicoes.has(chave)) {
            const base = `${CONFIG.pastaDados}/${encodeURIComponent(banca)}/${encodeURIComponent(ano)}`;
            const p = Promise.all([
                fetch(`${base}/questoes.json`, { cache: 'no-cache' })
                    .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status} em ${chave}/questoes.json`); return r.json(); }),
                // correções são opcionais: sem o arquivo, as questões abrem sem correção
                fetch(`${base}/correcoes.json`, { cache: 'no-cache' })
                    .then(r => r.ok ? r.json() : null).catch(() => null),
                carregarDuvidas(),
            ]).then(([qs, cs, dv]) => juntar(qs, cs, dv));
            cacheEdicoes.set(chave, p);
            p.catch(() => cacheEdicoes.delete(chave));   // erro de rede não fica guardado
        }
        return cacheEdicoes.get(chave);
    }

    /* Junta questão (fixa) + correção (editável) no objeto que a página usa. */
    function juntar(qs, cs, dv) {
        if (!qs || qs.formato !== 'crivo-questoes') throw new Error('questoes.json não está no formato do CRIVO');
        const corr = (cs && cs.formato === 'crivo-correcoes' && cs.correcoes) || {};
        const questoes = qs.questoes.map(q => {
            const c = corr[q.id];
            const alertas = [...((c && c.revisao && c.revisao.alertas) || [])];
            const gab = typeof q.gabarito === 'string' ? q.gabarito : null;
            if (c && gab && c.gabarito_usado && c.gabarito_usado !== gab && !alertas.includes('correcao_contradiz_gabarito'))
                alertas.push('correcao_contradiz_gabarito');
            if (qs.gabarito_situacao === 'preliminar' && !alertas.includes('gabarito_preliminar')) alertas.push('gabarito_preliminar');
            return Object.assign({}, q, {
                tema: (c && c.tema) || q.disciplina || '',
                aviso_diretriz: c ? c.aviso_diretriz : null,
                correcao: c ? { secoes_html: c.secoes_html || {}, historico: c.historico || null, historico_meta: c.historico_meta || null } : null,
                revisao: { status: (c && c.revisao && c.revisao.status) || (c ? 'nao_revisado' : 'sem_correcao'), alertas,
                           revisores: (c && c.revisao && Array.isArray(c.revisao.revisores_publicos)) ? c.revisao.revisores_publicos : [] },
                duvidas: (dv && Array.isArray(dv[q.id])) ? dv[q.id] : [],
            });
        });
        const ed = { banca: qs.banca, ano: String(qs.ano), questoes };
        ed._porNumero = new Map(questoes.map(q => [String(q.numero), q]));
        return ed;
    }

    /* ---------- Partes da página ---------- */
    function blocoAlternativas(q) {
        return ['A', 'B', 'C', 'D', 'E'].filter(l => q.alternativas && q.alternativas[l] != null).map(l => `
            <div class="option" onclick="selectOption('${l}')">
                <input type="radio" name="answer" id="option${l}" value="${l}">
                <label for="option${l}"><strong>${l}</strong> - ${higienizar(q.alternativas[l])}</label>
            </div>`).join('');
    }

    /* 2.10 no formato exato do template: frase de abertura + tabela (sempre) + parágrafos de análise */
    function tabelaHistorico(linhas, meta) {
        const anos = meta && Array.isArray(meta.anos) && meta.anos.length === 2 ? `${meta.anos[0]}–${meta.anos[1]}` : 'anteriores';
        const tr = (Array.isArray(linhas) && linhas.length) ? linhas.map(h => `
            <tr>
                <td>${esc(h.ano || '')} – Q${esc(h.numero || '')}</td>
                <td>${esc(h.resumo || '')}</td>
                <td>${esc(h.cobrado || '')}</td>
                <td>${esc(h.resposta || (h.gabarito ? h.gabarito : 'Anulada'))}</td>
                <td>${esc(h.relacao || '')}</td>
            </tr>`).join('')
            : '<tr><td colspan="5">Nenhuma outra questão desta banca no acervo foi identificada sobre este tema.</td></tr>';
        return `<p><strong>Questões das provas de ${esc(anos)} que abordaram o mesmo tema:</strong></p>
            <table class="data-table"><thead><tr><th>Ano/Questão</th><th>Enunciado resumido</th>
            <th>O que foi cobrado</th><th>Resposta correta</th><th>Relação com a questão atual</th></tr></thead>
            <tbody>${tr}</tbody></table>`;
    }

    function blocoCorrecao(q) {
        if (!q.correcao) return '<p><em>A correção desta questão ainda está sendo preparada.</em></p>';
        const sec = q.correcao.secoes_html || {};
        let out = '';
        for (let k = 1; k <= 15; k++) {
            const n = `2.${k}`;
            let corpo = higienizar(sec[n] || '');
            if (n === '2.10' && corpo && !/<table/i.test(corpo)) {
                corpo = corpo.replace(/^\s*<p>\s*<strong>\s*Quest[õo]es das provas[^<]*<\/strong>\s*<\/p>/i, '');
                corpo = corpo.replace(/<p>\s*<em>\s*Busca no acervo:[\s\S]*?<\/p>/i, '');
                corpo = tabelaHistorico(q.correcao.historico, q.correcao.historico_meta) + corpo;
            }
            if (!corpo) corpo = '<p><em>Seção ainda não disponível para esta questão.</em></p>';
            out += `<h4>${n} ${esc(TITULOS_SECOES[n])}</h4>\n${corpo}\n`;
        }
        return out;
    }

    function linkReportar(id, banca, ano, numero) {
        /* link pré-preenchido do Formulário Google com {id} no campo da questão (o Google grava como %7Bid%7D) */
        if (CONFIG.urlReportarErro) return CONFIG.urlReportarErro.replace(/\{id\}|%7Bid%7D/gi, encodeURIComponent(id));
        const assunto = `CRIVO - erro na questão ${id}`;
        const corpo = `Questão: ${banca} ${ano}, nº ${numero} (${id})\n\nO que está errado:\n\nFonte que confirma (se tiver):\n`;
        return `mailto:${CONFIG.emailContato}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;
    }

    function linkComId(url, id) { return url.replace(/\{id\}|%7Bid%7D/gi, encodeURIComponent(id)); }
    /* selo da correção: revisada pela liga (com os nomes autorizados) ou gerada por IA */
    function seloCorrecao(q, id, edicao) {
        if (!q.correcao) return '';
        const reportar = `<a href="${esc(linkReportar(id, edicao.banca, edicao.ano, q.numero))}" target="_blank" rel="noopener">Reportar erro nesta questão</a>`;
        const revisar = CONFIG.urlRevisarLiga ? ` <a href="${esc(linkComId(CONFIG.urlRevisarLiga, id))}" target="_blank" rel="noopener">Revisar (liga)</a>` : '';
        if (q.revisao && q.revisao.status === 'revisado_humano') {
            const nomes = (q.revisao.revisores || []).map(r => `${esc(r.nome)} (${esc(r.funcao)})`).join(', ');
            return `<div class="crivo-selo crivo-selo-ok"><span>✔ Correção revisada${nomes ? ' por ' + nomes : ' pela liga'}.</span><span>${reportar}</span></div>`;
        }
        return `<div class="crivo-selo"><span>Correção gerada por IA, ainda sem revisão humana.</span><span>${reportar}${revisar}</span></div>`;
    }
    /* dúvidas de estudantes respondidas pela liga (a pergunta é anônima) */
    function blocoDuvidas(q, id) {
        const lista = q.duvidas || [];
        const enviar = CONFIG.urlEnviarDuvida
            ? `<a class="crivo-duvida-enviar" href="${esc(linkComId(CONFIG.urlEnviarDuvida, id))}" target="_blank" rel="noopener">💬 Enviar uma dúvida sobre esta questão</a>` : '';
        if (!lista.length && !enviar) return '';
        return `<div class="crivo-duvidas"><h3>💬 Dúvidas sobre esta questão${lista.length ? ` (${lista.length})` : ''}</h3>`
            + lista.map(d => `<div class="crivo-duvida"><p class="crivo-duvida-p"><strong>Pergunta:</strong> ${esc(d.pergunta)}</p>`
                + `<p class="crivo-duvida-r"><strong>Resposta:</strong> ${esc(d.resposta)}</p>`
                + `<p class="crivo-duvida-quem">Respondida por ${esc(d.respondido_por)}${d.data ? ' em ' + esc(new Date(d.data).toLocaleDateString('pt-BR')) : ''}</p></div>`).join('')
            + enviar + '</div>';
    }

    function avisosDaQuestao(q, anulada) {
        const alertas = (q.revisao && q.revisao.alertas) || [];
        const itens = [];
        const motivo = {
            excluida: 'Questão excluída pela banca do cálculo do resultado (desajuste do modelo estatístico), sem gabarito.',
            anulada_administrativamente: 'Questão anulada administrativamente pela banca.',
        }[q.anulacao] || 'Questão anulada pela banca.';
        if (anulada) itens.push(['anulada', motivo + (q.anulacao === 'excluida'
            ? ' Você pode respondê-la para treinar, mas ela não entra nas suas estatísticas nem na revisão espaçada.'
            : ' Como na prova, a pontuação conta para todos: qualquer alternativa confirmada é registrada como acerto.')]);
        for (const a of alertas) if (AVISOS_ALERTA[a]) itens.push([a, AVISOS_ALERTA[a]]);
        return itens.map(([cls, txt]) => `<div class="crivo-aviso crivo-aviso-${esc(cls)}"><strong>Atenção:</strong> ${esc(txt)}</div>`).join('');
    }

    /* ---------- Script que roda dentro da página da questão ---------- */
    function scriptDaPagina(gabarito, anulada, anulacao) {
        const rotuloAnulada = anulacao === 'excluida' ? 'Questão excluída pela banca' : 'Questão anulada pela banca';
        // gabarito vai como JSON para nunca quebrar o JavaScript.
        return `
    let selectedOption = null;
    const correctAnswer = ${JSON.stringify(anulada ? null : gabarito)};
    const questaoAnulada = ${anulada ? 'true' : 'false'};
    const isInIframe = window.parent !== window;

    function notifyParent(type, payload, silent) {
        if (silent || !isInIframe) return;
        try { window.parent.postMessage({ type, payload }, '*'); } catch (e) { }
    }

    function selectOption(option, silent = false) {
        document.querySelectorAll('.option').forEach(opt => opt.classList.remove('selected'));
        const input = document.querySelector('.option input[value="' + option + '"]');
        if (!input) return;
        input.parentElement.classList.add('selected');
        input.checked = true;
        selectedOption = option;
        notifyParent('OPTION_SELECTED', { selected: option }, silent);
    }

    function checkAnswer(silent = false) {
        if (!selectedOption) {
            if (!silent) alert('Por favor, selecione uma opção antes de confirmar.');
            return;
        }
        const submitBtn = document.getElementById('submitBtn');
        const viewCorrectionBtn = document.getElementById('viewCorrectionBtn');
        /* Anulada: como na prova, o ponto vale para todos -> a resposta dada conta como certa. */
        const certa = questaoAnulada ? selectedOption : correctAnswer;
        document.getElementById('correctAnswer').textContent = questaoAnulada ? ${JSON.stringify(rotuloAnulada)} : 'Alternativa ' + correctAnswer;
        document.getElementById('userAnswer').textContent = 'Alternativa ' + selectedOption;
        /* "Sua resposta" fica verde quando acerta e vermelha quando erra */
        document.getElementById('userAnswer').parentElement.classList.toggle('acertou', selectedOption === certa);
        const resultContainer = document.getElementById('resultContainer');
        resultContainer.style.display = 'block';
        if (selectedOption === certa) {
            submitBtn.textContent = 'Resposta Correta!';
            submitBtn.classList.add('correct');
        } else {
            submitBtn.textContent = 'Confirmar Resposta';
            submitBtn.classList.remove('correct');
        }
        viewCorrectionBtn.style.display = 'inline-block';
        viewCorrectionBtn.textContent = 'Visualizar Correção Completa';
        notifyParent('QUESTION_ANSWERED', { selected: selectedOption, correct: certa }, silent);
        resultContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function showCorrection() {
        const c = document.getElementById('correctionContent');
        const b = document.getElementById('viewCorrectionBtn');
        if (c.style.display === 'none' || c.style.display === '') {
            c.style.display = 'block'; b.textContent = 'Ocultar Correção Completa';
        } else {
            c.style.display = 'none'; b.textContent = 'Visualizar Correção Completa';
        }
    }

    function resetQuiz() {
        selectedOption = null;
        document.querySelectorAll('.option').forEach(opt => opt.classList.remove('selected'));
        document.querySelectorAll('input[name="answer"]').forEach(r => r.checked = false);
        const submitBtn = document.getElementById('submitBtn');
        submitBtn.textContent = 'Confirmar Resposta';
        submitBtn.classList.remove('correct');
        document.getElementById('viewCorrectionBtn').style.display = 'none';
        document.getElementById('resultContainer').style.display = 'none';
        const rv = document.getElementById('crivoRevisao'); if (rv) rv.hidden = true;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    /* classificação para a revisão espaçada: o site calcula os intervalos e guarda a escolha */
    function classificar(nota) { notifyParent('REVIEW_RATED', { nota }); }
    function mostrarRevisao(p) {
        const rv = document.getElementById('crivoRevisao');
        if (!rv || !p) return;
        rv.querySelectorAll('button[data-nota]').forEach(b => {
            const n = b.getAttribute('data-nota');
            b.querySelector('small').textContent = p.intervalos && p.intervalos[n] ? ' · ' + p.intervalos[n] : '';
            b.classList.toggle('escolhida', String(p.escolhida) === n);
            if (n === '1') b.hidden = !(p.intervalos && p.intervalos[1]);
        });
        document.getElementById('crivoRevisaoMsg').textContent = p.mensagem || '';
        if (p.escolhida) rv.classList.remove('pendente');
        rv.hidden = false;
    }

    window.addEventListener('message', (event) => {
        if (!isInIframe || event.source !== window.parent) return;
        if (event.data && event.data.type === 'REVIEW_OPTIONS') { mostrarRevisao(event.data.payload); return; }
        if (!event.data || event.data.type !== 'RESTORE_STATE') return;
        const { selected, correct } = event.data.payload || {};
        if (selected) {
            selectOption(selected, true);
            if (correct) checkAnswer(true);
        }
    });`;
    }

    const CSS_EXTRA = `
        .crivo-selo { margin: 0 0 15px; padding: 10px 14px; border-radius: 8px; background: #f3eef6;
            color: #4C2D59; font-size: 13px; display: flex; flex-wrap: wrap; gap: 8px 14px;
            align-items: center; justify-content: space-between; }
        .crivo-selo a { color: #A63268; font-weight: 600; text-decoration: none; white-space: nowrap; }
        .crivo-selo a:hover { text-decoration: underline; }
        .crivo-selo-ok { background: #e8f5ec; color: #14532d; }
        .crivo-selo > span:last-child { display: flex; gap: 14px; flex-wrap: wrap; }
        .crivo-duvidas { margin-top: 28px; padding-top: 14px; border-top: 2px solid #eee; }
        .crivo-duvidas h3 { font-size: 18px; color: #4C2D59; margin: 0 0 10px; }
        .crivo-duvida { background: #f7f7fb; border-radius: 10px; padding: 10px 14px; margin-bottom: 10px; }
        .crivo-duvida p { margin: 4px 0; }
        .crivo-duvida-quem { font-size: 12.5px; color: #666; }
        .crivo-duvida-enviar { display: inline-block; margin-top: 4px; color: #A63268; font-weight: 600; text-decoration: none; }
        .crivo-revisao { margin: 18px auto 0; max-width: 560px; padding: 12px 14px; border-radius: 12px;
            background: #f3f7fb; border: 1px solid #d6e0ef; }
        .crivo-revisao[hidden] { display: none; }
        .crivo-revisao-titulo { font-size: 14px; color: #1a2a6c; font-weight: 600; margin-bottom: 8px; }
        .crivo-revisao-botoes { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
        .crivo-revisao-botoes button { flex: 1 1 120px; padding: 10px 12px; border-radius: 10px; cursor: pointer;
            font-size: 15px; font-weight: 600; border: 2px solid; background: #fff; }
        .crivo-revisao-botoes button small { font-weight: 400; font-size: 12px; }
        .crivo-revisao-botoes button[hidden] { display: none; }
        .crivo-revisao-botoes button[data-nota="1"] { color: #b91c1c; border-color: #ef4444; }
        .crivo-revisao-botoes button.escolhida[data-nota="1"] { background: #ef4444; color: #fff; }
        .crivo-revisao.pendente { box-shadow: 0 0 0 3px #f5b400; }
        .crivo-revisao-botoes button[data-nota="2"] { color: #b45309; border-color: #f59e0b; }
        .crivo-revisao-botoes button[data-nota="3"] { color: #15803d; border-color: #22c55e; }
        .crivo-revisao-botoes button[data-nota="4"] { color: #1d4ed8; border-color: #3b82f6; }
        .crivo-revisao-botoes button.escolhida[data-nota="2"] { background: #f59e0b; color: #fff; }
        .crivo-revisao-botoes button.escolhida[data-nota="3"] { background: #22c55e; color: #fff; }
        .crivo-revisao-botoes button.escolhida[data-nota="4"] { background: #3b82f6; color: #fff; }
        .crivo-revisao-msg { font-size: 12.5px; color: #4b5563; margin-top: 8px; }
        .crivo-aviso { margin: 15px 0; padding: 12px 15px; border-radius: 0 5px 5px 0;
            background: #fff3cd; border-left: 5px solid #e0a800; color: #5c4400; line-height: 1.5; }
        .crivo-aviso-anulada { background: #e2e3e5; border-left-color: #6c757d; color: #383d41; }
        .crivo-aviso-correcao_contradiz_gabarito { background: #f8d7da; border-left-color: #dc3545; color: #721c24; }
        .crivo-diretriz { margin: 15px 0; padding: 12px 15px; border-radius: 0 5px 5px 0;
            background: #e7f1ff; border-left: 5px solid #007bff; color: #0b3d75; line-height: 1.5; }
        .crivo-aviso-texto_da_questao_mudou { background: #f8d7da; border-left-color: #dc3545; color: #721c24; }`;

    /* ---------- Página completa ---------- */
    /* "AMP - 2020 - Pediatria": o site define window.crivoSubtitulo (com a disciplina); sem ele, banca e edição */
    function subtitulo(banca, ano, numero) {
        try { if (typeof global.crivoSubtitulo === 'function') { const s = global.crivoSubtitulo(banca, ano, numero); if (s) return s; } } catch (e) {}
        return `${banca} - ${ano}`;
    }
    function montarPagina(edicao, numero) {
        const q = edicao._porNumero ? edicao._porNumero.get(String(numero))
                                    : edicao.questoes.find(x => String(x.numero) === String(numero));
        if (!q) throw new Error(`Questão ${numero} não existe em ${edicao.banca} ${edicao.ano}.`);
        const gab = typeof q.gabarito === 'string' ? q.gabarito.trim().toUpperCase() : null;
        const anulada = !['A', 'B', 'C', 'D', 'E'].includes(gab);
        const id = q.id || `${edicao.banca}-${edicao.ano}-Q${q.numero}`;
        const diretriz = q.aviso_diretriz
            ? `<div class="crivo-diretriz"><strong>Diretriz atual:</strong> ${higienizar(q.aviso_diretriz)}</div>` : '';

        return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <base href="${esc(document.baseURI)}">
    <title>Questão ${esc(q.numero)}</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        }
        html {
            min-height: 100%;
            background: linear-gradient(135deg, #4C2D59, #A63268, #513873) no-repeat center center;
            background-size: 100% 100%;
        }
        body {
            min-height: 100vh;
            background: transparent;
            display: flex;
            justify-content: center;
            align-items: center;
            padding: 20px;
        }
        .container {
            background: white;
            border-radius: 15px;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
            width: 90%;
            max-width: 800px;
            padding: 30px;
            position: relative;
            overflow: hidden;
        }
        .container::before {
            content: '';
            position: absolute;
            top: 0;
            left: 0;
            right: 0;
            height: 5px;
            background: linear-gradient(90deg, #4C2D59, #A63268, #513873);
        }
        h1 {
            color: #1a2a6c;
            text-align: center;
            margin-bottom: 10px;
            font-size: 25px;
            text-shadow: 1px 1px 2px rgba(0,0,0,0.1);
        }
        .theme {
            text-align: center;
            color: #6c757d;
            font-size: 16px;
            margin-bottom: 5px;
            font-weight: 600;
        }
        .question-number {
            text-align: center;
            background: #1a2a6c;
            color: white;
            padding: 5px 15px;
            border-radius: 20px;
            font-size: 14px;
            display: inline-block;
            margin: 0 auto 20px;
        }
        .question-text {
            font-size: 16px;
            line-height: 1.6;
            margin-bottom: 25px;
            color: #333;
        }
        .data-table {
            width: 100%;
            border-collapse: collapse;
            margin: 20px 0;
            background: #f8f9fa;
            border-radius: 8px;
            overflow: hidden;
            box-shadow: 0 2px 5px rgba(0,0,0,0.1);
        }
        .data-table th {
            background: #1a2a6c;
            color: white;
            padding: 12px;
            text-align: left;
        }
        .data-table td {
            padding: 12px;
            border-bottom: 1px solid #ddd;
        }
        .data-table tr:nth-child(even) {
            background: #e9ecef;
        }
        .statements {
            margin: 25px 0;
        }
        .statement {
            margin: 15px 0;
            padding: 15px;
            border-left: 4px solid #1a2a6c;
            background: #f8f9fa;
            border-radius: 0 8px 8px 0;
        }
        .options {
            margin: 30px 0;
        }
        .option {
            display: flex;
            align-items: center;
            margin: 15px 0;
            padding: 15px;
            border: 2px solid #e9ecef;
            border-radius: 10px;
            cursor: pointer;
            transition: all 0.3s ease;
        }
        .option:hover {
            border-color: #1a2a6c;
            background: #f0f4ff;
        }
        .option input {
            margin-right: 15px;
            width: 20px;
            height: 20px;
            cursor: pointer;
        }
        .option label {
            cursor: pointer;
            font-size: 16px;
            flex: 1;
        }
        .option.selected {
            border-color: #1a2a6c;
            background: #e6eeff;
            box-shadow: 0 0 10px rgba(26, 42, 108, 0.2);
        }
        .btn-container {
            text-align: center;
            margin: 30px 0;
        }
        .submit-btn {
            background: linear-gradient(90deg, #4C2D59, #A63268, #513873);
            color: white;
            border: none;
            padding: 15px 40px;
            font-size: 18px;
            border-radius: 50px;
            cursor: pointer;
            transition: all 0.3s ease;
            box-shadow: 0 4px 15px rgba(0, 0, 0, 0.2);
        }
        .submit-btn:hover {
            transform: translateY(-2px);
            box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
        }
        .submit-btn:active {
            transform: translateY(0);
        }
        .submit-btn.correct {
            background: linear-gradient(90deg, #28a745, #20c997);
        }
        .view-correction-btn {
            background: linear-gradient(90deg, #007bff, #6f42c1);
            color: white;
            border: none;
            padding: 15px 40px;
            font-size: 18px;
            border-radius: 50px;
            cursor: pointer;
            transition: all 0.3s ease;
            box-shadow: 0 4px 15px rgba(0, 0, 0, 0.2);
            margin-top: 15px;
            display: none;
        }
        .view-correction-btn:hover {
            transform: translateY(-2px);
            box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
        }
        .result-container {
            display: none;
            margin-top: 30px;
            padding: 25px;
            border-radius: 10px;
            background: #f8f9fa;
            border-left: 5px solid #1a2a6c;
        }
        .result-title {
            color: #1a2a6c;
            margin-bottom: 15px;
            font-size: 22px;
        }
        .correct-answer {
            background: #d4edda;
            border-left: 5px solid #28a745;
            padding: 15px;
            margin: 15px 0;
            border-radius: 0 5px 5px 0;
        }
        .user-answer {
            background: #f8d7da;
            border-left: 5px solid #dc3545;
            padding: 15px;
            margin: 15px 0;
            border-radius: 0 5px 5px 0;
        }
        .user-answer.acertou { background: #d4edda; border-left-color: #28a745; }
        .explanation {
            background: #e9ecef;
            padding: 20px;
            border-radius: 10px;
            margin-top: 20px;
        }
        .explanation h3 {
            color: #1a2a6c;
            margin-bottom: 15px;
        }
        .explanation h4 {
            color: #1a2a6c;
            margin: 20px 0 10px;
            font-size: 17px;
            border-bottom: 1px solid #d0d7e6;
            padding-bottom: 5px;
        }
        .explanation p {
            margin: 10px 0;
            line-height: 1.6;
        }
        .explanation ul {
            margin: 15px 0;
            padding-left: 20px;
        }
        .explanation li {
            margin: 10px 0;
            line-height: 1.6;
        }
        .explanation ol {
            margin: 15px 0;
            padding-left: 20px;
        }
        .explanation table.data-table {
            margin: 15px 0;
            font-size: 14px;
        }
        .reset-btn {
            background: #6c757d;
            color: white;
            border: none;
            padding: 10px 25px;
            border-radius: 5px;
            cursor: pointer;
            margin-top: 15px;
        }
        .reset-btn:hover {
            background: #5a6268;
        }
        @media (max-width: 600px) {
            .container {
                padding: 20px;
                width: 95%;
            }
            h1 {
                font-size: 22px;
            }
            .question-text {
                font-size: 14px;
            }
            .option label {
                font-size: 14px;
            }
        }
    
${CSS_EXTRA}
    </style>
</head>
<body>
    <div class="container" data-questao-id="${esc(id)}">
        <h1>Questão ${esc(q.numero)}</h1>
        <div class="theme crivo-origem" style="margin:-4px 0 16px">${esc(subtitulo(edicao.banca, edicao.ano, q.numero))}</div>
        ${q.imagem_pendente ? '<div class="crivo-aviso crivo-aviso-aguardando_imagem crivo-aviso-imagem"><strong>Atenção:</strong> esta questão depende de uma imagem que ainda não foi adicionada ao CRIVO. Ela fica fora do simulado, do plano de estudo e das estatísticas.</div>' : ''}
        <div class="question-text">
            ${higienizar(q.enunciado_html)}
        </div>
        ${higienizar(q.extras_html || '')}
        <div class="options">
            ${blocoAlternativas(q)}
        </div>

        <div class="btn-container">
            <button class="submit-btn" id="submitBtn" onclick="checkAnswer()">Confirmar Resposta</button>
            <button class="view-correction-btn" id="viewCorrectionBtn" onclick="showCorrection()">Visualizar Correção Completa</button>
            ${anulada ? '' : `<div class="crivo-revisao" id="crivoRevisao" hidden>
                <div class="crivo-revisao-titulo">Como foi esta questão para você?</div>
                <div class="crivo-revisao-botoes">
                    <button type="button" data-nota="1" onclick="classificar(1)" hidden>Errei<small></small></button>
                    <button type="button" data-nota="2" onclick="classificar(2)">Difícil<small></small></button>
                    <button type="button" data-nota="3" onclick="classificar(3)">Bom<small></small></button>
                    <button type="button" data-nota="4" onclick="classificar(4)">Fácil<small></small></button>
                </div>
                <div class="crivo-revisao-msg" id="crivoRevisaoMsg"></div>
            </div>`}
        </div>

        <div class="result-container" id="resultContainer">
            <h2 class="result-title">Resultado da Questão</h2>
            <div class="correct-answer">
                <strong>Resposta Correta:</strong> <span id="correctAnswer"></span>
            </div>
            <div class="user-answer">
                <strong>Sua Resposta:</strong> <span id="userAnswer"></span>
            </div>
            ${diretriz}
            ${avisosDaQuestao(q, anulada)}
            <div class="explanation" id="correctionContent">
                <h3>Correção da Questão</h3>
                ${seloCorrecao(q, id, edicao)}
                ${blocoCorrecao(q)}
                ${blocoDuvidas(q, id)}
            </div>
            <button class="reset-btn" onclick="resetQuiz()">Refazer Questão</button>
        </div>
    </div>
<script>${scriptDaPagina(gab, anulada, q.anulacao)}
</script>
</body>
</html>`;
    }

    async function paginaDaQuestao(banca, ano, numero) {
        return montarPagina(await carregarEdicao(banca, ano), numero);
    }

    global.CrivoRender = { CONFIG, carregarIndice, carregarEdicao, montarPagina, paginaDaQuestao, higienizar };
})(window);
