# Entrega — Fluxo de Caixa PF e PJ (2026-12-15)

Sistema novo e **separado do ContemplaPro**, pedido com os dois perfis e troca no
próprio sistema. App local instalável (PWA), protegido por usuário e senha criados no primeiro
acesso, sem nuvem, sem SQL e sem Edge Function. **Publicação aprovada pelo
Francisco**; pacote pronto para ele publicar (repo novo + Vercel).

## Pronto

- Troca **Pessoa física / Pessoa jurídica** no topo; perfis totalmente separados
  (contas, categorias, lançamentos, recorrências e relatórios).
- Receitas, despesas e transferências; baixa de pendentes; vencidos com alerta.
- Contas (banco/caixa/cartão/investimento) com saldo inicial e atual.
- Categorias por perfil com meta mensal opcional e alerta de estouro.
- Parcelas mensais e recorrências (semanal/quinzenal/mensal/anual) gerando
  12 meses sem duplicar.
- Previsão de 30/60/90 dias, fluxo de 6 e 12 meses com saldo projetado.
- Relatórios: resumo/DRE simplificado, categorias, saldo por conta, CSV, imprimir/PDF.
- Backup JSON (PF + PJ), importação, CSV, exemplos, apagar perfil/tudo.
- Ocultar valores, instalação no celular/tablet/computador, offline após 1ª abertura.
- **Usuário e senha** (2026-12-15): primeiro acesso cria o acesso no aparelho;
  senha só como hash PBKDF2-SHA-256 com sal (310 mil iterações), nunca guardada
  nem enviada; nenhuma senha no pacote/GitHub/chat. Sair no topo, troca de senha
  em Backup e ajustes, trava após 15 min sem uso/fechar o navegador, bloqueio de
  30 s após 5 tentativas erradas. Backup não leva credenciais.
- **Código de recuperação** (2026-12-15, pedido do Francisco depois de publicar
  e criar o acesso sem código): mostrado **uma única vez** na criação do acesso
  (copiar, baixar `.txt`, confirmar que guardou para entrar); **Esqueci minha
  senha** na tela de entrada cria senha nova com o código e gera um código novo
  (o usado deixa de valer); só o hash do código fica no aparelho. Acesso antigo
  sem código: aviso no Início e geração em Backup e ajustes > Acesso (senha
  atual exigida; gerar novo invalida o anterior; trocar a senha mantém o código).
- **Backup do dia**: aviso no Início enquanto o backup do dia não for exportado,
  com botão de exportar na hora; data do último backup em Backup e ajustes.
  Rotina: backup ao final do dia; se perder tudo, novo acesso pelo mesmo link +
  importar o backup.

## Verificação

- `node test/logic.test.js` — cálculos, previsão, vencidos, categorias,
  recorrência idempotente e parcelas: passaram.
- `node test/auth.test.js` — hash sem senha no registro, senha certa/errada,
  usuário errado, sal aleatório, validações; código de recuperação (formato, sem
  código no registro, certo/errado, minúsculas), esqueci a senha com código
  (senha nova vale, antiga e código usado não), acesso antigo gerando código:
  passaram.
- Servido localmente: todas as páginas/arquivos responderam 200.
- Navegador de teste: tela inicial renderizou; troca para PJ, lançamento de
  receita paga de R$ 1.000,00 salvou só no PJ (PF intacto) e o saldo apareceu
  na tela.

## Para publicar (aprovado)

O Francisco já publicou a versão com login (2026-12-15) e criou o acesso dele
sem código. Esta atualização entra do mesmo jeito: copiar o **conteúdo** do
pacote sobre a pasta clonada de `fluxo-caixa-pf-pj` → commit
`Codigo de recuperacao e backup do dia` → **Push origin** → Vercel Ready →
Ctrl+Shift+R. Ao entrar, o Início avisa que o acesso não tem código: gerar em
**Backup e ajustes > Acesso > Código de recuperação** e guardar o código
mostrado. Nenhum arquivo para deletar; sem SQL.

Repositório novo separado (sugestão: `fluxo-caixa-pf-pj`) → copiar o **conteúdo**
do pacote (incluindo `vercel.json`) sobre a pasta clonada → commit
`Fluxo de caixa PF PJ com login` → **Push origin** → Vercel: Add New > Project,
importar o repo (framework Other, sem build) → Deploy → conferir o endereço
gerado → abrir e criar usuário e senha no primeiro acesso, direto no site.
Passo a passo no README. Nenhuma credencial pelo chat.

Ressalva honesta: site estático, sem servidor — acesso e dados são por aparelho,
sem sincronização. A recuperação é pelo código guardado pela pessoa (sem
e-mail); sem senha e sem código, só resta criar outro acesso e importar o
backup do dia. Mesmo usuário em vários aparelhos exigiria servidor/banco numa
etapa futura.

Versão: service worker `fluxo-caixa-2026-12-15-03-codigo-recuperacao`. Nenhum arquivo para deletar.
