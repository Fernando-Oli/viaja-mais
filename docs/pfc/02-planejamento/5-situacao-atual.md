## 5 Situação Atual do Projeto

Em 01/12/2026, dia da entrega, o Viaja Mais está integrado na branch `main` e publicado no endereço da seção 4. O sistema tem 45 rotas de servidor e 24 migrations com 20 tabelas. A cada alteração, a esteira roda análise estática, verificação de tipos, 1.759 testes de unidade e de rota (98,45% das linhas de `lib/` e `app/api/`; as telas ficam com os testes ponta a ponta), 503 testes de isolamento com banco real e 304 testes ponta a ponta em computador e celular.

Funcionam, com rota de servidor e teste: autenticação e troca de senha; viagens, itinerário, reservas e lugares com avaliações; convite por e-mail; despesas com rateio, saldo por participante, transferências sugeridas e registro de pagamentos; gráfico de gastos por categoria; a rede social com perfil público ou privado, seguir, solicitações, pesquisa de pessoas, publicações com fotos e marcação, o feed com sugestões, curtidas e comentários; e a geração de roteiro por IA, que a pessoa revisa antes de virar viagem.

Não foram implementados: a compra de voos e hotéis, que existe apenas como tela de prévia com dados de exemplo; a exclusão de conta; e a conversão entre moedas na tela. A central de notificações mostra só solicitações de seguir. A pesquisa primária com usuários e a revisão do protótipo frente às telas não foram realizadas.

Dos 140 requisitos do catálogo, 91 estão marcados no código e 95 têm teste ligado. Fora desta entrega, está em andamento na branch `develop` a migração para um backend separado, tratada como evolução na seção 20.5.
