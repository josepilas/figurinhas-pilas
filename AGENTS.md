# Criador de Figurinhas do Pilas

Aplicação frontend de JOSÉ PILAS para criar figurinhas animadas com som, escolher
trecho e recorte, personalizar nome/autor e enviar diretamente ao WhatsApp.
A versão principal é estática, em GitHub Pages, e funciona sem instalação.
A interface original de `estudio/public/` é reutilizada; não recrie o editor.

## Desenvolvimento

- `npm ci --prefix web/app`: prepara o ambiente do mantenedor.
- `npm test --prefix web/app`: verifica equivalência, segurança e preservação da UI.
- `npm run build --prefix web/app`: gera HTML, CSS, Workers e WASM estáticos.
- `npm run preview --prefix web/app`: confere o artefato de produção localmente.
- `web/app/src/media/`, `storage/` e `whatsapp/`: serviços browser separados.
- Não introduza backend, bridge, Node runtime, API intermediária ou polyfills Node na aplicação web.
- Preserve QR e código de oito caracteres; nunca registre códigos de pareamento.

Referência da versão nativa anterior:

- `npm start`: abre o criador no navegador.
- `npm run check`: confere TypeScript e executa os testes; requer FFmpeg/ffprobe.
- `npm start -- --no-connect --no-open`: inicia sem conexão nem abertura de navegador para testes locais.
- `src/`: conversão, WebP e envio de mídia.
- `estudio/server.ts` e `estudio/lib/`: servidor local, biblioteca e conexão.
- `estudio/public/`: interface em HTML, CSS e JavaScript.
- `test/`: testes com mídia sintética e conexões simuladas.

## Cuidados

- Responda em português do Brasil e mantenha os textos da interface claros.
- Nunca leia, exponha, copie ou publique o conteúdo de `.env` ou `sessao/`.
- Nunca publique vídeos, figurinhas ou dados de uso de `saida/`, `estudio/tmp/`,
  `estudio/thumbs/` e `estudio/config.json`; mantenha essas pastas no `.gitignore`.
- Não envie mensagens reais durante testes sem pedido explícito do usuário.
- A conversão deve continuar local. Evite dependências novas sem necessidade.
- O projeto usa MPL 2.0. Preserve os créditos de origem em `NOTICE` e a licença
  MIT correspondente em `LICENSES/upstream-MIT.txt`.
- Depois de mudanças no código, rode `npm run check`. Confira a interface quando
  alterar HTML, CSS ou o comportamento do editor.
