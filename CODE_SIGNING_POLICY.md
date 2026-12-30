# Code signing policy

**Status:** Edit Master is not signed yet. The project is applying for free code signing by [SignPath.io](https://signpath.io), with a certificate by [SignPath Foundation](https://signpath.org). Until this page says otherwise, Windows and browsers may warn about the setup.

## Team roles

- Author, reviewer and approver: [Kbytetheprogrammer](https://github.com/Kbytetheprogrammer)

Contributors are listed in [CONTRIBUTING.md](CONTRIBUTING.md). Changes by anyone else are reviewed before they enter the main branch. Every release is approved by hand by the approver.

## How releases are built

The setup is built from the source in this repository by GitHub Actions ([workflow](.github/workflows/build-windows.yml)). Only files built by this project are to be signed. Third-party parts keep their own licences, listed in [docs/LICENCAS.md](docs/LICENCAS.md).

## Privacy

Edit Master has no account, no advertising and no usage tracking. Projects and videos stay on the computer, unless you choose to send them through one of the services below. It uses the internet only for this:

| When | Where | What is sent |
|---|---|---|
| From version 1.0 on: when the program opens, to look for a new version. It can be turned off in Configurações › Atualizações | GitHub | A request for the latest version, and from version 1.0.1 on the download of the new setup, which can be turned off by itself. No personal data beyond what any connection shows, such as the IP address |
| When you install an optional part or a model, in the setup or in the program | GitHub, Hugging Face, Mozilla models on Google Cloud Storage | A download request |
| When you search in the Media Hub, for memes or for GIFs | Openverse, Wikimedia Commons, NASA, Imgflip, and Pexels, Pixabay or Freesound if you added a key | The words you typed |
| When you use an AI service with your own key | The service you chose: OpenAI, Anthropic or Google | What you asked for, plus the audio, video or text the task needs, such as the sound to transcribe |
| When you choose to look for a meme or a GIF in the browser | Google Images, opened in your browser | The words you typed |
| When you publish to YouTube | Google | The video and the details you filled in |
| When you connect Claude (or ChatGPT, from version 1.0 on), off by default | The app you connected, on your computer. That app has its own privacy policy | What the app asks for about your open project |

The setup asks before installing, and Edit Master is removed through Windows Settings › Apps.
