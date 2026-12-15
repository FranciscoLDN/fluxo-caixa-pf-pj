const assert = require('assert');
const L = require('../logic.js');

assert.strictEqual(L.parseValor('1.234,56'), 123456);
assert.strictEqual(L.parseValor('R$ 50'), 5000);
assert.strictEqual(L.parseValor('1234.56'), 123456);
assert.strictEqual(L.parseValor(''), null);
assert.strictEqual(L.addMeses('2026-01-31', 1), '2026-02-28');
assert.strictEqual(L.addMeses('2026-12-15', 2), '2027-02-15');
assert.deepStrictEqual(L.parcelas(10000, 3), [3334, 3333, 3333]);

const perfil = {
  contas: [
    { id: 'banco', nome: 'Banco', saldoInicial: 100000 },
    { id: 'caixa', nome: 'Caixa', saldoInicial: 10000 }
  ],
  transacoes: [
    { id: '1', tipo: 'receita', valor: 500000, contaId: 'banco', status: 'pago', vencimento: '2026-12-05', categoriaId: 'salario' },
    { id: '2', tipo: 'despesa', valor: 150000, contaId: 'banco', status: 'pago', vencimento: '2026-12-10', categoriaId: 'moradia' },
    { id: '3', tipo: 'transferencia', valor: 20000, contaId: 'banco', contaDestinoId: 'caixa', status: 'pago', vencimento: '2026-12-11' },
    { id: '4', tipo: 'despesa', valor: 80000, contaId: 'banco', status: 'pendente', vencimento: '2026-12-20', categoriaId: 'moradia' },
    { id: '5', tipo: 'receita', valor: 30000, contaId: 'banco', status: 'pendente', vencimento: '2026-12-01', categoriaId: 'extra' },
    { id: '6', tipo: 'despesa', valor: 99900, contaId: 'banco', status: 'pendente', vencimento: '2027-03-01', categoriaId: 'moradia' }
  ],
  recorrencias: [
    { id: 'r1', ativa: true, tipo: 'despesa', descricao: 'Aluguel', valor: 150000, contaId: 'banco', categoriaId: 'moradia', frequencia: 'mensal', inicio: '2026-12-10' }
  ]
};
assert.strictEqual(L.saldoConta(perfil.contas[0], perfil.transacoes), 100000 + 500000 - 150000 - 20000);
assert.strictEqual(L.saldoConta(perfil.contas[1], perfil.transacoes), 30000);
assert.strictEqual(L.saldoAtual(perfil), 460000);
assert.strictEqual(L.previsao(perfil, 30, '2026-12-15'), 460000 + 30000 - 80000);
const v = L.vencidos(perfil, '2026-12-15');
assert.strictEqual(v.receber, 30000); assert.strictEqual(v.pagar, 0);
const r = L.resumoMes(perfil, '2026-12');
assert.strictEqual(r.resultadoRealizado, 350000);
assert.strictEqual(r.resultadoPrevisto, 350000 + 30000 - 80000);
const fluxo = L.fluxoMeses(perfil, 4, '2026-12-15');
assert.strictEqual(fluxo[0].saldoProjetado, 460000 + 30000 - 80000);
assert.strictEqual(fluxo[3].saldoProjetado, 410000 - 99900);
assert.deepStrictEqual(L.porCategoria(perfil, '2026-12', 'despesa')[0], { categoriaId: 'moradia', total: 230000 });

const novos = L.gerarRecorrencias(perfil, 3, '2026-12-15');
assert.ok(novos.length >= 3);
perfil.transacoes.push(...novos);
assert.strictEqual(L.gerarRecorrencias(perfil, 3, '2026-12-15').length, 0, 'idempotente');

console.log('logic.test.js: todos os testes passaram');
