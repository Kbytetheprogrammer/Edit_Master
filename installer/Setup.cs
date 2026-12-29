// Instalador do Edit Master: leva o pacote NSIS embutido e o executa em silêncio com as opções escolhidas.
//
// Uso sem janela: Setup.exe /S [/DIR=C:\Pasta] [/NOFFMPEG] [/NOWHISPER] [/NOLESSONS] [/NORECORDER] [/NODESKTOP]
// Sem dizer nada, uma atualização mantém o que já estava instalado e o que tinha sido recusado.
// /FFMPEG, /WHISPER e /LESSONS trazem de volta uma parte recusada.
// /ATUALIZAR: usado pelo próprio Edit Master. Espera o editor fechar, atualiza sem perguntar nada e
// abre o editor de novo. Com /S também funciona sem janela.
// /CONFERIR=arquivo.txt [/FOTOS=pasta] só confere as telas, para o teste automático.
// /MEDIR=arquivo.txt mede a fluidez da animação neste computador.
// Saída: 0 instalado, 1 falhou, 2 o Edit Master está aberto.
// O que aconteceu fica em %TEMP%\EditMaster-Setup.log.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Edit Master Setup")]
[assembly: AssemblyDescription("Instalador do Edit Master")]

namespace EditMaster
{
    /// <summary>Tamanho de cada parte, gravado por build-installer.ps1 (payload.ini).</summary>
    internal sealed class PayloadInfo
    {
        public string Version = "", Build = "";
        public long App, Ffmpeg, Whisper, Lessons;

