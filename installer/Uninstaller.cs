// Desinstalador do Edit Master. Fica na pasta do aplicativo e, ao abrir, continua a partir de uma
// cópia temporária para que a própria pasta possa ser removida.
//
// Uso sem janela: EditMasterUninstaller.exe /S [/DELETEDATA]
// Assim como nos desinstaladores do NSIS, o processo inicial termina logo e a cópia faz o trabalho.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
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
                progress(15);
                // Com _?= o NSIS trabalha na própria pasta e este processo consegue esperar o fim.
                int code = Tools.Run(engine, "/S /EMDELETEAPPDATA=" + (deleteData ? 1 : 0) + " _?=" + folder, delegate { });
                progress(75);
                if (code != 0 || File.Exists(Path.Combine(folder, Installation.AppExe)))
                    return Language.T("Alguns arquivos estão em uso. Feche o Edit Master e tente de novo.", "Some files are in use. Close Edit Master and try again.", "Algunos archivos están en uso. Cierra Edit Master e inténtalo de nuevo.") + " (" + code + ")";
                Tools.DeleteQuietly(engine);
                // Sem recursão: se houver algum arquivo da pessoa aqui dentro, a pasta fica.
                RemoveIfEmpty(folder);
                if (deleteData) DeleteUserData();
                progress(100);
                return null;
            }
            catch (Exception error) { return error.Message; }
        }

        private static void DeleteUserData()
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            foreach (string data in new string[] { Path.Combine(local, BundleId), Path.Combine(roaming, BundleId), Path.Combine(local, Installation.AppFolder, "Logs") })
                try { if (Directory.Exists(data)) Directory.Delete(data, true); } catch { }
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

        public UninstallForm(string folder) : base(T("Desinstalar o Edit Master", "Uninstall Edit Master", "Desinstalar Edit Master"))
        {
            this.folder = folder;
            ShowPage(Confirm);
        }

        protected override void BuildPage(int page)
        {
            Step.Text = "";
            if (page == Confirm) BuildConfirm();
            else if (page == Removing) BuildRemoving();
            else BuildFinished();
        }

        private void BuildConfirm()
        {
            Headline(T("Desinstalar o Edit Master", "Uninstall Edit Master", "Desinstalar Edit Master"),
                T("O programa, o FFmpeg, o Whisper e os atalhos serão removidos.", "The program, FFmpeg, Whisper and the shortcuts will be removed.", "Se quitarán el programa, FFmpeg, Whisper y los accesos directos."),
                T("Seus projetos, vídeos exportados e mídias originais não são apagados.", "Your projects, exported videos and original media are not deleted.", "Tus proyectos, videos exportados y medios originales no se borran."));
            AddLabel(T("Pasta: ", "Folder: ", "Carpeta: ") + folder, Theme.Muted, 9.5f, false, R(32, 152, ContentWidth, 24));
            AddOption(T("Apagar também preferências e chaves salvas", "Also delete preferences and saved keys", "Borrar también preferencias y claves guardadas"),
                T("Tema, idioma, recuperação automática, registros e chaves de API. Não dá para desfazer.", "Theme, language, auto-recovery, logs and API keys. This cannot be undone.", "Tema, idioma, recuperación automática, registros y claves de API. No se puede deshacer."),
                deleteData, true, R(32, 192, ContentWidth, 66), delegate(bool on) { deleteData = on; });
            Buttons(false, true, T("DESINSTALAR", "UNINSTALL", "DESINSTALAR"));
        }

        private void BuildRemoving()
        {
            Headline(T("Desinstalando", "Uninstalling", "Desinstalando"), T("Só um instante.", "Just a moment.", "Solo un momento."), "");
            progressLine = new ProgressLine { Bounds = R(32, 200, ContentWidth, 12) };
            Content.Controls.Add(progressLine);
            Buttons(false, false, null);
        }

        private void BuildFinished()
        {
            if (failure != null)
            {
                Headline(T("A desinstalação não terminou", "Uninstall did not finish", "La desinstalación no terminó"), "", "");
                Label details = AddLabel(failure, Theme.Warning, 10.5f, false, R(32, 80, ContentWidth, 160));
                details.AutoEllipsis = false;
                Buttons(false, true, T("TENTAR DE NOVO", "TRY AGAIN", "REINTENTAR"));
                CancelAction.Text = T("FECHAR", "CLOSE", "CERRAR");
                return;
            }
            Headline(T("Edit Master removido", "Edit Master removed", "Edit Master eliminado"),
                T("Obrigado por testar o Edit Master.", "Thank you for trying Edit Master.", "Gracias por probar Edit Master."),
                deleteData ? T("As preferências também foram apagadas.", "Your preferences were deleted too.", "También se borraron las preferencias.")
                    : T("As preferências foram mantidas para uma próxima instalação.", "Your preferences were kept for a future installation.", "Las preferencias se conservaron para una próxima instalación."));
            if (Directory.Exists(folder))
                AddLabel(T("A pasta foi mantida porque ainda tem outros arquivos: ", "The folder was kept because it still has other files: ", "La carpeta se conservó porque aún tiene otros archivos: ") + folder, Theme.Warning, 9.5f, false, R(32, 160, ContentWidth, 44));
            Buttons(false, false, T("CONCLUIR", "FINISH", "FINALIZAR"));
        }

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
                string outcome = Removal.Run(folder, deleteData, delegate(double value) { BeginInvoke((MethodInvoker)delegate { progressLine.Value = value; }); });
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
            bool silent = Tools.HasFlag(args, "/S");
            string folder = Tools.Option(args, "/FROM=");
            if (folder.Length == 0) return ContinueFromCopy(args, silent);

            WaitForParent(Tools.Option(args, "/PARENT="));
            int code = 0;
            if (silent)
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
                    + (silent ? " /S" : "") + (Tools.HasFlag(args, "/DELETEDATA") ? " /DELETEDATA" : "");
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
