# Gateway WhatsApp no navegador

Componente do **Figurinhas do Pilas**, de **José Pilas**, sob MPL 2.0.

`BrowserWhatsAppGateway` coordena um Worker ES com RPC identificado. Somente o
Worker acessa as chaves, a bridge WASM, WebSocket e os uploads diretos. A UI recebe
estado, QR/código para exibição, destinos e diagnóstico sanitizado.

## Sessão e ciclo de vida

- O IndexedDB `figurinhas-pilas-whatsapp-poc-v1` e o Web Lock
  `figurinhas-pilas-whatsapp-poc` são os mesmos da prova validada. Não há cópia de
  credenciais da versão desktop.
- A inicialização consulta `registered`; um navegador novo não começa a gerar
  QR automaticamente. A preferência explícita `autoConnect:false` prevalece
  sobre o estado inicial do Worker e sobre o marcador antigo do localStorage.
- A consulta inicial usa `createAuthenticationState` pinado. Sua implementação
  gera espelhos transitórios em memória e hidrata com dois `store.get`; não
  grava o dispositivo. O socket só é criado depois de adquirir o Web Lock.
- `disconnect()` encerra o transporte e conserva o banco. `clearLocalSession()`
  termina o Worker, protege a remoção com o mesmo lock e apaga somente a sessão.
  Uma sessão ativa em outra aba impede a limpeza. A biblioteca fica em outra base.
- `logout()` chama o logout disponível e limpa a sessão local. O upstream pode
  engolir falhas de rede, portanto não se promete revogação remota verificada.
  A lista de aparelhos conectados no celular permite conferir a revogação.
- IDs de RPC, gerações e identidade da conta impedem leituras/envios antigos de
  continuarem na conta substituída. Participação e permissão atual do grupo são
  consultadas antes de cada envio. Grupos ausentes da consulta deixam a lista.

## Pareamento com telefone

O WhatsApp oferece vinculação por número com um código de **oito caracteres**,
que pode conter letras e números. Não é SMS ou código de registro da conta.
O usuário o confirma em **Aparelhos conectados → Conectar um aparelho → Conectar
com número de telefone** no aplicativo oficial.

Fontes primárias consultadas em 10 de dezembro de 2026:

