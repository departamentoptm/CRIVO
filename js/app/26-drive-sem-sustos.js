/* ============================================================
   GOOGLE DRIVE SEM SUSTOS (atualização 51)
   - A autorização do Google (vale 1 hora) fica guardada neste aparelho enquanto vale: recarregar ou voltar ao site
     dentro desse tempo não pede nada. Passado o prazo, ela é renovada no primeiro toque, como antes.
   - O aviso flutuante "Não salvo na nuvem" só aparece se passar de 1 dia sem salvar no Drive; antes disso, fica só o
     ícone ☁️ na barra. O aviso flutuante de "sem internet" deu lugar à faixa do topo (atualização 50).
   - O botão do Guia de Plantão não abre a janela do Google nem pergunta "Sair do site?".
   ============================================================ */
const CHAVE_TOKEN_DRIVE = 'crivo_drive_tok';
const UM_DIA_MS = 24 * 3600 * 1000;
const _chaveUltimoSalvoDrive = ra => 'crivo_drive_ultimo_' + ra;

function guardarTokenDrive() {
    try {
        if (driveTok && driveTokExp > Date.now() + 60000) localStorage.setItem(CHAVE_TOKEN_DRIVE, JSON.stringify({ tok: driveTok, exp: driveTokExp }));
    } catch {}
}
function esquecerTokenDrive() { try { localStorage.removeItem(CHAVE_TOKEN_DRIVE); } catch {} }
function restaurarTokenDrive() {
    try {
        const t = JSON.parse(localStorage.getItem(CHAVE_TOKEN_DRIVE) || 'null');
        if (t && t.tok && +t.exp > Date.now() + 60000) { if (!driveTok) { driveTok = t.tok; driveTokExp = +t.exp; } return true; }
        if (t) esquecerTokenDrive();
    } catch {}
    return false;
}
restaurarTokenDrive();

const _driveObterTokenGuardado = driveObterToken;
driveObterToken = function () {
    restaurarTokenDrive();
    return _driveObterTokenGuardado.apply(this, arguments).then(t => { guardarTokenDrive(); return t; });
};
const _driveFetchGuardado = driveFetch;
driveFetch = async function () {
    try { return await _driveFetchGuardado.apply(this, arguments); }
    catch (e) { if (String(e && e.message) === 'auth') esquecerTokenDrive(); throw e; }
};
logoutBtn.addEventListener('click', esquecerTokenDrive);

/* hora do último salvamento no Drive, guardada por aluno (para saber se já passou 1 dia) */
const _driveConcluidoGuardado = driveConcluido;
driveConcluido = function (ra) {
    const r = _driveConcluidoGuardado.apply(this, arguments);
    try { localStorage.setItem(_chaveUltimoSalvoDrive(ra), String(Date.now())); } catch {}
    return r;
};
function ultimoSalvoNoDrive() {
    if (driveUltimoSalvo) return driveUltimoSalvo;
    try { return +localStorage.getItem(_chaveUltimoSalvoDrive(currentRA)) || 0; } catch { return 0; }
}

const _mostrarIndicadorDriveGuardado = mostrarIndicadorDrive;
mostrarIndicadorDrive = function (estado) {
    const r = _mostrarIndicadorDriveGuardado.apply(this, arguments);
    const aviso = document.getElementById('nuvemAviso');
    if (aviso && !aviso.hidden) {
        const ultimo = ultimoSalvoNoDrive();
        const esconder = _indicadorEstado === 'offline' || (_indicadorEstado === 'reconectar' && (!ultimo || Date.now() - ultimo < UM_DIA_MS));
        if (esconder) aviso.hidden = true;
    }
    return r;
};

/* botão do Guia: sem "Sair do site?" (o progresso já está salvo no aparelho; o Drive recebe na próxima sincronização) */
document.getElementById('guiaPlantaoBtnHome')?.addEventListener('click', () => { window.__semAvisoDeSaida = true; }, true);
