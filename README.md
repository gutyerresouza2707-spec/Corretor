# CorretorPro v3

Abra index.html (o arquivo index (6).html também foi atualizado). Mantenha assets/ junto ao HTML. index.original.html preserva a versão anterior.

## Antes de usar com dados reais

1. Faça backup do banco pelo Supabase. O CSV antigo não inclui despesas e observações.
2. Execute database/migration-v3.sql no SQL Editor do projeto. O script adiciona campos, cria client_notes se estiver ausente e restringe o acesso às três tabelas por user_id; não cria nem apaga apólices.
3. Hospede index.html e assets/ juntos por HTTPS. Configure a mesma URL em Supabase > Authentication > URL Configuration para recuperação de senha.
4. Entre e confirme que o indicador apresenta Dados sincronizados. Uma migração ausente mantém operações na fila local; não apaga o cache.
5. Valide com duas contas de teste que cada uma só acessa seus dados. O projeto local não fornece acesso administrativo para aplicar ou verificar RLS.

## Alterações

- Recebimento confirmado separado da previsão, com pagamentos parciais, datas efetivas e histórico.
- Caixa contabiliza somente lançamentos confirmados. Apólices antigas recebidas sem data não ganham uma data inventada: exigem reconciliação no painel Financeiro.
- Fila de operações por conta, persistida antes do envio. Falhas preservam cache e avisam sobre sincronização pendente. A gravação usa upsert idempotente; registros existentes mantêm os identificadores.
- Clientes identificados pelo documento ou identificador próprio, seleção de cliente cadastrado e histórico de renovação separado da comissão. Sem documento, registros antigos são separados para evitar misturar homônimos.
- Dashboard com tarefas, comissões atrasadas e renovações próximas. Financeiro permite localizar todas as apólices para registrar recebimentos ou acompanhar renovação.
- Configurações de comissão fixa e nome nas mensagens. Metas e configurações são locais por conta e incluídas no backup; não sincronizam entre dispositivos.
- Backup JSON inclui apólices, recebimentos, clientes, despesas, observações, histórico, metas e configurações. A restauração só aceita backups da mesma conta, combina por identificador e exige confirmação. Exporte um backup antes de restaurar.
- CSV com escape de aspas e proteção contra fórmulas, textos escapados, diálogos acessíveis, foco de teclado, contraste melhorado e redução de animações.
- HTML, estilos, regras, persistência e interface separados em arquivos.

## Dados anteriores

As chaves locais cp_policies, cp_expenses e cp_goals da versão anterior não identificam o proprietário. Elas são preservadas, mas nunca importadas automaticamente para uma conta. A fonte normal de migração é o banco. Se houver dados exclusivamente locais, preserve index.original.html e o perfil do navegador antes de definir a conta correta para uma migração manual.

## Limites e validação

Não foi aplicado SQL nem foram alteradas contas ou dados reais. Não existe configuração de implantação neste diretório.
O navegador de testes não está disponível nesta sessão; a validação local cobre sintaxe e cenários de negócio com banco e armazenamento simulados, não substitui a conferência visual ou integração real.
Em edição simultânea da mesma apólice em dispositivos distintos, a última gravação prevalece; resolução de conflitos e auditoria no servidor exigem uma evolução adicional.

## Testes locais

Com Node.js instalado, execute: node tests/flows.mjs

Os testes usam armazenamento, DOM e Supabase simulados, sem enviar dados para o banco real.

## Ajustes pontuais de comissão e dashboard

- Apólices: status visual de comissão não recebida, parcialmente recebida, recebida ou cancelada. Recebimentos antigos sem data continuam identificados para reconciliação.
- No **Financeiro**, selecione comissões pendentes e use **Receber selecionadas**. Revise o total e informe a data efetiva; o lote quita somente o saldo restante, preservando os recebimentos anteriores. A seleção se restringe aos resultados visíveis e é limpa ao trocar de conta.
- O lote inteiro é persistido na fila local antes da atualização visual; erros no armazenamento não aplicam recebimentos. A sincronização no servidor continua por registro, com repetição idempotente.
- Dashboard: novo indicador de comissões recebidas, espaçamento e hierarquia refinados, mantendo as cores e fontes originais.
- Abra previa-ajustes.html para experimentar a interface com dados fictícios e armazenamento em memória; recarregar reinicia o exemplo. Não se conecta ao Supabase. Os gráficos e fontes usam os CDNs já adotados pelo projeto.

## Conferência da planilha mensal no Financeiro

Cole nomes (um por linha) ou linhas copiadas da planilha em **Clientes que pagaram** e clique em **Ler nomes e selecionar comissões**. A leitura local compara nomes completos ignorando acentos, maiúsculas e espaços; placa e CPF, quando presentes em colunas separadas, ajudam a identificar a apólice. Não usa correspondência aproximada.

Correspondências únicas são selecionadas para revisão. Homônimos ou várias apólices pendentes exigem escolha manual. Linhas repetidas não duplicam a seleção; comissões já recebidas, canceladas, antigas sem data e nomes não encontrados são sinalizados. Valores de outras colunas não são importados: a confirmação quita o saldo restante. Para recebimento parcial, registre o valor individualmente. Nenhum recebimento é gravado só pela leitura. Confirme em **Receber selecionadas**, conferindo os valores e a data efetiva.

A lista de comissões a receber e a leitura dos nomes no Financeiro usam o mês e ano selecionados, pela data de início da vigência. A lista também tem busca por nome ou placa. O Financeiro abre no mês vigente; para consultar outro período, altere os seletores. Os botões de seleção em lote foram removidos da aba Apólices.

## Aparência

Use **Modo claro / Modo escuro** no menu **Opções** do rodapé lateral ou na tela de entrada. A preferência é salva neste navegador (chave cp_color_theme), independentemente da conta, e aplicada antes da exibição da página. Os gráficos acompanham o tema. O tema escuro permanece como padrão.

As ferramentas Sincronizar, Exportar backup, Restaurar backup, Configurações e Modo claro/escuro ficam recolhidas no menu **Opções**, no rodapé da navegação lateral. O estado da sincronização aparece discretamente junto ao menu. No celular, abra a navegação pelo botão de menu.

## Próximas ações

As tarefas, comissões atrasadas, renovações próximas e o aviso de recebimentos antigos sem data ficam na aba **Próximas ações**, no menu lateral. O dashboard mantém os indicadores e gráficos, sem o bloco de tarefas.

## Financeiro: conciliação mensal

A aba mostra Já entrou (recebimentos confirmados pela data efetiva), Falta receber (saldo pendente dos seguros com início de vigência no mês selecionado), Já saiu (despesas pagas no período) e Saldo do mês (entradas menos despesas). Comissões pendentes não aumentam o saldo. A área principal reúne comissões e despesas, com a leitura dos nomes da planilha em um painel expansível junto à seleção. Entradas confirmadas mostra cada lançamento do mês, com acesso ao histórico. Relatórios de apoio ficam recolhidos e exibem orientação quando não há dados. O resumo global de prazos foi removido para evitar misturar períodos. Recebidos antigos sem data continuam preservados e fora do caixa até a conferência.

A lista de comissões, o indicador Falta receber e a leitura dos nomes usam validityStart para localizar os seguros do mês. A previsão de pagamento, frequentemente no mês seguinte, é apenas informativa. Entradas confirmadas e saldo continuam usando as datas efetivas dos recebimentos.
