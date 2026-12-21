# Ligar o Google Agenda

A barbearia usa uma "conta de serviço": um e-mail de robô que recebe permissão para escrever na agenda de cada barbeiro. É feito uma vez, e não há login do Google para vencer.

## 1. Criar o robô (uma vez)

1. Entrar em <https://console.cloud.google.com> e criar um projeto, por exemplo `barbearia-santos`.
2. Em **APIs e serviços > Biblioteca**, ativar **Google Calendar API**.
3. Em **IAM e administrador > Contas de serviço**, criar uma conta. Não precisa de nenhum papel.
4. Abrir a conta criada, ir em **Chaves > Adicionar chave > Criar nova chave > JSON**. Um arquivo é baixado.
5. Na Cloudflare, em **Workers & Pages > barbearia-santos > Settings > Variables and Secrets**, incluir um **Secret** com o nome `GOOGLE_SERVICE_ACCOUNT` e colar o conteúdo inteiro do arquivo. Tocar em **Deploy**.
6. Guardar o arquivo no gerenciador de senhas e apagar do computador. Ele nunca vai para o GitHub.

## 2. Liberar a agenda de cada barbeiro

1. No computador, o barbeiro abre o Google Agenda e as configurações da agenda dele.
2. Em **Compartilhar com pessoas específicas**, inclui o e-mail do robô. O painel mostra esse e-mail na mesma tela de edição.
3. Escolhe a permissão **Fazer alterações nos eventos**.
4. No painel, o barbeiro em **Meus horários > Editar**, ou o dono em **Equipe > Editar**, preenche o e-mail da agenda e toca em **Salvar e testar o Google**.

## O que acontece depois

- Horário marcado, remarcado, transferido ou cancelado no site muda na agenda em segundos.
- Se o Google estiver fora do ar, o agendamento vale do mesmo jeito e o envio é refeito a cada poucos minutos. A tela **Equipe** mostra o que está na fila.
- Compromisso pessoal que o barbeiro marcar no Google como "Ocupado" fecha o horário no site. O sistema lê só o início e o fim, nunca o título.
- Para mudar ou cancelar um cliente, use o painel. Apagar o evento direto no Google não cancela o agendamento.
- Vão para o Google só os serviços, o horário e o primeiro nome do cliente.
