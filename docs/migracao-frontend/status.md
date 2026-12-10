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
| Código de pareamento | Usuário confirmou conexão no Android após desativar economia de bateria do Chrome e “Pause sem uso”; validação de telefone, oito caracteres alfanuméricos e proteção de logs também testadas |
| Sessão após reload no Android | Usuário confirmou que a sessão autenticada foi recuperada ao atualizar a página; evidência relatada no aparelho físico |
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
| Tela acesa opcional | Quatro testes cobrem opção desligada, conclusão/ocultação, aquisição atrasada, retomada, revogação e recusa sem repetição automática |

Os testes de interface com conta simulada não são usados como evidência de envio.
A confirmação real da PoC pertence ao relato do usuário; a automação não leu a
sessão do Brave, QR, número da conta ou credenciais do aplicativo desktop.

## Validação humana final ainda necessária

No primeiro teste de código no celular, o usuário relatou que o código foi
aceito, mas a vinculação ficou em “Conectando”. A versão **0.3.1** corrige o
tratamento de renovação/recusa do SDK, conta a validade desde antes do pedido,
separa QR de código alfanumérico, informa confirmação/sincronização e mantém o
Worker ao retomar a aba. Depois de repetir o teste, o usuário informou que a
conexão concluiu no Android ao desativar economia de bateria do Chrome e
“Pause sem uso”. Essa confirmação é um relato de uso no aparelho físico, não
uma observação automatizada; não comprova por si só os demais critérios abaixo.
Como os dois ajustes foram alterados juntos, o teste não isola qual foi decisivo.
O usuário também confirmou que, após atualizar a página no Android, a sessão
autenticada foi recuperada. A automação não acessou essa sessão.
Nenhum número ou código do usuário foi gravado nos arquivos do projeto.

- Confirmar destinos reais e envio sonoro pelo editor publicado.
- Confirmar recebimento e reprodução da figurinha sonora gerada pelo editor
  integrado no celular.

Esses pontos não são marcados como concluídos por um build ou por testes de tipos.
O envio sonoro direto da PoC, o pareamento por código no Android e a recuperação
da sessão após reload já receberam confirmação do usuário. O envio e a
reprodução finais pelo editor integrado ainda aguardam as verificações acima.
Os resultados no aparelho testado não garantem o mesmo comportamento de
suspensão/retomada em todos os modelos e navegadores.

### Ajustes de processamento e log em 0.3.3

Após o relato de conversão superior a quatro minutos e histórico redundante,
o processamento passou a decodificar cada candidato uma vez para alimentar as
análises de 128 e 256 pixels. O Canvas composto é reutilizado, sem materializar
RGBA de 512×512 em cada quadro nessa análise. A geometria da referência é
consultada uma vez por conversão. Os filtros SSIM/cores/saturação, pisos de
aceitação e prioridades de qualidade/resolução/FPS permanecem os mesmos. A busca
reutiliza a amostra mínima, abre o intervalo direto na qualidade máxima e
confere a qualidade vizinha quando o arquivo já está perto do teto, evitando
sondagens redundantes. O salto especial q0→q1 continua sendo conferido. A importação
de WebP pronto continua preservando os quadros codificados.

O histórico omite duplicatas consecutivas após sanitização, sem consumir novos
IDs; apenas um tempo de execução diferente não torna a mesma etapa um evento
novo. Perfis, tamanhos e erros diferentes continuam visíveis. Percentuais
continuam chegando à interface, mas não geram linhas no
diário. Banners e metadados repetitivos do FFmpeg são filtrados; etapas, novas
métricas, avisos e falhas continuam disponíveis. Esses ajustes não estabelecem
um tempo garantido de conversão nem um ganho percentual para todos os aparelhos.

No [ensaio sintético registrado](desempenho-0.3.3.json), o mesmo clipe de quatro
segundos e orçamento de 300 KB levou 57,9/60,7 s na versão anterior e 29,6/25,0 s
na nova, em Edge/Windows, com o carregamento inicial excluído. A busca caiu de
22 para 18 amostras; ambos mantiveram q61, 12 fps, 48 quadros e 294.634 bytes.
Os hashes dos blocos de animação WebP e dos pacotes Opus coincidiram. O histórico
passou do teto de 1.000 para 71 entradas, sem percentuais repetidos. Isso é
evidência desse teste no desktop; o tempo no Android ainda precisa ser observado.
Os 22 testes web e os 66 testes do núcleo passaram. A análise compartilhada
também reproduziu as métricas individuais e continuou recusando a amostra
fortemente dessaturada em navegador real.

Após o deploy, a mesma conversão foi executada na **versão 0.3.3 publicada no
GitHub Pages**: 18,6 s, 71 entradas e os mesmos hashes de animação/áudio. O tempo
varia entre execuções; esse terceiro ensaio confirma o carregamento e a execução
do artefato público, sem substituir o teste de desempenho no Android.

### Suspensão no celular

A interface oferece ajuda retrátil para o caso “Conectando” e registra
ocultação/retomada da aba sem dados de autenticação. A consulta de estado ao
retornar não apaga a sessão nem abre uma conexão concorrente.

Screen Wake Lock, quando escolhido e disponível, atua somente durante a conexão
com a página visível. Pode ser recusado pelo navegador e é liberado ao ocultar
a aba, concluir ou cancelar a conexão, ou expirar/recusar o código; não oferece
execução em segundo plano nem altera ajustes do Android.
Esses limites estão documentados nas fontes primárias sobre
[ciclo de vida das páginas](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
e [Screen Wake Lock](https://developer.chrome.com/docs/capabilities/web-apis/wake-lock).

O diagnóstico `reachability: reconnecting` também ocorre na primeira conexão
antes de autenticar, conforme a [implementação pinada do núcleo](https://github.com/oxidezap/whatsapp-rust/blob/f94f5012904cbf09b5df88d9ebb18cd7ae146c12/src/client/lifecycle.rs#L2859).
Esse estado isolado não comprova queda e não provoca reinício do pareamento.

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