        public static PayloadInfo Read()
        {
            PayloadInfo info = new PayloadInfo();
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.ini"))
            {
                if (stream == null) return info;
                using (StreamReader reader = new StreamReader(stream))
                {
                    string line;
                    while ((line = reader.ReadLine()) != null)
                    {
                        int split = line.IndexOf('=');
                        if (split < 1) continue;
                        string key = line.Substring(0, split).Trim(), value = line.Substring(split + 1).Trim();
                        if (key == "Version") { info.Version = value; continue; }
                        if (key == "Build") { info.Build = value; continue; }
                        long bytes;
                        if (!Int64.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out bytes)) continue;
                        if (key == "App") info.App = bytes;
                        else if (key == "Ffmpeg") info.Ffmpeg = bytes;
                        else if (key == "Whisper") info.Whisper = bytes;
                        else if (key == "Lessons") info.Lessons = bytes;
                    }
                }
            }
            return info;
        }
    }

    /// <summary>Escolhas da pessoa e a instalação em si, usadas com ou sem janela.</summary>
    internal sealed class InstallPlan
    {
        public readonly PayloadInfo Payload = PayloadInfo.Read();
        public readonly Installation Existing;
        public string Folder;
        public string MediaDrive;
        public bool Ffmpeg = true, Whisper = true, Lessons = true, Recorder = true, Desktop = true;

        public InstallPlan() : this(Installation.Find()) { }

        public InstallPlan(Installation existing)
        {
            Existing = existing;
            Folder = Existing == null ? Installation.DefaultFolder() : Existing.Folder;
            MediaDrive = Path.GetPathRoot(Existing == null ? Folder : Existing.MediaRoot);
            if (Existing == null) return;
            Desktop = HasDesktopShortcut();
            Ffmpeg = Existing.Had("Ffmpeg", Existing.HasFfmpeg);
            Whisper = Existing.Had("Whisper", Existing.HasWhisper);
            Lessons = Existing.Had("Aulas", true);
            Recorder = Existing.Had("Gravador", true);
        }

        public bool Updating { get { return Existing != null; } }

        /// <summary>O editor pediu a atualização e está fechando: espera por ele. Falso se continuou aberto.</summary>
        public bool WaitClosed(int seconds)
        {
            DateTime limit = DateTime.UtcNow.AddSeconds(seconds);
            while (Installation.IsRunning(Folder))
            {
                if (DateTime.UtcNow > limit) return false;
                Thread.Sleep(400);
            }
            return true;
        }

        /// <summary>
        /// O instalador roda como administrador. Pelo Explorer o editor abre com a permissão normal da
        /// pessoa; elevado, o Windows bloquearia arrastar arquivos para ele.
        /// </summary>
        public void Open()
        {
            string explorer = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
            Process.Start(new ProcessStartInfo(explorer, "\"" + Path.Combine(Folder, Installation.AppExe) + "\"") { UseShellExecute = false });
        }

        private static bool HasDesktopShortcut()
        {
            foreach (Environment.SpecialFolder desktop in new Environment.SpecialFolder[] { Environment.SpecialFolder.CommonDesktopDirectory, Environment.SpecialFolder.DesktopDirectory })
                if (File.Exists(Path.Combine(Environment.GetFolderPath(desktop), "Edit Master.lnk"))) return true;
            return false;
        }

        /// <summary>Junto do aplicativo ou, em outra unidade, numa pasta própria.</summary>
        public string MediaRoot
        {
            get
            {
                bool same = String.Equals(MediaDrive, Path.GetPathRoot(Folder), StringComparison.OrdinalIgnoreCase);
                return same ? Path.Combine(Folder, "resources") : Path.Combine(MediaDrive, Installation.AppFolder, "MediaTools");
            }
        }

        private long MediaBytes { get { return (Ffmpeg ? Payload.Ffmpeg : 0) + (Whisper ? Payload.Whisper : 0); } }
        public long SelectedBytes { get { return Payload.App + (Lessons ? Payload.Lessons : 0) + MediaBytes; } }

        /// <summary>Devolve a pasta final ou null quando o caminho não serve.</summary>
        public static string NormalizeFolder(string typed)
        {
            try
            {
                string path = Path.GetFullPath(Environment.ExpandEnvironmentVariables(typed.Trim().Trim('"')));
                if (path.Length < 3 || path[1] != ':' || path.Length > 180 || path.IndexOf('/') >= 0) return null;
                if (new DriveInfo(path.Substring(0, 1)).DriveType != DriveType.Fixed) return null;
                path = path.TrimEnd('\\');
                // Sempre uma pasta própria: a desinstalação nunca encosta em arquivos de outros programas.
                if (!String.Equals(Path.GetFileName(path), Installation.AppFolder, StringComparison.OrdinalIgnoreCase))
                    path = Path.Combine(path + "\\", Installation.AppFolder);
                string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
                return path.StartsWith(windows + "\\", StringComparison.OrdinalIgnoreCase) ? null : path;
            }
            catch { return null; }
        }

        /// <summary>Unidade sem espaço suficiente, ou null quando cabe.</summary>
        public string DriveWithoutSpace()
        {
            const long margin = 100L * 1024 * 1024;
            Dictionary<string, long> needs = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
            // A pasta temporária recebe o pacote e o conteúdo aberto durante a instalação.
            Add(needs, Path.GetTempPath(), Payload.App + Payload.Lessons + Payload.Ffmpeg + Payload.Whisper + PackageBytes());
            if (!Updating)
            {
                Add(needs, Folder, Payload.App + Payload.Lessons);
                Add(needs, MediaDrive, MediaBytes);
            }
            foreach (KeyValuePair<string, long> need in needs)
            {
                try { if (new DriveInfo(need.Key).AvailableFreeSpace < need.Value + margin) return need.Key; }
                catch { }
            }
            return null;
        }

        /// <summary>O tamanho vem de dentro do programa: o arquivo pode ter sido renomeado com o setup aberto.</summary>
        private static long PackageBytes()
        {
            using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream("EditMasterPayload.exe")) return source == null ? 0 : source.Length;
        }

        private static void Add(Dictionary<string, long> needs, string path, long bytes)
        {
            string drive = Path.GetPathRoot(path);
            long current;
            needs.TryGetValue(drive, out current);
            needs[drive] = current + bytes;
        }

        /// <summary>Instala. Devolve null quando deu certo ou o motivo da falha.</summary>
        public string Install(Action<double> progress)
        {
            string failure = Execute(progress);
            Tools.Log((Updating ? "Atualização" : "Instalação") + " em " + Folder + ", ferramentas em " + MediaRoot + ": " + (failure ?? "concluída"));
            return failure;
        }

        private string Execute(Action<double> progress)
        {
            string temporary = null;
            try
            {
                temporary = Tools.CreatePrivateFolder();
                string package = Path.Combine(temporary, "EditMasterPackage.exe");
                string result = Path.Combine(temporary, "result.ini");
                using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream("EditMasterPayload.exe"))
                {
                    if (source == null) return Language.T("O pacote de instalação não está neste arquivo.", "The installation package is missing from this file.", "El paquete de instalación no está en este archivo.");
                    using (FileStream target = new FileStream(package, FileMode.CreateNew))
                    {
                        byte[] buffer = new byte[1 << 20];
                        long copied = 0;
                        int read;
                        while ((read = source.Read(buffer, 0, buffer.Length)) > 0)
                        {
                            target.Write(buffer, 0, read);
                            copied += read;
                            progress(10.0 * copied / source.Length);
                        }
                    }
                }
                // O NSIS exige /D por último e sem aspas.
                string arguments = String.Format("/S /EMFFMPEG={0} /EMWHISPER={1} /EMAULAS={2} /EMGRAVADOR={3} /EMDESKTOP={4} /EMMEDIA=\"{5}\" /EMRESULT=\"{6}\" /D={7}",
                    Ffmpeg ? 1 : 0, Whisper ? 1 : 0, Lessons ? 1 : 0, Recorder ? 1 : 0, Desktop ? 1 : 0, MediaRoot, result, Folder);
                // O pacote abre tudo num arquivo temporário e depois copia só o que foi escolhido.
                double expected = Math.Max(1, Payload.App + Payload.Lessons + Payload.Ffmpeg + Payload.Whisper + SelectedBytes);
                int code = Tools.Run(package, arguments, delegate(long bytes) { progress(10 + Math.Min(89, 89.0 * bytes / expected)); });
                Tools.Log("Pacote: código " + code + ", argumentos " + arguments);
                bool confirmed = File.Exists(result) && File.ReadAllText(result).IndexOf("Status=ok", StringComparison.Ordinal) >= 0;
                if (code == 0 && confirmed && File.Exists(Path.Combine(Folder, Installation.AppExe)))
                {
                    progress(100);
                    return null;
                }
                if (!HasWebView2())
                    return Language.T("O Microsoft WebView2 não pôde ser instalado. Verifique sua internet e tente de novo.", "Microsoft WebView2 could not be installed. Check your internet connection and try again.", "No se pudo instalar Microsoft WebView2. Revisa tu conexión a internet e inténtalo de nuevo.");
                return Language.T("Alguns arquivos não puderam ser gravados. Feche outros programas, confira se o antivírus bloqueou a instalação e tente de novo.",
                    "Some files could not be written. Close other programs, check whether your antivirus blocked the installation and try again.",
                    "No se pudieron escribir algunos archivos. Cierra otros programas, comprueba si el antivirus bloqueó la instalación e inténtalo de nuevo.") + " (" + code + ")";
            }
            catch (Exception error) { return error.Message; }
            finally
            {
                if (temporary != null) try { Directory.Delete(temporary, true); } catch { }
            }
        }

        private static bool HasWebView2()
        {
            const string client = @"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
            foreach (RegistryHive hive in new RegistryHive[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser })
            {
                try
                {
                    using (RegistryKey root = RegistryKey.OpenBaseKey(hive, RegistryView.Registry32))
                    using (RegistryKey key = root.OpenSubKey(client))
                        if (key != null && Convert.ToString(key.GetValue("pv", "")).Length > 0) return true;
                }
                catch { }
            }
            return false;
        }
    }

    internal sealed class SetupForm : WizardForm
    {
        private const int Welcome = 0, Location_ = 1, Components = 2, Installing = 3, Finished = 4;
        private readonly InstallPlan plan;
        /// <summary>Veio de "Atualizar" dentro do editor: a pessoa já escolheu, só falta fazer.</summary>
        private readonly bool direct;
        private readonly SceneClip editor, ffmpeg, whisper, lessons, recorder;
        private TextBox folderBox;
        private Words spaceLabel, percentLabel, tipLabel;
        private SpaceBar spaceBar;
        private ProgressLine progressLine;
        private StageRow[] stages;
        private double started;
        private int tip;
        private bool openAfter = true;
        private string failure;

        public SetupForm(InstallPlan plan, bool direct) : base("Edit Master Setup", false)
        {
            this.plan = plan;
            this.direct = direct && plan.Updating;
            editor = Clip(Color.FromArgb(255, 140, 40), 0, 0f, 0.56f);
            ffmpeg = Clip(Color.FromArgb(255, 204, 102), 0, 0.56f, 1f);
            whisper = Clip(Color.FromArgb(72, 196, 180), 1, 0.08f, 0.5f);
            lessons = Clip(Color.FromArgb(168, 140, 240), 1, 0.5f, 0.92f);
            recorder = Clip(Color.FromArgb(240, 124, 140), 2, 0.2f, 0.78f);
            Steps.Count = 3;
            ShowPage(Welcome);
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            if (direct) StartInstallation();
        }

        private SceneClip Clip(Color tint, int row, float from, float to)
        {
            SceneClip clip = new SceneClip(tint, row, from, to);
            Picture.Clips.Add(clip);
            return clip;
        }

        /// <summary>A timeline da cena mostra o que vai ser instalado.</summary>
        private void ShowChoices()
        {
            editor.Name = "Editor"; ffmpeg.Name = "FFmpeg"; whisper.Name = "Whisper";
            lessons.Name = T("Aulas", "Lessons", "Lecciones");
            recorder.Name = T("Gravador", "Recorder", "Grabador");
            ffmpeg.Wanted = plan.Ffmpeg; whisper.Wanted = plan.Whisper; lessons.Wanted = plan.Lessons; recorder.Wanted = plan.Recorder;
        }

        protected override void BuildPage(int page)
        {
            ShowChoices();
            Picture.Mood = page == Installing ? Mood.Working : page < Installing ? Mood.Waiting : failure != null ? Mood.Failed : Mood.Done;
            Steps.Visible = page < Installing;
            Steps.Current = Math.Min(page, 2);
            Steps.AccessibleName = T("Etapa ", "Step ", "Paso ") + (page + 1) + T(" de 3", " of 3", " de 3");
            switch (page)
            {
                case Welcome: BuildWelcome(); break;
                case Location_: BuildLocation(); break;
                case Components: BuildComponents(); break;
                case Installing: BuildInstalling(); break;
                default: BuildFinished(); break;
            }
        }

        private void BuildWelcome()
        {
            Skip(14);
            if (plan.Updating)
                Headline(T("Atualizar o Edit Master", "Update Edit Master", "Actualizar Edit Master"),
                    T("O Edit Master já está neste computador. Seus projetos, mídias e preferências continuam como estão.", "Edit Master is already on this computer. Your projects, media and preferences stay as they are.", "Edit Master ya está en este equipo. Tus proyectos, medios y preferencias se conservan."));
            else
                Headline(T("Boas-vindas ao Edit Master", "Welcome to Edit Master", "Te damos la bienvenida a Edit Master"),
                    T("Edição de vídeo no seu computador, sem enviar seus arquivos. Em poucos passos está tudo pronto.", "Video editing on your computer, without uploading your files. A few steps and you are ready.", "Edición de video en tu equipo, sin subir tus archivos. En pocos pasos está todo listo."));
            Skip(12);
            Place(new FeatureRow("cut", T("Cortes e timeline", "Cuts and timeline", "Cortes y línea de tiempo"), T("Várias trilhas de vídeo, textos e áudio.", "Several video, title and audio tracks.", "Varias pistas de video, textos y audio.")), 50, 16);
            Place(new FeatureRow("caption", T("Legendas automáticas", "Automatic captions", "Subtítulos automáticos"), T("O Whisper transcreve no próprio computador.", "Whisper transcribes on this computer.", "Whisper transcribe en el propio equipo.")), 50, 16);
            Place(new FeatureRow("film", T("Exportação em até 4K a 60 FPS", "Export up to 4K at 60 FPS", "Exportación hasta 4K a 60 FPS"), T("O vídeo final sai igual ao que você vê no monitor.", "The final video matches what you see in the monitor.", "El video final sale igual a lo que ves en el monitor.")), 50, 26);
            string versions = T("Versão ", "Version ", "Versión ") + plan.Payload.Version + (plan.Payload.Build.Length > 0 ? T(", compilação ", ", build ", ", compilación ") + plan.Payload.Build : "");
            if (plan.Updating && plan.Existing.Version.Length > 0) versions += T("  •  instalada: ", "  •  installed: ", "  •  instalada: ") + plan.Existing.Version;
            AddLine(versions, Theme.Muted, 9f, 0);
            Buttons(false, true, T("CONTINUAR", "CONTINUE", "CONTINUAR"));
        }

        private void BuildLocation()
        {
            Skip(14);
            Headline(T("Onde instalar", "Where to install", "Dónde instalar"),
                plan.Updating
                    ? T("A atualização usa a mesma pasta. Para mudar de lugar, desinstale primeiro.", "Updates use the same folder. To move it, uninstall first.", "La actualización usa la misma carpeta. Para cambiarla, desinstala primero.")
                    : T("Se não tiver preferência, mantenha a pasta sugerida.", "If you have no preference, keep the suggested folder.", "Si no tienes preferencia, conserva la carpeta sugerida."));
            Skip(14);
            Panel frame = new Panel { BackColor = Theme.Line, Padding = new Padding(1) };
            Panel inner = new Panel { Dock = DockStyle.Fill, BackColor = Theme.Card };
            folderBox = new TextBox { Text = plan.Folder, BorderStyle = BorderStyle.None, BackColor = Theme.Card, ForeColor = Theme.Text, Font = Theme.Ui(10.5f, false), Bounds = R(14, 11, 366, 24), ReadOnly = plan.Updating };
            folderBox.AccessibleName = T("Pasta de instalação", "Installation folder", "Carpeta de instalación");
            folderBox.TextChanged += delegate { ShowSpace(); };
            folderBox.GotFocus += delegate { frame.BackColor = Theme.Orange; };
            folderBox.LostFocus += delegate { frame.BackColor = Theme.Line; };
            inner.Controls.Add(folderBox);
            frame.Controls.Add(inner);
            FlatActionButton browse = new FlatActionButton(T("PROCURAR", "BROWSE", "BUSCAR"), false) { Enabled = !plan.Updating };
            browse.Click += delegate { Browse(); };
            PlacePair(frame, 396, browse, 44, 28);
            spaceBar = Place(new SpaceBar(), 10, 12);
            spaceLabel = AddLine(" ", Theme.Muted, 9.5f, 0);
            ShowSpace();
            Buttons(true, true, T("CONTINUAR", "CONTINUE", "CONTINUAR"));
        }

        private void Browse()
        {
            using (FolderBrowserDialog dialog = new FolderBrowserDialog())
            {
                dialog.Description = T("Escolha onde criar a pasta Edit Master", "Choose where to create the Edit Master folder", "Elige dónde crear la carpeta Edit Master");
                dialog.ShowNewFolderButton = true;
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                folderBox.Text = InstallPlan.NormalizeFolder(dialog.SelectedPath) ?? dialog.SelectedPath;
            }
        }

        private void ShowSpace()
        {
            string folder = InstallPlan.NormalizeFolder(folderBox.Text);
            spaceBar.Used = spaceBar.Extra = 0;
            if (folder == null)
            {
                spaceLabel.ForeColor = Theme.Warning;
                spaceLabel.Text = T("Escolha uma pasta em um disco deste computador.", "Choose a folder on a disk of this computer.", "Elige una carpeta en un disco de este equipo.");
                return;
            }
            long needed = plan.Payload.App + plan.Payload.Lessons + plan.Payload.Ffmpeg + plan.Payload.Whisper;
            string free = "?";
            try
            {
                DriveInfo drive = new DriveInfo(folder.Substring(0, 1));
                free = Tools.Size(drive.AvailableFreeSpace);
                spaceBar.Used = 1 - (double)drive.AvailableFreeSpace / drive.TotalSize;
                spaceBar.Extra = (double)needed / drive.TotalSize;
            }
            catch { }
            spaceLabel.ForeColor = Theme.Muted;
            spaceLabel.Text = T("Livre em ", "Free on ", "Libre en ") + folder.Substring(0, 2) + " " + free
                + T("  •  instalação completa: ", "  •  full installation: ", "  •  instalación completa: ") + Tools.Size(needed);
        }

        private void BuildComponents()
        {
            Headline(T("O que instalar", "What to install", "Qué instalar"),
                T("O editor vem sempre. O resto também pode ser instalado depois, dentro do programa.", "The editor is always included. The rest can also be installed later, inside the program.", "El editor viene siempre. Lo demás también se puede instalar después, en el programa."));
            const double card = 56, gap = 8;
            AddOption("film", "FFmpeg", Tools.Size(plan.Payload.Ffmpeg), T("Abre, mostra e exporta os vídeos. Recomendado.", "Opens, shows and exports videos. Recommended.", "Abre, muestra y exporta los videos. Recomendado."),
                plan.Ffmpeg, card, gap, delegate(bool on) { plan.Ffmpeg = on; ShowChoices(); });
            AddOption("caption", "Whisper", Tools.Size(plan.Payload.Whisper), T("Legendas automáticas sem internet. Usa o FFmpeg.", "Automatic captions offline. Uses FFmpeg.", "Subtítulos automáticos sin internet. Usa FFmpeg."),
                plan.Whisper, card, gap, delegate(bool on) { plan.Whisper = on; ShowChoices(); });
            AddOption("lesson", T("Aulas em vídeo", "Video lessons", "Lecciones en video"), Tools.Size(plan.Payload.Lessons), T("Mostram na Ajuda como usar cada parte.", "They show in Help how to use each part.", "Muestran en la Ayuda cómo usar cada parte."),
                plan.Lessons, card, gap, delegate(bool on) { plan.Lessons = on; ShowChoices(); });
            AddOption("record", T("Gravador de tela", "Screen recorder", "Grabador de pantalla"), "", T("Grava a tela, a webcam e o som. Usa o FFmpeg.", "Records screen, webcam and sound. Uses FFmpeg.", "Graba la pantalla, la cámara y el sonido. Usa FFmpeg."),
                plan.Recorder, card, gap, delegate(bool on) { plan.Recorder = on; ShowChoices(); });
            AddOption("link", T("Atalho na área de trabalho", "Desktop shortcut", "Acceso directo en el escritorio"), "", "",
                plan.Desktop, 42, 14, delegate(bool on) { plan.Desktop = on; });

            Picker drives = new Picker();
            drives.AccessibleName = T("Disco das ferramentas", "Tools drive", "Disco de las herramientas");
            List<string> roots = new List<string>();
            int chosen = -1;
            foreach (DriveInfo drive in DriveInfo.GetDrives())
            {
                if (drive.DriveType != DriveType.Fixed || !drive.IsReady) continue;
                roots.Add(drive.Name);
                bool same = String.Equals(drive.Name, Path.GetPathRoot(plan.Folder), StringComparison.OrdinalIgnoreCase);
                drives.Add(drive.Name.TrimEnd('\\') + "  " + Tools.Size(drive.AvailableFreeSpace) + T(" livres", " free", " libres") + (same ? T(", com o editor", ", with the editor", ", con el editor") : ""));
                if (String.Equals(drive.Name, plan.MediaDrive, StringComparison.OrdinalIgnoreCase)) chosen = roots.Count - 1;
            }
            Words label = new Words { Text = T("FFmpeg e Whisper ficam em:", "FFmpeg and Whisper go to:", "FFmpeg y Whisper van en:"), ForeColor = Theme.Text, Font = Theme.Ui(9.5f, false), SingleLine = true, TextAlign = ContentAlignment.MiddleLeft };
            PlacePair(label, 196, drives, 36, 0);
            drives.Changed += delegate { if (drives.Selected >= 0) plan.MediaDrive = roots[drives.Selected]; };
            drives.Selected = chosen;
            Buttons(true, true, plan.Updating ? T("ATUALIZAR", "UPDATE", "ACTUALIZAR") : T("INSTALAR", "INSTALL", "INSTALAR"));
        }

        private string[] Tips()
        {
            return new string[] {
                T("Dica: Ctrl+K encontra qualquer comando do editor pelo nome.", "Tip: Ctrl+K finds any editor command by name.", "Consejo: Ctrl+K encuentra cualquier comando del editor por su nombre."),
                T("Dica: a aba no canto superior direito troca entre Iniciante e Profissional.", "Tip: the tab in the top right corner switches between Beginner and Professional.", "Consejo: la pestaña de arriba a la derecha cambia entre Principiante y Profesional."),
                T("Dica: a tecla S corta o clipe no ponto onde está a agulha.", "Tip: the S key cuts the clip where the playhead is.", "Consejo: la tecla S corta el clip donde está el cabezal."),
                T("Dica: a Ajuda tem aulas curtas em vídeo, uma para cada assunto.", "Tip: Help has short video lessons, one for each subject.", "Consejo: la Ayuda tiene lecciones cortas en video, una por tema.") };
        }

        private void BuildInstalling()
        {
            Skip(14);
            Headline(plan.Updating ? T("Atualizando", "Updating", "Actualizando") : T("Instalando", "Installing", "Instalando"),
                T("Costuma levar um ou dois minutos. Pode minimizar esta janela e continuar usando o computador.", "It usually takes a minute or two. You can minimize this window and keep using your computer.", "Suele tardar uno o dos minutos. Puedes minimizar esta ventana y seguir usando el equipo."));
            Skip(10);
            percentLabel = AddText("0%", Theme.Text, 34f, true, 6);
            progressLine = Place(new ProgressLine(), 14, 28);
            stages = new StageRow[] {
                Place(new StageRow(T("Preparar os arquivos", "Prepare the files", "Preparar los archivos")), 28, 8),
                Place(new StageRow(T("Copiar o editor e as ferramentas", "Copy the editor and tools", "Copiar el editor y las herramientas")), 28, 8),
                Place(new StageRow(T("Finalizar", "Finish up", "Finalizar")), 28, 24) };
            stages[0].Active = true;
            tip = 0;
            started = Motion.Now;
            tipLabel = new Words { Text = Tips()[0], ForeColor = Theme.Muted, Font = Theme.Ui(9.5f, false) };
            Place(tipLabel, 40, 0);
            Buttons(false, false, null);
        }

        private void BuildFinished()
        {
            Skip(14);
            PlaceSign(failure == null);
            if (failure != null)
            {
                Headline(T("A instalação não terminou", "Installation did not finish", "La instalación no terminó"),
                    T("Nenhum projeto ou mídia sua foi alterado.", "None of your projects or media were changed.", "No se modificó ninguno de tus proyectos ni medios."));
                AddText(failure, Theme.Warning, 10f, false, 0);
                Buttons(false, true, T("TENTAR DE NOVO", "TRY AGAIN", "REINTENTAR"));
                CancelAction.Text = T("FECHAR", "CLOSE", "CERRAR");
                return;
            }
            Headline(plan.Updating ? T("Atualização pronta", "Update complete", "Actualización lista") : T("Tudo pronto para editar", "Ready to edit", "Todo listo para editar"),
                T("O Edit Master está no menu Iniciar", "You will find Edit Master in the Start menu", "Edit Master está en el menú Inicio") + (plan.Desktop ? T(" e na área de trabalho.", " and on the desktop.", " y en el escritorio.") : "."));
            string missing = !plan.Ffmpeg
                ? T("Sem o FFmpeg não dá para exportar em MP4 nem gerar legendas automáticas.", "Without FFmpeg you cannot export MP4 or create automatic captions.", "Sin FFmpeg no se puede exportar en MP4 ni crear subtítulos automáticos.")
                : !plan.Whisper ? T("As legendas automáticas ficam desligadas até você instalar o Whisper.", "Automatic captions stay off until you install Whisper.", "Los subtítulos automáticos quedan desactivados hasta que instales Whisper.") : "";
            if (missing.Length > 0) AddText(missing, Theme.Warning, 10f, false, 18);
            AddOption("film", T("Abrir o Edit Master agora", "Open Edit Master now", "Abrir Edit Master ahora"), "", "", openAfter, 50, 0, delegate(bool on) { openAfter = on; });
            Buttons(false, false, T("CONCLUIR", "FINISH", "FINALIZAR"));
        }

        protected override int PageCount { get { return 5; } }

        protected override void Rehearse(int page, bool failed)
        {
            failure = failed ? T("Alguns arquivos não puderam ser gravados. Feche outros programas, confira se o antivírus bloqueou a instalação e tente de novo.",
                "Some files could not be written. Close other programs, check whether your antivirus blocked the installation and try again.",
                "No se pudieron escribir algunos archivos. Cierra otros programas, comprueba si el antivirus bloqueó la instalación e inténtalo de nuevo.") + " (2)" : null;
            ShowPage(page);
            if (page == Installing) ReportProgress(64);
        }

        protected override void Advance()
        {
            if (Page == Welcome) ShowPage(Location_);
            else if (Page == Location_)
            {
                string folder = InstallPlan.NormalizeFolder(folderBox.Text);
                if (plan.Updating) folder = plan.Folder;
                if (folder == null) { folderBox.Focus(); ShowSpace(); return; }
                // As ferramentas acompanham o editor até a pessoa escolher outro disco.
                if (String.Equals(plan.MediaDrive, Path.GetPathRoot(plan.Folder), StringComparison.OrdinalIgnoreCase)) plan.MediaDrive = Path.GetPathRoot(folder);
                plan.Folder = folder;
                ShowPage(Components);
            }
            else if (Page == Components || failure != null) StartInstallation();
            else
            {
                if (openAfter) OpenApp();
                Close();
            }
        }

        private void StartInstallation()
        {
            string full = plan.DriveWithoutSpace();
            if (full != null)
            {
                Ask(T("Não há espaço suficiente em ", "There is not enough space on ", "No hay espacio suficiente en ") + full + T(". Libere espaço ou escolha outro disco.", ". Free some space or choose another drive.", ". Libera espacio o elige otro disco."), MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            // Nunca encerrar o editor à força: pode haver um projeto sem salvar.
            while (!direct && Installation.IsRunning(plan.Folder))
            {
                if (Ask(T("O Edit Master está aberto. Salve seu projeto, feche o programa e clique em Repetir.", "Edit Master is open. Save your project, close the program and click Retry.", "Edit Master está abierto. Guarda tu proyecto, cierra el programa y haz clic en Reintentar."),
                    MessageBoxButtons.RetryCancel, MessageBoxIcon.Information) == DialogResult.Cancel) return;
            }
            failure = null;
            Working = true;
            ShowPage(Installing);
            ReportProgress(0);
            Thread worker = new Thread(delegate()
            {
                bool closed = !direct || plan.WaitClosed(60);
                string outcome = !closed ? T("O Edit Master continua aberto. Salve seu projeto, feche o programa e tente de novo.", "Edit Master is still open. Save your project, close the program and try again.", "Edit Master sigue abierto. Guarda tu proyecto, cierra el programa e inténtalo de nuevo.")
                    : plan.Install(delegate(double value) { BeginInvoke((MethodInvoker)delegate { ReportProgress(value); }); });
                BeginInvoke((MethodInvoker)delegate
                {
                    failure = outcome;
                    Working = false;
                    ShowPage(Finished);
                    if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                    if (direct && failure == null) { OpenApp(); Close(); }
                });
            });
            worker.IsBackground = true;
            worker.Start();
        }

        private void ReportProgress(double value)
        {
            if (Page != Installing) return;
            progressLine.Value = value;
            Picture.Progress = value / 100;
            stages[0].Done = value >= 10;
            stages[1].Active = value >= 10; stages[1].Done = value >= 99;
            stages[2].Active = value >= 99;
        }

        protected override void Frame()
        {
            if (Page != Installing || percentLabel == null || percentLabel.IsDisposed) return;
            string percent = Math.Floor(progressLine.Shown + 0.01).ToString("0") + "%";
            if (percentLabel.Text != percent) { percentLabel.Text = percent; progressLine.AccessibleName = percent; }
            string[] tips = Tips();
            int now = (int)((Motion.Now - started) / 7) % tips.Length;
            if (now == tip) return;
            tip = now;
            tipLabel.Text = tips[now];
            tipLabel.Entry.Begin(0, 1);
        }

        private void OpenApp()
        {
            try { plan.Open(); }
            catch (Exception error) { Ask(error.Message, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            string report = Tools.Option(args, "/CONFERIR=");
            if (report.Length > 0) return Rehearse(report, Tools.Option(args, "/FOTOS="));
            string measure = Tools.Option(args, "/MEDIR=");
            if (measure.Length > 0)
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using (SetupForm form = new SetupForm(new InstallPlan(null), false)) return form.Measure(measure);
            }
            bool first;
            using (Mutex single = new Mutex(true, @"Global\EditMasterSetup", out first))
            {
                bool silent = Tools.HasFlag(args, "/S");
                if (!first)
                {
                    if (!silent) MessageBox.Show(Language.T("O instalador do Edit Master já está aberto.", "The Edit Master installer is already open.", "El instalador de Edit Master ya está abierto."), "Edit Master");
                    return 1;
                }
                if (silent) return InstallSilently(args);
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new SetupForm(new InstallPlan(), Tools.HasFlag(args, "/ATUALIZAR")));
                return 0;
            }
        }

        /// <summary>Confere as telas de instalar e de atualizar sem mudar nada no computador.</summary>
        private static int Rehearse(string report, string folder)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Dictionary<string, Func<WizardForm>> windows = new Dictionary<string, Func<WizardForm>>();
            windows["instalar"] = delegate { return new SetupForm(new InstallPlan(null), false); };
            windows["atualizar"] = delegate { return new SetupForm(new InstallPlan(new Installation { Folder = Installation.DefaultFolder(), Version = "0.9.5", MediaRoot = Path.Combine(Installation.DefaultFolder(), "resources") }), false); };
            return WizardForm.InspectAll(report, folder, windows);
        }

        private static bool Wanted(string[] args, string part, bool usual)
        {
            return Tools.HasFlag(args, "/" + part) || (usual && !Tools.HasFlag(args, "/NO" + part));
        }

        private static int InstallSilently(string[] args)
        {
            InstallPlan plan = new InstallPlan();
            string typed = Tools.Option(args, "/DIR=");
            if (typed.Length > 0 && !plan.Updating)
            {
                plan.Folder = InstallPlan.NormalizeFolder(typed);
                if (plan.Folder == null) return 1;
                plan.MediaDrive = Path.GetPathRoot(plan.Folder);
            }
            plan.Ffmpeg = Wanted(args, "FFMPEG", plan.Ffmpeg);
            plan.Whisper = Wanted(args, "WHISPER", plan.Whisper);
            plan.Lessons = Wanted(args, "LESSONS", plan.Lessons);
            plan.Recorder = Wanted(args, "RECORDER", plan.Recorder);
            if (Tools.HasFlag(args, "/NODESKTOP")) plan.Desktop = false;
            bool direct = Tools.HasFlag(args, "/ATUALIZAR");
            if (direct ? !plan.WaitClosed(60) : Installation.IsRunning(plan.Folder)) return 2;
            if (plan.DriveWithoutSpace() != null) return 1;
            if (plan.Install(delegate { }) != null) return 1;
            if (direct) plan.Open();
            return 0;
        }
    }
}
