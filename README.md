
# 🟠 Edit Master

**Seu espaço criativo. Suas ferramentas. Sua liberdade.**

O Edit Master é um projeto de editor de vídeo gratuito e de código aberto, desenvolvido para tornar a edição de vídeos mais acessível, moderna e eficiente.

Construído com **Tauri, React e Rust**, o projeto tem como objetivo oferecer uma experiência de edição completa, combinando ferramentas profissionais, inteligência artificial, integração com bibliotecas de mídia e bom desempenho até mesmo em computadores modestos.

Nossa proposta é criar uma alternativa aberta, sem mensalidades obrigatórias e com liberdade para que a comunidade participe do desenvolvimento.

## ✨ Nossa visão

Queremos que o Edit Master seja mais do que um simples editor de vídeos.

Um ambiente criativo no qual o usuário possa importar seus arquivos, editar, adicionar efeitos, trabalhar com áudio, gerar legendas, utilizar inteligência artificial e publicar seus projetos.

Tudo isso em uma interface moderna, com identidade visual própria em preto, branco e laranja.

## 🎬 Recursos e funcionalidades

### Edição de vídeo
- Dois modos: profissional, com tudo na tela, e iniciante, com uma etapa por vez. Dá para trocar a qualquer momento.
- Várias faixas, com encaixe automático, grupos, marcadores e clipes compostos.
- 38 transições, 24 efeitos, 18 filtros, LUT, curvas, fundo verde e máscaras.
- Textos com animação, legendas com a palavra falada em destaque e legendas em dois idiomas.
- Velocidade com curvas, câmera lenta suave, reverso e estabilização.
- Redução de ruído, equalizador, efeitos de voz, narração e música que abaixa quando alguém fala.

### Inteligência artificial no seu computador
Sem chave, sem conta e sem enviar seu vídeo para ninguém:
- Legendas automáticas com Whisper.
- Tradução de legendas com os modelos do Firefox.
- Recortar pessoas sem tela verde, seguir movimento e reenquadrar para vertical.

Quem já tem conta no GPT, Gemini ou Claude pode ligar a própria chave no AI Hub. É opcional.

### Media Hub
Busca de imagens, vídeos e sons livres sem chave, no Openverse, na Wikimedia Commons e na NASA. O autor e a licença ficam guardados junto do arquivo. Pexels, Pixabay e Freesound funcionam para quem tem a própria chave.

### Exportação e publicação
- MP4 e MOV em H.264 ou H.265, de 720p a 4K e de 24 a 60 FPS.
- GIF, foto do quadro e só o áudio.
- Aceleração pela placa de vídeo quando ela oferece.
- Publicação no YouTube, com as credenciais de quem publica.

## ⚡ Desempenho

O Edit Master está sendo desenvolvido com atenção especial à otimização.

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
| GitHub Actions | Automação de compilação |

## 🔓 Código aberto

O Edit Master utiliza a licença **GNU General Public License v3.0 (GPL-3.0)**. O texto completo está em [LICENSE](LICENSE).

Isso significa que a comunidade poderá estudar, modificar e redistribuir o software respeitando as condições da licença.

As licenças das partes de outros projetos estão em [docs/LICENCAS.md](docs/LICENCAS.md). As músicas e os efeitos que vêm no programa são de domínio público (CC0) e estão listados em [docs/SONS.md](docs/SONS.md).

Queremos incentivar contribuições, melhorias, correções e novas ideias.

## 🚧 Estado do projeto

O Edit Master ainda está em desenvolvimento.

As funcionalidades passam por implementação, testes e aperfeiçoamento antes de serem consideradas estáveis.

A 0.9.7 é a versão de testes antes da 1.0. Achou um defeito? Abra Configurações, Sobre, Diagnóstico completo, e mande o relatório junto.

## 🤝 Contribua

Você pode acompanhar o desenvolvimento, relatar problemas, sugerir melhorias e participar da evolução do projeto.

Toda contribuição construtiva é bem-vinda. O arquivo [CONTRIBUTING.md](CONTRIBUTING.md) mostra quem fez o projeto e como participar.

pode me mandar mensagem nesse discord:@kbyte_thebeast
futuramente seremos abertos a doações

**Edit Master — criatividade sem barreiras.**

---

*Projeto independente, gratuito e de código aberto. Recursos que utilizam serviços externos podem exigir credenciais próprias e estar sujeitos a custos ou condições dos respectivos fornecedores.*
