
# 🟠 Edit Master

**Seu espaço criativo. Suas ferramentas. Sua liberdade.**

O Edit Master é um projeto de editor de vídeo gratuito e de código aberto, desenvolvido para tornar a edição de vídeos mais acessível, moderna e eficiente.

Construído com **Tauri, React e Rust**, o projeto tem como objetivo oferecer uma experiência de edição completa, combinando ferramentas profissionais, inteligência artificial, integração com bibliotecas de mídia e bom desempenho até mesmo em computadores modestos.

Nossa proposta é criar uma alternativa aberta, sem mensalidades obrigatórias e com liberdade para que a comunidade participe do desenvolvimento.

**[⬇️ Baixar para Windows](https://github.com/Kbytetheprogrammer/Edit_Master/releases)** (Windows 10 e 11, 64 bits)

![Edit Master no modo Profissional](docs/imagens/profissional.webp)

## ✨ Nossa visão

Queremos que o Edit Master seja mais do que um simples editor de vídeos.

Um ambiente criativo no qual o usuário possa importar seus arquivos, editar, adicionar efeitos, trabalhar com áudio, gerar legendas, utilizar inteligência artificial e publicar seus projetos.

Tudo isso em uma interface moderna, com identidade visual própria em preto, branco e laranja.

| Menu principal | Modo Iniciante |
|---|---|
| ![Menu principal](docs/imagens/menu.webp) | ![Modo Iniciante](docs/imagens/iniciante.webp) |

| Gravar tela | Criar miniatura |
|---|---|
| ![Gravar tela](docs/imagens/gravador.webp) | ![Criar miniatura](docs/imagens/miniatura.webp) |

| Modelos de vídeo | Preparar um modelo |
|---|---|
| ![Modelos de vídeo](docs/imagens/modelos.webp) | ![Preparar um modelo](docs/imagens/modelo-aberto.webp) |

| Figurinhas animadas e GIFs | Aulas narradas na Ajuda |
|---|---|
| ![Figurinhas animadas e GIFs](docs/imagens/gifs.webp) | ![Aula narrada na Ajuda](docs/imagens/aula.webp) |

**[🖼️ Ver mais telas na galeria](docs/GALERIA.md)**

<sub>Figurinhas animadas: Noto Animated Emoji, do Google, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).</sub>

## 🎬 Recursos e funcionalidades

### Edição de vídeo
- Dois modos: Iniciante, com um passo por vez em abas, e Profissional, com tudo na tela. Dá para trocar a qualquer momento.
- Timeline com múltiplas faixas, encaixe automático, grupos, marcadores e clipes compostos. Dá para ir e voltar por ela a qualquer momento, também com o vídeo tocando.
- Recorte e divisão de clipes, corte pela fala e várias câmeras alinhadas pelo som.
- Organização de vídeos, imagens e áudios.
- Ferramentas de texto e sobreposição, com opacidade, animações, máscaras e fundo verde.
- Controles de volume e áudio, narração, equalizador e redução de ruído.
- 46 músicas e 148 efeitos sonoros prontos, de domínio público.
- 69 figurinhas animadas prontas, busca de GIFs livres sem chave e um lugar para guardar os seus.
- Transições, filtros e efeitos visuais, com opção de importar os seus.
- Animações prontas, como título com traço, nome na tela, contador e confete, com textos, cores e medidas à sua escolha.
- Giro em 3D de vídeos, imagens e textos, com Pitch e Yaw.
- Quadros-chave em praticamente todos os ajustes, curvas de velocidade, câmera lenta, reverso e estabilização.
- 16 modelos de vídeo com prévia em movimento, montados na batida da música: é só colocar os seus vídeos.
- Projetos salvos e reutilizáveis.

### Gravação de tela
- Tela inteira, uma janela, uma área ou só a webcam.
- Som do computador e microfone.
- Zoom automático nos cliques e teleprompter.
- Atalhos à sua escolha, que funcionam com outro programa na frente.

### Inteligência artificial — AI Hub
Direto no seu computador, sem chave e sem enviar o vídeo para ninguém:
- Legendas automáticas com Whisper.cpp, com a palavra falada em destaque.
- Tradução de legendas e legendas em dois idiomas.
- Recorte de pessoas sem fundo verde e reenquadramento para vertical.
- Desfoque que acompanha rostos e placas.
- Separação de voz e música.
- Sugestão de cortes curtos a partir da fala de um vídeo longo.

O Claude e o ChatGPT editam por você:
- Integração opcional, desligada por padrão, com o Claude, o Claude Code ou o ChatGPT instalado no seu computador. Você pede em texto e ele importa, corta, legenda e exporta no Edit Master, com tudo aparecendo na tela.
- O Claude Code também escreve animações, efeitos e transições em código dentro do projeto. O código só desenha no vídeo, sem acesso a arquivos nem à internet.

Integrações opcionais, para quem tem a própria chave:
- OpenAI GPT.
- Google Gemini.
- Anthropic Claude.

### Media Hub
Biblioteca integrada para pesquisar e utilizar, sem precisar de chave, no Openverse, na Wikimedia Commons e na NASA:
- Fotografias.
- Vídeos de stock.
- GIFs animados.
- Efeitos sonoros.
- Recursos de áudio.

