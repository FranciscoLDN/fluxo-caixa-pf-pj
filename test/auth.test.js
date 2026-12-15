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

  /* código de recuperação */
  const acesso = await Auth.criarAcesso('maria', 'senha-da-maria-1');
  assert.match(acesso.codigoRecuperacao, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  assert.ok(!JSON.stringify(acesso.registro).includes(acesso.codigoRecuperacao), 'código não pode ficar no registro');
  assert.ok(!JSON.stringify(acesso.registro).includes(Auth.normalizarCodigo(acesso.codigoRecuperacao)));
  assert.strictEqual(await Auth.verificarCodigo(acesso.registro, 'maria', acesso.codigoRecuperacao), true);
  assert.strictEqual(await Auth.verificarCodigo(acesso.registro, 'maria', acesso.codigoRecuperacao.toLowerCase().replace(/-/g, ' ')), true, 'aceita minúsculas e espaços');
  assert.strictEqual(await Auth.verificarCodigo(acesso.registro, 'maria', 'AAAA-AAAA-AAAA-AAAA'), false);
  assert.strictEqual(await Auth.verificarCodigo(acesso.registro, 'outra', acesso.codigoRecuperacao), false);

  /* esqueci minha senha: código certo cria senha nova e troca o código */
  const redefinido = await Auth.redefinirSenhaComCodigo(acesso.registro, 'maria', acesso.codigoRecuperacao, 'senha-nova-456');
  assert.ok(redefinido && redefinido.codigoRecuperacao !== acesso.codigoRecuperacao);
  assert.strictEqual(await Auth.verificar(redefinido.registro, 'maria', 'senha-nova-456'), true);
  assert.strictEqual(await Auth.verificar(redefinido.registro, 'maria', 'senha-da-maria-1'), false);
  assert.strictEqual(await Auth.verificarCodigo(redefinido.registro, 'maria', acesso.codigoRecuperacao), false, 'código usado não serve de novo');
  assert.strictEqual(await Auth.verificarCodigo(redefinido.registro, 'maria', redefinido.codigoRecuperacao), true);
  assert.strictEqual(await Auth.redefinirSenhaComCodigo(redefinido.registro, 'maria', 'AAAA-AAAA-AAAA-AAAA', 'outra-senha-789'), null);
  await assert.rejects(() => Auth.redefinirSenhaComCodigo(redefinido.registro, 'maria', redefinido.codigoRecuperacao, 'curta'));

  /* acesso antigo, criado antes do código: gera código sem trocar a senha */
  const antigo = await Auth.criarRegistro('francisco', 'senha-antiga-123');
  assert.strictEqual(antigo.recuperacao, undefined);
  assert.strictEqual(await Auth.verificarCodigo(antigo, 'francisco', 'AAAA-AAAA-AAAA-AAAA'), false);
  const comCodigo = await Auth.gerarNovoCodigo(antigo);
  assert.strictEqual(await Auth.verificar(comCodigo.registro, 'francisco', 'senha-antiga-123'), true);
  assert.strictEqual(await Auth.verificarCodigo(comCodigo.registro, 'francisco', comCodigo.codigoRecuperacao), true);
  const trocado = await Auth.gerarNovoCodigo(comCodigo.registro);
  assert.strictEqual(await Auth.verificarCodigo(trocado.registro, 'francisco', comCodigo.codigoRecuperacao), false, 'gerar novo invalida o anterior');

  console.log('auth.test.js: todos os testes passaram');
})().catch((e) => { console.error(e); process.exit(1); });
