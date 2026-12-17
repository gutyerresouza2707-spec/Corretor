-- CorretorPro v3: execute no SQL Editor do projeto correto, após backup.
-- Preserva apólices e despesas existentes; cria a tabela de observações se estiver ausente.
-- Não altera identificadores nem inventa datas de recebimento.
BEGIN;
CREATE TABLE IF NOT EXISTS public.client_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_name text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_at bigint NOT NULL DEFAULT ((extract(epoch FROM now()) * 1000)::bigint),
  updated_at bigint NOT NULL DEFAULT ((extract(epoch FROM now()) * 1000)::bigint)
);
ALTER TABLE public.policies ADD COLUMN IF NOT EXISTS client_id text;
ALTER TABLE public.policies ADD COLUMN IF NOT EXISTS receipts jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.policies ADD COLUMN IF NOT EXISTS expected_receipt_date date;
ALTER TABLE public.policies ADD COLUMN IF NOT EXISTS renewal jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.client_notes ADD COLUMN IF NOT EXISTS client_id text;
CREATE INDEX IF NOT EXISTS cp_policies_user_start ON public.policies(user_id,validity_start);
CREATE INDEX IF NOT EXISTS cp_expenses_user_date ON public.expenses(user_id,date);
CREATE INDEX IF NOT EXISTS cp_notes_user_client ON public.client_notes(user_id,client_id);
-- Documentos iguais na mesma conta usam a mesma identidade; sem documento,
-- cada apólice recebe uma identidade própria para não misturar homônimos.
UPDATE public.policies SET client_id = CASE
  WHEN regexp_replace(coalesce(cpf,''),'[^0-9]','','g') <> ''
    THEN 'doc:' || regexp_replace(cpf,'[^0-9]','','g')
  ELSE 'policy:' || id::text END WHERE client_id IS NULL;
-- Observações antigas só são associadas quando o nome aponta para uma identidade única.
UPDATE public.client_notes n SET client_id = matched.client_id
FROM (SELECT user_id,client_name,min(client_id) AS client_id FROM public.policies
      GROUP BY user_id,client_name HAVING count(DISTINCT client_id)=1) matched
WHERE n.user_id=matched.user_id AND n.client_name=matched.client_name AND n.client_id IS NULL;
-- Política restritiva protege inclusive quando já houver uma política permissiva antiga.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['policies','expenses','client_notes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS cp_owner_guard ON public.%I',t);
    EXECUTE format('CREATE POLICY cp_owner_guard ON public.%I AS RESTRICTIVE FOR ALL TO public USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)',t);
    EXECUTE format('DROP POLICY IF EXISTS cp_owner_access ON public.%I',t);
    EXECUTE format('CREATE POLICY cp_owner_access ON public.%I FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)',t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_notes TO authenticated;
COMMIT;
-- Validação: com duas contas de teste, cada uma deve ler/alterar apenas seus próprios registros.
-- Recuperação de senha: cadastre a URL HTTPS do site em Authentication > URL Configuration.