As integrações respeitam as licenças e condições de utilização de cada fornecedor. O autor e a licença ficam guardados junto do arquivo. Pexels, Pixabay e Freesound funcionam com a chave de quem usa.

### Exportação e publicação
- Exportação em MP4 e MOV, com H.264, H.265 ou ProRes.
- Até 4K a 60 FPS.
- GIF, foto do quadro e só o áudio.
- O mesmo vídeo em vários formatos de uma vez: horizontal, vertical e quadrado.
- Pasta e disco dos vídeos à sua escolha.
- Aceleração por hardware quando compatível.
- Criação de miniaturas.
- Publicação direta no YouTube, com as credenciais de quem publica.

### Ajuda e atualizações
- 12 aulas curtas em vídeo dentro do programa, com a tela e a narração em português, inglês e espanhol, música baixa e botão de volume.
- O que mudou em cada versão, em Configurações, Sobre.
- Atualização automática: o programa procura a versão nova ao abrir, baixa sozinho e instala na abertura seguinte, nunca no meio de uma edição. Cada parte pode ser desligada.

## ⚡ Desempenho

O Edit Master está sendo desenvolvido com atenção especial à otimização. Três perfis, Ultra leve, Equilibrado e Completo, ajustam o programa ao computador, e o que pesa pode ser desligado.

Vídeos pesados ganham um proxy, uma cópia leve só para a prévia. A exportação usa sempre o original. Se o disco principal tem pouco espaço, os vídeos, os arquivos de trabalho e o próprio programa podem ir para outro disco, sem reinstalar.

Entre nossos objetivos estão:
- Consumo de memória controlado.
- Cache configurável.
- Carregamento inteligente de recursos.
- Animações adaptáveis ao computador.
- Suporte a computadores modestos.
- Redução de operações desnecessárias em disco.

## 🛠️ Tecnologias

| Tecnologia | Utilização |
|---|---|
| Tauri 2 | Aplicativo desktop |
| React | Interface |
| TypeScript/JavaScript | Lógica da interface |
| Rust | Backend e integração com o sistema |
| FFmpeg | Processamento e exportação de mídia |
| Whisper.cpp | Transcrição local |
| Bergamot (Mozilla) | Tradução local de legendas |
| MediaPipe | Recorte de pessoas e rostos |
| ONNX Runtime e Spleeter | Separação de voz e música |
| GitHub Actions | Automação de compilação |

## 🔓 Código aberto

O Edit Master utiliza a licença **GNU General Public License v3.0 (GPL-3.0)**. O texto completo está em [LICENSE](LICENSE).

Isso significa que a comunidade poderá estudar, modificar e redistribuir o software respeitando as condições da licença.

As partes de outros projetos estão em [docs/LICENCAS.md](docs/LICENCAS.md), e as músicas e os efeitos em [docs/SONS.md](docs/SONS.md).

Queremos incentivar contribuições, melhorias, correções e novas ideias.

### Code signing policy

Quem aprova cada versão, como o setup é gerado e o que o programa envia pela internet: [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md).

## 🚧 Estado do projeto

O Edit Master já tem uma versão completa para usar e continua em desenvolvimento.

As funcionalidades passam por implementação, testes e aperfeiçoamento antes de serem consideradas estáveis.

O que já alcançamos:
- ✅ Ferramentas essenciais de edição completas.
- ✅ Motor de renderização próprio, igual no monitor e no arquivo exportado.
- ✅ Exportação confiável até 4K e 60 FPS.
- ✅ AI Hub e Media Hub integrados, funcionando sem chave.
- ✅ Gravação de tela e webcam, com atalhos à sua escolha.
- ✅ Modelos de vídeo prontos, com prévia em movimento.
- ✅ Integração opcional com o Claude, o Claude Code e o ChatGPT instalados no computador.
- ✅ Animações em código, prontas ou escritas pelo Claude Code.
- ✅ Vídeos, arquivos de trabalho e o próprio programa no disco que você escolher.
- ✅ Publicação no YouTube.
- ✅ Instalador Windows próprio e simplificado, com escolha do que instalar.
- ✅ Interface em português, inglês e espanhol, com aulas em vídeo narradas na Ajuda.
- ✅ Diagnóstico completo dentro do programa, para achar defeitos.
- ✅ Figurinhas animadas e GIFs na prévia e no vídeo exportado.
- ✅ Atualizações automáticas pelo GitHub, conferidas antes de instalar, que entram sozinhas ao abrir o programa.

O que vem pela frente:
- 🎯 Assinatura digital do instalador, para o Windows não mostrar aviso.
- 🎯 Mais testes em computadores diferentes, até a versão estável.
- 🎯 Auditoria de segurança e estabilidade.

## 🤝 Contribua

Você pode acompanhar o desenvolvimento, relatar problemas, sugerir melhorias e participar da evolução do projeto.

Toda contribuição construtiva é bem-vinda. O [CONTRIBUTING.md](CONTRIBUTING.md) mostra quem já fez parte do projeto e como participar.

pode me mandar mensagem nesse discord:@kbyte_thebeast
futuramente seremos abertos a doações

**Edit Master — criatividade sem barreiras.**

---

*Projeto independente, gratuito e de código aberto. Recursos que utilizam serviços externos podem exigir credenciais próprias e estar sujeitos a custos ou condições dos respectivos fornecedores.*
