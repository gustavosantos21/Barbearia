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

## Pôr no ar, sem terminal

Leva uns 20 minutos. O melhor é fazer junto com o dono, no computador dele: a conta da Cloudflare e as chaves são dele, e o GitHub é de quem cuida do código.

### 1. Conta na Cloudflare (dono)

1. Criar a conta em <https://dash.cloudflare.com/sign-up> com o e-mail do dono e confirmar o e-mail. O plano é o gratuito.
2. Ligar a verificação em duas etapas, em **My Profile > Authentication**. Quem entra nessa conta consegue ler os dados dos clientes.

### 2. Permissão para publicar (dono)

1. Abrir [este link](https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22d1%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22account_settings%22%2C%22type%22%3A%22read%22%7D%5D&accountId=*&zoneId=all&name=barbearia-santos), que já traz as permissões marcadas: **Workers Scripts: Edit**, **D1: Edit** e **Account Settings: Read**.
2. Tocar em **Continue to summary** e em **Create Token**. Copiar o código, que só aparece uma vez.

Se as permissões não vierem marcadas, criar um **Custom token** com essas três.

### 3. Publicar (quem cuida do código)

1. No GitHub, abrir [o cadastro de segredos](https://github.com/gustavosantos21/Barbearia/settings/secrets/actions/new). Nome: `CLOUDFLARE_API_TOKEN`. Valor: o código copiado.
2. Abrir [Publicar o site](https://github.com/gustavosantos21/Barbearia/actions/workflows/publicar.yml) e tocar em **Run workflow**. Em alguns minutos, o endereço aparece no resumo da execução.

Isso cria o banco, monta as tabelas e envia o site. Nenhuma conta, preço ou agendamento da cópia de teste vai junto.

### 4. Chaves (dono)

Abrir o endereço do site. No lugar da página inicial aparece uma tela que cria as três chaves naquele aparelho e mostra onde colar cada uma na Cloudflare.

**Guardar o arquivo das chaves** no gerenciador de senhas do dono, ou impresso. Sem ele e sem a conta da Cloudflare, os dados dos clientes não podem mais ser lidos por ninguém. Ele também tem o `SETUP_TOKEN`, que recupera a senha do dono.

### 5. Abrir para os clientes (dono)

1. Em `/primeiro-acesso`, criar a conta do dono com o `SETUP_TOKEN`.
2. Em **Serviços**, salvar o preço e a duração reais de cada um. Em **Equipe**, incluir os barbeiros.

Até isso estar feito, o site mostra **Abre em breve**, esconde os preços fictícios e não aceita horário de cliente.

Depois: [Google Agenda](GOOGLE-AGENDA.md) e [login com o Google](LOGIN-GOOGLE.md). Os segredos deles entram no mesmo lugar das chaves: na Cloudflare, **Workers & Pages > barbearia-santos > Settings > Variables and Secrets**.

### Publicar uma versão nova

Tocar de novo em **Run workflow**. Os testes rodam antes, e se algo falhar o site que está no ar continua como está.

## Domínio próprio

É opcional e pode ficar para depois. O `.com.br` é registrado no [registro.br](https://registro.br), no CPF ou CNPJ do dono.

1. Na Cloudflare, incluir o domínio no plano gratuito. Ela mostra dois servidores de DNS.
2. No registro.br, trocar os servidores de DNS do domínio por esses dois.
3. Quando a Cloudflare avisar que o domínio está ativo, abrir **Workers & Pages > barbearia-santos > Settings > Domains & Routes** e incluir o domínio.

Contas, senhas e agendamentos continuam iguais. Quem criou o atalho com o endereço antigo precisa entrar de novo pelo novo, e o endereço de retorno do login com o Google precisa ser atualizado.

## Cópias de segurança

| Cópia | Onde fica | Serve para |
| --- | --- | --- |
| Automática | Na Cloudflare, 7 dias | Desfazer um erro recente |
| **Painel > Cópia**, um toque por semana | No Google Drive do dono | Perder a conta ou o banco |

O painel avisa o dono quando passa uma semana sem baixar a cópia, e cada download fica na auditoria. Nome, CPF, celular, e-mail e nascimento vão criptografados no arquivo. **A cópia e o arquivo das chaves devem ficar em lugares separados**, e os dois são necessários para recuperar os dados. Nunca coloque nenhum deles neste repositório, que é público.

Para recuperar, quem cuida do código segue as instruções no começo de `scripts/restaurar.mjs`.

## Trocar a chave de criptografia

Acrescente a nova no fim e mantenha a antiga: `v1:<antiga>,v2:<nova>`. O sistema grava com a última e lê com qualquer uma. A `HASH_KEY` não pode ser trocada: senhas e buscas dependem dela.
