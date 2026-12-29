# Contribua com o Edit Master

O Edit Master é gratuito e de código aberto, com a licença [GPL-3.0](https://github.com/Kbytetheprogrammer/Edit_Master/blob/claude/project-thread-7nig3r/LICENSE). Qualquer pessoa pode usar, estudar, mudar e ajudar a melhorar.

## 👥 Quem fez o projeto

| Quem | O que fez |
|---|---|
| **kbyte** ([@Kbytetheprogrammer](https://github.com/Kbytetheprogrammer)) | Criou o Edit Master. Cuida da ideia, do visual, das decisões e dos testes. |
| **Claude** ([@claude](https://github.com/claude)), IA da Anthropic | Escreve código, testes e documentação junto com kbyte. |

O seu nome também pode entrar aqui. Quando a sua contribuição for aceita, coloque uma linha nesta tabela no mesmo pull request.

A lista automática do GitHub fica em [Contributors](https://github.com/Kbytetheprogrammer/Edit_Master/graphs/contributors). As partes feitas por outros projetos, com suas licenças, estão em [docs/LICENCAS.md](https://github.com/Kbytetheprogrammer/Edit_Master/blob/claude/project-thread-7nig3r/docs/LICENCAS.md) e [docs/SONS.md](https://github.com/Kbytetheprogrammer/Edit_Master/blob/claude/project-thread-7nig3r/docs/SONS.md).

## 🐞 Achou um defeito?

1. Abra uma [issue](https://github.com/Kbytetheprogrammer/Edit_Master/issues) e conte o que você fez, o que esperava e o que aconteceu.
2. Coloque a versão, que fica em **Configurações, Sobre**. O relatório do **Diagnóstico completo** ajuda muito.

Olhe o relatório antes de publicar e tire o que for pessoal.

## 💡 Tem uma ideia?

Abra uma [issue](https://github.com/Kbytetheprogrammer/Edit_Master/issues) contando o que você quer fazer no vídeo e o que falta hoje. Um print ou um exemplo de outro programa ajuda.

## 🛠️ Quer mexer no código?

O código mais novo está no branch [`claude/project-thread-7nig3r`](https://github.com/Kbytetheprogrammer/Edit_Master/tree/claude/project-thread-7nig3r), que ainda não entrou no `main`.

Você precisa de Windows 10 ou 11, [Node.js](https://nodejs.org) 22 ou mais novo, [Rust](https://rustup.rs) e as [ferramentas que o Tauri pede](https://v2.tauri.app/start/prerequisites/).

```bash
git clone https://github.com/Kbytetheprogrammer/Edit_Master.git
cd Edit_Master
git switch claude/project-thread-7nig3r
npm ci
npm run tauri:dev
```

Antes de enviar, rode:

```bash
npm run lint
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

Alguns testes do motor usam o FFmpeg. Sem ele no computador, esses testes passam sem conferir nada.

Depois, crie um branch, faça a mudança e abra um pull request explicando o que mudou e como você testou. O GitHub monta o setup e testa a instalação sozinho.

### O que o projeto pede

- **Leve para computadores fracos.** O que pesa precisa poder ser desligado em Otimização.
- **Funciona sem chave e sem conta.** O que é local vem primeiro.
- **Nada de segredo no código.** Chaves e senhas nunca entram no repositório.
- **Só material que pode ser distribuído.** Música, imagem, fonte ou modelo novo entra com a licença anotada em `docs/`.
- **Três idiomas.** Texto novo na tela entra em português, inglês e espanhol em `src/ui/words.js`.

As decisões e a organização do código estão em [docs/EDIT_MASTER_CONTEXT.md](https://github.com/Kbytetheprogrammer/Edit_Master/blob/claude/project-thread-7nig3r/docs/EDIT_MASTER_CONTEXT.md).

## 📜 Licença

Ao enviar uma contribuição, você concorda que ela seja distribuída com a licença GPL-3.0, como o resto do projeto.
