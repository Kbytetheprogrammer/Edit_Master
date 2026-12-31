// Desinstalador do Edit Master. Fica na pasta do aplicativo e, ao abrir, continua a partir de uma
// cópia temporária para que a própria pasta possa ser removida.
//
// Uso sem janela: EditMasterUninstaller.exe /S [/DELETEDATA]
// "/MOVER=pasta" muda o programa de lugar em vez de remover (Mover.cs).
// /CONFERIR=arquivo.txt [/FOTOS=pasta] só confere as telas, para o teste automático.
// Assim como nos desinstaladores do NSIS, o processo inicial termina logo e a cópia faz o trabalho.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Edit Master Uninstaller")]
[assembly: AssemblyDescription("Desinstalador do Edit Master")]

namespace EditMaster
{
    internal static class Removal
    {
        private const string BundleId = "com.editmaster.desktop";
        // Nomes no Cofre de Credenciais: conta.serviço, como em src-tauri/src/lib.rs.
        private static readonly string[] Credentials = {
            "gpt.EditMaster.AI", "gemini.EditMaster.AI", "claude.EditMaster.AI",
            "pexels.EditMaster.Stock", "pixabay.EditMaster.Stock", "freesound.EditMaster.Stock",
            "client_id.EditMaster.YouTube", "client_secret.EditMaster.YouTube", "refresh_token.EditMaster.YouTube"
        };

        /// <summary>Remove o aplicativo. Devolve null quando deu certo ou o motivo da falha.</summary>
        public static string Run(string folder, bool deleteData, Action<double> progress)
        {
            string failure = Execute(folder, deleteData, progress);
            Tools.Log("Desinstalação de " + folder + (deleteData ? " com as preferências" : "") + ": " + (failure ?? "concluída"));
            return failure;
        }

        private static string Execute(string folder, bool deleteData, Action<double> progress)
        {
            try
            {
                string engine = Path.Combine(folder, "uninstall.exe");
                if (!File.Exists(engine))
                    return Language.T("O arquivo uninstall.exe não está na pasta do Edit Master. Instale de novo por cima e repita a desinstalação.", "uninstall.exe is missing from the Edit Master folder. Install again over it and repeat the removal.", "Falta uninstall.exe en la carpeta de Edit Master. Instala de nuevo encima y repite la desinstalación.");
                // Os arquivos de trabalho podem estar em outro disco; o pacote apaga o arquivo que diz onde.
                string work = deleteData ? WorkFolder() : null;
                progress(15);
                // Com _?= o NSIS trabalha na própria pasta e este processo consegue esperar o fim.
                int code = Tools.Run(engine, "/S /EMDELETEAPPDATA=" + (deleteData ? 1 : 0) + " _?=" + folder, delegate { });
                progress(75);
                if (code != 0 || File.Exists(Path.Combine(folder, Installation.AppExe)))
                    return Language.T("Alguns arquivos estão em uso. Feche o Edit Master e tente de novo.", "Some files are in use. Close Edit Master and try again.", "Algunos archivos están en uso. Cierra Edit Master e inténtalo de nuevo.") + " (" + code + ")";
                Tools.DeleteQuietly(engine);
                // Sem recursão: se houver algum arquivo da pessoa aqui dentro, a pasta fica.
                RemoveIfEmpty(folder);
                if (deleteData) DeleteUserData(work);
                progress(100);
                return null;
            }
            catch (Exception error) { return error.Message; }
        }

        /// <summary>A pasta escolhida em Configurações, Armazenamento, ou null. Só vale a que o programa criou.</summary>
        private static string WorkFolder()
        {
            try
            {
                string file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), BundleId, "dados", "pastas.json");
                if (!File.Exists(file)) return null;
                Match found = Regex.Match(File.ReadAllText(file), "\"work\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"");
                string folder = found.Success ? Regex.Replace(found.Groups[1].Value, "\\\\(.)", "$1") : "";
                return String.Equals(Path.GetFileName(folder), "Edit Master Trabalho", StringComparison.OrdinalIgnoreCase) && Directory.Exists(folder) ? folder : null;
            }
            catch { return null; }
        }

