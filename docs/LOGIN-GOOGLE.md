# Ligar o login com o Google

O botão **Continuar com o Google** só aparece depois destes passos. É gratuito e pode usar o mesmo projeto do Google Agenda.

1. Entrar em <https://console.cloud.google.com> e abrir ou criar o projeto.
2. Em **Google Auth Platform** (ou **Tela de consentimento OAuth**), preencher o nome do app, o e-mail de suporte e escolher o público **Externo**.
3. Em **Clientes** (ou **Credenciais**), criar um **ID do cliente OAuth** do tipo **Aplicativo da Web**.
4. Em **URIs de redirecionamento autorizados**, incluir:
   - para o teste no computador: `http://localhost:8787/api/google/callback`
   - para o site publicado: `https://<endereço do site>/api/google/callback`
5. Guardar o **ID do cliente** e a **chave secreta**. A chave é uma senha: não vai para o GitHub nem para conversas.

**No teste do computador:** abrir o arquivo `.barbearia-santos/chaves.env`, na pasta do seu usuário, acrescentar as duas linhas e abrir o site de novo.

```
GOOGLE_CLIENT_ID="cole aqui"
GOOGLE_CLIENT_SECRET="cole aqui"
```

**No site publicado:** na Cloudflare, em **Workers & Pages > barbearia-santos > Settings > Variables and Secrets**, incluir dois **Secrets**, `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`, e tocar em **Deploy**.

Enquanto o app estiver "Em teste" no Google, só entram os e-mails incluídos em **Usuários de teste**. Antes de divulgar o site, é preciso publicar o app nessa mesma tela.

## Como funciona

- O site pede ao Google só nome e e-mail. Não pede acesso a mensagens, contatos nem agenda.
- No primeiro acesso, a pessoa completa celular, CPF e nascimento e aceita o aviso de privacidade. Antes disso nada é gravado no banco.
- Se já existe uma conta com o mesmo e-mail, ela é ligada ao Google depois de entrar uma vez com a senha. Assim ninguém toma a conta de outra pessoa.
- Dentro do navegador do Instagram o botão não aparece, porque o Google bloqueia login ali.
