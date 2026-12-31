# Edit Master — Contexto de desenvolvimento

> Documento de continuidade do projeto. Atualize este arquivo quando decisões, escopo, estado técnico ou prioridades mudarem.
>
> **Regra importante:** este documento é um resumo operacional, não substitui o código, os testes, os commits nem a verificação do GitHub Actions. Antes de continuar uma tarefa, confira o estado atual da branch e os arquivos relevantes.

## Repositório e branch de trabalho

- Repositório: https://github.com/Kbytetheprogrammer/Edit_Master
- Branch de trabalho: `claude/project-thread-7nig3r` (PR 5), criada sobre `claude/edit-master-1.0-polido`
- Aplicativo: Edit Master
- Versão publicada: 1.0.1, em 30/12/2026. A 1.0.2 traz a escolha do disco dos vídeos e do programa, animações em código com o Claude Code, as aulas em três idiomas e o modo desenvolvedor.
- Ao mudar a versão, altere `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `installer/Wizard.cs` e `installer/app.manifest`.
- Tecnologias principais: Tauri 2, React, JavaScript, Rust, FFmpeg/FFprobe, Whisper.cpp e GitHub Actions.
- Alvo inicial de distribuição: Windows, instalador NSIS em um único `.exe`.

## Como trabalhar com o responsável pelo projeto

- O responsável quer receber **um único candidato integrado da versão 1.0** para testar, não instaladores intermediários a cada pequena alteração.
- Implementar e integrar as funcionalidades em commits menores é aceitável; não solicitar que ele instale e teste cada build intermediário.
- Antes de chamar uma versão de estável/oficial, executar testes automatizados, revisar o código, validar o pipeline e verificar o instalador tanto quanto o ambiente permitir.
- Ser transparente: CI verde não equivale a teste manual da interface e do aplicativo no Windows. Não afirmar que o app foi aberto ou testado manualmente se isso não aconteceu.
- O responsável pretende testar o candidato 1.0 integrado uma vez. Corrigir os problemas encontrados antes de publicar a versão oficial estável.
- Conversa em português brasileiro, tom direto e informal. Não exagerar promessas nem declarar recursos prontos sem evidência.

## Objetivo da versão 1.0

Entregar uma versão Windows integrada, utilizável e confiável, priorizando o funcionamento correto das funções essenciais em vez de uma lista extensa de recursos apenas aparentes.

Escopo planejado para 1.0:

1. Edição de vídeo e timeline, importação de mídia, edição básica e exportação MP4 com FFmpeg.
2. FFmpeg e FFprobe incluídos no instalador Windows para exportação e validação do arquivo.
3. Legendas locais com Whisper.cpp e um modelo multilíngue pequeno incluído para uso inicial; modelos maiores podem ser opcionais.
4. Media Hub com busca sem chave (Openverse, Wikimedia Commons e NASA). Pexels, Pixabay e Freesound continuam para quem tem a própria chave.
5. Publicação no YouTube, sujeita à configuração OAuth e à API do Google pelo usuário.
6. Interface traduzida para português, inglês e espanhol.
7. Temas visuais consistentes em toda a interface.
8. Central de ajuda.
9. Atualizações automáticas via GitHub **somente na versão oficial 1.0**; builds de desenvolvimento/beta não devem oferecer atualização automática como se fossem releases oficiais.
10. Armazenamento de mídia em outra unidade/pasta (por exemplo, aplicativo no SSD e arquivos de vídeo no HD), preservando os originais.
11. Instalação e desinstalação Windows confiáveis, com instalador NSIS único.
12. Revisão de estabilidade, segurança, desempenho, licenças e empacotamento.

## Decisões da 0.9.7 (não desfazer sem o responsável pedir)

- O nome mostrado é sempre **Edit Master**, nunca "Edit_Master". O letreiro do menu principal é "EDIT" e "MASTER" num bloco laranja.
- **Menu principal** simples: Iniciar projeto, Carregar projeto, Acesso rápido e uma engrenagem só, no canto escolhido em Painéis e janelas. O formato do vídeo é escolhido depois de Iniciar projeto.
- **FFmpeg e Whisper** do setup são usados sozinhos. Não há o que escolher.
- **Sons prontos** em `src-tauri/sons` (só CC0, ver `docs/SONS.md`). Música da NCS e áudios de memes famosos não podem ir dentro do programa: a licença não deixa redistribuir. A pessoa guarda os dela em Meus sons.
- **Três perfis** (Ultra leve, Equilibrado, Completo) mais os ajustes de cada item. As animações fazem parte do perfil. Na primeira abertura o programa olha memória, processador e placa de vídeo, só neste computador, e recomenda um perfil.
- **Importar** transições (`.glsl` do gl-transitions), efeitos (`.glsl` do Shadertoy de uma imagem), textos e estilos (`.emestilo`) e fontes. Tudo passa por `clean()` em `src/core/own.js` e pelo teste de `src/ui/ownTest.js`. Um arquivo importado só desenha: não roda programa.
- **Tela cheia por padrão**, com janela e janela sem borda. Sempre há botões para minimizar e fechar (`WindowBar.jsx`, fora da barreira de erro).

### Segunda rodada da 0.9.7

A primeira 0.9.7 não foi publicada. Esta é a primeira pública. O que mudou por pedido do responsável:

- **Aulas** em H.264 (`.mp4`), cada uma na aba do seu assunto na Ajuda. A primeira 0.9.7 dizia "não está instalada" para qualquer falha do vídeo, e o diagnóstico só lia os arquivos, sem abrir a Ajuda. Agora `screens.jsx` abre cada aula e espera ela andar.
- **Componentes** (`src-tauri/src/components.rs`): FFmpeg, Whisper e aulas entram e saem a qualquer hora, no setup ou no programa. O gravador é um interruptor, porque usa o FFmpeg e não traz arquivo próprio.
- **Placa de vídeo** (`graphics.rs`): a lista vem do Windows (DXGI). Com duas placas o programa mede as duas; a escolha fica em Otimização. A opção do WebView2 só é usada com duas placas de verdade.
- **Segundo plano**: ligado em computador bom, desligado em fraco.
- **Memes** por busca na internet e importação. Foto de banco com marca d'água não vai dentro do programa: a licença não deixa.
- **Gravador** (`recorder.rs`, `src/ui/recording.js`): tela pelo `ddagrab` e janela pelo `gfxcapture` do FFmpeg, com `gdigrab` se falhar, som do computador pelo cpal, webcam e microfone pelo WebView2, cada um em seu arquivo. Os cliques ficam num arquivo ao lado e viram zoom em quadros-chave (`src/core/recording.js`). Inspirado nas ideias do OBS, sem usar nada dele.
- **Esconder rosto ou placa** (`src/core/censor.js`, `src/engine/vision.js`): camada de ajuste com máscara em quadros-chave. A placa precisa de um quadro desenhado pela pessoa.
- **Cortes curtos** (`src/core/highlights.js`): regras sobre a fala, sem modelo de IA.
- **Minha marca** (`src/core/brand.js`), **miniatura** (`src/ui/thumbnail.js`), **vários formatos** (`src/core/shapes.js`), **busca** com Ctrl+K (`src/ui/Palette.jsx`), **abertura** (`src/ui/opening.js`).
- **Bipe em palavrão: cancelado pelo responsável.** Não criar.
- **Atualização automática pelo GitHub: só na 1.0.**

### Terceira rodada da 0.9.7

Pedida em 29/12/2026, antes de publicar. A compilação 204 não foi publicada.

- **Setup e desinstalador** redesenhados: cena animada em `installer/Scene.cs`, telas em `Setup.cs` e `Uninstaller.cs`. `/CONFERIR=arquivo` monta todas as telas, nas três línguas e em quatro escalas, e falha se uma opção ficar por cima de outra ou se um texto for cortado. O workflow "Telas do setup" faz só isso, em poucos minutos.
- **Giro 3D** (`src/core/plane.js`): `pitch` e `yaw` são ajustes como os outros, com perspectiva igual no monitor, nas alças e na exportação. Nomes: Pitch/Yaw em português e inglês, Cabeceo/Guiñada em espanhol.
- **Quadros-chave em ajustes de dentro** do texto, da forma, da máscara, do fundo verde, do filtro, do LUT e dos efeitos: o nome tem ponto, como `text.size` ou `fx.blur`. Quem traduz o nome em limites é `settingOf`, em `catalog.js`. Um ajuste novo entra em `PARAMS` e ganha quadro-chave sozinho.
- **Integração com o Claude**, opcional e desligada por padrão:
  - `src/core/claudeTools.json` é a lista de comandos, usada pelos dois lados. `src/core/claude.js` confere o pedido e faz a mudança no projeto; `src/ui/claude.js` liga cada comando ao editor.
  - `src-tauri/src/claude.rs`: com a opção ligada, o programa escuta só em 127.0.0.1, em porta sorteada, com uma chave nova a cada vez, guardada em `dados/claude.json`. `edit-master.exe --claude` é o servidor MCP (stdio) que o Claude abre; ele repassa os pedidos e abre o programa se estiver fechado.
  - "Instalar no Claude" cria `Edit Master.mcpb` e abre no Claude para Windows. No Claude Code é um comando.
  - Regras: só arquivos do próprio computador (caminho de rede é recusado), nada é apagado do disco, exportação nunca grava por cima, projeto novo é recusado se houver mudança sem salvar, e cada edição é um passo do desfazer. Um comando novo segue as mesmas regras.

### Correções depois da compilação 209

- **Volume animado na exportação:** `envelope()`, em `engine.rs`, escreve a curva como uma árvore equilibrada de `if`. O FFmpeg recusa mais de 96 parcelas somadas ("Cannot allocate memory") e também `if` dentro de `if` em fila. Não voltar para nenhum dos dois.
- **Legendas de vários arquivos** passam por `captionFiles()`, em `captions.js`, de uma vez só. Arquivo por arquivo, uma música sem fala apagava as legendas da narração. "Transcrição pronta" só aparece se alguma legenda entrou.

## Aulas em vídeo

`node tools/aulas/gravar.cjs <pasta com as cenas> [aula]` abre o editor de verdade num navegador, faz a aula e grava `src-tauri/aulas/*.mp4` e `src/core/lessons.js`. Ao mudar a tela que uma aula mostra, grave de novo só essa aula. Na aula de legendas a resposta do Whisper é um texto de exemplo, porque as cenas não têm fala.

## Decisões da 0.9.5 (não desfazer sem o responsável pedir)

- **Dois modos** com o mesmo projeto: profissional (tudo na tela) e iniciante (etapas em abas). Trocar não perde seleção, cursor nem desfazer. A aba no canto superior direito mostra o modo atual.
- **Layout** com a disposição do CapCut, sem usar marca, ícone ou arte dele. O responsável não quer cara de "feito por IA": sem enfeites, brilhos, emojis nem cartões à toa.
- **Formato quadrado (padrão) ou arredondado** em Configurações › Personalização.
- **Configurações em abas**, no estilo de um ambiente Linux, com busca.
- **PC fraco ou intermediário é o alvo.** Tudo que pesa pode ser desligado em Otimização. A exportação sai sempre completa.
- **Nada essencial pede chave.** AI Hub e Media Hub abrem funcionando. Serviços com chave são um extra. Nunca embutir uma chave no programa: o código é aberto.
- **Sem lixo:** "Verificar arquivos duplicados" e recursos parecidos foram removidos de propósito.

## Como o programa funciona

### Um desenho só para monitor e exportação

`src/engine/renderer.js` (WebGL2) desenha cada quadro, tanto no monitor quanto na exportação, então os dois não podem ficar diferentes. O Rust (`src-tauri/src/engine.rs`) abre os vídeos com FFmpeg, entrega os quadros, codifica, mixa o som e cria as cópias tratadas (reverso, estabilização, ruído, voz).

| Lugar | O que tem |
|---|---|
| `src/core/` | Modelo do projeto (`project.js`, `format: 2`), cena de cada instante, legendas, tradução por frase, catálogo de efeitos e abertura de projetos antigos. Sem interface, fácil de testar |
| `src/engine/` | Renderizador, sombreadores, som, exportação, visão (recortar pessoa, rastrear, reenquadrar) e tradutor |
| `src/ui/` | Editor, biblioteca, ajustes, linha do tempo, monitor, configurações, temas e estado (`store.js`) |
| `src/diagnostics/` | Diagnóstico completo |
| `src-tauri/src/engine.rs` | Motor de vídeo. Uma operação por nome em `call()` |
| `src-tauri/src/recorder.rs` | Gravador de tela e som do computador |
| `src-tauri/src/components.rs` | O que pode ser instalado depois: FFmpeg, Whisper, aulas e gravador |
| `src-tauri/src/graphics.rs` | Lista das placas de vídeo |
| `src-tauri/src/online.rs` | Busca de mídia sem chave e download dos modelos |

A faixa 0 é a de baixo (Principal). Projetos da 0.9.1 são convertidos ao abrir.

### Inteligência no próprio PC

- **Legendas:** Whisper.cpp. O modelo `tiny` vem no setup; `base`, `small` e `medium` são baixados do Hugging Face quando a pessoa escolhe mais precisão, e conferidos por SHA-256.
- **Tradução de legendas:** modelos do Firefox (Mozilla) rodando em WebAssembly com o Bergamot. São baixados no primeiro uso, 26 MB por direção. Pares sem inglês passam pelo inglês. As frases vão inteiras para o tradutor e voltam divididas nas legendas certas (`src/core/bilingual.js`).
- **Recortar pessoa, rastrear e reenquadrar:** MediaPipe, com os modelos dentro do programa.

### Media Hub sem chave

O Rust guarda os resultados e a interface só pede o download pelo identificador, então ela não consegue mandar baixar um endereço qualquer. Só HTTPS público. O autor e a licença ficam num arquivo ao lado da mídia e no projeto. O Openverse pede limite de uso, crédito e aviso de que o programa não é aprovado por ele.

### Textos e idiomas

O código usa português em `t('…')`. As traduções ficam em `src/ui/words.js`; um teste falha se faltar alguma em inglês ou espanhol. Mensagens do motor ficam em `MESSAGES`, no mesmo arquivo.

### Temas

Cada tema troca só as variáveis de cor (`src/ui/themes.js`). Não escrever cores fixas nos componentes.

## Diagnóstico completo

Só roda quando alguém pede: Configurações › Sobre, ou Ctrl+Shift+D. Testa o motor, cada efeito e transição, combinações, exportações, o modelo com edições ao acaso e todas as telas. O relatório diz o arquivo, os passos para repetir e o número da sorte usado.

- `edit-master.exe --autoteste C:\caminho\relatorio.txt` roda sozinho, grava o relatório e fecha (código 0 sem falhas, 3 com falhas). O teste do setup no GitHub usa isso no programa instalado.
- Para desenvolver sem Windows: `cargo run --example bridge -- 1430 /tmp/ponte` dentro de `src-tauri`, e `npm run dev` em outro terminal. A interface abre num navegador comum com o motor de verdade.
- O que ele não vê está em `LIMITS`, em `src/diagnostics/suite.js`, e aparece em todo relatório. Não prometer que ele acha qualquer bug.

## Decisões da 1.0

- **Modelos** (`src/core/templates.js`): cada modelo é uma função que descreve a montagem inteira. As imagens são *lugares* (`clip.slot`): `fillSlot` faz qualquer arquivo cobrir o seu pedaço da tela com a duração e o movimento do modelo, e `swapSlot` troca todos os clipes do mesmo lugar. Vídeo curto fica mais lento em vez de deixar buraco. Os testes conferem buracos, sobreposição e cobertura em várias proporções.
- As cenas de exemplo são desenhadas por código (`tools/modelos/cenas.js`) e as prévias são gravadas pelo próprio motor (`tools/modelos/gerar.cjs`) em `src-tauri/modelos`. Mudou um modelo, gere a prévia dele de novo. Os cortes seguem a batida medida nas músicas do programa.
- A Incursão é nossa versão da tendência: uma cópia virada do mesmo vídeo, com máscara no meio da tela. Não leva música, nome nem marca de terceiros.
- **Atualização** (`src-tauri/src/updates.rs`): lê `atualizacao.json` da última versão publicada no GitHub, confere a assinatura Ed25519 e o SHA-256 do setup e só então o abre com `/ATUALIZAR`. A chave privada fica no segredo `EDIT_MASTER_SIGNING_KEY`; a pública entra no programa durante o build. Sem o segredo, o build sai com a atualização desligada. O GitHub não devolve pré-lançamento como última versão.
- **Quando procurar** (1.0.1, `src/core/updating.js`): a cada abertura, na volta do ícone perto do relógio, ao entrar em Atualizações e, com o programa aberto, a cada 12 horas. O download começa sozinho, nunca durante gravação ou exportação, e uma tentativa que não terminou só recomeça sozinha depois de 12 horas. Quem publica precisa lembrar que o aviso da versão nova segue as regras da versão que a pessoa já tem.
- **Aulas com narração** (1.0.1, `tools/aulas`): o que a voz diz fica em `falas.cjs`, separado do passo escrito. `voz.py` fala com o Kokoro (Apache-2.0; vozes `pf_dora`, escolhida pelo kbyte, `af_heart` e `ef_dora`), e `gravar.cjs` filma no ritmo da voz: `|` corta a fala em partes e `cue()` espera a parte seguinte. Desde a 1.0.2 cada idioma tem o seu filme, com o programa e a voz nesse idioma (`primeiro.mp4`, `primeiro.en.mp4`, `primeiro.es.mp4`); por isso, tudo o que a voz e os passos chamam pelo nome precisa ser igual ao que está em `words.js`. A música é `drifting-piano`, uns 10 dB abaixo da voz e mais baixa ainda enquanto ela fala. Grave a partir de uma cópia parada da página: mudar o código durante a filmagem estraga a gravação.
- **Pastas** (1.0.2, `src-tauri/src/places.rs`): o lugar dos vídeos e o da pasta de trabalho ficam em `dados`. A pasta de trabalho é copiada, conferida e só então apagada do disco antigo. Se o disco escolhido não está ligado, vale a pasta padrão até ele voltar.
- **Mudar o programa de disco** (1.0.2, `installer/Mover.cs`): quem faz é o `EditMasterUninstaller.exe /MOVER=pasta`, a partir de uma cópia temporária e com permissão de administrador. Copia, confere, aponta registro e atalhos para a pasta nova e só depois apaga a antiga. Os assistentes conectados são corrigidos na abertura seguinte.
- **Código no vídeo** (1.0.2, `src/engine/codeWorld.js`, `src/core/codeClip.js`): o clipe `code` guarda o programa e os valores dos ajustes. O código roda no QuickJS em WebAssembly, sem acesso a nada, e só anota comandos de desenho; quem desenha é o programa. Tem limite de tempo, memória e comandos por quadro. O mesmo instante precisa dar sempre o mesmo desenho, porque a exportação e o monitor pedem quadros em ordens diferentes. Imagens dentro do código ficaram de fora.
- **Claude Code** (1.0.2, `src-tauri/src/claude_code.rs`): conecta pelo próprio `claude mcp add` ou, sem o comando, escrevendo só a nossa entrada em `~/.claude.json`. As ferramentas ficam em `src/core/claudeTools.json`, lido pelo Rust e pelo JavaScript.
- **Modo desenvolvedor** (1.0.2, `src-tauri/src/developer.rs`, `src/dev`): só tira prints. Abre com sete cliques na versão, em Sobre, e com a chave que está em `dados/modo-desenvolvedor.txt`, criada no próprio computador. A chave nunca entra no código, no GitHub nem no chat. `edit-master.exe --prints <chave> [--idioma en] [--tema laranja] [--tamanho 1600x900] [--escala 2]` tira todas e fecha. O setup de teste faz isso com uma chave inventada na hora.
- **O que mudou** (`src/core/changes.js`): toda versão nova precisa da sua entrada, nos três idiomas. O teste confere.
- **GIFs** (1.0.1, `src/ui/Gifs.jsx`, `src/core/gifs.js`): GIPHY e Tenor ficaram de fora, porque pedem chave e proíbem guardar cópias. A busca usa Commons e Openverse, só com GIFs que se mexem. As figurinhas são WebP em `src-tauri/figurinhas`, feitas por `tools/figurinhas`. O FFmpeg não mede WebP animado: quem mede é `animationOf`, em `stills.js`.
- **Assistentes** (`src-tauri/src/assistants.rs`): reconhece Claude, Claude Code, ChatGPT e Codex pelas pastas deles. No ChatGPT, escreve só a nossa entrada em `~/.codex/config.toml` e guarda uma cópia do arquivo.
- **Atalhos do gravador** (`src-tauri/src/hotkeys.rs`): teclas globais do Windows. Fora de uma gravação, só a de começar fica registrada, e a pessoa pode desligar.
- **Animação do setup** (`installer/Scene.cs`): uma linha de execução própria desenha junto com a tela. `/MEDIR=arquivo` mede os quadros; o teste liga a animação porque o Windows do Actions vem com ela desligada.

## Instalação e desinstalação

| Arquivo | Função |
|---|---|
| `installer/Wizard.cs` | Janela, controles e detecção da instalação, usados pelos dois programas |
| `installer/Setup.cs` | Instalador: escolhe pasta, componentes e disco e roda o pacote NSIS embutido em silêncio |
| `installer/Uninstaller.cs` | Desinstalador próprio, aberto pelo Windows e pelo aplicativo |
| `src-tauri/nsis/installer-hooks.nsh` | O que o pacote NSIS faz além do modelo padrão do Tauri |
| `installer/prepare-media-tools.ps1` | Baixa FFmpeg e Whisper e confere os hashes |
| `installer/build-installer.ps1` | Monta o setup final em `installer/out` |
| `installer/test-setup.ps1` | Instala, abre, atualiza e desinstala no Windows do GitHub Actions |

- O modelo NSIS é o do próprio Tauri. A cópia modificada foi removida porque tinha perdido barras invertidas e, com isso, não detectava o WebView2 nem apagava as preferências.
- O setup nunca fecha o editor à força e a desinstalação nunca apaga projetos. Preferências e chaves só saem se a pessoa marcar a opção.
- O FFmpeg vem da série 8.1 publicada pelo BtbN, conferido com a lista de hashes da mesma publicação; o Whisper está fixo na versão 1.9.6.
- O Actions publica o `.exe` direto, sem `.zip` (`archive: false`).
- O setup não tem assinatura Authenticode, então o SmartScreen pode avisar na primeira execução.
- Chaves privadas de assinatura devem ficar em GitHub Actions Secrets. Nunca pedir ao usuário para enviar uma chave privada no chat.
- O atualizador automático só deve ser ativado no release oficial, com verificação de assinatura.

## Próximas prioridades

1. Teste da 1.0 pelo responsável num computador real e correção do que aparecer.
2. Chave de atualização criada pelo responsável e primeira atualização de verdade, de uma versão para a seguinte.
3. Assinatura do setup pela SignPath, pedida pelo responsável.

## Critério para declarar 1.0 oficial

Não publicar como estável apenas porque o CI passou. Exigir:
- Testes automatizados relevantes passando.
- Build de produção e build Tauri/NSIS validados.
- Recursos empacotados verificados.
- Instalação, inicialização, exportação e desinstalação verificadas em Windows real.
- Teste do candidato pelo responsável e correção dos problemas encontrados.
- Verificação das licenças, dependências e segurança.
- Atualizador oficial testado sem afetar builds de desenvolvimento.

---

**Última consolidação deste documento:** 2026-12-29.  
**Branch de referência:** `claude/project-thread-8kspli`.
