/* Fluxo de Caixa PF e PJ — regras de cálculo (sem tela).
   Dinheiro sempre em centavos inteiros. Datas sempre "AAAA-MM-DD".
   Saldo atual = saldo inicial das contas + receitas pagas - despesas pagas
   (transferência move entre contas e não entra como receita/despesa).
   Previsão = saldo atual + pendentes a receber - pendentes a pagar até a data. */
(function (global) {
  'use strict';

  function parseData(s) {
    if (!s) return null;
    var p = String(s).slice(0, 10).split('-');
    if (p.length !== 3) return null;
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return isNaN(d.getTime()) ? null : d;
  }
  function fmtData(d) {
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var dia = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + dia;
  }
  function hoje() { return fmtData(new Date()); }
  function addDias(s, n) { var d = parseData(s); d.setDate(d.getDate() + n); return fmtData(d); }
  function addMeses(s, n) {
    var d = parseData(s); var dia = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    var ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(dia, ultimo));
    return fmtData(d);
  }
  function mesDe(s) { return String(s).slice(0, 7); }

  /* Aceita "1.234,56", "1234.56", "R$ 50" -> centavos. Vazio/inválido -> null. */
  function parseValor(txt) {
    if (txt === null || txt === undefined) return null;
    if (typeof txt === 'number') return Math.round(txt * 100);
    var t = String(txt).replace(/[R$\s]/g, '');
    if (!t) return null;
    var neg = t.indexOf('-') === 0; t = t.replace(/-/g, '');
    if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.');
    var v = parseFloat(t);
    if (isNaN(v)) return null;
    return (neg ? -1 : 1) * Math.round(v * 100);
  }
  function fmtValor(centavos) {
    var v = (centavos || 0) / 100;
    return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function sinal(tx) { return tx.tipo === 'receita' ? 1 : tx.tipo === 'despesa' ? -1 : 0; }

  function saldoConta(conta, transacoes) {
    var saldo = conta.saldoInicial || 0;
    transacoes.forEach(function (tx) {
      if (tx.status !== 'pago') return;
      if (tx.tipo === 'transferencia') {
        if (tx.contaId === conta.id) saldo -= tx.valor;
        if (tx.contaDestinoId === conta.id) saldo += tx.valor;
      } else if (tx.contaId === conta.id) {
        saldo += sinal(tx) * tx.valor;
      }
    });
    return saldo;
  }
  function saldoAtual(perfil) {
    return perfil.contas.reduce(function (s, c) { return s + saldoConta(c, perfil.transacoes); }, 0);
  }
  /* Pendentes (a receber/a pagar) com vencimento até a data limite, inclusive. */
  function pendentesAte(perfil, limite) {
    var receber = 0, pagar = 0;
    perfil.transacoes.forEach(function (tx) {
      if (tx.status !== 'pendente' || tx.tipo === 'transferencia') return;
      if (limite && tx.vencimento > limite) return;
      if (tx.tipo === 'receita') receber += tx.valor; else pagar += tx.valor;
    });
    return { receber: receber, pagar: pagar, liquido: receber - pagar };
  }
  function previsao(perfil, dias, ref) {
    ref = ref || hoje();
    var p = pendentesAte(perfil, addDias(ref, dias));
    return saldoAtual(perfil) + p.liquido;
  }
  function vencidos(perfil, ref) {
    ref = ref || hoje();
    var lista = perfil.transacoes.filter(function (tx) {
      return tx.status === 'pendente' && tx.vencimento < ref;
    });
    return {
      lista: lista,
      receber: lista.filter(function (t) { return t.tipo === 'receita'; }).reduce(function (s, t) { return s + t.valor; }, 0),
      pagar: lista.filter(function (t) { return t.tipo === 'despesa'; }).reduce(function (s, t) { return s + t.valor; }, 0)
    };
  }
  /* Resumo de um mês por vencimento (competência do fluxo): realizado e pendente separados. */
  function resumoMes(perfil, mes) {
    var r = { receitasPagas: 0, despesasPagas: 0, receitasPendentes: 0, despesasPendentes: 0 };
    perfil.transacoes.forEach(function (tx) {
      if (mesDe(tx.vencimento) !== mes || tx.tipo === 'transferencia') return;
      if (tx.tipo === 'receita') r[tx.status === 'pago' ? 'receitasPagas' : 'receitasPendentes'] += tx.valor;
      else r[tx.status === 'pago' ? 'despesasPagas' : 'despesasPendentes'] += tx.valor;
    });
    r.resultadoRealizado = r.receitasPagas - r.despesasPagas;
    r.resultadoPrevisto = r.resultadoRealizado + r.receitasPendentes - r.despesasPendentes;
    return r;
  }
  /* Próximos N meses: entradas, saídas (pagas+pendentes) e saldo acumulado projetado. */
  function fluxoMeses(perfil, meses, ref) {
    ref = ref || hoje();
    var saldo = saldoAtual(perfil);
    /* pendentes vencidos entram no primeiro mês da projeção */
    var atrasado = pendentesAte(perfil, addDias(mesDe(ref) + '-01', -1)).liquido;
    var out = [];
    for (var i = 0; i < meses; i++) {
      var mes = mesDe(addMeses(mesDe(ref) + '-01', i));
      var r = resumoMes(perfil, mes);
      var entradas = r.receitasPagas + r.receitasPendentes;
      var saidas = r.despesasPagas + r.despesasPendentes;
      /* no mês atual, o já pago já está no saldo: só pendentes movem a projeção */
      var movimento = i === 0 ? (r.receitasPendentes - r.despesasPendentes + atrasado) : (entradas - saidas);
      saldo += movimento;
      out.push({ mes: mes, entradas: entradas, saidas: saidas, resultado: entradas - saidas, saldoProjetado: saldo });
    }
    return out;
  }
  function porCategoria(perfil, mes, tipo) {
    var mapa = {};
    perfil.transacoes.forEach(function (tx) {
      if (tx.tipo !== tipo || mesDe(tx.vencimento) !== mes) return;
      var id = tx.categoriaId || 'sem';
      mapa[id] = (mapa[id] || 0) + tx.valor;
    });
    return Object.keys(mapa).map(function (id) { return { categoriaId: id, total: mapa[id] }; })
      .sort(function (a, b) { return b.total - a.total; });
  }
  /* Próxima data de uma recorrência a partir de uma data base. */
  function proximaData(data, frequencia) {
    if (frequencia === 'semanal') return addDias(data, 7);
    if (frequencia === 'quinzenal') return addDias(data, 15);
    if (frequencia === 'anual') return addMeses(data, 12);
    return addMeses(data, 1); /* mensal */
  }
  /* Gera lançamentos pendentes das recorrências ativas até o horizonte.
     Idempotente: não duplica recorrência+data já existente. Retorna os novos. */
  function gerarRecorrencias(perfil, horizonteMeses, ref) {
    ref = ref || hoje();
    var limite = addMeses(ref, horizonteMeses || 12);
    var existentes = {};
    perfil.transacoes.forEach(function (tx) {
      if (tx.recorrenciaId) existentes[tx.recorrenciaId + '|' + tx.vencimento] = true;
    });
    var novos = [];
    perfil.recorrencias.forEach(function (rec) {
      if (!rec.ativa) return;
      var data = rec.inicio;
      var guarda = 0;
      while (data <= limite && guarda++ < 600) {
        if (rec.fim && data > rec.fim) break;
        if (data >= addMeses(ref, -1) && !existentes[rec.id + '|' + data]) {
          novos.push({
            id: 'tx-' + rec.id + '-' + data, tipo: rec.tipo, descricao: rec.descricao,
            categoriaId: rec.categoriaId, contaId: rec.contaId, contaDestinoId: null,
            valor: rec.valor, vencimento: data, status: 'pendente', pagoEm: null,
            forma: rec.forma || '', contato: rec.contato || '', obs: 'Recorrência automática',
            recorrenciaId: rec.id
          });
        }
        data = proximaData(data, rec.frequencia);
      }
    });
    return novos;
  }
  /* Parcelas: divide o total em N, resto de centavos na primeira. */
  function parcelas(total, n) {
    var base = Math.floor(total / n);
    var resto = total - base * n;
    var out = [];
    for (var i = 0; i < n; i++) out.push(base + (i === 0 ? resto : 0));
    return out;
  }

  var api = {
    parseData: parseData, fmtData: fmtData, hoje: hoje, addDias: addDias, addMeses: addMeses,
    mesDe: mesDe, parseValor: parseValor, fmtValor: fmtValor, saldoConta: saldoConta,
    saldoAtual: saldoAtual, pendentesAte: pendentesAte, previsao: previsao, vencidos: vencidos,
    resumoMes: resumoMes, fluxoMeses: fluxoMeses, porCategoria: porCategoria,
    proximaData: proximaData, gerarRecorrencias: gerarRecorrencias, parcelas: parcelas
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FluxoLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
