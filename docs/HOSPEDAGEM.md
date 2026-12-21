# Hospedagem

**Recomendação: Cloudflare, no plano gratuito.** Site, API e banco ficam no mesmo lugar por R$ 0 por mês. O único gasto opcional é o domínio próprio.

Preços conferidos em 21/12/2026.

| Opção | Custo | Observação |
| --- | --- | --- |
| **Cloudflare Workers + D1** | R$ 0 | [100 mil requisições por dia](https://developers.cloudflare.com/workers/platform/pricing/), [500 MB por banco](https://developers.cloudflare.com/d1/platform/limits) e volta no tempo de 7 dias |
| Cloudflare pago | US$ 5 por mês | Só se passar do limite. Não muda nada no código |
| Vercel gratuito | Não serve | [Os termos só permitem uso pessoal ou não comercial](https://vercel.com/terms) |
| Vercel Pro | [US$ 20 por pessoa, por mês](https://vercel.com/docs/plans/hobby) | Ainda precisa de um banco |
| Supabase gratuito | R$ 0 | [Pausa depois de 1 semana sem uso e não tem backup](https://supabase.com/pricing). O pago começa em US$ 25 por mês |

**Domínio:** dá para começar com o endereço grátis `barbearia-santos.<conta>.workers.dev`. Um `.com.br` custa [R$ 40 por ano](https://www.homehost.com.br/blog/dominio/registro-de-dominio-br/).

**Google Agenda:** [a API é gratuita](https://developers.google.com/calendar/quota) no volume de uma barbearia.

O plano gratuito também limita cada requisição a 10 ms de processamento. O sistema foi feito para caber nisso, mas a medição de verdade só existe depois de publicado: confira o gráfico **CPU time** no painel da Cloudflare na primeira semana.

## Passo a passo

A conta deve ser do dono da barbearia, com verificação em duas etapas ligada: quem entra nela consegue ler os dados dos clientes.

1. Criar uma conta em <https://dash.cloudflare.com/sign-up>.
2. No computador com o projeto:

   ```sh
   npm install
   npx wrangler login
   npx wrangler d1 create barbearia-santos
   ```

3. Copiar o `database_id` mostrado para o `wrangler.jsonc`.
4. Gerar as chaves e **guardar em um gerenciador de senhas**. Sem `ENCRYPTION_KEYS`, os dados dos clientes não podem mais ser lidos por ninguém. O `SETUP_TOKEN` também serve para o dono recuperar a conta se perder a senha, então só ele deve ter esse código.

   ```sh
   npm run chaves
   ```

5. Publicar e cadastrar cada valor, sem as aspas, quando o comando pedir:

   ```sh
   npm run publicar
   npx wrangler secret put ENCRYPTION_KEYS
   npx wrangler secret put HASH_KEY
   npx wrangler secret put SETUP_TOKEN
   ```

6. Abrir `/primeiro-acesso` no site e criar a conta do dono com o `SETUP_TOKEN`.
7. **Antes de divulgar o site**, trocar os preços em **Serviços**. Ele vem com valores fictícios (corte R$ 45, barba R$ 35, bigode R$ 15) e durações estimadas. O painel mostra um aviso até cada um ser salvo com o valor real. Em **Equipe**, incluir os barbeiros.
8. [Ligar o Google Agenda](GOOGLE-AGENDA.md).

Para publicar uma versão nova, basta `npm run publicar`.

## Backup

A Cloudflare permite voltar o banco para qualquer minuto dos últimos 7 dias. Para uma cópia fora dela, rode uma vez por semana:

```sh
npx wrangler d1 export barbearia-santos --remote --output backup.sql
```

Os dados pessoais continuam criptografados nesse arquivo. Guarde as chaves em outro lugar.

## Trocar a chave de criptografia

Acrescente a nova no fim e mantenha a antiga: `v1:<antiga>,v2:<nova>`. O sistema grava com a última e lê com qualquer uma. A `HASH_KEY` não pode ser trocada: senhas e buscas dependem dela.
