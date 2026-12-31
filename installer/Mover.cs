// Muda o Edit Master instalado para outra pasta ou outro disco, sem desinstalar. Faz parte do
// EditMasterUninstaller.exe: é ele que já fica na pasta do programa e sabe trabalhar de uma cópia.
//
// Uso: EditMasterUninstaller.exe "/MOVER=D:\Edit Master" [/S]
// A ordem protege a pessoa: copia, confere cada arquivo, aponta o Windows para a pasta nova e só
// então apaga a antiga. Se algo falhar antes disso, tudo volta a ser como era.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace EditMaster
{
    internal static class Moving
    {
        /// <summary>Muda a instalação. Devolve null quando deu certo ou o motivo da falha.</summary>
        public static string Run(string from, string to, Action<double> progress)
        {
            string failure;
            try { failure = Execute(from.TrimEnd('\\'), to.TrimEnd('\\'), progress); }
            catch (Exception error) { failure = error.Message; }
            Tools.Log("Mudança de " + from + " para " + to + ": " + (failure ?? "concluída"));
            return failure;
        }

        /// <summary>O motivo para não mudar, ou null. Nada foi tocado ainda.</summary>
        public static string Refusal(string from, string to)
        {
            if (Installation.At(from) == null || !File.Exists(Path.Combine(from, "uninstall.exe")))
                return Language.T("O Edit Master não foi encontrado na pasta atual. Instale de novo por cima e tente outra vez.", "Edit Master was not found in its current folder. Install again over it and retry.", "No se encontró Edit Master en su carpeta actual. Instala de nuevo encima y reinténtalo.");
            if (Installation.Normalize(to) == null || !String.Equals(Installation.Normalize(to), to, StringComparison.OrdinalIgnoreCase))
                return Language.T("Escolha uma pasta em um disco deste computador.", "Choose a folder on a disk of this computer.", "Elige una carpeta en un disco de este equipo.");
            if (Inside(to, from) || Inside(from, to))
                return Language.T("O Edit Master já está nesta pasta.", "Edit Master is already in this folder.", "Edit Master ya está en esta carpeta.");
            // O FFmpeg e o Whisper podem já estar neste disco, numa subpasta com o nosso nome.
            if (Directory.Exists(to))
                foreach (string entry in Directory.GetFileSystemEntries(to))
                    if (!String.Equals(Path.GetFileName(entry), "MediaTools", StringComparison.OrdinalIgnoreCase))
                        return Language.T("Já existe uma pasta com arquivos em ", "There is already a folder with files in ", "Ya existe una carpeta con archivos en ") + to + Language.T(". Escolha outro lugar.", ". Choose another place.", ". Elige otro lugar.");
            long free = Int64.MaxValue;
            try { free = new DriveInfo(to.Substring(0, 1)).AvailableFreeSpace; } catch { }
            if (free < SizeOf(from) + 100L * 1024 * 1024)
                return Language.T("Não há espaço suficiente em ", "There is not enough space on ", "No hay espacio suficiente en ") + to.Substring(0, 2);
            return null;
        }

        private static bool Inside(string folder, string parent) { return (folder + "\\").StartsWith(parent + "\\", StringComparison.OrdinalIgnoreCase); }

        public static long SizeOf(string folder)
        {
            long bytes = 0;
            foreach (string file in Files(folder)) try { bytes += new FileInfo(file).Length; } catch { }
            return bytes;
        }

        /// <summary>Todos os arquivos, sem seguir atalhos de pasta.</summary>
        private static List<string> Files(string folder)
        {
            List<string> found = new List<string>();
            Stack<string> open = new Stack<string>();
            open.Push(folder);
            while (open.Count > 0)
            {
                string next = open.Pop();
                found.AddRange(Directory.GetFiles(next));
                foreach (string child in Directory.GetDirectories(next))
                    if ((File.GetAttributes(child) & FileAttributes.ReparsePoint) == 0) open.Push(child);
            }
            return found;
        }

        private static string Execute(string from, string to, Action<double> progress)
        {
            string refusal = Refusal(from, to);
            if (refusal != null) return refusal;
            bool fresh = !Directory.Exists(to);
            List<string> made = new List<string>();
            Stack<Action> undo = new Stack<Action>();
            try
            {
                Protect(to);
                CopyAll(from, to, made, progress);
                FixMediaPath(from, to);
                if (Installation.At(to) == null) throw new IOException(Path.Combine(to, Installation.AppExe));
                RegisterAt(from, to, undo);
                MoveShortcuts(from, to, undo);
            }
            catch (Exception error)
            {
                while (undo.Count > 0) try { undo.Pop()(); } catch { }
                foreach (string file in made) Tools.DeleteQuietly(file);
                RemoveEmpty(to, fresh);
                return Language.T("Nada mudou: o Edit Master continua onde estava. ", "Nothing changed: Edit Master is still where it was. ", "No cambió nada: Edit Master sigue donde estaba. ") + error.Message;
            }
            progress(96);
            // Daqui em diante o programa já é o da pasta nova; um resto da antiga não é uma falha.
            Tools.DeleteFolder(from);
            progress(100);
            return null;
        }

        /// <summary>Como em Arquivos de Programas: só administradores mudam o que roda com permissão elevada.</summary>
        private static void Protect(string folder)
        {
            Directory.CreateDirectory(folder);
            try
            {
                DirectorySecurity security = new DirectorySecurity();
                security.SetAccessRuleProtection(true, false);
                foreach (WellKnownSidType owner in new WellKnownSidType[] { WellKnownSidType.BuiltinAdministratorsSid, WellKnownSidType.LocalSystemSid }) Grant(security, owner, FileSystemRights.FullControl);
                Grant(security, WellKnownSidType.BuiltinUsersSid, FileSystemRights.ReadAndExecute);
                Directory.SetAccessControl(folder, security);
            }
            catch (Exception error) { Tools.Log("Permissões da pasta nova: " + error.Message); } // discos sem NTFS
        }

        private static void Grant(DirectorySecurity security, WellKnownSidType who, FileSystemRights rights)
        {
            security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(who, null), rights, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        }

        private static void CopyAll(string from, string to, List<string> made, Action<double> progress)
        {
            List<string> files = Files(from);
            long total = Math.Max(1, SizeOf(from)), done = 0;
            byte[] buffer = new byte[1 << 20];
            foreach (string file in files)
            {
                string target = to + file.Substring(from.Length);
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                byte[] sent;
                using (SHA256 sum = SHA256.Create())
                using (FileStream reader = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read))
                using (FileStream writer = new FileStream(target, FileMode.CreateNew, FileAccess.Write))
                {
                    made.Add(target);
                    int count;
                    while ((count = reader.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        writer.Write(buffer, 0, count);
                        sum.TransformBlock(buffer, 0, count, null, 0);
                        done += count;
                        progress(90.0 * done / total);
                    }
                    sum.TransformFinalBlock(buffer, 0, 0);
                    sent = sum.Hash;
                    writer.Flush(true);
                }
                using (SHA256 sum = SHA256.Create())
                using (FileStream reader = File.OpenRead(target))
                    if (Convert.ToBase64String(sum.ComputeHash(reader)) != Convert.ToBase64String(sent)) throw new IOException(Path.GetFileName(target));
                File.SetLastWriteTimeUtc(target, File.GetLastWriteTimeUtc(file));
            }
        }

        /// <summary>O FFmpeg e o Whisper em outro disco ficam onde estão; dentro da pasta, vão junto.</summary>
        private static void FixMediaPath(string from, string to)
        {
            string file = Path.Combine(to, "media-tools.ini");
            if (!File.Exists(file)) return;
            string text = File.ReadAllText(file, Encoding.Default), changed = Swap(text, from, to);
            if (changed != text) File.WriteAllText(file, changed, Encoding.Default);
        }

        /// <summary>Troca a pasta antiga pela nova dentro de um texto, só quando o nome termina ali.</summary>
        public static string Swap(string text, string from, string to)
        {
            StringBuilder result = new StringBuilder();
            int at = 0;
            while (true)
            {
                int found = text.IndexOf(from, at, StringComparison.OrdinalIgnoreCase);
                if (found < 0) return result.Append(text, at, text.Length - at).ToString();
                int end = found + from.Length;
                bool whole = end == text.Length || text[end] == '\\' || text[end] == '"' || text[end] == ',' || text[end] == '\r' || text[end] == '\n';
                result.Append(text, at, found - at).Append(whole ? to : text.Substring(found, from.Length));
                at = end;
            }
        }

        private static void RegisterAt(string from, string to, Stack<Action> undo)
        {
            bool found = false;
            foreach (RegistryHive hive in new RegistryHive[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser })
            foreach (RegistryView view in new RegistryView[] { RegistryView.Registry64, RegistryView.Registry32 })
            foreach (string name in new string[] { Installation.UninstallKey, Installation.ProductKey })
            {
                using (RegistryKey root = RegistryKey.OpenBaseKey(hive, view))
                using (RegistryKey key = root.OpenSubKey(name, true))
                {
                    if (key == null) continue;
                    foreach (string value in key.GetValueNames())
                    {
                        string old = key.GetValue(value, null, RegistryValueOptions.DoNotExpandEnvironmentNames) as string;
                        if (old == null) continue;
                        string changed = Swap(old, from, to);
                        if (changed == old) continue;
                        RegistryHive h = hive; RegistryView v = view; string k = name, item = value; RegistryValueKind kind = key.GetValueKind(value);
                        undo.Push(delegate { using (RegistryKey r = RegistryKey.OpenBaseKey(h, v)) using (RegistryKey again = r.OpenSubKey(k, true)) again.SetValue(item, old, kind); });
                        key.SetValue(value, changed, kind);
                        found = found || name == Installation.UninstallKey;
                    }
                }
            }
            if (!found) Tools.Log("Mudança: nenhuma entrada em Aplicativos instalados apontava para " + from);
        }

        /// <summary>Área de trabalho, menu Iniciar e o que a pessoa fixou na barra de tarefas.</summary>
        private static void MoveShortcuts(string from, string to, Stack<Action> undo)
        {
            string pinned = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Microsoft\\Internet Explorer\\Quick Launch\\User Pinned");
            foreach (string folder in new string[] {
                Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), Installation.AppFolder), Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Installation.AppFolder),
                Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                Path.Combine(pinned, "TaskBar"), Path.Combine(pinned, "StartMenu") })
            {
                if (folder.Length == 0 || !Directory.Exists(folder)) continue;
                foreach (string file in Directory.GetFiles(folder, "*.lnk"))
                {
                    try
                    {
                        if (!Shortcut.Point(file, from, to)) continue;
                        string changed = file;
                        undo.Push(delegate { Shortcut.Point(changed, to, from); });
                    }
                    catch (Exception error) { Tools.Log("Atalho " + file + ": " + error.Message); }
                }
            }
        }

        /// <summary>Só pastas vazias, das mais fundas para cima.</summary>
        private static void RemoveEmpty(string folder, bool itself)
        {
            if (!Directory.Exists(folder)) return;
            foreach (string child in Directory.GetDirectories(folder)) RemoveEmpty(child, true);
            try { if (itself && Directory.GetFileSystemEntries(folder).Length == 0) Directory.Delete(folder); } catch { }
        }
    }

    /// <summary>Os atalhos do Windows, com nomes de pasta em qualquer idioma.</summary>
    internal static class Shortcut
    {
        [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
        private class ShellLink { }

        [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
        private interface IShellLink
        {
            void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size, IntPtr data, uint flags);
            void GetIDList(out IntPtr list);
            void SetIDList(IntPtr list);
            void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder text, int size);
            void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
            void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder folder, int size);
            void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string folder);
            void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder text, int size);
            void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string text);
            void GetHotkey(out short key);
            void SetHotkey(short key);
            void GetShowCmd(out int how);
            void SetShowCmd(int how);
            void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size, out int index);
            void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
            void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
            void Resolve(IntPtr window, uint flags);
            void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
        }

        /// <summary>Aponta para a pasta nova se o atalho era do programa. O resto dele não muda.</summary>
        public static bool Point(string file, string from, string to)
        {
            object made = new ShellLink();
            try
            {
                IPersistFile disk = (IPersistFile)made;
                IShellLink link = (IShellLink)made;
                disk.Load(file, 0);
                StringBuilder text = new StringBuilder(1024);
                link.GetPath(text, text.Capacity, IntPtr.Zero, 4);
                string target = text.ToString(), changed = Moving.Swap(target, from, to);
                if (changed == target) return false;
                disk.Load(file, 2);
                link.SetPath(changed);
                text.Length = 0; link.GetWorkingDirectory(text, text.Capacity);
                if (text.Length > 0) link.SetWorkingDirectory(Moving.Swap(text.ToString(), from, to));
                int index;
                text.Length = 0; link.GetIconLocation(text, text.Capacity, out index);
                if (text.Length > 0) link.SetIconLocation(Moving.Swap(text.ToString(), from, to), index);
                disk.Save(file, true);
                return true;
            }
            finally { Marshal.FinalReleaseComObject(made); }
        }
    }

    internal sealed class MoveForm : WizardForm
    {
        private const int Confirm = 0, Copying = 1, Finished = 2;
        private readonly string from, to;
        private ProgressLine progressLine;
        private string failure;

        public MoveForm(string from, string to) : base(T("Mudar o Edit Master de lugar", "Move Edit Master", "Mover Edit Master"), true)
        {
            this.from = from;
            this.to = to;
            Picture.Clips.Add(new SceneClip(Color.FromArgb(255, 140, 40), 0, 0f, 0.56f) { Name = "Editor" });
            Picture.Clips.Add(new SceneClip(Color.FromArgb(255, 204, 102), 0, 0.56f, 1f) { Name = "FFmpeg" });
            Picture.Clips.Add(new SceneClip(Color.FromArgb(72, 196, 180), 1, 0.08f, 0.5f) { Name = "Whisper" });
            Picture.Clips.Add(new SceneClip(Color.FromArgb(168, 140, 240), 1, 0.5f, 0.92f));
            Picture.Clips.Add(new SceneClip(Color.FromArgb(240, 124, 140), 2, 0.2f, 0.78f));
            Steps.Visible = false;
            ShowPage(Confirm);
        }

        protected override int PageCount { get { return 3; } }

        protected override void BuildPage(int page)
        {
            Picture.Clips[3].Name = T("Aulas", "Lessons", "Lecciones");
            Picture.Clips[4].Name = T("Gravador", "Recorder", "Grabador");
            Picture.Mood = page == Copying ? Mood.Working : page == Confirm ? Mood.Waiting : failure != null ? Mood.Failed : Mood.Done;
            Skip(14);
            if (page == Confirm) BuildConfirm();
            else if (page == Copying) BuildCopying();
            else BuildFinished();
        }

        private void BuildConfirm()
        {
            Headline(T("Mudar o Edit Master de lugar", "Move Edit Master", "Mover Edit Master"),
                T("O programa inteiro vai para a pasta nova. Os atalhos continuam funcionando.", "The whole program goes to the new folder. The shortcuts keep working.", "Todo el programa va a la carpeta nueva. Los accesos directos siguen funcionando."));
            Skip(6);
            Place(new FeatureRow("film", T("Projetos e ajustes ficam", "Projects and settings stay", "Los proyectos y ajustes se quedan"), T("Você continua exatamente de onde parou.", "You go on exactly where you left off.", "Continúas exactamente donde lo dejaste.")), 50, 18);
            AddText(T("De", "From", "De"), Theme.Muted, 9.5f, false, 2);
            AddLine(from, Theme.Text, 10.5f, 10);
            AddText(T("Para", "To", "A"), Theme.Muted, 9.5f, false, 2);
            AddLine(to, Theme.OrangeLight, 10.5f, 10);
            Buttons(false, true, T("MUDAR", "MOVE", "MOVER"));
        }

        private void BuildCopying()
        {
            Headline(T("Mudando de lugar", "Moving", "Moviendo"), T("Cada arquivo é copiado e conferido antes de sair da pasta antiga.", "Each file is copied and checked before it leaves the old folder.", "Cada archivo se copia y se comprueba antes de salir de la carpeta anterior."));
            Skip(20);
            progressLine = Place(new ProgressLine(), 14, 0);
            Buttons(false, false, null);
        }

        private void BuildFinished()
        {
            PlaceSign(failure == null);
            if (failure != null)
            {
                Headline(T("A mudança não terminou", "The move did not finish", "El cambio no terminó"), "");
                Skip(8);
                AddText(failure, Theme.Warning, 10f, false, 0);
                Buttons(false, true, T("TENTAR DE NOVO", "TRY AGAIN", "REINTENTAR"));
                CancelAction.Text = T("FECHAR", "CLOSE", "CERRAR");
                return;
            }
            Headline(T("Pronto", "Done", "Listo"), T("O Edit Master agora fica aqui:", "Edit Master now lives here:", "Edit Master ahora está aquí:"));
            AddLine(to, Theme.OrangeLight, 10.5f, 12);
            if (Directory.Exists(from)) AddText(T("A pasta antiga ficou, porque algum arquivo dela está em uso. Pode apagar depois.", "The old folder stayed because one of its files is in use. You can delete it later.", "La carpeta anterior quedó porque algún archivo está en uso. Puedes borrarla después."), Theme.Warning, 9.5f, false, 2);
            Buttons(false, true, T("ABRIR", "OPEN", "ABRIR"));
            CancelAction.Text = T("FECHAR", "CLOSE", "CERRAR");
        }

        protected override void Rehearse(int page, bool failed)
        {
            failure = failed ? T("Nada mudou: o Edit Master continua onde estava. ", "Nothing changed: Edit Master is still where it was. ", "No cambió nada: Edit Master sigue donde estaba. ") + T("Não há espaço suficiente em ", "There is not enough space on ", "No hay espacio suficiente en ") + "D:" : null;
            ShowPage(page);
            if (page == Copying) ReportProgress(55);
        }

        private void ReportProgress(double value) { progressLine.Value = value; Picture.Progress = value / 100; }

        protected override void Advance()
        {
            if (Page == Finished && failure == null) { Installation.Open(to); Close(); return; }
            while (Installation.IsRunning(from))
            {
                if (Ask(T("O Edit Master está aberto. Salve seu projeto, feche o programa e clique em Repetir.", "Edit Master is open. Save your project, close the program and click Retry.", "Edit Master está abierto. Guarda tu proyecto, cierra el programa y haz clic en Reintentar."),
                    MessageBoxButtons.RetryCancel, MessageBoxIcon.Information) == DialogResult.Cancel) return;
            }
            failure = null;
            Working = true;
            ShowPage(Copying);
            double shown = -1;
            Thread worker = new Thread(delegate()
            {
                string outcome = Moving.Run(from, to, delegate(double value) { if (value - shown < 0.5 && value < 90) return; shown = value; BeginInvoke((MethodInvoker)delegate { ReportProgress(value); }); });
                BeginInvoke((MethodInvoker)delegate { failure = outcome; Working = false; ShowPage(Finished); });
            });
            worker.IsBackground = true;
            worker.SetApartmentState(ApartmentState.STA); // os atalhos do Windows pedem
            worker.Start();
        }
    }
}
