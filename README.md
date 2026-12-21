# Barbearia Santos

Agendamento online de corte, barba e bigode, com painel para os barbeiros, fechamento e auditoria para o dono.

## O que faz

- **Cliente:** cria conta, escolhe serviços, barbeiro e horário, remarca, cancela, baixa os próprios dados e exclui a conta.
- **Barbeiro:** vê a agenda do dia, inclui encaixe, encerra o atendimento e passa clientes para outro barbeiro.
- **Dono:** faz tudo isso para a equipe toda, define preços, horários e folgas, confere o fechamento e a auditoria.
- **Google Agenda:** cada horário vai para a agenda do barbeiro escolhido. Compromisso pessoal marcado lá fecha o horário no site.

## Rodar no computador

Precisa do Node 22 ou mais novo.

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

## Código

- `worker/`: API (Hono em Cloudflare Workers). Regras em `booking.ts`, auditoria em `audit.ts`, criptografia em `crypto.ts`, Google em `calendar.ts`. Prazos e limites em `config.ts`.
- `src/`: telas em React com Motion. O poste 3D (three.js) fica em `lib/pole3d.ts` e a troca de tela em `lib/wipe.ts`.
- `migrations/`: banco D1 (SQLite).
