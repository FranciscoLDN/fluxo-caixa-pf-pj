/* Fluxo de Caixa PF e PJ — proteção local com usuário e senha.
   A senha e o código de recuperação nunca são guardados: só hashes
   PBKDF2-SHA-256 com sal aleatório, calculados no aparelho (WebCrypto).
   Sem servidor e sem envio da senha ou do código. */
(function (global) {
  'use strict';
  var ITERACOES = 310000;

  function normalizarUsuario(u) {
    return String(u == null ? '' : u).trim().toLowerCase();
  }
  function validarUsuario(u) {
    var n = normalizarUsuario(u);
    if (n.length < 3) return 'O usuário precisa ter pelo menos 3 caracteres.';
    if (n.length > 60) return 'O usuário pode ter no máximo 60 caracteres.';
    return '';
  }
  function validarSenha(s) {
    s = String(s == null ? '' : s);
    if (s.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
    if (s.length > 200) return 'A senha pode ter no máximo 200 caracteres.';
    return '';
  }
  function paraBase64(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function deBase64(texto) {
    var bin = atob(texto), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  function iguais(a, b) { /* comparação em tempo constante */
    if (a.length !== b.length) return false;
    var dif = 0;
    for (var i = 0; i < a.length; i++) dif |= a[i] ^ b[i];
    return dif === 0;
  }
  function derivar(senha, sal, iteracoes) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(String(senha)), 'PBKDF2', false, ['deriveBits'])
      .then(function (chave) {
        return crypto.subtle.deriveBits(
          { name: 'PBKDF2', salt: sal, iterations: iteracoes, hash: 'SHA-256' }, chave, 256);
      })
      .then(function (bits) { return new Uint8Array(bits); });
  }
  function criarRegistro(usuario, senha) {
    var erro = validarUsuario(usuario) || validarSenha(senha);
    if (erro) return Promise.reject(new Error(erro));
    var sal = crypto.getRandomValues(new Uint8Array(16));
    return derivar(senha, sal, ITERACOES).then(function (hash) {
      return {
        usuario: normalizarUsuario(usuario),
        algoritmo: 'PBKDF2-SHA-256',
        iteracoes: ITERACOES,
        sal: paraBase64(sal),
        hash: paraBase64(hash),
        criadoEm: new Date().toISOString()
      };
    });
  }
  function verificar(registro, usuario, senha) {
    if (!registro || normalizarUsuario(usuario) !== registro.usuario) {
      /* deriva mesmo assim para não revelar se o usuário existe pelo tempo */
      return derivar(senha || '', new Uint8Array(16), ITERACOES).then(function () { return false; });
    }
    return derivar(senha, deBase64(registro.sal), registro.iteracoes || ITERACOES)
      .then(function (hash) { return iguais(hash, deBase64(registro.hash)); });
  }

  /* Código de recuperação: mostrado uma única vez na criação do acesso (ou ao
     gerar um novo). No aparelho fica só o hash dele, igual à senha. Serve para
     criar uma senha nova em "Esqueci minha senha" sem servidor/e-mail. */
  var ALFABETO_CODIGO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; /* 32 letras/números sem ambíguos (sem I, O, 0, 1) */
  function gerarCodigoRecuperacao() {
    var bytes = crypto.getRandomValues(new Uint8Array(16)), partes = [];
    for (var i = 0; i < 16; i += 4) {
      var parte = '';
      for (var j = 0; j < 4; j++) parte += ALFABETO_CODIGO[bytes[i + j] % 32];
      partes.push(parte);
    }
    return partes.join('-');
  }
  function normalizarCodigo(codigo) {
    return String(codigo == null ? '' : codigo).toUpperCase().replace(/[^A-Z0-9]/g, '');
  }
  function hashCodigo(codigo) {
    var sal = crypto.getRandomValues(new Uint8Array(16));
    return derivar(normalizarCodigo(codigo), sal, ITERACOES).then(function (hash) {
      return { algoritmo: 'PBKDF2-SHA-256', iteracoes: ITERACOES,
        sal: paraBase64(sal), hash: paraBase64(hash), criadoEm: new Date().toISOString() };
    });
  }
  /* Cria o acesso já com código de recuperação. Devolve { registro, codigoRecuperacao }:
     o código em texto só existe neste retorno, para ser mostrado uma vez. */
  function criarAcesso(usuario, senha) {
    var codigo = gerarCodigoRecuperacao();
    return criarRegistro(usuario, senha).then(function (registro) {
      return hashCodigo(codigo).then(function (recuperacao) {
        registro.recuperacao = recuperacao;
        return { registro: registro, codigoRecuperacao: codigo };
      });
    });
  }
  /* Gera (ou troca) o código de um acesso que já existe — ex.: acesso criado
     antes desta função, ou código perdido com a pessoa ainda logada.
     O código antigo deixa de valer. Devolve { registro, codigoRecuperacao }. */
  function gerarNovoCodigo(registro) {
    if (!registro) return Promise.reject(new Error('Nenhum acesso neste aparelho.'));
    var codigo = gerarCodigoRecuperacao();
    return hashCodigo(codigo).then(function (recuperacao) {
      var novo = Object.assign({}, registro, { recuperacao: recuperacao });
      return { registro: novo, codigoRecuperacao: codigo };
    });
  }
  function verificarCodigo(registro, usuario, codigo) {
    if (!registro || !registro.recuperacao || normalizarUsuario(usuario) !== registro.usuario) {
      return derivar(normalizarCodigo(codigo), new Uint8Array(16), ITERACOES).then(function () { return false; });
    }
    return derivar(normalizarCodigo(codigo), deBase64(registro.recuperacao.sal),
      registro.recuperacao.iteracoes || ITERACOES)
      .then(function (hash) { return iguais(hash, deBase64(registro.recuperacao.hash)); });
  }
  /* Esqueci minha senha: código certo + senha nova. O código usado é trocado
     por um novo (mostrado uma vez), para o antigo não servir de novo. */
  function redefinirSenhaComCodigo(registro, usuario, codigo, novaSenha) {
    var erro = validarSenha(novaSenha);
    if (erro) return Promise.reject(new Error(erro));
    return verificarCodigo(registro, usuario, codigo).then(function (ok) {
      if (!ok) return null;
      return criarAcesso(registro.usuario, novaSenha);
    });
  }

  var api = { ITERACOES: ITERACOES, normalizarUsuario: normalizarUsuario,
    validarUsuario: validarUsuario, validarSenha: validarSenha,
    criarRegistro: criarRegistro, verificar: verificar,
    gerarCodigoRecuperacao: gerarCodigoRecuperacao, normalizarCodigo: normalizarCodigo,
    criarAcesso: criarAcesso, gerarNovoCodigo: gerarNovoCodigo,
    verificarCodigo: verificarCodigo, redefinirSenhaComCodigo: redefinirSenhaComCodigo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FluxoAuth = api;
})(typeof window !== 'undefined' ? window : globalThis);
