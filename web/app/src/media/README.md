# Processamento de mídia no navegador

Parte do **Figurinhas do Pilas**, de **José Pilas**. MPL 2.0 e créditos MIT de
origem preservados nos arquivos correspondentes.

`BrowserMediaService` mantém uma fila de jobs em um Worker ES. O FFmpeg.wasm
single-thread usa seu Worker próprio, sem SharedArrayBuffer ou headers especiais.
`cancel()` rejeita os jobs e pede o encerramento explícito do core interno antes
de terminar o Worker externo; a próxima operação cria uma instância limpa.

- `inspect` e `preview`: metadados orientados e prévia compatível. MP4 H.264/AAC
  compatível é reutilizado; outros formatos recebem prévia MP4 local. A conversão
  final sempre lê a origem, não essa prévia reduzida.
- `convert`: mesmos limites, filtros, busca adaptativa, fases de prioridade,
  estimativas, confirmação integral e refinamento de qualidade do núcleo nativo.
  Inclui recorte, FPS fracionário, área de entrada/saída, áudio e EXIF.
- `importPair`: mesmas regras de duração, repetição/corte de ANMF e preservação
  de WebP/Opus. Não há recompressão silenciosa do WebP.
- Fontes tentam `WORKERFS`, que lê o `File` sob demanda. Quando indisponível, o
  executor usa uma cópia temporária em MEMFS e comunica erros de memória.
- Temporários são removidos em `finally`. Não existe filesystem Node no runtime.

`tools/port-native.mjs` é uma ferramenta de manutenção executada com Node no
repositório. Ela converte as fronteiras de I/O e operações binárias do núcleo
para `Uint8Array`/`DataView`, preservando o algoritmo. Não é importada no site.
Os arquivos gerados são código de navegador legível, sem um polyfill de Buffer.

O core FFmpeg 5.1.4 distribuído não decodifica ANIM/ANMF. A validação completa usa
quadros estáticos WebP e composição Canvas com blend/dispose; a busca fornece os
quadros decodificados aos filtros SSIM/signalstats. As mesmas escalas de análise
128/256 e limites de estrutura/cor/saturação são mantidos. A ponte reduz cada
quadro com Canvas antes de acumulá-lo, limitando memória; o resampling pode
produzir pontuações ligeiramente diferentes do executável nativo. Os testes
incluem uma imagem dessaturada, que deve ser recusada apesar de bons contornos.

## Verificações

As evidências sintéticas estão em `test/edge-evidence.json`. Foram executadas no
Edge sem isolamento de origem: conversão, lossless, par byte a byte, orçamento
de 100 KB, critérios de cor e cancelamento com zero Workers restantes.

No diretório raiz do repositório, o teste diferencial com a versão nativa usa:

```sh
node --import tsx --test web/app/src/media/test/native-equivalence.test.ts
```

A página `check.html` e os scripts `tools/*-check.js` são auxiliares de mantenedor
servidos pelo Vite, sem inclusão no bundle de produção. Os scripts Playwright
esperam execução a partir da raiz do repositório. `synthetic*.mp4` contêm apenas
padrões gerados por filtros lavfi e um tom de 440 Hz, sem conteúdo pessoal.
