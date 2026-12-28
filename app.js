/* Fluxo de Caixa PF e PJ — app local protegido por usuário e senha, dados no aparelho.
   Dois perfis independentes (pessoa física / pessoa jurídica) com troca no topo. */
(function () {
  'use strict';
  var L = window.FluxoLogic;
  var A = window.FluxoAuth;
  var KEY = 'fluxoCaixaPfPj.v1';
  var AUTH_KEY = 'fluxoCaixaPfPj.auth.v1';
  var SESSAO_KEY = 'fluxoCaixaPfPj.sessao';
  var BACKUP_KEY = 'fluxoCaixaPfPj.ultimoBackup';
  var uid = function (p) { return p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function cats(tipo, nomes) { return nomes.map(function (n) { return { id: uid('cat'), tipo: tipo, nome: n, meta: null }; }); }
  function perfilPadrao(tipo) {
    if (tipo === 'pj') return {
      nome: 'Minha empresa',
      contas: [
        { id: uid('cta'), nome: 'Conta da empresa', tipo: 'banco', saldoInicial: 0 },
        { id: uid('cta'), nome: 'Caixa', tipo: 'caixa', saldoInicial: 0 },
        { id: uid('cta'), nome: 'Cartão da empresa', tipo: 'cartao', saldoInicial: 0 }
      ],
      categorias: cats('receita', ['Vendas', 'Serviços', 'Outras receitas'])
        .concat(cats('despesa', ['Fornecedores', 'Folha e encargos', 'Aluguel e estrutura', 'Impostos', 'Marketing', 'Transporte e entregas', 'Sistemas e assinaturas', 'Taxas bancárias', 'Pró-labore', 'Outros custos'])),
      transacoes: [], recorrencias: []
    };
    return {
      nome: 'Minhas finanças',
      contas: [
        { id: uid('cta'), nome: 'Conta corrente', tipo: 'banco', saldoInicial: 0 },
        { id: uid('cta'), nome: 'Carteira', tipo: 'caixa', saldoInicial: 0 },
        { id: uid('cta'), nome: 'Cartão de crédito', tipo: 'cartao', saldoInicial: 0 },
        { id: uid('cta'), nome: 'Investimentos', tipo: 'investimento', saldoInicial: 0 }
      ],
      categorias: cats('receita', ['Salário', 'Renda extra', 'Investimentos', 'Outros recebimentos'])
        .concat(cats('despesa', ['Moradia', 'Alimentação', 'Transporte', 'Saúde', 'Educação', 'Lazer', 'Contas e serviços', 'Cartão e financiamento', 'Impostos e taxas', 'Outros'])),
      transacoes: [], recorrencias: []
    };
  }
  function estadoPadrao() { return { perfilAtivo: 'pf', ocultar: false, adiados: {}, perfis: { pf: perfilPadrao('pf'), pj: perfilPadrao('pj') } }; }

  var estado;
  try { estado = JSON.parse(localStorage.getItem(KEY)) || estadoPadrao(); } catch (e) { estado = estadoPadrao(); }
  if (!estado.perfis || !estado.perfis.pf || !estado.perfis.pj) estado = estadoPadrao();
  estado.adiados = estado.adiados || {};

  var registroAuth = null;
  try { registroAuth = JSON.parse(localStorage.getItem(AUTH_KEY)); } catch (e) { registroAuth = null; }
  var desbloqueado = false;
  try { desbloqueado = !!registroAuth && sessionStorage.getItem(SESSAO_KEY) === registroAuth.usuario; } catch (e) {}
  var tentativas = { n: 0, bloqueadoAte: 0 };
  try { tentativas = JSON.parse(localStorage.getItem(AUTH_KEY + '.tentativas')) || tentativas; } catch (e) {}
  var ultimoUso = Date.now();
  var modoAcesso = 'entrar'; /* entrar | recuperar | codigo */
  var escolhaAcesso = null; /* 'criar' | 'entrar' | null = conforme o aparelho já tem acesso ou não */
  var codigoMostrado = null; /* { codigo, destino: 'entrar' | 'app' } — só na tela, uma vez */
  ['click', 'keydown', 'touchstart'].forEach(function (ev) {
    document.addEventListener(ev, function () { ultimoUso = Date.now(); }, { passive: true });
  });
  setInterval(function () { /* trava sozinho após 15 minutos sem uso */
    if (desbloqueado && Date.now() - ultimoUso > 15 * 60 * 1000) sair();
  }, 30000);
  function salvarTentativas() { try { localStorage.setItem(AUTH_KEY + '.tentativas', JSON.stringify(tentativas)); } catch (e) {} }
  function entrar(usuario) {
    desbloqueado = true; ultimoUso = Date.now();
    tentativas = { n: 0, bloqueadoAte: 0 }; salvarTentativas();
    try { sessionStorage.setItem(SESSAO_KEY, usuario); } catch (e) {}
    gerarRecorrencias(true); ui.aba = 'inicio'; render();
  }
  function sair() {
    desbloqueado = false; escolhaAcesso = null; modoAcesso = 'entrar';
    try { sessionStorage.removeItem(SESSAO_KEY); } catch (e) {}
    render();
  }

  var ui = { aba: 'inicio', editandoTx: null, editandoConta: null, editandoCat: null, editandoRec: null,
    filtroMes: L.mesDe(L.hoje()), busca: '', filtroTipo: '', filtroStatus: '', pagina: 1,
    mesRelatorio: L.mesDe(L.hoje()), mostrarFormTx: false };
  var installPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installPrompt = e; render(); });

  function P() { return estado.perfis[estado.perfilAtivo]; }
  function salvar() { localStorage.setItem(KEY, JSON.stringify(estado)); }
  function ultimoBackup() { try { return localStorage.getItem(BACKUP_KEY) || ''; } catch (e) { return ''; } }
  function marcarBackupHoje() { try { localStorage.setItem(BACKUP_KEY, L.hoje()); } catch (e) {} }
  /* Fila Hoje: vencidos, vence hoje e backup do dia, numa lista só.
     Aprovar dá a baixa preparada (decisão da pessoa); Editar abre o lançamento;
     Ignorar lembra amanhã. Nada é baixado sozinho. */
  function filaHoje() {
    var hoje = L.hoje(), itens = [];
    P().transacoes.filter(function (t) { return t.status === 'pendente' && t.vencimento <= hoje; })
      .forEach(function (t) {
        itens.push({ chave: estado.perfilAtivo + ':' + t.id, tipo: 'tx', tx: t,
          prioridade: t.vencimento < hoje ? 0 : 1, data: t.vencimento, valor: t.valor });
      });
    if (ultimoBackup() !== hoje)
      itens.push({ chave: 'backup', tipo: 'backup', prioridade: 2, data: ultimoBackup() || hoje, valor: 0 });
    return itens.filter(function (x) { return !(estado.adiados[x.chave] && estado.adiados[x.chave] > hoje); })
      .sort(function (a, b) { return a.prioridade - b.prioridade || (a.data < b.data ? -1 : a.data > b.data ? 1 : 0) || b.valor - a.valor; });
  }
  function filaHojeHTML() {
    var itens = filaHoje(), hoje = L.hoje();
    var html = '<h2>Hoje precisa de você' + (itens.length ? ' (' + itens.length + ')' : '') + '</h2>' +
      '<p class="muted" style="margin-top:-4px">Vencidos, o que vence hoje e o backup do dia, na ordem de prioridade. Você aprova, edita ou ignora — ignorar lembra amanhã.</p>';
    if (!itens.length) return html + '<div class="card empty">Nada pendente hoje. Tudo conferido ✓</div>';
    var mostrar = itens.slice(0, 5), resto = itens.slice(5);
    var card = function (x) {
      var botoes = '<div class="row fila-acoes">' +
        '<button class="btn primary aprovar" data-acao="fila-aprovar" data-chave="' + esc(x.chave) + '">Aprovar</button>' +
        '<button class="btn" data-acao="fila-editar" data-chave="' + esc(x.chave) + '">Editar</button>' +
        '<button class="btn" data-acao="fila-ignorar" data-chave="' + esc(x.chave) + '">Ignorar</button></div>';
      if (x.tipo === 'backup') {
        var ultimo = ultimoBackup();
        return '<div class="card fila-card"><h3>Backup do dia</h3>' +
          '<span class="muted">' + (ultimo ? 'Último backup em ' + dataBR(ultimo) + '.' : 'Você ainda não exportou backup neste aparelho.') +
          ' Guarde o arquivo fora do aparelho: se perder o acesso ou o aparelho, é ele que traz seus lançamentos de volta.</span>' +
          '<p class="fila-aprovar">Ao aprovar: exportar o backup agora (PF + PJ).</p>' + botoes + '</div>';
      }
      var t = x.tx, vencido = t.vencimento < hoje;
      var sinal = t.tipo === 'receita' ? '+' : t.tipo === 'despesa' ? '−' : '⇄';
      var baixa = t.tipo === 'receita' ? 'dar baixa como recebido hoje' : t.tipo === 'despesa' ? 'dar baixa como pago hoje' : 'dar baixa hoje';
      return '<div class="card fila-card' + (vencido ? ' urgente' : '') + '"><h3>' + esc(t.descricao) + ' ' +
        '<span class="badge ' + (vencido ? 'vencido' : 'pendente') + '">' + (vencido ? 'Vencido' : 'Vence hoje') + '</span></h3>' +
        '<span class="muted">' + sinal + ' ' + dinheiro(t.valor) + ' · vencimento ' + dataBR(t.vencimento) + ' · ' +
        esc(nomeCat(t.categoriaId)) + ' · ' + esc(nomeConta(t.contaId)) + (t.contato ? ' · ' + esc(t.contato) : '') + '</span>' +
        '<p class="fila-aprovar">Ao aprovar: ' + baixa + '.</p>' + botoes + '</div>';
    };
    html += mostrar.map(card).join('');
    if (resto.length) html += '<details><summary>ver detalhes — mais ' + resto.length + ' na fila</summary>' + resto.map(card).join('') + '</details>';
    return html;
  }
  function avisoSemCodigo() {
    if (!registroAuth || registroAuth.recuperacao) return '';
    return '<div class="alert bad"><strong>Seu acesso ainda não tem código de recuperação.</strong> ' +
      'Ele foi criado antes dessa função. Gere o código agora para conseguir criar uma senha nova se esquecer a atual. ' +
      '<button class="btn small" data-acao="ir-gerar-codigo">Gerar código de recuperação</button></div>';
  }
  function dinheiro(c) { return estado.ocultar ? 'R$ •••' : L.fmtValor(c); }
  function nomeConta(id) { var c = P().contas.find(function (x) { return x.id === id; }); return c ? c.nome : '—'; }
  function nomeCat(id) { var c = P().categorias.find(function (x) { return x.id === id; }); return c ? c.nome : 'Sem categoria'; }
  function dataBR(s) { if (!s) return '—'; var p = s.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function mesBR(m) { var p = m.split('-'); var nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']; return nomes[+p[1] - 1] + '/' + p[0]; }
  function classeSaldo(v) { return v < 0 ? 'neg' : 'pos'; }

  function gerarRecorrencias(silencioso) {
    var novos = L.gerarRecorrencias(P(), 12);
    if (novos.length) { P().transacoes.push.apply(P().transacoes, novos); salvar(); }
    if (!silencioso) alert(novos.length ? novos.length + ' lançamento(s) gerado(s) das recorrências.' : 'Nenhum lançamento novo: as recorrências já estão geradas.');
    return novos.length;
  }

  /* ---------- telas ---------- */
  function telaInicio() {
    var p = P(), hoje = L.hoje(), mes = L.mesDe(hoje);
    var saldo = L.saldoAtual(p), r = L.resumoMes(p, mes);
    var p30 = L.pendentesAte(p, L.addDias(hoje, 30));
    var fluxo = L.fluxoMeses(p, 6);
    var maxFluxo = Math.max.apply(null, fluxo.map(function (f) { return Math.max(f.entradas, f.saidas); }).concat([1]));
    var proximos = p.transacoes.filter(function (t) { return t.status === 'pendente' && t.vencimento > hoje && t.vencimento <= L.addDias(hoje, 7); })
      .sort(function (a, b) { return a.vencimento < b.vencimento ? -1 : 1; });
    var metas = p.categorias.filter(function (c) { return c.tipo === 'despesa' && c.meta; }).map(function (c) {
      var gasto = p.transacoes.filter(function (t) { return t.tipo === 'despesa' && t.categoriaId === c.id && L.mesDe(t.vencimento) === mes; })
        .reduce(function (s, t) { return s + t.valor; }, 0);
      return { cat: c, gasto: gasto, pct: Math.min(100, Math.round(gasto / c.meta * 100)), estourou: gasto > c.meta };
    });
    var html = '<h2>' + esc(p.nome) + ' <span class="badge">' + (estado.perfilAtivo === 'pf' ? 'Pessoa física' : 'Pessoa jurídica') + '</span></h2>';
    html += avisoSemCodigo() + filaHojeHTML();
    if (L.previsao(p, 30) < 0) html += '<div class="alert bad"><strong>Atenção:</strong> a previsão de 30 dias fica negativa (' + dinheiro(L.previsao(p, 30)) + '). Antecipe recebimentos ou renegocie vencimentos.</div>';
    html += '<div class="grid">' +
      kpi('Saldo atual', dinheiro(saldo), 'soma das contas, só o já pago', classeSaldo(saldo)) +
      kpi('A receber (30 dias)', dinheiro(p30.receber), 'pendente até ' + dataBR(L.addDias(hoje, 30)), 'pos') +
      kpi('A pagar (30 dias)', dinheiro(p30.pagar), 'pendente até ' + dataBR(L.addDias(hoje, 30)), 'neg') +
      kpi('Previsão 30 dias', dinheiro(L.previsao(p, 30)), 'saldo + a receber − a pagar', classeSaldo(L.previsao(p, 30))) +
      kpi('Previsão 60 dias', dinheiro(L.previsao(p, 60)), 'se tudo vencer como lançado', classeSaldo(L.previsao(p, 60))) +
      kpi('Previsão 90 dias', dinheiro(L.previsao(p, 90)), 'se tudo vencer como lançado', classeSaldo(L.previsao(p, 90))) +
      '</div>';
    html += '<h2>Mês de ' + mesBR(mes) + '</h2><div class="grid">' +
      kpi('Receitas do mês', dinheiro(r.receitasPagas + r.receitasPendentes), 'pagas ' + dinheiro(r.receitasPagas) + ' · a receber ' + dinheiro(r.receitasPendentes), 'pos') +
      kpi('Despesas do mês', dinheiro(r.despesasPagas + r.despesasPendentes), 'pagas ' + dinheiro(r.despesasPagas) + ' · a pagar ' + dinheiro(r.despesasPendentes), 'neg') +
      kpi('Resultado previsto', dinheiro(r.resultadoPrevisto), 'realizado até agora ' + dinheiro(r.resultadoRealizado), classeSaldo(r.resultadoPrevisto)) +
      '</div>';
    html += '<h2>Próximos 6 meses</h2><div class="card">' + fluxo.map(function (f) {
      return '<div class="bar-row"><span>' + mesBR(f.mes) + '</span><span class="bar">' +
        '<i class="in" style="width:' + (f.entradas / maxFluxo * 50) + '%"></i><i class="out" style="width:' + (f.saidas / maxFluxo * 50) + '%"></i></span>' +
        '<span class="' + classeSaldo(f.saldoProjetado) + '"><strong>' + dinheiro(f.saldoProjetado) + '</strong></span></div>' +
        '<div class="small muted fluxo-sub">entra ' + dinheiro(f.entradas) + ' · sai ' + dinheiro(f.saidas) + ' · saldo projetado ao fim do mês</div>';
    }).join('') + '<p class="small muted">Verde: entradas · Vermelho: saídas · Valor à direita: saldo projetado acumulado.</p></div>';
    html += '<h2>Vence nos próximos 7 dias</h2>' + (proximos.length ? tabelaTx(proximos, true) : '<div class="card empty">Nada vencendo de amanhã até 7 dias.</div>');
    if (metas.length) html += '<h2>Metas de gasto do mês</h2><div class="card">' + metas.map(function (m) {
      return '<div class="row between"><strong>' + esc(m.cat.nome) + '</strong><span class="' + (m.estourou ? 'neg' : '') + '">' + dinheiro(m.gasto) + ' de ' + dinheiro(m.cat.meta) + '</span></div>' +
        '<div class="progress" style="margin:6px 0 14px"><i class="' + (m.estourou ? 'over' : '') + '" style="width:' + m.pct + '%"></i></div>';
    }).join('') + '</div>';
    html += '<h2>Contas</h2><div class="grid">' + p.contas.map(function (c) {
      var s = L.saldoConta(c, p.transacoes);
      return '<div class="card kpi"><div class="label">' + esc(c.nome) + '</div><div class="value ' + classeSaldo(s) + '">' + dinheiro(s) + '</div><div class="sub">' + esc(rotuloConta(c.tipo)) + '</div></div>';
    }).join('') + '</div>';
    return html;
  }
  function kpi(label, valor, sub, cls) {
    return '<div class="card kpi"><div class="label">' + label + '</div><div class="value ' + (cls || '') + '">' + valor + '</div><div class="sub">' + sub + '</div></div>';
  }
  function rotuloConta(t) { return { banco: 'Banco', caixa: 'Caixa / dinheiro', cartao: 'Cartão de crédito', investimento: 'Investimento' }[t] || t; }

  function badgeStatus(tx) {
    if (tx.status === 'pago') return '<span class="badge pago">Pago</span>';
    if (tx.vencimento < L.hoje()) return '<span class="badge vencido">Vencido</span>';
    return '<span class="badge pendente">Pendente</span>';
  }
  function tabelaTx(lista, compacta) {
    if (!lista.length) return '<div class="card empty">Nenhum lançamento encontrado.</div>';
    var linhas = lista.map(function (tx) {
      var sinal = tx.tipo === 'receita' ? '+' : tx.tipo === 'despesa' ? '−' : '⇄';
      var cls = tx.tipo === 'receita' ? 'pos' : tx.tipo === 'despesa' ? 'neg' : '';
      var destino = tx.tipo === 'transferencia' ? ' → ' + esc(nomeConta(tx.contaDestinoId)) : '';
      return '<tr><td><strong>' + esc(tx.descricao) + '</strong><div class="small muted">' + esc(nomeCat(tx.categoriaId)) + ' · ' + esc(nomeConta(tx.contaId)) + destino +
        (tx.contato ? ' · ' + esc(tx.contato) : '') + (tx.parcela ? ' · parcela ' + tx.parcela : '') + '</div></td>' +
        '<td>' + dataBR(tx.vencimento) + '<div>' + badgeStatus(tx) + '</div></td>' +
        '<td class="' + cls + '"><strong>' + sinal + ' ' + dinheiro(tx.valor) + '</strong></td>' +
        (compacta ? '' : '<td class="no-print"><div class="row">' +
          (tx.status === 'pendente' ? '<button class="btn small" data-acao="baixar" data-id="' + tx.id + '">Dar baixa</button>' : '<button class="btn small" data-acao="reabrir" data-id="' + tx.id + '">Reabrir</button>') +
          '<button class="btn small" data-acao="editar-tx" data-id="' + tx.id + '">Editar</button>' +
          '<button class="btn small danger" data-acao="excluir-tx" data-id="' + tx.id + '">Excluir</button></div></td>') +
        '</tr>';
    }).join('');
    return '<div class="tablebox"><table><thead><tr><th>Lançamento</th><th>Vencimento</th><th>Valor</th>' + (compacta ? '' : '<th class="no-print">Ações</th>') + '</tr></thead><tbody>' + linhas + '</tbody></table></div>';
  }

  function opcoesConta(sel) {
    return P().contas.map(function (c) { return '<option value="' + c.id + '"' + (c.id === sel ? ' selected' : '') + '>' + esc(c.nome) + '</option>'; }).join('');
  }
  function opcoesCat(tipo, sel) {
    return P().categorias.filter(function (c) { return c.tipo === tipo; })
      .map(function (c) { return '<option value="' + c.id + '"' + (c.id === sel ? ' selected' : '') + '>' + esc(c.nome) + '</option>'; }).join('');
  }
  function formTx(tx) {
    tx = tx || { tipo: 'despesa', descricao: '', valor: '', vencimento: L.hoje(), status: 'pendente', contaId: P().contas[0] && P().contas[0].id, categoriaId: '', forma: '', contato: '', obs: '' };
    var contatoLabel = estado.perfilAtivo === 'pj' ? 'Cliente / fornecedor' : 'Quem paga / recebe';
    return '<form class="card" id="form-tx"><h3 class="field wide">' + (tx.id ? 'Editar lançamento' : 'Novo lançamento') + '</h3>' +
      '<div class="field"><label>Tipo</label><select name="tipo" id="tx-tipo">' +
      ['receita', 'despesa', 'transferencia'].map(function (t) { return '<option value="' + t + '"' + (tx.tipo === t ? ' selected' : '') + '>' + { receita: 'Receita', despesa: 'Despesa', transferencia: 'Transferência entre contas' }[t] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>Descrição</label><input name="descricao" required value="' + esc(tx.descricao) + '" placeholder="Ex.: ' + (estado.perfilAtivo === 'pj' ? 'Venda balcão / Fornecedor X' : 'Salário / Aluguel') + '"></div>' +
      '<div class="field"><label>Valor (R$)</label><input name="valor" required inputmode="decimal" value="' + (tx.valor ? (tx.valor / 100).toFixed(2).replace('.', ',') : '') + '" placeholder="0,00"></div>' +
      '<div class="field"><label>Vencimento</label><input name="vencimento" type="date" required value="' + tx.vencimento + '"></div>' +
      '<div class="field"><label>Situação</label><select name="status"><option value="pendente"' + (tx.status === 'pendente' ? ' selected' : '') + '>Pendente (a pagar/receber)</option><option value="pago"' + (tx.status === 'pago' ? ' selected' : '') + '>Pago / recebido</option></select></div>' +
      '<div class="field"><label>Conta</label><select name="contaId">' + opcoesConta(tx.contaId) + '</select></div>' +
      '<div class="field" id="campo-destino"><label>Conta destino (transferência)</label><select name="contaDestinoId">' + opcoesConta(tx.contaDestinoId) + '</select></div>' +
      '<div class="field" id="campo-categoria"><label>Categoria</label><select name="categoriaId" id="tx-categoria">' + opcoesCat(tx.tipo === 'receita' ? 'receita' : 'despesa', tx.categoriaId) + '</select></div>' +
      '<div class="field"><label>Forma</label><select name="forma">' + ['', 'Pix', 'Boleto', 'Cartão de crédito', 'Cartão de débito', 'Dinheiro', 'Transferência/TED', 'Débito automático'].map(function (f) { return '<option' + (tx.forma === f ? ' selected' : '') + '>' + f + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>' + contatoLabel + ' (opcional)</label><input name="contato" value="' + esc(tx.contato || '') + '"></div>' +
      (tx.id ? '' : '<div class="field"><label>Parcelas</label><input name="parcelas" type="number" min="1" max="60" value="1"><small>1 = à vista. Parcelado gera um lançamento por mês.</small></div>' +
        '<div class="field"><label>Recorrência</label><select name="recorrencia"><option value="">Não repete</option><option value="semanal">Semanal</option><option value="quinzenal">Quinzenal</option><option value="mensal">Mensal</option><option value="anual">Anual</option></select><small>Gera os próximos 12 meses como pendente.</small></div>') +
      '<div class="field wide"><label>Observação</label><input name="obs" value="' + esc(tx.obs || '') + '"></div>' +
      '<div class="field wide row"><button class="btn primary" type="submit">Salvar lançamento</button>' +
      '<button class="btn" type="button" data-acao="cancelar-tx">Cancelar</button></div></form>';
  }
  function telaLancamentos() {
    var p = P();
    var lista = p.transacoes.slice().sort(function (a, b) { return a.vencimento < b.vencimento ? 1 : -1; });
    if (ui.filtroMes) lista = lista.filter(function (t) { return L.mesDe(t.vencimento) === ui.filtroMes; });
    if (ui.filtroTipo) lista = lista.filter(function (t) { return t.tipo === ui.filtroTipo; });
    if (ui.filtroStatus === 'vencido') lista = lista.filter(function (t) { return t.status === 'pendente' && t.vencimento < L.hoje(); });
    else if (ui.filtroStatus) lista = lista.filter(function (t) { return t.status === ui.filtroStatus; });
    if (ui.busca) { var b = ui.busca.toLowerCase(); lista = lista.filter(function (t) { return (t.descricao + ' ' + nomeCat(t.categoriaId) + ' ' + (t.contato || '')).toLowerCase().indexOf(b) >= 0; }); }
    var porPagina = 20, paginas = Math.max(1, Math.ceil(lista.length / porPagina));
    if (ui.pagina > paginas) ui.pagina = paginas;
    var pagina = lista.slice((ui.pagina - 1) * porPagina, ui.pagina * porPagina);
    var totR = lista.filter(function (t) { return t.tipo === 'receita'; }).reduce(function (s, t) { return s + t.valor; }, 0);
    var totD = lista.filter(function (t) { return t.tipo === 'despesa'; }).reduce(function (s, t) { return s + t.valor; }, 0);
    var html = '<h2>Lançamentos</h2>';
    if (ui.mostrarFormTx || ui.editandoTx) html += formTx(ui.editandoTx ? p.transacoes.find(function (t) { return t.id === ui.editandoTx; }) : null);
    else html += '<div class="row"><button class="btn primary" data-acao="novo-tx">+ Novo lançamento</button>' +
      '<button class="btn" data-acao="exportar-csv-mes">Exportar CSV do filtro</button></div>';
    html += '<form class="card" id="form-filtro" style="margin:14px 0">' +
      '<div class="field"><label>Mês</label><input type="month" name="mes" value="' + ui.filtroMes + '"></div>' +
      '<div class="field"><label>Buscar</label><input name="busca" value="' + esc(ui.busca) + '" placeholder="Descrição, categoria, contato"></div>' +
      '<div class="field"><label>Tipo</label><select name="tipo"><option value="">Todos</option>' +
      ['receita', 'despesa', 'transferencia'].map(function (t) { return '<option value="' + t + '"' + (ui.filtroTipo === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>Situação</label><select name="status"><option value="">Todas</option>' +
      [['pendente', 'Pendente'], ['pago', 'Pago'], ['vencido', 'Vencido']].map(function (o) { return '<option value="' + o[0] + '"' + (ui.filtroStatus === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>&nbsp;</label><div class="row"><button class="btn" type="submit">Filtrar</button><button class="btn" type="button" data-acao="limpar-filtro">Limpar</button></div></div></form>';
    html += '<p class="muted">' + lista.length + ' lançamento(s) · receitas ' + dinheiro(totR) + ' · despesas ' + dinheiro(totD) + ' · resultado ' + dinheiro(totR - totD) + '</p>';
    html += tabelaTx(pagina, false);
    if (paginas > 1) html += '<div class="row" style="margin-top:12px"><button class="btn small" data-acao="pagina" data-p="' + (ui.pagina - 1) + '"' + (ui.pagina <= 1 ? ' disabled' : '') + '>← Anterior</button><span>Página ' + ui.pagina + ' de ' + paginas + '</span><button class="btn small" data-acao="pagina" data-p="' + (ui.pagina + 1) + '"' + (ui.pagina >= paginas ? ' disabled' : '') + '>Próxima →</button></div>';
    return html;
  }

  function telaContas() {
    var p = P(), edit = ui.editandoConta ? p.contas.find(function (c) { return c.id === ui.editandoConta; }) : null;
    var html = '<h2>Contas</h2><p class="muted">Saldo atual = saldo inicial + receitas pagas − despesas pagas. No cartão, informe o saldo inicial negativo se já deve fatura (ex.: -500,00).</p>';
    html += '<div class="grid">' + p.contas.map(function (c) {
      var s = L.saldoConta(c, p.transacoes);
      var pend = p.transacoes.filter(function (t) { return t.contaId === c.id && t.status === 'pendente'; });
      return '<div class="card kpi"><div class="label">' + esc(c.nome) + ' · ' + esc(rotuloConta(c.tipo)) + '</div>' +
        '<div class="value ' + classeSaldo(s) + '">' + dinheiro(s) + '</div>' +
        '<div class="sub">inicial ' + dinheiro(c.saldoInicial) + ' · ' + pend.length + ' pendente(s)</div>' +
        '<div class="row" style="margin-top:10px"><button class="btn small" data-acao="editar-conta" data-id="' + c.id + '">Editar</button>' +
        '<button class="btn small danger" data-acao="excluir-conta" data-id="' + c.id + '">Excluir</button></div></div>';
    }).join('') + '</div>';
    html += '<h2>' + (edit ? 'Editar conta' : 'Nova conta') + '</h2><form class="card" id="form-conta">' +
      '<div class="field"><label>Nome</label><input name="nome" required value="' + esc(edit ? edit.nome : '') + '" placeholder="Ex.: Banco, Caixa, Cartão"></div>' +
      '<div class="field"><label>Tipo</label><select name="tipo">' + ['banco', 'caixa', 'cartao', 'investimento'].map(function (t) { return '<option value="' + t + '"' + (edit && edit.tipo === t ? ' selected' : '') + '>' + rotuloConta(t) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>Saldo inicial (R$)</label><input name="saldoInicial" inputmode="decimal" value="' + (edit ? (edit.saldoInicial / 100).toFixed(2).replace('.', ',') : '0,00') + '"></div>' +
      '<div class="field wide row"><button class="btn primary" type="submit">Salvar conta</button>' +
      (edit ? '<button class="btn" type="button" data-acao="cancelar-conta">Cancelar</button>' : '') + '</div></form>';
    return html;
  }
  function telaCategorias() {
    var p = P(), edit = ui.editandoCat ? p.categorias.find(function (c) { return c.id === ui.editandoCat; }) : null;
    var mes = L.mesDe(L.hoje());
    function bloco(tipo, titulo) {
      var itens = L.porCategoria(p, mes, tipo);
      var total = itens.reduce(function (s, i) { return s + i.total; }, 0) || 1;
      return '<h2>' + titulo + ' — ' + mesBR(mes) + '</h2><div class="card">' +
        (itens.length ? itens.map(function (i) {
          return '<div class="bar-row"><span>' + esc(nomeCat(i.categoriaId)) + '</span><span class="bar"><i class="cat" style="width:' + Math.round(i.total / total * 100) + '%"></i></span><span>' + dinheiro(i.total) + '</span></div>';
        }).join('') : '<p class="muted">Sem lançamentos neste mês.</p>') + '</div>';
    }
    var html = '<h2>Categorias</h2><p class="muted">Meta mensal é opcional e vale para despesas: o Início avisa quando estoura.</p>';
    html += '<div class="tablebox"><table><thead><tr><th>Categoria</th><th>Tipo</th><th>Meta/mês</th><th>Ações</th></tr></thead><tbody>' +
      p.categorias.map(function (c) {
        return '<tr><td><strong>' + esc(c.nome) + '</strong></td><td>' + c.tipo + '</td><td>' + (c.meta ? dinheiro(c.meta) : '—') + '</td>' +
          '<td><div class="row"><button class="btn small" data-acao="editar-cat" data-id="' + c.id + '">Editar</button>' +
          '<button class="btn small danger" data-acao="excluir-cat" data-id="' + c.id + '">Excluir</button></div></td></tr>';
      }).join('') + '</tbody></table></div>';
    html += '<h2>' + (edit ? 'Editar categoria' : 'Nova categoria') + '</h2><form class="card" id="form-cat">' +
      '<div class="field"><label>Nome</label><input name="nome" required value="' + esc(edit ? edit.nome : '') + '"></div>' +
      '<div class="field"><label>Tipo</label><select name="tipo"><option value="receita"' + (edit && edit.tipo === 'receita' ? ' selected' : '') + '>Receita</option><option value="despesa"' + (!edit || edit.tipo === 'despesa' ? ' selected' : '') + '>Despesa</option></select></div>' +
      '<div class="field"><label>Meta mensal (R$, opcional)</label><input name="meta" inputmode="decimal" value="' + (edit && edit.meta ? (edit.meta / 100).toFixed(2).replace('.', ',') : '') + '" placeholder="Sem meta"></div>' +
      '<div class="field wide row"><button class="btn primary" type="submit">Salvar categoria</button>' +
      (edit ? '<button class="btn" type="button" data-acao="cancelar-cat">Cancelar</button>' : '') + '</div></form>';
    html += bloco('receita', 'Receitas por categoria') + bloco('despesa', 'Despesas por categoria');
    return html;
  }
  function telaRecorrencias() {
    var p = P(), edit = ui.editandoRec ? p.recorrencias.find(function (r) { return r.id === ui.editandoRec; }) : null;
    var html = '<h2>Recorrências</h2><p class="muted">Salário, aluguel, assinaturas, mensalidades: o sistema gera os lançamentos pendentes dos próximos 12 meses e não duplica.</p>' +
      '<div class="row"><button class="btn primary" data-acao="gerar-rec">Gerar lançamentos agora</button></div>';
    html += p.recorrencias.length ? '<div class="tablebox" style="margin-top:14px"><table><thead><tr><th>Recorrência</th><th>Valor</th><th>Frequência</th><th>Situação</th><th>Ações</th></tr></thead><tbody>' +
      p.recorrencias.map(function (r) {
        return '<tr><td><strong>' + esc(r.descricao) + '</strong><div class="small muted">' + r.tipo + ' · ' + esc(nomeCat(r.categoriaId)) + ' · ' + esc(nomeConta(r.contaId)) + ' · desde ' + dataBR(r.inicio) + (r.fim ? ' até ' + dataBR(r.fim) : '') + '</div></td>' +
          '<td>' + dinheiro(r.valor) + '</td><td>' + r.frequencia + '</td><td>' + (r.ativa ? '<span class="badge pago">Ativa</span>' : '<span class="badge">Pausada</span>') + '</td>' +
          '<td><div class="row"><button class="btn small" data-acao="alternar-rec" data-id="' + r.id + '">' + (r.ativa ? 'Pausar' : 'Ativar') + '</button>' +
          '<button class="btn small" data-acao="editar-rec" data-id="' + r.id + '">Editar</button>' +
          '<button class="btn small danger" data-acao="excluir-rec" data-id="' + r.id + '">Excluir</button></div></td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="card empty" style="margin-top:14px">Nenhuma recorrência. Crie abaixo ou marque “Recorrência” ao lançar.</div>';
    var r = edit || { tipo: 'despesa', descricao: '', valor: '', frequencia: 'mensal', inicio: L.hoje(), fim: '', contaId: p.contas[0] && p.contas[0].id, categoriaId: '', contato: '' };
    html += '<h2>' + (edit ? 'Editar recorrência' : 'Nova recorrência') + '</h2><form class="card" id="form-rec">' +
      '<div class="field"><label>Tipo</label><select name="tipo" id="rec-tipo"><option value="receita"' + (r.tipo === 'receita' ? ' selected' : '') + '>Receita</option><option value="despesa"' + (r.tipo === 'despesa' ? ' selected' : '') + '>Despesa</option></select></div>' +
      '<div class="field"><label>Descrição</label><input name="descricao" required value="' + esc(r.descricao) + '"></div>' +
      '<div class="field"><label>Valor (R$)</label><input name="valor" required inputmode="decimal" value="' + (r.valor ? (r.valor / 100).toFixed(2).replace('.', ',') : '') + '"></div>' +
      '<div class="field"><label>Frequência</label><select name="frequencia">' + ['semanal', 'quinzenal', 'mensal', 'anual'].map(function (f) { return '<option' + (r.frequencia === f ? ' selected' : '') + '>' + f + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>Primeiro vencimento</label><input name="inicio" type="date" required value="' + r.inicio + '"></div>' +
      '<div class="field"><label>Termina em (opcional)</label><input name="fim" type="date" value="' + (r.fim || '') + '"></div>' +
      '<div class="field"><label>Conta</label><select name="contaId">' + opcoesConta(r.contaId) + '</select></div>' +
      '<div class="field"><label>Categoria</label><select name="categoriaId" id="rec-categoria">' + opcoesCat(r.tipo, r.categoriaId) + '</select></div>' +
      '<div class="field wide row"><button class="btn primary" type="submit">Salvar recorrência</button>' +
      (edit ? '<button class="btn" type="button" data-acao="cancelar-rec">Cancelar</button>' : '') + '</div></form>';
    return html;
  }

  function telaRelatorios() {
    var p = P(), mes = ui.mesRelatorio, r = L.resumoMes(p, mes);
    var fluxo = L.fluxoMeses(p, 12, mes + '-01');
    function catBloco(tipo, titulo) {
      var itens = L.porCategoria(p, mes, tipo);
      var total = itens.reduce(function (s, i) { return s + i.total; }, 0);
      return '<div class="card"><h3>' + titulo + '</h3>' + (itens.length ? itens.map(function (i) {
        return '<div class="row between"><span>' + esc(nomeCat(i.categoriaId)) + '</span><span><strong>' + dinheiro(i.total) + '</strong> <span class="muted">(' + (total ? Math.round(i.total / total * 100) : 0) + '%)</span></span></div>';
      }).join('') : '<p class="muted">Sem lançamentos.</p>') + '</div>';
    }
    var html = '<h2>Relatórios</h2><form class="card no-print" id="form-relatorio">' +
      '<div class="field"><label>Mês do relatório</label><input type="month" name="mes" value="' + mes + '"></div>' +
      '<div class="field"><label>&nbsp;</label><div class="row"><button class="btn" type="submit">Ver mês</button>' +
      '<button class="btn" type="button" data-acao="imprimir">Imprimir / PDF</button>' +
      '<button class="btn" type="button" data-acao="exportar-csv-mes">CSV do mês</button></div></div></form>';
    html += '<h2>' + (estado.perfilAtivo === 'pj' ? 'Resultado do mês (DRE simplificado)' : 'Resumo do mês') + ' — ' + mesBR(mes) + '</h2><div class="grid">' +
      kpi('Receitas', dinheiro(r.receitasPagas + r.receitasPendentes), 'realizadas ' + dinheiro(r.receitasPagas), 'pos') +
      kpi('Despesas', dinheiro(r.despesasPagas + r.despesasPendentes), 'realizadas ' + dinheiro(r.despesasPagas), 'neg') +
      kpi('Resultado previsto', dinheiro(r.resultadoPrevisto), 'realizado ' + dinheiro(r.resultadoRealizado), classeSaldo(r.resultadoPrevisto)) +
      kpi('Saldo atual das contas', dinheiro(L.saldoAtual(p)), p.contas.length + ' conta(s)', classeSaldo(L.saldoAtual(p))) + '</div>';
    html += '<div class="grid" style="margin-top:12px">' + catBloco('receita', 'Receitas por categoria') + catBloco('despesa', 'Despesas por categoria') + '</div>';
    html += '<h2>Fluxo dos próximos 12 meses</h2><div class="tablebox"><table><thead><tr><th>Mês</th><th>Entradas</th><th>Saídas</th><th>Resultado</th><th>Saldo projetado</th></tr></thead><tbody>' +
      fluxo.map(function (f) {
        return '<tr><td>' + mesBR(f.mes) + '</td><td class="pos">' + dinheiro(f.entradas) + '</td><td class="neg">' + dinheiro(f.saidas) + '</td>' +
          '<td class="' + classeSaldo(f.resultado) + '">' + dinheiro(f.resultado) + '</td><td class="' + classeSaldo(f.saldoProjetado) + '"><strong>' + dinheiro(f.saldoProjetado) + '</strong></td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="small muted">Projeção com os lançamentos e recorrências já cadastrados. Não é garantia: depende de receber e pagar nas datas.</p>';
    html += '<h2>Saldo por conta</h2><div class="tablebox"><table><thead><tr><th>Conta</th><th>Tipo</th><th>Saldo inicial</th><th>Saldo atual</th></tr></thead><tbody>' +
      p.contas.map(function (c) { var s = L.saldoConta(c, p.transacoes); return '<tr><td>' + esc(c.nome) + '</td><td>' + rotuloConta(c.tipo) + '</td><td>' + dinheiro(c.saldoInicial) + '</td><td class="' + classeSaldo(s) + '"><strong>' + dinheiro(s) + '</strong></td></tr>'; }).join('') +
      '</tbody></table></div>';
    return html;
  }
  function telaBackup() {
    var p = P();
    return '<h2>Backup e ajustes</h2>' +
      '<div class="alert"><strong>Dados só neste aparelho, protegidos por usuário e senha.</strong> Sem nuvem: limpar os dados do navegador pode apagar tudo. <strong>Faça backup ao final de cada dia</strong> e guarde o arquivo fora do aparelho: se perder o acesso ou o aparelho, você cria outro acesso pelo mesmo link e importa o backup.</div>' +
      '<div class="card"><h3>Perfil atual: ' + (estado.perfilAtivo === 'pf' ? 'Pessoa física' : 'Pessoa jurídica') + '</h3>' +
      '<form id="form-perfil" class="row"><div class="field" style="flex:1;min-width:220px"><label>Nome do perfil</label><input name="nome" value="' + esc(p.nome) + '"></div>' +
      '<button class="btn" type="submit">Salvar nome</button></form>' +
      '<p class="muted small">' + p.transacoes.length + ' lançamento(s) · ' + p.contas.length + ' conta(s) · ' + p.recorrencias.length + ' recorrência(s) neste perfil. O outro perfil fica separado e intacto.</p></div>' +
      '<h2>Acesso</h2><div class="card"><p>Usuário: <strong>' + esc(registroAuth ? registroAuth.usuario : '') + '</strong>. O sistema trava sozinho após 15 minutos sem uso e ao fechar o navegador.</p>' +
      '<form id="form-senha" class="row">' +
      '<div class="field" style="flex:1;min-width:180px"><label>Senha atual</label><input name="atual" type="password" required autocomplete="current-password"></div>' +
      '<div class="field" style="flex:1;min-width:180px"><label>Nova senha</label><input name="nova" type="password" required autocomplete="new-password"></div>' +
      '<div class="field" style="flex:1;min-width:180px"><label>Repita a nova senha</label><input name="confirma" type="password" required autocomplete="new-password"></div>' +
      '<button class="btn" type="submit">Trocar senha</button></form>' +
      '<p class="small muted">A senha nunca é guardada nem enviada: fica só a proteção (hash) dela neste aparelho. O backup exportado não leva usuário, senha nem código de recuperação.</p>' +
      '<h3>Código de recuperação</h3>' +
      (registroAuth && registroAuth.recuperacao
        ? '<p>Este acesso tem código de recuperação. Ele foi mostrado uma única vez, na criação. Se você perdeu o código, gere um novo abaixo — o antigo deixa de valer.</p>'
        : '<p><strong>Este acesso ainda não tem código de recuperação</strong> (foi criado antes dessa função). Gere agora para conseguir criar uma senha nova se esquecer a atual.</p>') +
      '<form id="form-codigo" class="row">' +
      '<div class="field" style="flex:1;min-width:180px"><label>Senha atual</label><input name="atual" type="password" required autocomplete="current-password"></div>' +
      '<button class="btn" type="submit">' + (registroAuth && registroAuth.recuperacao ? 'Gerar novo código' : 'Gerar código de recuperação') + '</button></form>' +
      '<p class="small muted">O código novo aparece uma única vez na tela: anote ou tire print e guarde fora do aparelho. No sistema fica só a proteção (hash) dele.</p></div>' +
      '<h2>Backup</h2><div class="card"><div class="row">' +
      '<button class="btn primary" data-acao="exportar-backup">Exportar backup (PF + PJ)</button>' +
      '<label class="btn" style="cursor:pointer">Importar backup<input type="file" id="importar-backup" accept="application/json" hidden></label>' +
      '<button class="btn" data-acao="exportar-csv-tudo">Exportar CSV deste perfil</button></div>' +
      '<p class="small muted">Importar substitui os dados atuais dos dois perfis pelo arquivo. Exporte antes se quiser guardar o estado de hoje.</p>' +
      '<p class="small"><strong>Último backup neste aparelho:</strong> ' + (ultimoBackup() ? dataBR(ultimoBackup()) + (ultimoBackup() === L.hoje() ? ' (hoje — backup do dia feito)' : '') : 'nenhum ainda') + '. Recomendação: exportar ao final de cada dia de uso.</p></div>' +
      '<h2>Instalar no aparelho</h2><div class="card">' +
      (installPrompt ? '<button class="btn gold" data-acao="instalar">Instalar aplicativo</button>' : '') +
      '<p><strong>Android:</strong> Chrome → três pontos → Instalar app / Adicionar à tela inicial.</p>' +
      '<p><strong>iPhone/iPad:</strong> Safari → Compartilhar → Adicionar à Tela de Início → Adicionar.</p>' +
      '<p><strong>Computador:</strong> Chrome/Edge → ícone de instalar na barra de endereço.</p></div>' +
      '<h2>Exemplos e limpeza</h2><div class="card"><div class="row">' +
      '<button class="btn" data-acao="exemplos">Carregar exemplos neste perfil</button>' +
      '<button class="btn danger" data-acao="apagar-perfil">Apagar dados deste perfil</button>' +
      '<button class="btn danger" data-acao="apagar-tudo">Apagar tudo (PF + PJ)</button></div>' +
      '<p class="small muted">Exemplos substituem os lançamentos deste perfil por dados fictícios para testar. Não use com dados reais sem backup.</p></div>' +
      '<h2>Boas práticas embutidas</h2><div class="card"><ul>' +
      '<li>Separe pessoa física da jurídica: cada perfil tem contas, categorias e relatórios próprios.</li>' +
      '<li>Lance a pagar/a receber com vencimento e dê baixa ao pagar: a previsão depende disso.</li>' +
      '<li>Recorrências geram o futuro; parcelas dividem compras grandes mês a mês.</li>' +
      '<li>Transferência entre contas não vira receita nem despesa.</li>' +
      '<li>Meta por categoria e alerta de vencidos e de previsão negativa.</li></ul></div>';
  }
  function baixar(nome, conteudo, tipo) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
    a.download = nome; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function csvDe(lista) {
    var linhas = [['Data', 'Tipo', 'Descricao', 'Categoria', 'Conta', 'Conta destino', 'Valor', 'Situacao', 'Forma', 'Contato', 'Observacao']];
    lista.slice().sort(function (a, b) { return a.vencimento < b.vencimento ? -1 : 1; }).forEach(function (tx) {
      linhas.push([dataBR(tx.vencimento), tx.tipo, tx.descricao, nomeCat(tx.categoriaId), nomeConta(tx.contaId),
        tx.contaDestinoId ? nomeConta(tx.contaDestinoId) : '', (tx.valor / 100).toFixed(2).replace('.', ','),
        tx.status, tx.forma || '', tx.contato || '', tx.obs || '']);
    });
    return '\uFEFF' + linhas.map(function (l) { return l.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
  }
  function exemplos() {
    var p = P(), hoje = L.hoje(), mes = L.mesDe(hoje);
    function cat(tipo, nome) { var c = p.categorias.find(function (x) { return x.tipo === tipo && x.nome === nome; }); return c ? c.id : (p.categorias.find(function (x) { return x.tipo === tipo; }) || {}).id; }
    function tx(tipo, desc, valor, dia, status, categoria, conta) {
      return { id: uid('tx'), tipo: tipo, descricao: desc, valor: valor, vencimento: mes + '-' + dia, status: status,
        categoriaId: cat(tipo, categoria), contaId: (conta || p.contas[0]).id, contaDestinoId: null, forma: 'Pix', contato: '', obs: 'Exemplo' };
    }
    if (estado.perfilAtivo === 'pj') {
      p.transacoes = [tx('receita', 'Vendas do mês (exemplo)', 850000, '05', 'pago', 'Vendas'),
        tx('receita', 'Serviço cliente A (exemplo)', 320000, '20', 'pendente', 'Serviços'),
        tx('despesa', 'Fornecedor (exemplo)', 410000, '10', 'pago', 'Fornecedores'),
        tx('despesa', 'Aluguel (exemplo)', 180000, '15', 'pendente', 'Aluguel e estrutura'),
        tx('despesa', 'Impostos (exemplo)', 96000, '25', 'pendente', 'Impostos')];
    } else {
      p.transacoes = [tx('receita', 'Salário (exemplo)', 520000, '05', 'pago', 'Salário'),
        tx('despesa', 'Aluguel (exemplo)', 160000, '10', 'pago', 'Moradia'),
        tx('despesa', 'Mercado (exemplo)', 78000, '12', 'pago', 'Alimentação'),
        tx('despesa', 'Energia e internet (exemplo)', 34000, '18', 'pendente', 'Contas e serviços'),
        tx('despesa', 'Cartão (exemplo)', 92000, '22', 'pendente', 'Cartão e financiamento')];
    }
    salvar(); ui.aba = 'inicio'; render();
  }

  function telaCodigo() {
    return '<div class="acesso"><div class="card acesso-card">' +
      '<img src="icons/icon.svg" alt="" class="acesso-logo">' +
      '<h1>Guarde seu código de recuperação</h1>' +
      '<p class="muted">Este código aparece <strong>uma única vez</strong>. Anote, tire print ou baixe o arquivo e guarde fora deste aparelho. ' +
      'Se esquecer a senha, é com ele que você cria uma senha nova em <strong>Esqueci minha senha</strong>. Sem o código e sem a senha, não há como recuperar o acesso neste aparelho.</p>' +
      '<div class="codigo-recuperacao" id="codigo-texto">' + esc(codigoMostrado.codigo) + '</div>' +
      '<div class="row" style="margin:12px 0">' +
      '<button class="btn" type="button" id="btn-copiar-codigo">Copiar código</button>' +
      '<button class="btn" type="button" id="btn-baixar-codigo">Baixar código (.txt)</button></div>' +
      '<label class="confirmar-codigo"><input type="checkbox" id="confirma-codigo"> Já anotei / guardei meu código de recuperação</label>' +
      '<button class="btn primary acesso-btn" type="button" id="btn-codigo-ok" disabled style="margin-top:14px">' +
      (codigoMostrado.destino === 'app' ? 'Voltar ao sistema' : 'Entrar no sistema') + '</button>' +
      '<p class="small muted">Não compartilhe o código: quem tiver ele e este aparelho pode trocar sua senha. Ao usar o código, um novo é gerado e o antigo deixa de valer.</p>' +
      '</div></div>';
  }
  function mostrarCodigo(codigo, destino) {
    codigoMostrado = { codigo: codigo, destino: destino };
    modoAcesso = 'codigo';
    document.getElementById('app').innerHTML = telaCodigo();
    var confirma = document.getElementById('confirma-codigo');
    var ok = document.getElementById('btn-codigo-ok');
    confirma.addEventListener('change', function () { ok.disabled = !confirma.checked; });
    document.getElementById('btn-copiar-codigo').addEventListener('click', function () {
      var feito = function () { alert('Código copiado. Cole em um lugar seguro, fora deste aparelho.'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(codigo).then(feito, function () { alert('Não foi possível copiar. Anote o código da tela.'); });
      else alert('Anote o código da tela: ' + codigo);
    });
    document.getElementById('btn-baixar-codigo').addEventListener('click', function () {
      baixar('codigo-recuperacao-fluxo-caixa.txt',
        'Fluxo de Caixa PF e PJ\r\nUsuário: ' + (registroAuth ? registroAuth.usuario : '') +
        '\r\nCódigo de recuperação: ' + codigo +
        '\r\nGuarde fora do aparelho. Se esquecer a senha, use este código em "Esqueci minha senha".\r\n',
        'text/plain;charset=utf-8');
    });
    ok.addEventListener('click', function () {
      var destinoFinal = codigoMostrado.destino;
      codigoMostrado = null; modoAcesso = 'entrar';
      if (destinoFinal === 'app') { ui.aba = 'backup'; render(); }
      else entrar(registroAuth.usuario);
    });
  }
  function telaAcesso(erro) {
    var primeiro = !registroAuth;
    var recuperar = !primeiro && modoAcesso === 'recuperar';
    /* A pessoa escolhe a situação dela; o formulário só aparece quando a
       escolha combina com o estado deste aparelho. Escolha que não combina
       (ex.: "já tenho acesso" num aparelho novo) explica o porquê em vez de
       pedir uma senha que nunca vai entrar — não há cadastro online. */
    var escolha = recuperar ? 'entrar' : (escolhaAcesso || (primeiro ? 'criar' : 'entrar'));
    var semAcessoAqui = escolha === 'entrar' && primeiro;
    var jaTemAcessoAqui = escolha === 'criar' && !primeiro;
    var cabecalho = recuperar
      ? 'Esqueci minha senha: informe o usuário, o código de recuperação que você guardou e crie uma senha nova.'
      : semAcessoAqui
        ? 'Já tem acesso? Ele vale só no aparelho e no navegador onde foi criado.'
        : jaTemAcessoAqui
          ? 'Primeira vez? Neste aparelho já existe um acesso criado.'
          : primeiro
            ? 'Primeira vez neste aparelho? Crie seu acesso local — grátis, sem cadastro online. Ao criar, você recebe um código de recuperação para guardar.'
            : 'Já tem acesso neste aparelho? Informe seu usuário e senha para entrar.';
    var seletor = recuperar ? '' :
      '<div class="escolha-acesso" role="group" aria-label="Sua situação">' +
      '<button type="button" data-escolha="criar" aria-pressed="' + (escolha === 'criar') + '"' +
      (escolha === 'criar' ? ' class="on"' : '') + '>Primeira vez — criar acesso</button>' +
      '<button type="button" data-escolha="entrar" aria-pressed="' + (escolha === 'entrar') + '"' +
      (escolha === 'entrar' ? ' class="on"' : '') + '>Já tenho acesso</button></div>';
    var explicacao = semAcessoAqui
      ? '<div class="alert explicacao-acesso">Neste aparelho ainda não há acesso criado — e não existe cadastro online para entrar com o usuário de outro aparelho. ' +
        'Crie um acesso local aqui; se você tem o arquivo de backup do outro aparelho, importe em <strong>Backup e ajustes</strong> depois de entrar.</div>' +
        '<button class="btn primary acesso-btn" type="button" data-escolha="criar">Criar acesso neste aparelho</button>'
      : jaTemAcessoAqui
        ? '<div class="alert explicacao-acesso">Para não trocar o acesso de quem já usa este aparelho, não dá para criar outro por cima. ' +
          'Entre com o usuário e a senha deste aparelho — ou use <strong>Esqueci minha senha</strong> com o código de recuperação.</div>' +
          '<button class="btn primary acesso-btn" type="button" data-escolha="entrar">Entrar com meu acesso</button>'
        : '';
    var campos = '<div class="field"><label>Usuário</label><input name="usuario" required autocomplete="username" autocapitalize="none"></div>';
    if (recuperar) {
      campos += '<div class="field"><label>Código de recuperação</label><input name="codigo" required autocomplete="off" autocapitalize="characters" placeholder="XXXX-XXXX-XXXX-XXXX"></div>' +
        '<div class="field"><label>Nova senha</label><input name="senha" type="password" required autocomplete="new-password"></div>' +
        '<div class="field"><label>Repita a nova senha</label><input name="confirma" type="password" required autocomplete="new-password"></div>';
    } else {
      campos += '<div class="field"><label>Senha</label><input name="senha" type="password" required autocomplete="' + (primeiro ? 'new-password' : 'current-password') + '"></div>' +
        (primeiro ? '<div class="field"><label>Repita a senha</label><input name="confirma" type="password" required autocomplete="new-password"></div>' : '');
    }
    var rodape = primeiro
      ? 'Usuário e senha não vão para nenhum servidor: ficam só neste aparelho.'
      : recuperar
        ? 'O código usado deixa de valer: ao concluir, um código novo é mostrado uma única vez para você guardar. Acesso criado antes do código de recuperação? Entre com a senha e gere o código em Backup e ajustes.'
        : 'Acesso e dados só neste aparelho, sem nuvem. <strong>Faça backup</strong> em Backup e ajustes ao final de cada dia e guarde o arquivo fora do aparelho.';
    /* Aviso antes de criar a senha (auditoria 25/12/2026): quem entra pela
       primeira vez precisa saber, antes de digitar, que não há nuvem. */
    var avisoPrimeiro = primeiro && !semAcessoAqui
      ? '<div class="alert aviso-aparelho"><strong>Backup é obrigatório: sem backup, sem dados.</strong> ' +
        'Tudo fica só neste aparelho, sem nuvem: limpar o navegador, trocar ou perder o aparelho apaga tudo. ' +
        '<strong>Exporte o backup</strong> em Backup e ajustes ao final de cada dia e guarde o arquivo fora do aparelho.</div>'
      : '';
    return '<div class="acesso"><div class="card acesso-card">' +
      '<img src="icons/icon.svg" alt="" class="acesso-logo">' +
      '<h1>Fluxo de Caixa PF e PJ</h1>' +
      '<p class="muted">' + cabecalho + '</p>' +
      seletor +
      avisoPrimeiro +
      (erro ? '<div class="alert bad">' + esc(erro) + '</div>' : '') +
      (explicacao ? explicacao :
        '<form id="form-acesso">' + campos +
        '<button class="btn primary acesso-btn" type="submit" id="btn-acesso">' +
        (primeiro ? 'Criar acesso neste aparelho' : recuperar ? 'Criar nova senha' : 'Entrar') + '</button></form>') +
      (!primeiro && !jaTemAcessoAqui ? '<button class="btn link-acesso" type="button" id="btn-alternar-acesso">' +
        (recuperar ? '← Voltar para entrar com a senha' : 'Esqueci minha senha') + '</button>' : '') +
      '<p class="small muted">' + rodape + '</p>' +
      '</div></div>';
  }
  function registrarFalha(mensagem) {
    tentativas.n += 1;
    if (tentativas.n >= 5) { tentativas.bloqueadoAte = Date.now() + 30000; tentativas.n = 0; }
    salvarTentativas();
    renderAcesso(mensagem);
  }
  function ligarAcesso() {
    document.querySelectorAll('[data-escolha]').forEach(function (b) {
      b.addEventListener('click', function () {
        escolhaAcesso = b.getAttribute('data-escolha'); modoAcesso = 'entrar'; renderAcesso();
      });
    });
    var alternar = document.getElementById('btn-alternar-acesso');
    if (alternar) alternar.addEventListener('click', function () {
      modoAcesso = modoAcesso === 'recuperar' ? 'entrar' : 'recuperar';
      renderAcesso();
    });
    var f = document.getElementById('form-acesso');
    if (!f) return;
    var primeiro = !registroAuth;
    var recuperar = !primeiro && modoAcesso === 'recuperar';
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var d = dadosForm(f), btn = document.getElementById('btn-acesso');
      var agora = Date.now();
      if (!primeiro && tentativas.bloqueadoAte > agora) {
        renderAcesso('Muitas tentativas. Aguarde ' + Math.ceil((tentativas.bloqueadoAte - agora) / 1000) + ' segundos e tente de novo.');
        return;
      }
      if ((primeiro || recuperar) && d.senha !== d.confirma) { renderAcesso('As senhas não conferem.'); return; }
      btn.disabled = true; btn.textContent = 'Aguarde…';
      if (primeiro) {
        A.criarAcesso(d.usuario, d.senha).then(function (r) {
          registroAuth = r.registro;
          localStorage.setItem(AUTH_KEY, JSON.stringify(r.registro));
          mostrarCodigo(r.codigoRecuperacao, 'entrar');
        }).catch(function (err) { renderAcesso(err.message || 'Não foi possível criar o acesso.'); });
      } else if (recuperar) {
        A.redefinirSenhaComCodigo(registroAuth, d.usuario, d.codigo, d.senha).then(function (r) {
          if (!r) { registrarFalha('Usuário ou código de recuperação incorretos.'); return; }
          registroAuth = r.registro;
          localStorage.setItem(AUTH_KEY, JSON.stringify(r.registro));
          tentativas = { n: 0, bloqueadoAte: 0 }; salvarTentativas();
          mostrarCodigo(r.codigoRecuperacao, 'entrar');
        }).catch(function (err) { renderAcesso(err.message || 'Não foi possível criar a nova senha.'); });
      } else {
        A.verificar(registroAuth, d.usuario, d.senha).then(function (ok) {
          if (ok) { entrar(registroAuth.usuario); return; }
          registrarFalha('Usuário ou senha incorretos.');
        }).catch(function (err) { renderAcesso(err.message || 'Não foi possível entrar.'); });
      }
    });
    var campo = f.querySelector('input[name=usuario]');
    if (campo) campo.focus();
  }
  function renderAcesso(erro) {
    document.getElementById('app').innerHTML = telaAcesso(erro);
    ligarAcesso();
  }

  var ABAS = [['inicio', 'Início'], ['lancamentos', 'Lançamentos'], ['contas', 'Contas'], ['categorias', 'Categorias'], ['recorrencias', 'Recorrências'], ['relatorios', 'Relatórios'], ['backup', 'Backup e ajustes']];
  function render() {
    if (codigoMostrado) return; /* nunca apagar a tela do código antes de a pessoa guardar */
    if (!desbloqueado) { renderAcesso(); return; }
    var telas = { inicio: telaInicio, lancamentos: telaLancamentos, contas: telaContas, categorias: telaCategorias, recorrencias: telaRecorrencias, relatorios: telaRelatorios, backup: telaBackup };
    document.getElementById('app').innerHTML =
      '<header class="top"><div class="top-in"><div class="brand"><img src="icons/icon.svg" alt="">' +
      '<div><h1>Fluxo de Caixa PF e PJ</h1><p>Receitas, despesas, previsão e relatórios — dados no seu aparelho</p></div>' +
      '<div class="top-actions"><div class="seg" role="tablist" aria-label="Perfil">' +
      '<button data-acao="perfil" data-p="pf" class="' + (estado.perfilAtivo === 'pf' ? 'on' : '') + '">Pessoa física</button>' +
      '<button data-acao="perfil" data-p="pj" class="' + (estado.perfilAtivo === 'pj' ? 'on' : '') + '">Pessoa jurídica</button></div>' +
      '<button class="btn ghost-dark" data-acao="ocultar">' + (estado.ocultar ? 'Mostrar valores' : 'Ocultar valores') + '</button>' +
      '<button class="btn ghost-dark" data-acao="sair">Sair (' + esc(registroAuth ? registroAuth.usuario : '') + ')</button></div></div></div></header>' +
      '<div class="wrap"><nav class="tabs">' + ABAS.map(function (a) {
        return '<button data-acao="aba" data-aba="' + a[0] + '" class="' + (ui.aba === a[0] ? 'on' : '') + '">' + a[1] + '</button>';
      }).join('') + '</nav>' + telas[ui.aba]() + '</div>' +
      '<button class="btn gold fab no-print" data-acao="novo-tx">+ Lançar</button>';
    ligarForms();
  }
  function dadosForm(form) { var o = {}; new FormData(form).forEach(function (v, k) { o[k] = v; }); return o; }
  function ligarForms() {
    var ft = document.getElementById('form-tx');
    if (ft) {
      var tipoSel = document.getElementById('tx-tipo');
      var ajustar = function () {
        document.getElementById('campo-destino').style.display = tipoSel.value === 'transferencia' ? '' : 'none';
        document.getElementById('campo-categoria').style.display = tipoSel.value === 'transferencia' ? 'none' : '';
        if (tipoSel.value !== 'transferencia') document.getElementById('tx-categoria').innerHTML = opcoesCat(tipoSel.value);
      };
      tipoSel.addEventListener('change', ajustar); ajustar();
      ft.addEventListener('submit', function (e) {
        e.preventDefault(); var d = dadosForm(ft), valor = L.parseValor(d.valor);
        if (!valor || valor <= 0) return alert('Informe um valor maior que zero.');
        if (d.tipo === 'transferencia' && d.contaId === d.contaDestinoId) return alert('Escolha contas diferentes para a transferência.');
        var base = { tipo: d.tipo, descricao: d.descricao.trim(), valor: valor, vencimento: d.vencimento, status: d.status,
          contaId: d.contaId, contaDestinoId: d.tipo === 'transferencia' ? d.contaDestinoId : null,
          categoriaId: d.tipo === 'transferencia' ? null : d.categoriaId, forma: d.forma, contato: d.contato.trim(), obs: d.obs.trim(),
          pagoEm: d.status === 'pago' ? L.hoje() : null };
        if (ui.editandoTx) {
          var tx = P().transacoes.find(function (t) { return t.id === ui.editandoTx; });
          Object.assign(tx, base); ui.editandoTx = null;
        } else if (d.recorrencia) {
          var rec = { id: uid('rec'), ativa: true, tipo: d.tipo, descricao: base.descricao, valor: valor, frequencia: d.recorrencia,
            inicio: d.vencimento, fim: '', contaId: d.contaId, categoriaId: base.categoriaId, forma: d.forma, contato: base.contato };
          P().recorrencias.push(rec); gerarRecorrencias(true);
          if (d.status === 'pago') { var g = P().transacoes.find(function (t) { return t.recorrenciaId === rec.id && t.vencimento === d.vencimento; }); if (g) { g.status = 'pago'; g.pagoEm = L.hoje(); } }
        } else {
          var n = Math.max(1, Math.min(60, parseInt(d.parcelas, 10) || 1));
          L.parcelas(valor, n).forEach(function (v, i) {
            P().transacoes.push(Object.assign({}, base, { id: uid('tx'), valor: v,
              vencimento: L.addMeses(d.vencimento, i), parcela: n > 1 ? (i + 1) + '/' + n : null,
              status: i === 0 ? d.status : 'pendente' }));
          });
        }
        ui.mostrarFormTx = false; salvar(); ui.aba = 'lancamentos'; render();
      });
    }
    var ff = document.getElementById('form-filtro');
    if (ff) ff.addEventListener('submit', function (e) { e.preventDefault(); var d = dadosForm(ff);
      ui.filtroMes = d.mes; ui.busca = d.busca; ui.filtroTipo = d.tipo; ui.filtroStatus = d.status; ui.pagina = 1; render(); });
    var fc = document.getElementById('form-conta');
    if (fc) fc.addEventListener('submit', function (e) { e.preventDefault(); var d = dadosForm(fc);
      var dados = { nome: d.nome.trim(), tipo: d.tipo, saldoInicial: L.parseValor(d.saldoInicial) || 0 };
      if (ui.editandoConta) Object.assign(P().contas.find(function (c) { return c.id === ui.editandoConta; }), dados);
      else P().contas.push(Object.assign({ id: uid('cta') }, dados));
      ui.editandoConta = null; salvar(); render(); });
    var fcat = document.getElementById('form-cat');
    if (fcat) fcat.addEventListener('submit', function (e) { e.preventDefault(); var d = dadosForm(fcat);
      var dados = { nome: d.nome.trim(), tipo: d.tipo, meta: L.parseValor(d.meta) || null };
      if (ui.editandoCat) Object.assign(P().categorias.find(function (c) { return c.id === ui.editandoCat; }), dados);
      else P().categorias.push(Object.assign({ id: uid('cat') }, dados));
      ui.editandoCat = null; salvar(); render(); });
    var fr = document.getElementById('form-rec');
    if (fr) {
      document.getElementById('rec-tipo').addEventListener('change', function (e) {
        document.getElementById('rec-categoria').innerHTML = opcoesCat(e.target.value); });
      fr.addEventListener('submit', function (e) { e.preventDefault(); var d = dadosForm(fr), valor = L.parseValor(d.valor);
        if (!valor || valor <= 0) return alert('Informe um valor maior que zero.');
        var dados = { tipo: d.tipo, descricao: d.descricao.trim(), valor: valor, frequencia: d.frequencia, inicio: d.inicio,
          fim: d.fim || '', contaId: d.contaId, categoriaId: d.categoriaId };
        if (ui.editandoRec) Object.assign(P().recorrencias.find(function (r) { return r.id === ui.editandoRec; }), dados);
        else P().recorrencias.push(Object.assign({ id: uid('rec'), ativa: true }, dados));
        ui.editandoRec = null; salvar(); gerarRecorrencias(true); render(); });
    }
    var frel = document.getElementById('form-relatorio');
    if (frel) frel.addEventListener('submit', function (e) { e.preventDefault(); ui.mesRelatorio = dadosForm(frel).mes; render(); });
    var fp = document.getElementById('form-perfil');
    if (fp) fp.addEventListener('submit', function (e) { e.preventDefault(); P().nome = dadosForm(fp).nome.trim() || P().nome; salvar(); render(); });
    var fs = document.getElementById('form-senha');
    if (fs) fs.addEventListener('submit', function (e) {
      e.preventDefault(); var d = dadosForm(fs);
      if (d.nova !== d.confirma) return alert('As senhas novas não conferem.');
      var erro = A.validarSenha(d.nova); if (erro) return alert(erro);
      A.verificar(registroAuth, registroAuth.usuario, d.atual).then(function (ok) {
        if (!ok) return alert('Senha atual incorreta.');
        return A.criarRegistro(registroAuth.usuario, d.nova).then(function (reg) {
          if (registroAuth.recuperacao) reg.recuperacao = registroAuth.recuperacao; /* trocar a senha não apaga o código */
          registroAuth = reg; localStorage.setItem(AUTH_KEY, JSON.stringify(reg));
          alert('Senha trocada. Seu código de recuperação continua o mesmo.'); render();
        });
      });
    });
    var fcod = document.getElementById('form-codigo');
    if (fcod) fcod.addEventListener('submit', function (e) {
      e.preventDefault(); var d = dadosForm(fcod);
      A.verificar(registroAuth, registroAuth.usuario, d.atual).then(function (ok) {
        if (!ok) return alert('Senha atual incorreta.');
        return A.gerarNovoCodigo(registroAuth).then(function (r) {
          registroAuth = r.registro; localStorage.setItem(AUTH_KEY, JSON.stringify(r.registro));
          mostrarCodigo(r.codigoRecuperacao, 'app');
        });
      });
    });
    var imp = document.getElementById('importar-backup');
    if (imp) imp.addEventListener('change', function () {
      var arquivo = imp.files[0]; if (!arquivo) return;
      arquivo.text().then(function (txt) {
        try {
          var novo = JSON.parse(txt);
          if (!novo.perfis || !novo.perfis.pf || !novo.perfis.pj) throw new Error('formato');
          if (!confirm('Importar substitui os dados atuais (PF e PJ). Continuar?')) return;
          estado = novo; estado.adiados = estado.adiados || {}; salvar(); ui.aba = 'inicio'; render(); alert('Backup importado.');
        } catch (err) { alert('Arquivo inválido: não é um backup deste sistema.'); }
      });
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-acao]'); if (!b || !desbloqueado) return;
    var acao = b.dataset.acao, id = b.dataset.id, p = P();
    if (acao === 'perfil') { estado.perfilAtivo = b.dataset.p; ui.editandoTx = ui.editandoConta = ui.editandoCat = ui.editandoRec = null; ui.mostrarFormTx = false; salvar(); render(); }
    else if (acao === 'sair') sair();
    else if (acao === 'ocultar') { estado.ocultar = !estado.ocultar; salvar(); render(); }
    else if (acao === 'aba') { ui.aba = b.dataset.aba; render(); window.scrollTo(0, 0); }
    else if (acao === 'novo-tx') { ui.aba = 'lancamentos'; ui.mostrarFormTx = true; ui.editandoTx = null; render(); window.scrollTo(0, 0); }
    else if (acao === 'cancelar-tx') { ui.mostrarFormTx = false; ui.editandoTx = null; render(); }
    else if (acao === 'editar-tx') { ui.editandoTx = id; ui.mostrarFormTx = false; render(); window.scrollTo(0, 0); }
    else if (acao === 'excluir-tx') { if (confirm('Excluir este lançamento?')) { p.transacoes = p.transacoes.filter(function (t) { return t.id !== id; }); salvar(); render(); } }
    else if (acao === 'baixar') { var tx = p.transacoes.find(function (t) { return t.id === id; }); tx.status = 'pago'; tx.pagoEm = L.hoje(); salvar(); render(); }
    else if (acao === 'reabrir') { var tx2 = p.transacoes.find(function (t) { return t.id === id; }); tx2.status = 'pendente'; tx2.pagoEm = null; salvar(); render(); }
    else if (acao === 'fila-aprovar' || acao === 'fila-editar' || acao === 'fila-ignorar') {
      var chave = b.dataset.chave;
      var item = filaHoje().find(function (x) { return x.chave === chave; });
      if (!item) { render(); return; }
      if (acao === 'fila-ignorar') { estado.adiados[chave] = L.addDias(L.hoje(), 1); salvar(); render(); }
      else if (item.tipo === 'backup' && acao === 'fila-aprovar') {
        baixar('backup-fluxo-caixa-' + L.hoje() + '.json', JSON.stringify(estado, null, 2), 'application/json');
        marcarBackupHoje(); render();
      }
      else if (item.tipo === 'backup') { ui.aba = 'backup'; render(); window.scrollTo(0, 0); }
      else if (acao === 'fila-aprovar') { item.tx.status = 'pago'; item.tx.pagoEm = L.hoje(); salvar(); render(); }
      else { ui.aba = 'lancamentos'; ui.editandoTx = item.tx.id; ui.mostrarFormTx = false; ui.filtroMes = ''; ui.filtroStatus = ''; ui.busca = ''; ui.pagina = 1; render(); window.scrollTo(0, 0); }
    }
    else if (acao === 'limpar-filtro') { ui.filtroMes = L.mesDe(L.hoje()); ui.busca = ui.filtroTipo = ui.filtroStatus = ''; ui.pagina = 1; render(); }
    else if (acao === 'pagina') { ui.pagina = Math.max(1, parseInt(b.dataset.p, 10) || 1); render(); }
    else if (acao === 'editar-conta') { ui.editandoConta = id; render(); }
    else if (acao === 'cancelar-conta') { ui.editandoConta = null; render(); }
    else if (acao === 'excluir-conta') {
      if (p.transacoes.some(function (t) { return t.contaId === id || t.contaDestinoId === id; })) return alert('Esta conta tem lançamentos. Exclua ou mova os lançamentos antes.');
      if (p.contas.length <= 1) return alert('Mantenha pelo menos uma conta.');
      if (confirm('Excluir esta conta?')) { p.contas = p.contas.filter(function (c) { return c.id !== id; }); salvar(); render(); } }
    else if (acao === 'editar-cat') { ui.editandoCat = id; render(); }
    else if (acao === 'cancelar-cat') { ui.editandoCat = null; render(); }
    else if (acao === 'excluir-cat') {
      if (p.transacoes.some(function (t) { return t.categoriaId === id; })) return alert('Esta categoria tem lançamentos. Edite os lançamentos antes de excluir.');
      if (confirm('Excluir esta categoria?')) { p.categorias = p.categorias.filter(function (c) { return c.id !== id; }); salvar(); render(); } }
    else if (acao === 'gerar-rec') { gerarRecorrencias(false); render(); }
    else if (acao === 'alternar-rec') { var r = p.recorrencias.find(function (x) { return x.id === id; }); r.ativa = !r.ativa; salvar(); if (r.ativa) gerarRecorrencias(true); render(); }
    else if (acao === 'editar-rec') { ui.editandoRec = id; render(); }
    else if (acao === 'cancelar-rec') { ui.editandoRec = null; render(); }
    else if (acao === 'excluir-rec') { if (confirm('Excluir a recorrência? Os lançamentos já gerados ficam.')) { p.recorrencias = p.recorrencias.filter(function (x) { return x.id !== id; }); salvar(); render(); } }
    else if (acao === 'imprimir') window.print();
    else if (acao === 'exportar-csv-mes') {
      var mes = ui.aba === 'relatorios' ? ui.mesRelatorio : ui.filtroMes;
      baixar('fluxo-' + estado.perfilAtivo + '-' + (mes || 'tudo') + '.csv',
        csvDe(mes ? p.transacoes.filter(function (t) { return L.mesDe(t.vencimento) === mes; }) : p.transacoes), 'text/csv;charset=utf-8'); }
    else if (acao === 'exportar-csv-tudo') baixar('fluxo-' + estado.perfilAtivo + '-completo.csv', csvDe(p.transacoes), 'text/csv;charset=utf-8');
    else if (acao === 'ir-gerar-codigo') { ui.aba = 'backup'; render(); window.scrollTo(0, 0); }
    else if (acao === 'exportar-backup') { baixar('backup-fluxo-caixa-' + L.hoje() + '.json', JSON.stringify(estado, null, 2), 'application/json'); marcarBackupHoje(); render(); }
    else if (acao === 'instalar' && installPrompt) { installPrompt.prompt(); installPrompt = null; }
    else if (acao === 'exemplos') { if (confirm('Carregar exemplos substitui os lançamentos deste perfil. Continuar?')) exemplos(); }
    else if (acao === 'apagar-perfil') { if (confirm('Apagar todos os dados deste perfil? O outro perfil fica intacto.')) { estado.perfis[estado.perfilAtivo] = perfilPadrao(estado.perfilAtivo); salvar(); ui.aba = 'inicio'; render(); } }
    else if (acao === 'apagar-tudo') { if (confirm('Apagar PF e PJ? Isso não tem volta sem backup. O usuário e a senha continuam os mesmos.')) { estado = estadoPadrao(); salvar(); ui.aba = 'inicio'; render(); } }
  });
  if (desbloqueado) gerarRecorrencias(true);
  render();
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
