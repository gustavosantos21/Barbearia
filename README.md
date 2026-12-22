# Barbearia Santos

Agendamento online de corte, barba e bigode, com painel para os barbeiros, fechamento e auditoria para o dono.

## O que faz

- **Cliente:** cria conta, escolhe serviços, barbeiro e horário, remarca, cancela, baixa os próprios dados e exclui a conta.
- **Barbeiro:** administra a própria parte. Veja a tabela abaixo.
- **Dono:** acesso mestre, altera tudo.
- **Agenda da semana:** o painel abre na semana, de segunda a domingo, com os dias sem expediente marcados como folga.
- **Assinaturas (Club Santos):** o dono registra a mensalidade recebida e o cliente corta à vontade por um mês. O que está no plano sai por R$ 0 no encerramento, e o resto é cobrado.
- **Entrar com o Google:** opcional. [Como ligar](docs/LOGIN-GOOGLE.md).
- **Lembrete no WhatsApp:** opcional, um dia antes, só para quem autorizou. [Custo e como ligar](docs/LEMBRETES.md).
- **Google Agenda:** cada horário vai para a agenda do barbeiro escolhido. Compromisso pessoal marcado lá fecha o horário no site.

## Quem pode o quê

| | Barbeiro | Dono |
| --- | --- | --- |
| Agenda, encaixe, encerrar, mover e cancelar | Só a dele | De todos |
| Horário de trabalho, pausas, folgas e Google Agenda | Só os dele | De todos, e fecha a barbearia toda |
| Fechamento e planilha | Só o dele | De todos |
| Corrigir atendimento encerrado | Só o dele e no mesmo dia, com motivo | Qualquer dia, com motivo |
| Reabrir atendimento encerrado ou cancelado | Não | Sim, com motivo |
| Preços, serviços e planos | Não | Sim |
| Registrar ou estornar pagamento de assinatura | Não. Só vê se o cliente está em dia | Sim |
| Cadastro de clientes, CPF e links de senha | Não. Vê nome e celular na agenda | Sim |
| Incluir ou desativar barbeiro, trocar o acesso dele | Não | Sim |
| Ver a auditoria | Não | Sim |
| Baixar a cópia de segurança | Não | Sim |
| Alterar a auditoria | Não | Não |

Se o dono perder a senha, ele entra em `/primeiro-acesso`, escolhe **Já tenho conta e perdi a senha** e usa o `SETUP_TOKEN`. Por isso o código precisa ficar guardado, e só com ele.

## Atalho no celular

Na primeira visita pelo celular, o site mostra um passo a passo animado para pôr o atalho na Tela de Início. O caminho muda conforme o navegador: Safari (até o 18, 26, 27 em diante), Chrome, Samsung Internet e o de dentro do Instagram, em `src/components/Shortcut.tsx`. Quando o Android oferece a instalação, um botão resolve sem passo a passo. Para rever ou mandar para um cliente, use o endereço do site com `/?atalho` no fim.

## Testar no computador, sem terminal

1. [Baixe o projeto](https://github.com/gustavosantos21/Barbearia/archive/refs/heads/claude/project-thread-okrpd0.zip) e extraia o arquivo (botão direito, **Extrair tudo**).
2. Abra a pasta extraída e dê dois cliques em `Abrir no Windows.cmd`. Na primeira vez ele baixa o que precisa, sem instalar nada no Windows.
3. O navegador abre em `http://localhost:8787`. Feche a janela preta para parar.

Com o site aberto, `node scripts/contas-teste.mjs` cria um dono, um barbeiro e um cliente de teste. As senhas são sorteadas e ficam em `contas-de-teste.txt`, na mesma pasta do banco.

O banco e as chaves de teste ficam na pasta `.barbearia-santos` do seu usuário, então continuam lá quando você baixa uma versão nova. Apague essa pasta para começar do zero. Use só dados inventados: esta cópia é para teste.

### Mostrar o site para alguém

`Abrir demonstracao.cmd` abre outra cópia, em `http://localhost:8788`, com uma barbearia inventada em uso: três barbeiros, clientes, seis semanas de atendimentos, assinaturas em dia e vencidas. As contas de teste e as senhas são as mesmas. Os dados são refeitos uma vez por dia, para a semana mostrada ser a atual, e a cópia de teste não muda. Para apagar, feche a janela preta e exclua a pasta `demonstracao`, dentro de `.barbearia-santos`.

## Rodar no computador para programar

Precisa do Node 22.19 ou mais novo.

```sh
npm install
npm run chaves > .dev.vars
npm run dev
```

Abra `http://localhost:8787/primeiro-acesso` e use o `SETUP_TOKEN` que está no `.dev.vars` para criar a conta do dono. Depois inclua um barbeiro em **Equipe** e troque os preços fictícios em **Serviços**.

`npm test` roda os testes e `npm run check` confere os tipos.

## Pôr no ar

- [Hospedagem: custos e passo a passo](docs/HOSPEDAGEM.md)
- [Ligar o Google Agenda](docs/GOOGLE-AGENDA.md)
- [Ligar o login com o Google](docs/LOGIN-GOOGLE.md)
- [Ligar o lembrete no WhatsApp](docs/LEMBRETES.md)

## Como os dados são protegidos

| Dado | Como fica no banco |
| --- | --- |
| Nome, e-mail, celular, CPF, nascimento | AES-256-GCM, com chave fora do banco |
| Busca por CPF, e-mail e celular | HMAC-SHA-256, só acha o valor exato |
| Senha | PBKDF2 com 600 mil rodadas no aparelho, depois sal e segredo no servidor |
| Sessão | Só o hash do código. O cookie não é acessível por JavaScript |

O dono vê o CPF mascarado. Abrir o CPF completo gera um registro na auditoria.

O limite disso: a criptografia protege contra vazamento do banco e de cópias dele. Quem tiver acesso à conta da Cloudflare tem as chaves e consegue ler os dados, então essa conta precisa de verificação em duas etapas.

## Como a auditoria funciona

- Cada mudança é gravada junto com o seu registro, na mesma transação.
- O banco recusa alterar ou apagar registros de auditoria e serviços prestados.
- Cada registro leva um selo calculado a partir do anterior. **Conferir registros** refaz a conta e aponta onde algo foi mexido. A conferência não percebe se alguém com acesso ao banco apagar os registros mais recentes, do fim da lista.
- O fechamento destaca serviço feito diferente do marcado, valor fora da tabela, cancelamento pela equipe e atendimento sem encerrar.

## Como a assinatura funciona

- Cada pagamento libera um período de um mês, gravado em `plan_payments`. O cliente está em dia enquanto houver um período valendo na data do atendimento.
- Pagar antes de vencer emenda no período atual. Pagar atrasado começa no dia do pagamento, ou na data que o dono informar.
- Pagamento errado é estornado com motivo, nunca apagado. Não há cobrança automática nem renovação sozinha.
- Para receber pelo site no futuro, o serviço de pagamento só precisa incluir uma linha em `plan_payments`. O resto do sistema já lê de lá.

## Código

- `worker/`: API (Hono em Cloudflare Workers). Regras em `booking.ts`, auditoria em `audit.ts`, criptografia em `crypto.ts`, Google em `calendar.ts`, lembretes em `reminders.ts`. Prazos e limites em `config.ts`.
- `src/`: telas em React com Motion. O poste 3D (three.js) fica em `lib/pole3d.ts` e a troca de tela em `lib/wipe.ts`.
- `migrations/`: banco D1 (SQLite).
