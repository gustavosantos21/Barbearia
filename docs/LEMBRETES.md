# Ligar o lembrete no WhatsApp

Um dia antes do horário, o cliente que autorizou recebe uma mensagem com o dia, a hora e o barbeiro. O envio usa o WhatsApp oficial, direto com a Meta, sem mensalidade de intermediário. Enquanto os quatro valores do passo 5 não existirem, nada é enviado nem oferecido no site.

## Quanto custa

Preços conferidos em 21/12/2026.

- Cada lembrete entregue custa cerca de **R$ 0,035**. A [Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/) publica a tabela em arquivo; o valor em reais foi conferido em [dois](https://www.crminer.com.br/en/blog/whatsapp-business-api-cobranca-outubro-2026) [sites](https://humanoide.dev/blog/quanto-custa-api-oficial-do-whatsapp/) que a reproduzem, e um deles diz que é sem impostos.
- 300 lembretes por mês dão cerca de R$ 10,50, e 600 dão cerca de R$ 21.
- As respostas automáticas cabem nas 1.000 mensagens de atendimento gratuitas por mês.
- Some a recarga do chip novo (passo 1).

## Não use o número da barbearia

**O (41) 99817-6216 continua no aplicativo, como hoje. Não cadastre esse número na Meta.** Um número em uso no WhatsApp [só pode ser cadastrado depois de apagado do aplicativo](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers). Usar os dois juntos só é possível [por meio de uma empresa parceira da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users), que costuma cobrar mensalidade.

O lembrete sai de um número novo, só para isso. Quem responder recebe o link do WhatsApp da barbearia.

## Passo a passo

Tudo no nome do dono. As telas da Meta mudam com frequência, então os nomes podem estar um pouco diferentes.

1. **Chip novo.** Precisa receber SMS ou ligação e nunca ter sido usado no WhatsApp. Mantenha a linha ativa: se a operadora cancelar, o número pode ir para outra pessoa.
2. **Conta na Meta.** Em <https://developers.facebook.com/apps>, criar um aplicativo com o caso de uso de WhatsApp e um portfólio empresarial da Barbearia Santos. Na configuração da API:
   - adicionar o número novo e confirmar pelo código;
   - pôr um cartão como forma de pagamento, com a conta em **reais (BRL)**;
   - anotar a **identificação do número de telefone**, que não é o número em si.
3. **Código de acesso que não vence.** Nas configurações da empresa, criar um **usuário do sistema**, dar a ele controle do aplicativo e da conta do WhatsApp e gerar um token sem validade, com a permissão `whatsapp_business_messaging`. O token temporário da primeira tela vence em horas.
4. **Modelo da mensagem.** No Gerenciador do WhatsApp, em **Modelos de mensagem**, criar um com exatamente estes dados e esperar a aprovação, que pode levar até 24 horas:
   - Nome: `lembrete_horario`. Categoria: **Utilidade**. Idioma: **Português (BR)**. Variáveis por número.
   - Texto:

     ```
     Oi, {{1}}! Passando para lembrar do seu horário na Barbearia Santos: {{2}}, com {{3}}.

     Se não puder vir, remarque ou cancele pelo site até 2 horas antes.
     ```

     Exemplos para a análise: `João`, `terça-feira, 22 de dezembro, às 10:00`, `Ana`.
   - Rodapé: `Este número só envia lembretes.`
   - Primeiro botão, **Acessar site**: texto `Ver ou remarcar`, URL estática com o endereço do site e `/conta` no fim.
   - Segundo botão, **Resposta rápida**: texto `Parar lembretes`. A ordem dos botões importa.
5. **Valores na hospedagem.** No [painel da Cloudflare](https://dash.cloudflare.com), abrir o projeto `barbearia-santos` e, em **Settings > Variables and Secrets**, incluir quatro itens do tipo **Secret**:

   | Nome | Valor |
   | --- | --- |
   | `WHATSAPP_TOKEN` | O token do passo 3 |
   | `WHATSAPP_PHONE_ID` | A identificação do passo 2 |
   | `WHATSAPP_APP_SECRET` | A chave secreta do aplicativo, nas configurações básicas dele |
   | `WHATSAPP_VERIFY_TOKEN` | Uma senha longa inventada, só para o passo 6 |

6. **Avisos de entrega.** No aplicativo da Meta, em **WhatsApp > Webhooks** (ou **Configuração**), informar o endereço do site com `/api/whatsapp` no fim e a senha do passo 5. Salvar e assinar o campo **messages**.
7. **Testar.** No painel do site, em **Equipe > Lembrete no WhatsApp**, tocar em **Enviar teste para mim**. Quando chegar, tocar em **Parar lembretes** na mensagem: a resposta automática confirma que o passo 6 funcionou.

## Como funciona

- Sai 24 horas antes, uma vez por horário. Quem marca ou remarca com menos de 24 horas de antecedência não recebe, porque acabou de escolher.
- Só recebe quem marcou a opção ao agendar ou em **Minha conta**. A Meta [exige essa autorização](https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform). A data dela fica guardada, e ligar ou desligar entra na auditoria.
- Vão para a Meta o celular, o primeiro nome, o dia, a hora e o nome do barbeiro. O aviso de privacidade diz isso.
- A agenda mostra se o lembrete foi enviado, entregue, lido ou não chegou.
- Se a conta da Meta tiver um problema, o envio é refeito a cada 15 minutos enquanto ainda der tempo de o cliente cancelar, e o motivo aparece em **Equipe**.
- Encaixe sem cadastro não recebe, porque não tem celular guardado.
- Uma conta nova na Meta alcança [até 250 pessoas por dia](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits/).

Para desligar, apague o `WHATSAPP_TOKEN` na Cloudflare.
