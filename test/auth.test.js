const assert = require('assert');
const Auth = require('../auth.js');

(async () => {
  assert.strictEqual(Auth.normalizarUsuario('  Francisco '), 'francisco');
  assert.ok(Auth.validarUsuario('ab'));
  assert.strictEqual(Auth.validarUsuario('francisco'), '');
  assert.ok(Auth.validarSenha('curta'));
  assert.strictEqual(Auth.validarSenha('senha-segura'), '');

  const registro = await Auth.criarRegistro(' Francisco ', 'senha-segura-123');
  assert.strictEqual(registro.usuario, 'francisco');
  assert.strictEqual(registro.algoritmo, 'PBKDF2-SHA-256');
  assert.ok(registro.iteracoes >= 300000);
  assert.ok(!JSON.stringify(registro).includes('senha-segura-123'), 'senha não pode ficar no registro');

  assert.strictEqual(await Auth.verificar(registro, 'francisco', 'senha-segura-123'), true);
  assert.strictEqual(await Auth.verificar(registro, 'FRANCISCO', 'senha-segura-123'), true);
  assert.strictEqual(await Auth.verificar(registro, 'francisco', 'senha-errada'), false);
  assert.strictEqual(await Auth.verificar(registro, 'outro', 'senha-segura-123'), false);

  const outro = await Auth.criarRegistro('francisco', 'senha-segura-123');
  assert.notStrictEqual(outro.sal, registro.sal, 'sal aleatório a cada registro');
  assert.notStrictEqual(outro.hash, registro.hash);

  await assert.rejects(() => Auth.criarRegistro('ab', 'senha-segura-123'));
  await assert.rejects(() => Auth.criarRegistro('francisco', 'curta'));

  console.log('auth.test.js: todos os testes passaram');
})().catch((e) => { console.error(e); process.exit(1); });
