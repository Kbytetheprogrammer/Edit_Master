# Edit Master — Contexto de desenvolvimento

> Documento de continuidade do projeto. Atualize este arquivo quando decisões, escopo, estado técnico ou prioridades mudarem.
>
> **Regra importante:** este documento é um resumo operacional, não substitui o código, os testes, os commits nem a verificação do GitHub Actions. Antes de continuar uma tarefa, confira o estado atual da branch e os arquivos relevantes.

## Repositório e branch de trabalho

- Repositório: https://github.com/Kbytetheprogrammer/Edit_Master
- Branch de trabalho: `claude/edit-master-1.0-polido`
- Aplicativo: Edit Master
- Versão atual: 0.9.1, só com correção de bugs. Depois vem a 0.9.5, a última antes da 1.0.
- Ao mudar a versão, altere `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` e `installer/Wizard.cs`.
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
4. Stock Media/Media Hub com integrações para Pexels, Pixabay e Freesound, respeitando termos, licenças e credenciais dos provedores.
5. Publicação no YouTube, sujeita à configuração OAuth e à API do Google pelo usuário.
6. Interface traduzida para português, inglês e espanhol.
7. Temas visuais consistentes em toda a interface.
8. Central de ajuda.
9. Atualizações automáticas via GitHub **somente na versão oficial 1.0**; builds de desenvolvimento/beta não devem oferecer atualização automática como se fossem releases oficiais.
10. Armazenamento de mídia em outra unidade/pasta (por exemplo, aplicativo no SSD e arquivos de vídeo no HD), preservando os originais.
11. Instalação e desinstalação Windows confiáveis, com instalador NSIS único.
12. Revisão de estabilidade, segurança, desempenho, licenças e empacotamento.

## Fora do escopo imediato — versão 1.1

Não antecipar estes itens para a 1.0 sem nova decisão explícita:

- Seleção entre Vulkan e OpenGL.
- Limitador rígido de RAM.
- Otimizações mais agressivas.
- Personalização avançada, incluindo escolha da fonte padrão e papel de parede.
- Reformulação das configurações em categorias independentes, inspirada em ambientes Linux.

### Ideia aprovada para as configurações da 1.1

O responsável gostou da proposta de uma tela de configurações organizada como em ambientes Linux, com barra lateral de categorias, busca, páginas independentes, prévia ao vivo, salvamento automático e restauração dos padrões.

Categorias sugeridas:
- Aparência: temas, cores, modo claro/escuro.
- Personalização: fontes, papel de parede, transparência.
- Editor: timeline, pré-visualização e comportamento.
- Desempenho: memória e opções gráficas.
- Armazenamento: pastas, cache e mídia.
- Áudio e vídeo: dispositivos e qualidade.
- Idioma.
- Atualizações.
- Privacidade.
- Sobre.

Isso é planejamento para 1.1, não funcionalidade já implementada.

## Implementações e decisões técnicas registradas

### Exportação e sincronização de velocidade

Foram feitos commits para:
- Criar uma cadeia FFmpeg `atempo` válida para velocidades entre 0,25x e 2,0x.
- Separar duração original da mídia e duração resultante após aplicar velocidade.
- Ajustar trim, áudio, fades e duração final para acompanhar a velocidade.
- Corrigir associação de faixas de áudio quando existem clipes silenciados.

Commits registrados:
- `722cdd96d0d625b234b1495bdfd7ef41383b560a` — Fix export playback speed and audio synchronization
- `7bfb43ac3c29b063a68d127d1c3f97331d0f4863` — Correct source trimming for speed-adjusted audio tracks

**Atenção:** revisar o código atual em `src-tauri/src/lib.rs` e executar testes antes de considerar a sincronização validada.

### Integridade de exportação

Foi adicionada verificação posterior com FFprobe para conferir metadados e duração do MP4, rejeitando divergências superiores à tolerância definida no código (2% ou 0,5 s, conforme o maior limite).

Commit registrado:
- `b2faa2dae8e3fc6948f93d3802c9dbe50bf07a92` — Verify rendered MP4 integrity and duration with FFprobe

Isso valida aspectos do arquivo exportado, mas não garante que todos os elementos visuais/sonoros do projeto sejam reproduzidos fielmente.

