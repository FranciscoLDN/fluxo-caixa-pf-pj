# Fluxo de Caixa PF e PJ

Sistema de fluxo de caixa **separado do ContemplaPro**, para pessoa física e pessoa
jurídica no mesmo aplicativo, com troca de perfil no topo. Cada perfil tem contas,
categorias, lançamentos, recorrências e relatórios próprios.

## O que tem

- **Início:** saldo atual, a receber/a pagar em 30 dias, previsão de 30/60/90 dias,
  resultado do mês, gráfico dos próximos 6 meses, vencimentos de 7 dias, metas e contas.
- **Lançamentos:** receita, despesa e transferência entre contas; vencimento, situação
  (pendente/pago com baixa), forma, cliente/fornecedor, parcelas mensais, recorrência,
  busca, filtros por mês/tipo/situação e paginação.
- **Contas:** banco, caixa, cartão e investimento, com saldo inicial e saldo atual.
- **Categorias:** separadas por perfil e tipo, com meta mensal opcional e gráfico do mês.
- **Recorrências:** semanal, quinzenal, mensal e anual; gera 12 meses sem duplicar.
- **Relatórios:** resumo/DRE simplificado do mês, categorias com percentual, fluxo de
  12 meses com saldo projetado, saldo por conta, CSV e impressão/PDF.
- **Backup:** exportar/importar JSON (PF + PJ), CSV por perfil, exemplos, apagar perfil.
- Botão **Ocultar valores** e instalação como aplicativo (PWA), funciona offline depois
  da primeira abertura.

## Regras de cálculo

- Saldo atual = saldo inicial das contas + receitas pagas − despesas pagas.
- Transferência move entre contas e não entra como receita/despesa.
- Previsão = saldo atual + pendentes a receber − pendentes a pagar até a data.
- Dinheiro guardado em centavos inteiros, sem erro de arredondamento.

## Acesso, dados e privacidade

Protegido por **usuário e senha**, criados pelo próprio usuário no primeiro acesso
em cada aparelho — nenhuma senha vai no pacote, no GitHub ou no chat. A senha nunca
é guardada nem enviada: fica só um hash PBKDF2-SHA-256 com sal aleatório (310 mil
iterações, WebCrypto) no aparelho. Troca de senha em **Backup e ajustes > Acesso**;
botão **Sair** no topo; trava sozinho após 15 minutos sem uso e ao fechar o
navegador; 5 tentativas erradas bloqueiam por 30 segundos.

Sem nuvem: os dados ficam **só no aparelho** (localStorage do navegador) e cada
aparelho tem seu próprio acesso e seus próprios dados — o login não sincroniza
entre celular e computador. Limpar os dados do navegador pode apagar tudo, e sem
servidor **não existe recuperação de senha**: exporte o backup em
**Backup e ajustes** com frequência (o backup não leva usuário nem senha) e, para
usar em outro aparelho, crie o acesso lá e importe o backup. Proteção real com o
mesmo usuário em vários aparelhos exigiria um servidor/banco depois.

## Publicar

É um site estático, sem build e sem banco de dados (o `vercel.json` já leva os
cabeçalhos de segurança):

1. No GitHub, criar um repositório novo (separado do ContemplaPro; sugestão de
   nome: `fluxo-caixa-pf-pj`), sem README inicial. Clonar pelo GitHub Desktop.
2. Copiar o **conteúdo** deste pacote (incluindo `vercel.json`) para dentro da
   pasta clonada — o conteúdo, não a pasta do pacote.
3. No GitHub Desktop, commit (ex.: `Fluxo de caixa PF PJ com login`) e
   **Push origin** (ou **Publish branch** na primeira vez).
4. Na Vercel: **Add New > Project**, importar esse repositório (se não aparecer,
   ajustar as permissões do GitHub App da Vercel para incluir o repositório novo),
   framework **Other**, sem comando de build, **Deploy**.
5. Conferir o endereço gerado antes de divulgar; não usar nome/link sem verificar
   se já existe e se abre este sistema.
6. Abrir o endereço publicado e **criar o usuário e a senha ali, no primeiro
   acesso** — nunca enviar a senha pelo chat nem colocar senha no código.

Versão: service worker `fluxo-caixa-2026-12-15-02-login`. Nenhum arquivo para deletar.
