<p align="center">
  <a href="https://ko-fi.com/josepilas" target="_blank" rel="noopener noreferrer">
    <img src="https://josepilas.github.io/kofi.webp" alt="Ko-fi" width="300" />
  </a>
</p>

<p align="center">
  <img src="docs/banner.svg" alt="Criador de Figurinhas do Pilas — seu vídeo, sua figurinha, seu nome" width="100%">
</p>

<p align="center"><strong>Transforme vídeos em figurinhas animadas com som.</strong><br>Feito por José Pilas. Abra no navegador do computador ou do celular.</p>

<p align="center"><a href="https://josepilas.github.io/figurinhas-pilas/"><strong>Abrir Figurinhas do Pilas →</strong></a> · <a href="LICENSE">MPL 2.0</a> · <a href="docs/migracao-frontend/status.md">Validação técnica</a></p>

## Sem instalação

A versão web funciona em [josepilas.github.io/figurinhas-pilas](https://josepilas.github.io/figurinhas-pilas/).
Não é necessário instalar Node.js, FFmpeg, extensões ou um aplicativo auxiliar.
O processamento acontece no navegador, em Workers, com FFmpeg.wasm single-thread.
O site é composto por arquivos estáticos hospedados no GitHub Pages.

A interface é a mesma da versão anterior para PC: editor, recorte, timeline,
modo avançado, WebP + OGG, biblioteca, prévias e log retrátil. A publicação usa
os arquivos originais de `estudio/public/`, adaptando as fronteiras de serviços.

## Crie sua primeira figurinha

1. **Escolha um vídeo com áudio.** Arraste o arquivo ou toque em escolher arquivo.
2. **Marque o trecho.** Arraste as pontas da timeline, de 0,2 a 30 segundos.
3. **Enquadre.** Arraste/redimensione o quadrado ou use **Inteiro** com bordas transparentes.
4. **Personalize.** Nome do arquivo organiza a biblioteca; nome da figurinha e autor
   aparecem nos metadados. O autor padrão é **Criador de Figurinhas do Pilas**.
5. **Crie e confira.** A figurinha e o áudio ficam na biblioteca deste navegador.
   Abra a prévia para ver e ouvir antes de enviar.

É possível criar e organizar figurinhas com o WhatsApp desconectado. **Cancelar**
interrompe o processamento; um resultado incompleto não entra na biblioteca.

## Conecte seu WhatsApp

### QR Code

No painel **Conexão**, escolha **QR Code → Conectar WhatsApp**. No celular, abra
**Aparelhos conectados → Conectar um aparelho** e escaneie o código.

### Código no celular

Para usar a aplicação no mesmo celular em que está o WhatsApp:

1. Escolha **Código no celular** e informe seu número com DDI e DDD, como `5511999999999`.
2. Toque em **Gerar código**. O código tem **oito caracteres**, podendo conter letras.
3. No WhatsApp, abra **Aparelhos conectados → Conectar um aparelho** e escolha a
   opção de conectar pelo número de telefone. Digite o código mostrado no site.
4. Volte **imediatamente à aba do criador** depois de informar o código, mesmo
   se o WhatsApp ainda mostrar “Conectando”. Alguns celulares pausam o navegador
   enquanto outro aplicativo está aberto. Mantenha o site visível até finalizar.
   Se a confirmação falhar ou expirar, o site informa isso e pede outro código.

Esse é o fluxo de vinculação descrito na
[Central de Ajuda do WhatsApp](https://faq.whatsapp.com/1324084875126592/).
Não é o código de verificação de SMS da conta. Número e código de pareamento
não são registrados no log nem enviados a um servidor deste projeto.

#### Ficou em “Conectando” no Android?

Um teste real relatado pelo usuário concluiu a conexão após desativar a economia
de bateria do Chrome e a opção de pausar sem uso. Se ocorrer com você, permita
temporariamente a atividade do navegador/site nas configurações de bateria e
suspensão do aparelho, gere um novo código se o anterior expirou e volte à aba
assim que confirmar no WhatsApp. Os nomes dos ajustes variam entre aparelhos.
Não é necessário apagar a sessão para fazer essa tentativa.

A ajuda retrátil no painel de conexão explica esses passos. A opção de manter
a tela ligada durante a conexão ajuda enquanto o site está visível; ela não
mantém o Chrome executando em segundo plano. O site não pode alterar as
configurações de bateria do Android. O navegador pode
[suspender abas](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
e libera o [Screen Wake Lock](https://developer.chrome.com/docs/capabilities/web-apis/wake-lock)
ao trocar de aplicativo.

### Escolha o destino

Selecione figurinhas na biblioteca, confira **Destino** e toque em **Enviar**.
**Você mesmo** é o padrão. Grupos e contatos/conversas disponíveis aparecem
separados no seletor. Atualize a lista pelo botão ao lado. A disponibilidade
de contatos depende das conversas sincronizadas pelo WhatsApp.

O envio é direto ao WhatsApp, com upload cifrado do WebP e do OGG/Opus e o formato
especial de figurinha sonora. Não há troca automática por exportação ou compartilhamento.
O envio para grupos verifica participação e permissão atuais.

## Compressão: só o necessário

O tamanho do vídeo de entrada não determina o tamanho do WebP. O criador trabalha
no trecho escolhido e busca a maior qualidade que cabe no orçamento final,
contando também os metadados. Vídeos leves conservam qualidade 100 e os FPS da
fonte, até 60 fps. A busca usa amostras e confirma o tamanho do arquivo completo.

Os algoritmos da versão original foram adaptados para o navegador: prioridade
de detalhes ou fluidez, busca de qualidade/resolução/FPS, recuperação de trechos
difíceis e análise de estrutura, cores e saturação. Não se usa uma configuração
fixa de baixa qualidade para todas as entradas.

A análise visual reutiliza a decodificação dos quadros nas duas escalas de
verificação e consulta as dimensões da referência uma vez por conversão. Isso
evita trabalho repetido sem mudar os limites de cores, detalhes, qualidade ou
FPS. O tempo depende do aparelho, do trecho e das tentativas necessárias para
caber no tamanho escolhido.

| Perfil sonoro do aplicativo | Resultado |
| --- | --- |
| Tela da figurinha | 512 × 512 px |
| Duração | Até 30 segundos |
| WebP com metadados | Até 1 MB |
| Áudio | OGG/Opus sincronizado |
| Qualidade mínima explícita | Respeitada; não reduzida silenciosamente |

Esse perfil sonoro é experimental e pode variar entre versões e aparelhos do
WhatsApp. Os limites de figurinhas comuns não devem ser confundidos com ele.
A conformidade do perfil é conferida no resultado; veja também os
[requisitos oficiais de figurinhas](https://github.com/WhatsApp/stickers/tree/main/Android).

### Modo avançado

| Controle | Uso |
| --- | --- |
| Automático | Priorize detalhes ou fluidez. |
| Manual | Escolha qualidade e FPS; ajuste para caber só quando autorizado. |
| Sem perda | WebP lossless; recorte e redimensionamento escolhidos continuam valendo. |
| Resolução de entrada/saída | Controle a área processada e o conteúdo na tela final 512×512. |
| Qualidade mínima e esforço | Defina o piso de qualidade e o trabalho do encoder. |
| Tamanho máximo | Escolha um orçamento menor que o teto do perfil. |
| Áudio | Ajuste bitrate, canais e volume. |

Sem perda não garante que qualquer arquivo caiba no limite. Manual e lossless
informam excesso de tamanho sem converter silenciosamente para um modo pior.
No celular, arquivos grandes e buscas difíceis podem demorar mais; o editor
continua disponível para acompanhar as etapas e cancelar.

## WebP + OGG prontos

- **Priorizar a figurinha:** conserva a animação completa; corta o som extra ou
  completa com silêncio se o áudio acabar antes.
- **Priorizar o áudio:** conserva o áudio inteiro e repete a animação, incluindo
  o começo do próximo ciclo quando necessário.

O WebP não é recomprimido nesse caminho. Se duração e metadados não precisam
mudar, seus bytes são preservados. Repetir/cortar reutiliza os quadros codificados,
ajustando sequência e tempos. **Manter nome e autor do arquivo** vem marcado.
OGG/Opus compatível também permanece intacto quando não precisa de adequação.

## Biblioteca, privacidade e sessão

Biblioteca e preferências ficam em **IndexedDB**. Fechar e reabrir a página conserva
os itens, sujeito às políticas de armazenamento do navegador. O botão de pasta
agora baixa uma cópia ZIP da biblioteca, incluindo WebP, áudio e metadados.
No celular, esse botão também aparece no cartão da biblioteca.

Vídeos e arquivos temporários são processados localmente; não são enviados a
um serviço de conversão. A conexão e os uploads necessários vão diretamente ao
WhatsApp. Credenciais ficam em uma base local separada da biblioteca.

- **Desconectar:** encerra a conexão e mantém a sessão local.
- **Sair da conta:** solicita logout e apaga os dados locais. Confira os aparelhos
  conectados no WhatsApp para confirmar a revogação remota.
- **Apagar sessão deste navegador:** remove somente a autenticação local; mantém a biblioteca.
- **Baixar biblioteca:** exporta as figurinhas; nunca inclui credenciais.

Limpar os dados do site ou usar uma aba privada pode eliminar biblioteca e sessão.
IndexedDB é isolado por **origem**, não por pasta: outros projetos em
`josepilas.github.io` compartilham essa origem. Use um navegador confiável.
Este é um cliente não oficial: o WhatsApp pode encerrar sessões ou restringir contas.

### Log retrátil

Abra **Log de atividades** para acompanhar importação, conversão, tentativas,
tamanhos, qualidade/FPS, conexão e envios. O histórico local é limitado a 1.000
entradas e continua registrando com o painel fechado. **Copiar** e **Limpar**
facilitam o diagnóstico. QR, códigos de pareamento, chaves e credenciais são ocultados.

Repetições consecutivas idênticas são omitidas. O percentual atualiza a etapa
na interface, sem acrescentar uma linha ao histórico a cada atualização.
Etapas, métricas das tentativas, avisos e erros continuam registrados; banners
e metadados repetitivos do FFmpeg ficam fora do painel.

## Desenvolvimento e publicação

Os comandos abaixo são apenas para mantenedores; visitantes só abrem o site.

```sh
npm ci --prefix web/app
npm test --prefix web/app
npm run build --prefix web/app
npm run preview --prefix web/app
```

GitHub Actions constrói e publica automaticamente o editor e as provas de conceito.
WASM e Workers são servidos pela própria hospedagem estática. O core single-thread
não depende de COOP/COEP ou SharedArrayBuffer.

```text
estudio/public/       Interface original, reutilizada pelo build web
web/app/src/media/   FFmpeg.wasm, algoritmos de conversão e importação
web/app/src/storage/ Biblioteca e preferências IndexedDB
web/app/src/whatsapp/ Gateway, sessão, pareamento e envio direto
web/app/src/logs.ts  Histórico local sanitizado
web/poc-*/           Provas independentes que validaram a migração
docs/migracao-frontend/ Auditoria, arquitetura e evidências
```

O código da versão local anterior e seus instaladores continuam no repositório;
os ZIPs desktop antigos estão em [Releases](https://github.com/josepilas/figurinhas-pilas/releases).
Eles não são necessários para a versão web. O comando nativo `npm run check`
continua verificando os testes de referência do núcleo original.

## Licença e créditos

Criado por **JOSÉ PILAS**, sob [Mozilla Public License 2.0](LICENSE).
Parte do núcleo de mídia e integração deriva de Gabriel Fonseca Silva no projeto
`whatsapp-figurinhas-com-som`; os avisos MIT foram preservados em
[NOTICE](NOTICE) e [LICENSES/upstream-MIT.txt](LICENSES/upstream-MIT.txt).
As licenças das bibliotecas e do core FFmpeg estão nos
[avisos de terceiros](web/THIRD-PARTY-NOTICES.md) e acompanham o site publicado.
