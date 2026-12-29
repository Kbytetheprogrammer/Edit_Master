// Instalador do Edit Master: leva o pacote NSIS embutido e o executa em silêncio com as opções escolhidas.
//
// Uso sem janela: Setup.exe /S [/DIR=C:\Pasta] [/NOFFMPEG] [/NOWHISPER] [/NOLESSONS] [/NORECORDER] [/NODESKTOP]
// Sem dizer nada, uma atualização mantém o que já estava instalado e o que tinha sido recusado.
// /FFMPEG, /WHISPER e /LESSONS trazem de volta uma parte recusada.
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
        public readonly Installation Existing = Installation.Find();
        public string Folder;
        public string MediaDrive;
        public bool Ffmpeg = true, Whisper = true, Lessons = true, Recorder = true, Desktop = true;

        public InstallPlan()
        {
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
            Add(needs, Path.GetTempPath(), Payload.App + Payload.Lessons + Payload.Ffmpeg + Payload.Whisper + new FileInfo(Application.ExecutablePath).Length);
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
        private readonly InstallPlan plan = new InstallPlan();
        private TextBox folderBox;
        private Label spaceLabel;
        private ProgressLine progressLine;
        private Label percentLabel, statusLabel;
        private bool openAfter = true;
        private string failure;

        public SetupForm() : base("Edit Master Setup")
        {
            ShowPage(Welcome);
        }

        protected override void BuildPage(int page)
        {
            switch (page)
            {
                case Welcome: BuildWelcome(); break;
                case Location_: BuildLocation(); break;
                case Components: BuildComponents(); break;
                case Installing: BuildInstalling(); break;
                default: BuildFinished(); break;
            }
            Step.Text = page < Installing ? T("Etapa ", "Step ", "Paso ") + (page + 1) + T(" de 3", " of 3", " de 3") : "";
        }

        private void BuildWelcome()
        {
            string version = plan.Payload.Version;
            if (plan.Updating)
            {
                Headline(T("Atualizar o Edit Master", "Update Edit Master", "Actualizar Edit Master"),
                    T("O Edit Master já está neste computador.", "Edit Master is already on this computer.", "Edit Master ya está en este equipo."),
                    T("Seus projetos, mídias e preferências continuam como estão.", "Your projects, media and preferences stay as they are.", "Tus proyectos, medios y preferencias se conservan."));
            }
            else
            {
                Headline(T("Boas-vindas ao Edit Master", "Welcome to Edit Master", "Te damos la bienvenida a Edit Master"),
                    T("Edição de vídeo no seu computador, sem enviar seus arquivos.", "Video editing on your computer, without uploading your files.", "Edición de video en tu equipo, sin subir tus archivos."),
                    T("Em poucos passos você escolhe a pasta e o que instalar.", "In a few steps you choose the folder and what to install.", "En pocos pasos eliges la carpeta y qué instalar."));
            }
            string[,] rows = {
                { T("Cortes e timeline", "Cuts and timeline", "Cortes y línea de tiempo"), T("Monte o vídeo com várias trilhas, textos e áudio.", "Build your video with several tracks, titles and audio.", "Monta el video con varias pistas, textos y audio.") },
                { T("Legendas automáticas", "Automatic captions", "Subtítulos automáticos"), T("O Whisper transcreve no próprio computador.", "Whisper transcribes on this computer.", "Whisper transcribe en el propio equipo.") },
                { T("Exportação em MP4", "MP4 export", "Exportación en MP4"), T("O FFmpeg gera o arquivo final com o que você vê no monitor.", "FFmpeg renders the final file with what you see in the monitor.", "FFmpeg genera el archivo final con lo que ves en el monitor.") } };
            for (int i = 0; i < 3; i++)
            {
                int y = 158 + i * 58;
                Content.Controls.Add(new Panel { BackColor = Theme.Orange, Bounds = R(32, y + 3, 3, 40) });
                AddLabel(rows[i, 0], Theme.Text, 11f, true, R(48, y, 690, 24));
                AddLabel(rows[i, 1], Theme.Muted, 9.5f, false, R(48, y + 24, 690, 22));
            }
            string versions = T("Versão ", "Version ", "Versión ") + version + (plan.Payload.Build.Length > 0 ? T(", compilação ", ", build ", ", compilación ") + plan.Payload.Build : "");
            if (plan.Updating && plan.Existing.Version.Length > 0) versions += T("  •  instalada: ", "  •  installed: ", "  •  instalada: ") + plan.Existing.Version;
            AddLabel(versions, Theme.Muted, 9f, false, R(32, 376, ContentWidth, 22));
            Buttons(false, true, T("CONTINUAR", "CONTINUE", "CONTINUAR"));
        }

        private void BuildLocation()
        {
            Headline(T("Pasta de instalação", "Installation folder", "Carpeta de instalación"),
                T("Onde o Edit Master deve ficar?", "Where should Edit Master go?", "¿Dónde debe instalarse Edit Master?"),
                plan.Updating
                    ? T("A atualização usa a mesma pasta. Para mudar de lugar, desinstale primeiro.", "Updates use the same folder. To move it, uninstall first.", "La actualización usa la misma carpeta. Para cambiarla, desinstala primero.")
                    : T("Se não tiver preferência, mantenha a pasta sugerida.", "If you have no preference, keep the suggested folder.", "Si no tienes preferencia, conserva la carpeta sugerida."));
            Panel frame = new Panel { Bounds = R(32, 164, 590, 42), BackColor = Theme.Line, Padding = new Padding(1) };
            Panel inner = new Panel { Dock = DockStyle.Fill, BackColor = Theme.Card };
            folderBox = new TextBox { Text = plan.Folder, BorderStyle = BorderStyle.None, BackColor = Theme.Card, ForeColor = Theme.Text, Font = Theme.Ui(10.5f, false), Bounds = R(12, 10, 564, 24), ReadOnly = plan.Updating };
            folderBox.AccessibleName = T("Pasta de instalação", "Installation folder", "Carpeta de instalación");
            folderBox.TextChanged += delegate { ShowSpace(); };
            inner.Controls.Add(folderBox);
            frame.Controls.Add(inner);
            Content.Controls.Add(frame);
            FlatActionButton browse = new FlatActionButton(T("PROCURAR", "BROWSE", "BUSCAR"), false) { Bounds = R(634, 164, 134, 42), Enabled = !plan.Updating };
            browse.Click += delegate { Browse(); };
            Content.Controls.Add(browse);
            spaceLabel = AddLabel("", Theme.Muted, 9.5f, false, R(32, 216, ContentWidth, 24));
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
            if (folder == null)
            {
                spaceLabel.ForeColor = Theme.Warning;
                spaceLabel.Text = T("Escolha uma pasta em um disco deste computador.", "Choose a folder on a disk of this computer.", "Elige una carpeta en un disco de este equipo.");
                return;
            }
            spaceLabel.ForeColor = Theme.Muted;
            spaceLabel.Text = T("Espaço livre em ", "Free space on ", "Espacio libre en ") + folder.Substring(0, 2) + " " + FreeSpace(folder)
                + T("  •  instalação completa: ", "  •  full installation: ", "  •  instalación completa: ") + Tools.Size(plan.Payload.App + plan.Payload.Ffmpeg + plan.Payload.Whisper);
        }

        private static string FreeSpace(string path)
        {
            try { return Tools.Size(new DriveInfo(path.Substring(0, 1)).AvailableFreeSpace); } catch { return "?"; }
        }

        private void BuildComponents()
        {
            Headline(T("O que instalar", "What to install", "Qué instalar"),
                T("O editor é sempre instalado. O resto você escolhe.", "The editor is always installed. The rest is up to you.", "El editor siempre se instala. Lo demás lo eliges tú."),
                T("Tudo aqui também pode ser instalado depois, dentro do programa.", "Everything here can also be installed later, inside the program.", "Todo esto también se puede instalar después, dentro del programa."));
            AddOption("FFmpeg  (" + Tools.Size(plan.Payload.Ffmpeg) + ")",
                T("Abre, mostra e exporta os vídeos. Sem ele o editor não trabalha com mídia.", "Opens, shows and exports videos. Without it the editor cannot use media.", "Abre, muestra y exporta los videos. Sin él, el editor no trabaja con medios."),
                plan.Ffmpeg, true, R(32, 122, ContentWidth, 54), delegate(bool on) { plan.Ffmpeg = on; });
            AddOption("Whisper  (" + Tools.Size(plan.Payload.Whisper) + ")",
                T("Cria legendas automáticas sem internet. Usa também o FFmpeg.", "Creates automatic captions offline. It also uses FFmpeg.", "Crea subtítulos automáticos sin internet. También usa FFmpeg."),
                plan.Whisper, true, R(32, 173, ContentWidth, 54), delegate(bool on) { plan.Whisper = on; });
            AddOption(T("Aulas em vídeo", "Video lessons", "Lecciones en video") + "  (" + Tools.Size(plan.Payload.Lessons) + ")",
                T("Mostram na Ajuda como usar cada parte do programa.", "They show in Help how to use each part of the program.", "Muestran en la Ayuda cómo usar cada parte del programa."),
                plan.Lessons, true, R(32, 224, ContentWidth, 54), delegate(bool on) { plan.Lessons = on; });
            AddOption(T("Gravador de tela", "Screen recorder", "Grabador de pantalla"),
                T("Grava a tela, a webcam e o som. Usa o FFmpeg e não ocupa mais espaço.", "Records the screen, the webcam and the sound. It uses FFmpeg and takes no extra space.", "Graba la pantalla, la cámara y el sonido. Usa FFmpeg y no ocupa más espacio."),
                plan.Recorder, true, R(32, 275, ContentWidth, 54), delegate(bool on) { plan.Recorder = on; });
            AddOption(T("Atalho na área de trabalho", "Desktop shortcut", "Acceso directo en el escritorio"), "",
                plan.Desktop, false, R(32, 328, 500, 26), delegate(bool on) { plan.Desktop = on; });

            AddLabel(T("Guardar FFmpeg e Whisper em:", "Store FFmpeg and Whisper on:", "Guardar FFmpeg y Whisper en:"), Theme.Text, 9.5f, false, R(32, 344, 230, 24));
            ComboBox drives = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(38, 38, 38), ForeColor = Theme.Text, Font = Theme.Ui(9.5f, false), Bounds = R(266, 340, 290, 28) };
            drives.AccessibleName = T("Disco das ferramentas", "Tools drive", "Disco de las herramientas");
            List<string> roots = new List<string>();
            foreach (DriveInfo drive in DriveInfo.GetDrives())
            {
                if (drive.DriveType != DriveType.Fixed || !drive.IsReady) continue;
                roots.Add(drive.Name);
                bool same = String.Equals(drive.Name, Path.GetPathRoot(plan.Folder), StringComparison.OrdinalIgnoreCase);
                drives.Items.Add(drive.Name.Substring(0, 2) + "  " + Tools.Size(drive.AvailableFreeSpace) + T(" livres", " free", " libres") + (same ? T("  (junto do editor)", "  (with the editor)", "  (junto al editor)") : ""));
                if (String.Equals(drive.Name, plan.MediaDrive, StringComparison.OrdinalIgnoreCase)) drives.SelectedIndex = roots.Count - 1;
            }
            Label target = AddLabel("", Theme.Muted, 9f, false, R(32, 374, ContentWidth, 36));
            Action describe = delegate { target.Text = T("Editor: ", "Editor: ", "Editor: ") + plan.Folder + "\n" + T("Ferramentas: ", "Tools: ", "Herramientas: ") + plan.MediaRoot; };
            drives.SelectedIndexChanged += delegate { if (drives.SelectedIndex >= 0) { plan.MediaDrive = roots[drives.SelectedIndex]; describe(); } };
            describe();
            Content.Controls.Add(drives);
            Buttons(true, true, plan.Updating ? T("ATUALIZAR", "UPDATE", "ACTUALIZAR") : T("INSTALAR", "INSTALL", "INSTALAR"));
        }

        private void BuildInstalling()
        {
            Headline(plan.Updating ? T("Atualizando", "Updating", "Actualizando") : T("Instalando", "Installing", "Instalando"),
                T("Isso costuma levar um ou dois minutos.", "This usually takes a minute or two.", "Suele tardar uno o dos minutos."),
                T("Pode minimizar esta janela e continuar usando o computador.", "You can minimize this window and keep using your computer.", "Puedes minimizar esta ventana y seguir usando el equipo."));
            percentLabel = AddLabel("0%", Theme.Text, 30f, true, R(28, 176, 300, 62));
            progressLine = new ProgressLine { Bounds = R(32, 248, ContentWidth, 12) };
            Content.Controls.Add(progressLine);
            statusLabel = AddLabel("", Theme.Muted, 10f, false, R(32, 272, ContentWidth, 26));
            Buttons(false, false, null);
        }

        private void BuildFinished()
        {
            if (failure != null)
            {
                Headline(T("A instalação não terminou", "Installation did not finish", "La instalación no terminó"),
                    T("Nenhum projeto ou mídia sua foi alterado.", "None of your projects or media were changed.", "No se modificó ninguno de tus proyectos ni medios."), "");
                Label details = AddLabel(failure, Theme.Warning, 10.5f, false, R(32, 150, ContentWidth, 160));
                details.AutoEllipsis = false;
                Buttons(false, true, T("TENTAR DE NOVO", "TRY AGAIN", "REINTENTAR"));
                CancelAction.Text = T("FECHAR", "CLOSE", "CERRAR");
                return;
            }
            Headline(plan.Updating ? T("Edit Master atualizado", "Edit Master updated", "Edit Master actualizado") : T("Edit Master instalado", "Edit Master installed", "Edit Master instalado"),
                T("Tudo pronto para editar.", "Ready to edit.", "Todo listo para editar."),
                T("Ele está no menu Iniciar", "You will find it in the Start menu", "Está en el menú Inicio") + (plan.Desktop ? T(" e na área de trabalho.", " and on the desktop.", " y en el escritorio.") : "."));
            string missing = !plan.Ffmpeg
                ? T("Sem o FFmpeg não dá para exportar em MP4 nem gerar legendas automáticas.", "Without FFmpeg you cannot export MP4 or create automatic captions.", "Sin FFmpeg no se puede exportar en MP4 ni crear subtítulos automáticos.")
                : !plan.Whisper ? T("As legendas automáticas ficam desligadas até você instalar o Whisper.", "Automatic captions stay off until you install Whisper.", "Los subtítulos automáticos quedan desactivados hasta que instales Whisper.") : "";
            if (missing.Length > 0) AddLabel(missing, Theme.Warning, 10f, false, R(32, 160, ContentWidth, 26));
            AddOption(T("Abrir o Edit Master agora", "Open Edit Master now", "Abrir Edit Master ahora"), "", openAfter, false, R(32, 206, 500, 30), delegate(bool on) { openAfter = on; });
            Buttons(false, false, T("CONCLUIR", "FINISH", "FINALIZAR"));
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
            while (Installation.IsRunning(plan.Folder))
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
                string outcome = plan.Install(delegate(double value) { BeginInvoke((MethodInvoker)delegate { ReportProgress(value); }); });
                BeginInvoke((MethodInvoker)delegate
                {
                    failure = outcome;
                    Working = false;
                    ShowPage(Finished);
                    if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                });
            });
            worker.IsBackground = true;
            worker.Start();
        }

        private void ReportProgress(double value)
        {
            if (Page != Installing) return;
            progressLine.Value = value;
            percentLabel.Text = Math.Floor(value).ToString("0") + "%";
            statusLabel.Text = value < 10 ? T("Preparando os arquivos…", "Preparing files…", "Preparando los archivos…")
                : value < 99 ? T("Copiando o editor e as ferramentas…", "Copying the editor and tools…", "Copiando el editor y las herramientas…")
                : T("Finalizando…", "Finishing…", "Finalizando…");
        }

        private void OpenApp()
        {
            // O instalador roda como administrador. Pelo Explorer o editor abre com a permissão
            // normal da pessoa; elevado, o Windows bloquearia arrastar arquivos para ele.
            try
            {
                string explorer = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
                Process.Start(new ProcessStartInfo(explorer, "\"" + Path.Combine(plan.Folder, Installation.AppExe) + "\"") { UseShellExecute = false });
            }
            catch (Exception error) { Ask(error.Message, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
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
                Application.Run(new SetupForm());
                return 0;
            }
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
            if (Installation.IsRunning(plan.Folder)) return 2;
            if (plan.DriveWithoutSpace() != null) return 1;
            return plan.Install(delegate { }) == null ? 0 : 1;
        }
    }
}