        private static void DeleteUserData(string work)
        {
            if (work != null)
            {
                foreach (string part in new string[] { "processados", "componentes", "modelos" }) Tools.DeleteFolder(Path.Combine(work, part));
                RemoveIfEmpty(work);
            }
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            foreach (string data in new string[] { Path.Combine(local, BundleId), Path.Combine(roaming, BundleId), Path.Combine(local, Installation.AppFolder, "Logs") })
                Tools.DeleteFolder(data);
            RemoveIfEmpty(Path.Combine(local, Installation.AppFolder));
            foreach (string credential in Credentials) NativeMethods.CredDelete(credential, 1, 0);
        }

        private static void RemoveIfEmpty(string folder)
        {
            try { if (Directory.Exists(folder) && Directory.GetFileSystemEntries(folder).Length == 0) Directory.Delete(folder); } catch { }
        }
    }

    internal sealed class UninstallForm : WizardForm
    {
        private const int Confirm = 0, Removing = 1, Finished = 2;
        private readonly string folder;
        private bool deleteData;
        private ProgressLine progressLine;
        private string failure;

        public UninstallForm(string folder) : base(T("Desinstalar o Edit Master", "Uninstall Edit Master", "Desinstalar Edit Master"), true)
        {
            this.folder = folder;
            Picture.Clips.Add(new SceneClip(Color.FromArgb(255, 140, 40), 0, 0f, 0.56f) { Name = "Editor" });
            Picture.Clips.Add(new SceneClip(Color.FromArgb(255, 204, 102), 0, 0.56f, 1f) { Name = "FFmpeg" });
            Picture.Clips.Add(new SceneClip(Color.FromArgb(72, 196, 180), 1, 0.08f, 0.5f) { Name = "Whisper" });
            Picture.Clips.Add(new SceneClip(Color.FromArgb(168, 140, 240), 1, 0.5f, 0.92f));
            Picture.Clips.Add(new SceneClip(Color.FromArgb(240, 124, 140), 2, 0.2f, 0.78f));
            Steps.Visible = false;
            ShowPage(Confirm);
        }

        protected override void BuildPage(int page)
        {
            Picture.Clips[3].Name = T("Aulas", "Lessons", "Lecciones");
            Picture.Clips[4].Name = T("Gravador", "Recorder", "Grabador");
            Picture.Mood = page == Removing ? Mood.Working : page == Confirm ? Mood.Waiting : failure != null ? Mood.Failed : Mood.Done;
            Skip(14);
            if (page == Confirm) BuildConfirm();
            else if (page == Removing) BuildRemoving();
            else BuildFinished();
        }

        private void BuildConfirm()
        {
            Headline(T("Desinstalar o Edit Master", "Uninstall Edit Master", "Desinstalar Edit Master"),
                T("O programa, o FFmpeg, o Whisper, as aulas e os atalhos serão removidos.", "The program, FFmpeg, Whisper, the lessons and the shortcuts will be removed.", "Se quitarán el programa, FFmpeg, Whisper, las lecciones y los accesos directos."));
            Skip(6);
            Place(new FeatureRow("film", T("Seus projetos e vídeos ficam", "Your projects and videos stay", "Tus proyectos y videos se quedan"), T("Nada do que você criou ou exportou é apagado.", "Nothing you created or exported is deleted.", "No se borra nada de lo que creaste o exportaste.")), 50, 20);
            AddOption("key", T("Apagar também as preferências", "Also delete the preferences", "Borrar también las preferencias"), "",
                T("Tema, idioma, recuperação e chaves salvas. Não dá para desfazer.", "Theme, language, recovery and saved keys. Cannot be undone.", "Tema, idioma, recuperación y claves. No se puede deshacer."),
                deleteData, 62, 20, delegate(bool on) { deleteData = on; });
            AddLine(T("Pasta: ", "Folder: ", "Carpeta: ") + folder, Theme.Muted, 9.5f, 0);
            Buttons(false, true, T("DESINSTALAR", "UNINSTALL", "DESINSTALAR"));
        }

        private void BuildRemoving()
        {
            Headline(T("Desinstalando", "Uninstalling", "Desinstalando"), T("Só um instante.", "Just a moment.", "Solo un momento."));
            Skip(20);
            progressLine = Place(new ProgressLine(), 14, 0);
            Buttons(false, false, null);
        }

        private void BuildFinished()
        {
            PlaceSign(failure == null);
            if (failure != null)
            {
                Headline(T("A desinstalação não terminou", "Uninstall did not finish", "La desinstalación no terminó"), "");
                Skip(8);
                AddText(failure, Theme.Warning, 10f, false, 0);
                Buttons(false, true, T("TENTAR DE NOVO", "TRY AGAIN", "REINTENTAR"));
                CancelAction.Text = T("FECHAR", "CLOSE", "CERRAR");
                return;
            }
            Headline(T("Edit Master removido", "Edit Master removed", "Edit Master eliminado"),
                T("Obrigado por usar o Edit Master. Até a próxima! ", "Thank you for using Edit Master. See you soon! ", "Gracias por usar Edit Master. ¡Hasta pronto! ")
                + (deleteData ? T("As preferências também foram apagadas.", "Your preferences were deleted too.", "También se borraron las preferencias.")
                    : T("As preferências foram mantidas para uma próxima instalação.", "Your preferences were kept for a future installation.", "Las preferencias se conservaron para una próxima instalación.")));
            if (Directory.Exists(folder))
            {
                AddText(T("A pasta foi mantida porque ainda tem outros arquivos:", "The folder was kept because it still has other files:", "La carpeta se conservó porque aún tiene otros archivos:"), Theme.Warning, 9.5f, false, 2);
                AddLine(folder, Theme.Warning, 9.5f, 0);
            }
            Buttons(false, false, T("CONCLUIR", "FINISH", "FINALIZAR"));
        }

        protected override int PageCount { get { return 3; } }

        protected override void Rehearse(int page, bool failed)
        {
            failure = failed ? T("Alguns arquivos estão em uso. Feche o Edit Master e tente de novo.", "Some files are in use. Close Edit Master and try again.", "Algunos archivos están en uso. Cierra Edit Master e inténtalo de nuevo.") + " (1)" : null;
            ShowPage(page);
            if (page == Removing) ReportProgress(55);
        }

        private void ReportProgress(double value) { progressLine.Value = value; Picture.Progress = value / 100; }

        protected override void Advance()
        {
            if (Page == Finished && failure == null) { Close(); return; }
            while (Installation.IsRunning(folder))
            {
                if (Ask(T("O Edit Master está aberto. Salve seu projeto, feche o programa e clique em Repetir.", "Edit Master is open. Save your project, close the program and click Retry.", "Edit Master está abierto. Guarda tu proyecto, cierra el programa y haz clic en Reintentar."),
                    MessageBoxButtons.RetryCancel, MessageBoxIcon.Information) == DialogResult.Cancel) return;
            }
            failure = null;
            Working = true;
            ShowPage(Removing);
            Thread worker = new Thread(delegate()
            {
                string outcome = Removal.Run(folder, deleteData, delegate(double value) { BeginInvoke((MethodInvoker)delegate { ReportProgress(value); }); });
                BeginInvoke((MethodInvoker)delegate { failure = outcome; Working = false; ShowPage(Finished); });
            });
            worker.IsBackground = true;
            worker.Start();
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            string report = Tools.Option(args, "/CONFERIR=");
            if (report.Length > 0)
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Dictionary<string, Func<WizardForm>> windows = new Dictionary<string, Func<WizardForm>>();
                windows["mudar"] = delegate { return new MoveForm(Installation.DefaultFolder(), "D:\\Edit Master"); };
                windows["desinstalar"] = delegate { return new UninstallForm(Installation.DefaultFolder()); };
                return WizardForm.InspectAll(report, Tools.Option(args, "/FOTOS="), windows);
            }
            bool silent = Tools.HasFlag(args, "/S");
            string folder = Tools.Option(args, "/FROM=");
            if (folder.Length == 0) return ContinueFromCopy(args, silent);

            WaitForParent(Tools.Option(args, "/PARENT="));
            int code = 0;
            string target = Tools.Option(args, "/MOVER=");
            if (target.Length > 0)
            {
                target = Installation.Normalize(target) ?? target;
                if (silent) code = Installation.IsRunning(folder) ? 2 : MoveSilently(folder, target);
                else
                {
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    Application.Run(new MoveForm(folder, target));
                }
            }
            else if (silent)
            {
                if (Installation.IsRunning(folder)) code = 2;
                else code = Removal.Run(folder, Tools.HasFlag(args, "/DELETEDATA"), delegate { }) == null ? 0 : 1;
            }
            else
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new UninstallForm(folder));
            }
            DeleteThisCopy();
            return code;
        }

        private static int MoveSilently(string folder, string target)
        {
            string failure = "";
            Thread worker = new Thread(delegate() { failure = Moving.Run(folder, target, delegate { }); });
            worker.SetApartmentState(ApartmentState.STA);
            worker.Start();
            worker.Join();
            return failure == null ? 0 : 1;
        }

        private static int ContinueFromCopy(string[] args, bool silent)
        {
            string here = Path.GetDirectoryName(Application.ExecutablePath);
            Installation installed = File.Exists(Path.Combine(here, "uninstall.exe")) ? new Installation { Folder = here } : Installation.Find();
            if (installed == null)
            {
                if (!silent) MessageBox.Show(Language.T("O Edit Master não está instalado neste computador.", "Edit Master is not installed on this computer.", "Edit Master no está instalado en este equipo."), "Edit Master");
                return 1;
            }
            try
            {
                string copy = Path.Combine(Tools.CreatePrivateFolder(), "EditMasterUninstaller.exe");
                File.Copy(Application.ExecutablePath, copy);
                string arguments = "\"/FROM=" + installed.Folder.TrimEnd('\\') + "\" /PARENT=" + Process.GetCurrentProcess().Id
                    + (silent ? " /S" : "") + (Tools.HasFlag(args, "/DELETEDATA") ? " /DELETEDATA" : "")
                    + (Tools.Option(args, "/MOVER=").Length > 0 ? " \"/MOVER=" + Tools.Option(args, "/MOVER=").TrimEnd('\\') + "\"" : "");
                Process.Start(new ProcessStartInfo(copy, arguments) { UseShellExecute = false, WorkingDirectory = Environment.SystemDirectory });
                return 0;
            }
            catch (Exception error)
            {
                if (!silent) MessageBox.Show(error.Message, "Edit Master", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }

        private static void WaitForParent(string id)
        {
            int parent;
            if (!Int32.TryParse(id, out parent)) return;
            try { using (Process process = Process.GetProcessById(parent)) process.WaitForExit(10000); } catch { }
        }

        private static void DeleteThisCopy()
        {
            // O ping serve de espera: o timeout.exe falha quando não há console.
            try
            {
                string folder = Path.GetDirectoryName(Application.ExecutablePath);
                string system = Environment.SystemDirectory;
                Process.Start(new ProcessStartInfo(Path.Combine(system, "cmd.exe"), "/d /c \"\"" + Path.Combine(system, "ping.exe") + "\" -n 4 127.0.0.1 >nul & rd /s /q \"" + folder + "\"\"")
                    { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = system });
            }
            catch { }
        }
    }
}