### Validação dos limites de corte

Foram adicionadas validações para impedir início negativo e fim além da duração da mídia, além de testes dos limites válidos.

Commits registrados:
- `51727683518533d72b1ee5db59979a0d6600daf5` — Validate export source trim boundaries
- `ed14ceee649353bfa3b97faa69ef47d90b089d3c` — Test invalid export trim ranges

O estado desses workflows precisa ser consultado no GitHub Actions; não presumir que estão verdes.

### Guardrails de exportação

Em `src/exportModel.js`, `src/App.jsx` e `src/exportModel.test.js`, foram adicionadas verificações para impedir exportações silenciosamente incorretas quando o projeto usa recursos que o renderizador ainda não reproduz, como certos textos/legendas, transformações, keyframes e efeitos.

Commits:
- `f37a5b0bdadaacea2545698c75ff8340f25578aa`
- `984c4db2c86e7814a4d51df0f58135ee140eb5db`
- `de9aac72774753c0c1cecaabc31fe056ff34e085`

**Importante:** esses guardrails não implementam esses recursos no renderizador. Eles apenas bloqueiam exportações que poderiam sair diferentes da prévia. A paridade entre prévia e renderização continua sendo uma prioridade.

### Traduções

Foi ampliada a cobertura de inglês e espanhol em `src/i18n.js`, com testes em `src/i18n.test.js`.

Commits:
- `d7004e5d45d27cc1777f5c74be11af39b4a6d406`
- `395a8ce121c4834cf17fc9720966fe14a6f63c06`

Ainda é necessário auditar a cobertura real de textos dinâmicos e JSX, e verificar as três línguas visualmente em toda a interface.

### Armazenamento externo de mídia

Foi implementado um fluxo para copiar mídia para uma pasta escolhida, inclusive em outra unidade, mantendo os arquivos originais. Novas importações e downloads do Stock Hub podem usar a pasta configurada; também há fluxo para copiar mídia já importada e atualizar referências do projeto.

Commits relacionados registrados:
- `355b2335f65c2544e2c83eeb53f5265299ad2ca8`
- `9beb56a3b2a6b4cb10bafc9122b0402b13b20a97`

Pontos ainda a revisar:
- Semântica do `defaultPath` no diálogo de salvar projeto.
- Consistência entre todos os caminhos de importação.
- Estado/URLs após copiar mídia já importada.
- Recuperação/relocalização quando a unidade externa estiver desconectada ou a letra mudar.
- Nunca apagar os originais automaticamente.

### Tela preta / regressão anterior

A causa da tela preta foi `HelpCenter.jsx`: o componente usava `withLocalization` sem importar a função, e o erro derrubava a interface inteira na inicialização. Corrigido na branch `claude/edit-master-1.0-polido`.

O aplicativo agora grava `INTERFACE PRONTA` em `%LOCALAPPDATA%\Edit Master\Logs\edit-master.log` quando a tela termina de ser desenhada, e o GitHub Actions só entrega o setup se essa linha aparecer num Windows real. **Falta a confirmação no computador do responsável** antes de dar o caso por encerrado.

## Temas

As cores ficam em variáveis no início de `src/styles.css` (`--bg`, `--surface`, `--text`, `--accent`…). Cada tema troca só as variáveis, por `data-theme` no `<html>`. Não escrever cores fixas nos componentes: era isso que quebrava os temas branco e mesclado.

## Exportação MP4 (`src-tauri/src/render.rs`)

O MP4 segue o que o monitor mostra: cortes, velocidade, cor, transformações, keyframes, títulos, legendas, posição e mixagem dos áudios. A cor usa as mesmas fórmulas dos filtros CSS.

Ainda não é exportado:
- Transições entre clipes.
- Mais de uma camada visual ao mesmo tempo: os clipes visuais saem em sequência.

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

1. Teste do setup pelo responsável num computador real e correção do que aparecer.
2. Transições e camadas visuais simultâneas na exportação.
3. Recuperação de mídia quando um disco externo é desconectado ou muda de letra.
4. Assinatura do setup.
5. Só então publicar como 1.0 estável e habilitar o atualizador.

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

**Última consolidação deste documento:** 2026-12-28.  
**Branch de referência:** `claude/edit-master-1.0-polido`.