- [Central de Ajuda do WhatsApp](https://faq.whatsapp.com/1324084875126592), que
  documenta o fluxo oficial de vinculação e a confirmação no aparelho principal.
- [Implementação pinada de profile.ts do baileyrs](https://github.com/oxidezap/baileyrs/blob/27b85d1a3846d06347f2d047a6771bb1a0a5eff2/src/Socket/profile.ts),
  onde `requestPairingCode` chama o cliente da bridge.
- [Fluxo pinado no whatsapp-rust](https://github.com/oxidezap/whatsapp-rust/blob/d1e0791fa3722f9d1664cefc4b0d51beef104aa0/src/pair_code.rs),
  com pedido IQ, chaves efêmeras/PBKDF2 e verificação da confirmação.

O editor usa `baileyrs 0.4.3` e bridge `0.28.2` (a PoC histórica permanece em
0.4.1/0.28.0). O pacote efetivamente instalado contém a
chamada JS para a exportação WASM `wasmwhatsappclient_requestPairingCode`, além
dos tipos. `requestPairingCode(phone)` aguarda a preparação da conexão/QR e usa
esse caminho real; não fabrica um código local. Não renova o pedido a cada QR.
Mudar o número com um pedido ativo exige cancelar a conexão primeiro.

Telefone e código só são usados na confirmação solicitada e no transporte direto
ao WhatsApp; não entram nos logs ou na URL do site. A janela de exibição de três
minutos é um limite conservador da interface, não uma promessa sobre a validade
determinada pelo servidor. Depois do vencimento, uma nova tentativa pode exigir
cancelar e reconectar para renovar o pedido. O prazo começa antes da solicitação,
incluindo PBKDF2 e a espera pelo servidor; não ganha mais três minutos ao retornar.

### Correções de retomada e observabilidade em 0.3.1

O relato do primeiro teste em celular foi de código aceito, mas conexão sem
concluir. A investigação encontrou falhas concretas na interface de estados:

- `pairing_code_refresh` chega ao SDK compatível como `noop` e apenas um trace
  específico. Agora esse aviso invalida o código e orienta uma nova solicitação
  manual; não promete que um novo código aparecerá sozinho.
- Falhas de pareamento e retentativas `connecting` deixavam o estado anterior
  visível. Agora são tratadas, com mensagens fixas e campos numéricos permitidos;
  objetos de protocolo, erros brutos e códigos nunca são copiados para o log.
- O campo `qr` pode conter QR completo ou código de oito caracteres. O Worker
  distingue os dois e conserva o código para digitação em vez de gerar um QR dele.
- A confirmação de `creds.update.registered` tem sua própria fase, anterior à
  conexão/sincronização concluir; não marca sucesso apenas por gerar o código.
- A página não termina o Worker nem força reload em `pagehide`/retorno do cache.
  Ao ficar visível, consulta o estado do cliente sem criar outro socket ou
  interromper a reconexão já supervisionada pelo Rust.

Quatro testes adicionais exercitam o dispatcher real do SDK para esses eventos.
A atualização de dependências inclui patches recentes do protocolo/ADV, mas não
é apresentada como causa comprovada deste travamento. Gerar código não basta
para comprovar autenticação.

### Suspensão do Chrome no Android

Em teste posterior, o usuário confirmou a conexão por código no Android após
desativar economia de bateria do Chrome e “Pause sem uso”. O resultado foi
relatado pelo usuário no aparelho físico; não foi inferido dos tipos ou do build.
O usuário confirmou também a recuperação da sessão autenticada ao atualizar a
página no Android. A automação não leu as credenciais dessa sessão.

A ajuda retrátil de conexão orienta a permitir temporariamente atividade do
navegador/site quando houver suspensão e a voltar à aba após confirmar no
WhatsApp, sem apagar a sessão como primeira tentativa. O site não consegue
alterar esses ajustes do Android. Ocultação e retomada têm diagnóstico seguro;
a retomada consulta o Worker existente, sem reiniciar o pareamento.

A opção de manter a tela ligada usa Screen Wake Lock somente durante a conexão
e enquanto a página está visível. É liberada ao ocultar a página ou terminar a
conexão. O navegador pode recusá-la; ela não mantém o processo em segundo plano.
Veja [Page Lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
e [Screen Wake Lock](https://developer.chrome.com/docs/capabilities/web-apis/wake-lock).

## Evidências e limites

- A prova HTTPS anterior foi validada pelo usuário no Brave: autenticação QR,
  texto e recebimento da figurinha sonora. Essa é evidência humana do caminho
  direto, não observação automatizada dos aparelhos.
- O novo gateway foi executado em Edge real com um **bundle de produção servido
  como arquivos estáticos** em 10/12/2026, sem COOP/COEP. WASM inicializou, a
  conexão chegou ao QR real e `crossOriginIsolated` permaneceu `false`.
- No perfil isolado sem conta, desconectar removeu o QR; limpar apagou o banco
  e o Worker recriado respondeu. Isso não comprova restauração/limpeza de uma
  sessão autenticada real nem substitui o teste final da aplicação publicada.
- Cinco testes verificam formato do telefone/código, permissões PN/LID e de
  administrador, sanitização, troca de conta durante leitura de Blob, lock de
  outra aba e o envelope/sidecar byte a byte.
- O usuário confirmou pareamento por código no Android com os ajustes de bateria
  descritos acima e recuperação da sessão autenticada após reload. O envio final
  pelo editor integrado e a reprodução no celular ainda exigem confirmação
  própria; a emulação de viewport móvel não comprova esses resultados.

O servidor Vite de desenvolvimento apresentou falha de carga de dependências
ESM do Worker, anterior ao primeiro evento de inicialização. O mesmo código
agrupado pelo build de produção passou. O teste de entrega deve usar o artefato
estático/Pages, não inferir êxito do servidor de desenvolvimento.

`sound.ts` conserva o envelope 134/1/26/26 e o sidecar da prova real. Seu import
da bridge pertence ao pacote desta aplicação: importar esse helper diretamente
de outra instalação poderia criar uma segunda instância WASM sem inicialização.

Para executar os testes deste componente, na pasta `web/app`:

```sh
node --experimental-strip-types --test src/whatsapp/test/*.test.mjs
```
