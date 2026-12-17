# Histórico de alterações — Corretor Pro

**Registro atualizado em 15/10/2026**

Esta nota reúne o trabalho realizado no Corretor Pro, as escolhas de funcionamento e o estado conhecido ao final da conversa.

## Aplicação e interface

- Organizada a aplicação na versão 3, com HTML, estilos, regras de negócio, persistência e melhorias de interface em arquivos separados. A estrutura de produção usa index.html junto da pasta assets/.
- Preservada a versão anterior em index.original.html; mantido também o arquivo index (6).html como cópia da entrada.
- Mantidos o nome, as cores roxas, as fontes e os componentes que identificam o Corretor Pro.
- Refinado o dashboard para apresentar os principais indicadores, incluindo comissões recebidas, com hierarquia e espaçamento melhores. O bloco comprido de tarefas foi retirado do dashboard e transferido para a aba Próximas ações.
- Criada a aba Próximas ações para reunir renovações, retornos, comissões atrasadas e o alerta de registros antigos que precisam de conferência.
- Adicionado o modo claro, além do escuro. A preferência fica salva no navegador e pode ser trocada pelo menu Opções, no rodapé da barra lateral. Sincronização, configurações e backup também ficam nesse menu recolhível.

## Comissões e financeiro

- A lista de apólices mostra se a comissão está não recebida, parcialmente recebida, recebida ou cancelada. Comissões antigas marcadas como recebidas sem data continuam sinalizadas para reconciliação.
- No Financeiro, foram adicionados seleção individual, Selecionar todas nos resultados e recebimento em lote. Antes de gravar, o sistema mostra o total e pede a data efetiva. O lote registra o saldo que falta e preserva os recebimentos parciais anteriores.
- A caixa de texto aceita nomes ou linhas copiadas da planilha mensal. A leitura ignora diferenças de maiúsculas, acentos e espaços; pode usar placa ou CPF para ajudar a identificar a apólice. Nomes repetidos não duplicam pagamentos. Correspondências ambíguas e nomes não encontrados são apresentados para revisão. Ler a planilha, por si só, não confirma pagamentos. O valor é o saldo pendente; para pagamentos parciais, permanece disponível o registro individual.
- A seleção e a leitura da planilha foram corrigidas para considerar seguros com início de vigência no mês e ano selecionados, mesmo quando a previsão da comissão cai no mês seguinte. O valor recebido no caixa continua sendo contabilizado pela data efetiva registrada.
- O Financeiro foi reorganizado para explicar quatro indicadores: Já entrou (recebimentos confirmados no período), Falta receber (comissões pendentes dos seguros iniciados no período), Já saiu (despesas pagas no período) e Saldo do mês (entradas menos despesas). O saldo não inclui comissão prevista que ainda não foi confirmada.
- Foi acrescentado um extrato de entradas confirmadas por data, com acesso ao histórico dos recebimentos. A leitura da planilha passou a ficar em um painel expansível. Os relatórios gráficos de apoio ficam recolhidos e mostram uma orientação quando ainda não há dados.
- Registros anteriores marcados como recebidos, mas sem datas efetivas, não ganham datas inventadas nem entram no caixa até serem conferidos.

## Dados, sincronização e segurança

- A persistência foi organizada com cache por conta e fila local de operações antes da sincronização. As gravações de apólice usam identificadores existentes e comportamento idempotente.
- Foi preparado o backup completo em JSON e a validação de restauração para a mesma conta, com conferência antes de mesclar registros. As exportações CSV protegem contra fórmulas e escapam aspas.
- Foram incluídos campos de recebimentos e renovação, clientes com identidade por documento/identificador, histórico, despesas e observações.
- A migração do banco foi corrigida para criar client_notes quando essa tabela não existia, antes de aplicar as políticas de acesso.
- O usuário consultou o esquema existente, salvou exportações de apólices e despesas e executou a migração corrigida no SQL Editor do Supabase. A captura mostrou “Success. No rows returned”, resultado esperado para esse script.
- A migração configura RLS para restringir os registros ao usuário responsável. As apólices e despesas existentes não são apagadas pelo script.
- O teste final de isolamento com duas contas e a confirmação de uso integrado após a migração não foram observados diretamente nesta conversa. O usuário foi orientado a conferir os dados e o indicador Dados sincronizados no site publicado.

## GitHub Pages e publicação

- Foi indicado enviar index.html e a pasta assets inteira para a raiz da branch main do repositório gutyerresouza2707-spec/Corretor. As prévias com dados de demonstração não fazem parte da publicação.
- O usuário mostrou o repositório e uma execução verde do fluxo pages build and deployment, confirmando que uma atualização foi publicada pelo GitHub Pages.
- Depois desse primeiro envio, foram feitas outras revisões: nova aba de ações, nova organização do Financeiro e ajuste do filtro de comissões para o mês dos seguros. O usuário relatou que a correção mais recente ficou boa; não há captura do commit mais recente nesta nota. Para garantir que a versão registrada aqui esteja no site, confira os arquivos atuais da branch main ou envie novamente index.html e assets/ e aguarde a execução verde.

## Prévia e validação

- previa-v3.html e previa-ajustes.html são demonstrações locais e usam dados fictícios. A prévia atualizada foi preparada para abrir no Financeiro, mas não deve ser enviada como o site real.
- A suíte local chegou a 40 cenários aprovados, incluindo recebimentos parciais, lotes, falhas de armazenamento, isolamento da seleção por conta, identificação de nomes da planilha, período pela data de início da vigência e conciliação por data efetiva.
- A validação usa armazenamento, DOM e Supabase simulados. Ela não substitui os testes no projeto Supabase nem uma conferência visual completa da versão já publicada.

## Próximas conferências recomendadas

1. Abrir o GitHub Pages atualizado com recarga forçada (Ctrl + F5) e confirmar que os seguros iniciados no mês aparecem em Financeiro → Comissões do período.
2. Confirmar que um recebimento de teste com data efetiva aparece em Entradas confirmadas e altera Já entrou e Saldo do mês.
3. Confirmar o estado Dados sincronizados e, quando possível, testar com duas contas que cada usuário só vê os próprios registros.
4. Conferir as apólices antigas sem data real de recebimento antes de contabilizá-las como entradas.
