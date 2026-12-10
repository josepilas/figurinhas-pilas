# Estado verificável da aplicação frontend

Atualizado em **10 de dezembro de 2026**. Projeto de **José Pilas**, MPL 2.0.

O editor original foi integrado aos serviços do navegador em `web/app/`.
O build entrega arquivos estáticos para a raiz do GitHub Pages, sem servidor
Node, bridge, API própria, função serverless ou instalação para visitantes.
As provas independentes permanecem disponíveis para diagnóstico.

## Evidências executadas

| Área | Evidência |
| --- | --- |
| WhatsApp antes da integração | Usuário confirmou no Brave: conexão real, texto e figurinha sonora enviados e recebidos em Você mesmo na PoC HTTPS |
| Novo gateway | Bundle estático em Edge inicializou WASM, conectou e gerou QR real sem COOP/COEP; desligou, limpou base vazia e recriou Worker |
| Código de pareamento | Implementação real `requestPairingCode` do pacote/WASM pinado; validação de telefone, oito caracteres alfanuméricos e proteção de logs testadas |
| Interface original | Teste compara todos os IDs do HTML e CSS/favicon byte a byte; timeline, recorte, avançado, biblioteca, modal e log reutilizados |
| Editor integrado | Vídeo sintético importado, trecho arrastado na timeline, convertido para WebP/Opus, nome/autor conferidos e prévia com áudio aberta |
| Arquivos prontos | WebP de 325.280 bytes e Opus de 23.152 bytes mantidos byte a byte; hashes originais conferidos após criação pelo editor |
| Biblioteca após reload | Dois itens restaurados na interface após atualização real da página |
| Armazenamento | IndexedDB real: transações atômicas, quota, aborto, gravação posterior, preferências, miniatura e URLs cacheadas testados |
| Cancelamento | Worker de mídia encerra processamento e temporários; persistência aceita AbortSignal e aborta transação sem item parcial; commit concluído não vira falso erro |
| Compressor | Port integral da busca nativa; teste real q100 → orçamento 100 KB resultou em 94.626 bytes, q90, detalhes 256 e 12 fps preservados |
| Qualidade visual | SSIM/cores/saturação aprovam o cenário preservado e recusam a versão dessaturada |
| Fluidez | 60 fps conserva 36/36 quadros; fonte fracionária conserva seus 17 quadros reais |
| Sem perdas | Conversão lossless executada no WASM; comparação sintética de pixels e metadados já validada na PoC |
| Celular | Layouts de 360 e 390 px verificados sem rolagem horizontal; formulário de código acessível; exportação também disponível no cartão da biblioteca |
| Rede do editor | Importação, conversão e biblioteca sem requisições a `/api/*` ou backend; esses nomes são somente um dispatcher local transitório dos contratos antigos |
| Testes do núcleo anterior | `npm run check`: 66 testes aprovados |
| Testes web | Equivalência binária, envelope/sidecar, destinos/permissões, troca de conta, sanitização, exportação e preservação da UI aprovados |

Os testes de interface com conta simulada não são usados como evidência de envio.
A confirmação real da PoC pertence ao relato do usuário; a automação não leu a
sessão do Brave, QR, número da conta ou credenciais do aplicativo desktop.

## Validação humana final ainda necessária

No primeiro teste de código no celular, o usuário relatou que o código foi
aceito, mas a vinculação ficou em “Conectando”. A versão **0.3.1** corrige o
tratamento de renovação/recusa do SDK, conta a validade desde antes do pedido,
separa QR de código alfanumérico, informa confirmação/sincronização e mantém o
Worker ao retomar a aba. São correções de estado e ciclo de vida; ainda não
comprovam que o novo pareamento tenha concluído no aparelho. Nenhum número ou
código do usuário foi gravado nos arquivos do projeto.

- Parear pelo código com um número real e confirmar no WhatsApp oficial.
- Conferir a aplicação integrada no celular físico, inclusive alternar para o
  WhatsApp e voltar à aba; viewport emulado não prova suspensão/retomada do sistema.
- Confirmar destinos reais e envio sonoro pelo editor publicado.
- Atualizar a página com sessão autenticada e conferir recuperação; desconectar
  conservando a sessão e, quando desejado, apagar só os dados locais da autenticação.

Esses pontos não são marcados como concluídos por um build ou por testes de tipos.
O envio sonoro direto da PoC já passou; o pareamento por código e a homologação
autenticada final precisam da ação humana legítima no aparelho principal.

## Arquitetura entregue

- `estudio/public/`: fonte única da interface original. O build muda caminhos,
  textos de armazenamento e as duas fronteiras que antes faziam HTTP/XHR.
- `web/app/src/media/`: algoritmos de mídia e executor FFmpeg.wasm ST, com
  `Uint8Array`/`DataView`, leitura WORKERFS quando disponível e temporários limpos.
- `web/app/src/storage/`: biblioteca/preferências IndexedDB, separadas da sessão.
- `web/app/src/whatsapp/`: Worker, RPC, autenticação, grupos, contatos e envio.
- `web/app/src/app-service.ts`: coordenação, validação, cancelamento e envio em
  lote com identidade da conta capturada antes das operações assíncronas.
- `web/app/src/logs.ts`: histórico sanitizado, incluindo códigos de pareamento.

O core FFmpeg 5.1.4 não possui demuxer WebP animado completo. Quadros ANMF são
decodificados pelo navegador e compostos com Canvas, conservando tempos,
blend/dispose. A análise usa os mesmos filtros e limiares nativos; diferenças
de reamostragem podem produzir pontuações ligeiramente diferentes.

IndexedDB é isolado por **origem**, não por pasta. Os demais projetos de
`josepilas.github.io` compartilham a origem. O projeto informa esse risco e o uso
de cliente não oficial; não exporta autenticação na biblioteca ou nos logs.

## Publicação

- [Editor](https://josepilas.github.io/figurinhas-pilas/)
- [PoC WhatsApp](https://josepilas.github.io/figurinhas-pilas/poc-whatsapp/)
- [PoC mídia](https://josepilas.github.io/figurinhas-pilas/poc-media/)

O workflow `pages.yml` instala dependências somente no CI, testa os módulos,
constrói o editor, monta o artefato e publica os arquivos estáticos. A aplicação
não exige esses comandos no computador ou celular de quem acessa.
