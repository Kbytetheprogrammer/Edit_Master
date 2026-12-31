# Partes de outros projetos

| Parte | Uso | Licença |
|---|---|---|
| [FFmpeg](https://ffmpeg.org) (compilação do [BtbN](https://github.com/BtbN/FFmpeg-Builds)) | Ler, converter e mixar | GPL-3.0 ou posterior, nesta compilação |
| [Whisper.cpp](https://github.com/ggml-org/whisper.cpp) e modelos Whisper | Legendas automáticas | MIT |
| [Bergamot Translator](https://github.com/browsermt/bergamot-translator) | Traduzir legendas | MPL-2.0 |
| [Modelos de tradução do Firefox](https://github.com/mozilla/translations) | Traduzir legendas, baixados no primeiro uso | MPL-2.0 |
| [MediaPipe](https://github.com/google-ai-edge/mediapipe) e modelos | Recortar pessoas e achar rostos | Apache-2.0 |
| [Spleeter](https://github.com/deezer/spleeter), da Deezer, em arquivos do [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | Separar voz e música, baixado no primeiro uso | MIT |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | Rodar o Spleeter no computador | MIT |
| [cpal](https://github.com/RustAudio/cpal) | Gravar o som do computador | Apache-2.0 |
| [Tauri](https://tauri.app) | Janela do programa | MIT ou Apache-2.0 |
| [React](https://react.dev) | Interface | MIT |
| [Lucide](https://lucide.dev) | Ícones | ISC |
| [Barlow](https://github.com/jpt/barlow) | Fonte da interface | SIL OFL 1.1 |
| [Anton](https://github.com/googlefonts/AntonFont) | Letreiro do menu principal quando o Windows não tem a Impact, e textos | SIL OFL 1.1 |
| [Caveat](https://github.com/googlefonts/caveat) e [DM Serif Display](https://github.com/googlefonts/dm-fonts) | Fontes para os textos | SIL OFL 1.1 |
| [ring](https://github.com/briansmith/ring) | Conferir a assinatura das atualizações | Apache-2.0 e ISC |
| [toml_edit](https://github.com/toml-rs/toml) | Conectar o ChatGPT sem mexer no resto da configuração dele | MIT ou Apache-2.0 |
| [QuickJS-ng](https://github.com/quickjs-ng/quickjs), pelo [quickjs-emscripten](https://github.com/justjake/quickjs-emscripten) | Rodar, separado do programa, o código das animações | MIT |
| [Noto Animated Emoji](https://googlefonts.github.io/noto-emoji-animation/), do Google | 69 figurinhas animadas em `src-tauri/figurinhas`, diminuídas para 320 px | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), conforme [o anúncio do Google](https://developers.googleblog.com/en/updates-to-emoji-new-characters-new-animation-new-color-customization-and-more/). Quem publica precisa dar o crédito |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), vozes `pf_dora`, `af_heart` e `ef_dora` | Narração das aulas. O programa leva só o áudio pronto, não o modelo | Apache-2.0 |
| [Drifting Piano](https://freemusicarchive.org/music/holiznacc0/background-music/drifting-piano/), de HoliznaCC0 | Música de fundo das aulas | CC0 1.0 |
| Imagens e prévias dos modelos | Exemplos dos modelos de vídeo | Feitas por código neste projeto (`tools/modelos`) |
| Músicas e efeitos sonoros | Biblioteca de sons | CC0 1.0, lista completa em [SONS.md](SONS.md) |

A mídia baixada pelo Media Hub tem a licença indicada em cada resultado. O programa usa a API do Openverse, mas não é feito nem aprovado por ele, pela Wikimedia ou pela NASA.
