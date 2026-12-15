/* Fluxo de Caixa PF e PJ — proteção local com usuário e senha.
   A senha nunca é guardada: só um hash PBKDF2-SHA-256 com sal aleatório,
   calculado no aparelho (WebCrypto). Sem servidor e sem envio da senha. */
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

  var api = { ITERACOES: ITERACOES, normalizarUsuario: normalizarUsuario,
    validarUsuario: validarUsuario, validarSenha: validarSenha,
    criarRegistro: criarRegistro, verificar: verificar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FluxoAuth = api;
})(typeof window !== 'undefined' ? window : globalThis);
