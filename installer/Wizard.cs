// Janela, controles e consultas ao Windows usados pelo instalador e pelo desinstalador.
// Compilado com o csc.exe do .NET Framework, que vem em todo Windows 10/11 (C# 5).
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyCompany("Edit Master")]
[assembly: AssemblyProduct("Edit Master")]
[assembly: AssemblyCopyright("Edit Master")]
[assembly: AssemblyVersion("0.9.7.0")]
[assembly: AssemblyFileVersion("0.9.7.0")]

namespace EditMaster
{
    internal static class Theme
    {
        public static readonly Color Background = Color.FromArgb(18, 18, 18);
        public static readonly Color Chrome = Color.FromArgb(12, 12, 12);
        public static readonly Color Card = Color.FromArgb(30, 30, 30);
        public static readonly Color CardHover = Color.FromArgb(37, 37, 37);
        public static readonly Color Line = Color.FromArgb(58, 58, 58);
        public static readonly Color Orange = Color.FromArgb(255, 122, 0);
        public static readonly Color OrangeHover = Color.FromArgb(255, 145, 40);
        public static readonly Color Text = Color.FromArgb(244, 244, 244);
        public static readonly Color Muted = Color.FromArgb(185, 185, 185);
        public static readonly Color Warning = Color.FromArgb(255, 190, 110);

        /// <summary>Pixels reais por pixel de desenho. Definido antes de criar os controles.</summary>
        public static float Scale = 1f;

        public static Font Ui(float points, bool bold)
        {
            return new Font("Segoe UI", points * 96f / 72f * Scale, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel);
        }

        public static GraphicsPath Rounded(RectangleF area, float radius)
        {
            GraphicsPath path = new GraphicsPath();
            float d = radius * 2;
            path.AddArc(area.X, area.Y, d, d, 180, 90);
            path.AddArc(area.Right - d, area.Y, d, d, 270, 90);
            path.AddArc(area.Right - d, area.Bottom - d, d, d, 0, 90);
            path.AddArc(area.X, area.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }
    }

    /// <summary>Textos em português, inglês e espanhol.</summary>
    internal static class Language
    {
        public static readonly string[] Names = { "Português", "English", "Español" };
        public static int Current = Detect();

        private static int Detect()
        {
            string culture = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
            return culture == "pt" ? 0 : culture == "es" ? 2 : 1;
        }

        public static string T(string portuguese, string english, string spanish)
        {
            return Current == 1 ? english : Current == 2 ? spanish : portuguese;
        }
    }

    /// <summary>Botão plano que mantém o contraste também quando está desativado.</summary>
    internal sealed class FlatActionButton : Button
    {
        private readonly bool primary;
        private bool hover;

        public FlatActionButton(string text, bool primary)
        {
            this.primary = primary;
            Text = text;
            Font = Theme.Ui(9f, true);
            Cursor = Cursors.Hand;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent == null ? Theme.Background : Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Color fill = primary ? (hover ? Theme.OrangeHover : Theme.Orange) : (hover ? Color.FromArgb(58, 58, 58) : Color.FromArgb(43, 43, 43));
            Color ink = primary ? Color.FromArgb(20, 12, 4) : Theme.Text;
            if (!Enabled) { fill = Color.FromArgb(34, 34, 34); ink = Color.FromArgb(125, 125, 125); }
            float unit = Theme.Scale;
            RectangleF area = new RectangleF(1, 1, Width - 3, Height - 3);
            using (GraphicsPath shape = Theme.Rounded(area, 5 * unit))
            using (SolidBrush brush = new SolidBrush(fill))
            {
                g.FillPath(brush, shape);
                if (!primary) using (Pen border = new Pen(Theme.Line)) g.DrawPath(border, shape);
                if (Focused && ShowFocusCues) using (Pen ring = new Pen(primary ? Color.White : Theme.Orange, 2f)) g.DrawPath(ring, shape);
            }
            TextRenderer.DrawText(g, Text, Font, ClientRectangle, ink,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis);
        }
    }

    /// <summary>Opção com título e descrição; a área inteira responde ao clique e à barra de espaço.</summary>
    internal sealed class OptionCard : CheckBox
    {
        private readonly bool framed;
        private bool hover;
        public string Description = "";

        public OptionCard(bool framed)
        {
            this.framed = framed;
            AutoSize = false;
            Cursor = Cursors.Hand;
            Font = Theme.Ui(10.5f, true);
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnCheckedChanged(EventArgs e) { Invalidate(); base.OnCheckedChanged(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent == null ? Theme.Background : Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float unit = Theme.Scale;
            float left = 2 * unit;
            if (framed)
            {
                using (GraphicsPath shape = Theme.Rounded(new RectangleF(1, 1, Width - 3, Height - 3), 7 * unit))
                using (SolidBrush brush = new SolidBrush(hover ? Theme.CardHover : Theme.Card))
                using (Pen border = new Pen(Checked ? Theme.Orange : Theme.Line))
                {
                    g.FillPath(brush, shape);
                    g.DrawPath(border, shape);
                }
                left = 18 * unit;
            }
            float side = 20 * unit;
            RectangleF box = new RectangleF(left, (Height - side) / 2f, side, side);
            using (GraphicsPath shape = Theme.Rounded(box, 4 * unit))
            {
                using (SolidBrush brush = new SolidBrush(Checked ? Theme.Orange : Theme.Chrome)) g.FillPath(brush, shape);
                using (Pen border = new Pen(Checked ? Theme.Orange : Color.FromArgb(125, 125, 125), 1.4f * unit)) g.DrawPath(border, shape);
            }
            if (Checked)
            {
                using (Pen tick = new Pen(Color.FromArgb(20, 12, 4), 2.4f * unit))
                {
                    tick.StartCap = LineCap.Round; tick.EndCap = LineCap.Round; tick.LineJoin = LineJoin.Round;
                    g.DrawLines(tick, new PointF[] {
                        new PointF(box.X + side * .25f, box.Y + side * .53f),
                        new PointF(box.X + side * .43f, box.Y + side * .70f),
                        new PointF(box.X + side * .76f, box.Y + side * .31f) });
                }
            }
            int textLeft = (int)(box.Right + 13 * unit);
            int textWidth = Width - textLeft - (int)(12 * unit);
            const TextFormatFlags flags = TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding;
            if (Description.Length == 0)
            {
                TextRenderer.DrawText(g, Text, Font, new Rectangle(textLeft, 0, textWidth, Height), Theme.Text, flags | TextFormatFlags.VerticalCenter);
            }
            else
            {
                using (Font small = Theme.Ui(9f, false))
                {
                    int block = Font.Height + small.Height + (int)(2 * unit);
                    int top = (Height - block) / 2;
                    TextRenderer.DrawText(g, Text, Font, new Rectangle(textLeft, top, textWidth, Font.Height), Theme.Text, flags);
                    TextRenderer.DrawText(g, Description, small, new Rectangle(textLeft, top + block - small.Height, textWidth, small.Height), Theme.Muted, flags);
                }
            }
            if (Focused && ShowFocusCues)
            {
                using (Pen ring = new Pen(Theme.Text, 1f))
                using (GraphicsPath shape = Theme.Rounded(new RectangleF(box.X - 3 * unit, box.Y - 3 * unit, side + 6 * unit, side + 6 * unit), 6 * unit))
                    g.DrawPath(ring, shape);
            }
        }
    }

    internal sealed class ProgressLine : Control
    {
        private double value;

        public ProgressLine()
        {
            TabStop = false;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        }

        public double Value { get { return value; } set { this.value = Math.Max(0, Math.Min(100, value)); Invalidate(); } }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent == null ? Theme.Background : Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float radius = (Height - 1) / 2f;
            using (GraphicsPath track = Theme.Rounded(new RectangleF(0, 0, Width - 1, Height - 1), radius))
            using (SolidBrush brush = new SolidBrush(Color.FromArgb(48, 48, 48))) g.FillPath(brush, track);
            float filled = (float)((Width - 1) * value / 100);
            if (filled < Height) return;
            using (GraphicsPath bar = Theme.Rounded(new RectangleF(0, 0, filled, Height - 1), radius))
            using (LinearGradientBrush brush = new LinearGradientBrush(ClientRectangle, Color.FromArgb(255, 170, 65), Color.FromArgb(255, 100, 0), 0f)) g.FillPath(brush, bar);
        }
    }

    /// <summary>Base das duas janelas: cabeçalho, idioma, rodapé e área de conteúdo.</summary>
    internal abstract class WizardForm : Form
    {
        protected const int ContentWidth = 736;
        protected readonly Panel Content = new Panel();
        protected readonly Label Step = new Label();
        protected readonly FlatActionButton Back, CancelAction, Next;
        private readonly Label title = new Label(), subtitle = new Label(), body = new Label();
        private readonly ComboBox languages = new ComboBox();
        private readonly float scale;
        private readonly Button close, minimize;
        protected int Page;
        protected bool Working;

        protected WizardForm(string caption)
        {
            using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) scale = g.DpiX / 96f;
            // Em telas baixas com escala alta a janela encolhe para caber.
            Rectangle screen = Screen.PrimaryScreen.WorkingArea;
            scale = Math.Min(scale, Math.Min(screen.Width / 820f, screen.Height / 580f));
            Theme.Scale = scale;
            AutoScaleMode = AutoScaleMode.None;
            Text = caption;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Theme.Background;
            ForeColor = Theme.Text;
            Font = Theme.Ui(10f, false);
            ClientSize = new Size(S(800), S(560));
            KeyPreview = true;
            DoubleBuffered = true;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            Panel top = new Panel { Bounds = R(0, 0, 800, 64), BackColor = Theme.Chrome };
            Panel accent = new Panel { Bounds = R(0, 62, 800, 2), BackColor = Theme.Orange };
            Label brand = new Label { Text = "EDIT MASTER", ForeColor = Theme.Text, BackColor = Theme.Chrome, Font = Theme.Ui(12f, true), Bounds = R(72, 0, 300, 62), TextAlign = ContentAlignment.MiddleLeft };
            Panel mark = new Panel { Bounds = R(22, 12, 38, 38), BackColor = Theme.Chrome };
            mark.Paint += delegate(object sender, PaintEventArgs e) { DrawMark(e.Graphics, new RectangleF(0, 0, mark.Width - 1, mark.Height - 1)); };
            foreach (Control surface in new Control[] { top, brand, mark }) surface.MouseDown += DragWindow;
            languages.DropDownStyle = ComboBoxStyle.DropDownList;
            languages.FlatStyle = FlatStyle.Flat;
            languages.BackColor = Color.FromArgb(38, 38, 38);
            languages.ForeColor = Theme.Text;
            languages.Font = Theme.Ui(9f, false);
            languages.Bounds = R(552, 19, 130, 26);
            languages.AccessibleName = "Idioma / Language / Idioma";
            languages.Items.AddRange(Language.Names);
            languages.SelectedIndex = Language.Current;
            languages.SelectedIndexChanged += delegate { Language.Current = languages.SelectedIndex; if (!Working) ShowPage(Page); };
            minimize = ChromeButton("—", 696, Color.FromArgb(45, 45, 45));
            minimize.Click += delegate { WindowState = FormWindowState.Minimized; };
            close = ChromeButton("✕", 746, Color.FromArgb(190, 40, 30));
            close.Click += delegate { Close(); };
            top.Controls.AddRange(new Control[] { mark, brand, languages, minimize, close, accent });

            Panel footer = new Panel { Bounds = R(0, 484, 800, 76), BackColor = Theme.Chrome };
            Step.ForeColor = Theme.Muted;
            Step.Font = Theme.Ui(9f, false);
            Step.TextAlign = ContentAlignment.MiddleLeft;
            Step.Bounds = R(32, 18, 220, 40);
            Back = new FlatActionButton("", false) { Bounds = R(388, 18, 110, 40), TabIndex = 2 };
            CancelAction = new FlatActionButton("", false) { Bounds = R(508, 18, 110, 40), TabIndex = 3 };
            Next = new FlatActionButton("", true) { Bounds = R(628, 18, 140, 40), TabIndex = 1 };
            Back.Click += delegate { if (!Working && Page > 0) ShowPage(Page - 1); };
            CancelAction.Click += delegate { Close(); };
            Next.Click += delegate { if (!Working) Advance(); };
            footer.Controls.AddRange(new Control[] { Step, Back, CancelAction, Next });
            footer.TabIndex = 1;

            Content.Bounds = R(0, 64, 800, 420);
            Content.BackColor = Theme.Background;
            Content.TabIndex = 0;
            title.ForeColor = Theme.Orange;
            title.Font = Theme.Ui(21f, true);
            title.Bounds = R(30, 18, 740, 44);
            title.TextAlign = ContentAlignment.MiddleLeft;
            subtitle.ForeColor = Theme.Text;
            subtitle.Font = Theme.Ui(12f, false);
            subtitle.Bounds = R(32, 64, ContentWidth, 28);
            body.ForeColor = Theme.Muted;
            body.Font = Theme.Ui(10f, false);
            body.Bounds = R(32, 96, ContentWidth, 30);
            foreach (Label label in new Label[] { title, subtitle, body, Step }) label.UseMnemonic = false;
            Content.Controls.AddRange(new Control[] { title, subtitle, body });
            Controls.AddRange(new Control[] { Content, footer, top });
            AcceptButton = Next;
            RoundCorners();
        }

        protected int S(double value) { return (int)Math.Round(value * scale); }
        protected Rectangle R(double x, double y, double width, double height) { return new Rectangle(S(x), S(y), S(width), S(height)); }
        protected static string T(string portuguese, string english, string spanish) { return Language.T(portuguese, english, spanish); }

        protected abstract void BuildPage(int page);
        protected abstract void Advance();

        protected void ShowPage(int page)
        {
            Page = page;
            Content.SuspendLayout();
            for (int i = Content.Controls.Count - 1; i >= 3; i--)
            {
                Control old = Content.Controls[i];
                Content.Controls.RemoveAt(i);
                old.Dispose();
            }
            Back.Text = T("VOLTAR", "BACK", "VOLVER");
            CancelAction.Text = T("CANCELAR", "CANCEL", "CANCELAR");
            BuildPage(page);
            Content.ResumeLayout();
            if (Next.Visible) Next.Focus();
        }

        protected void Headline(string heading, string lead, string text)
        {
            title.Text = heading;
            subtitle.Text = lead;
            body.Text = text;
        }

        protected void Buttons(bool back, bool cancel, string next)
        {
            Back.Visible = back;
            CancelAction.Visible = cancel;
            Next.Visible = next != null;
            if (next != null) Next.Text = next;
            CancelButton = cancel ? CancelAction : null;
            close.Enabled = !Working;
            languages.Enabled = !Working;
        }

        protected Label AddLabel(string text, Color color, float points, bool bold, Rectangle bounds)
        {
            Label label = new Label { Text = text, ForeColor = color, Font = Theme.Ui(points, bold), Bounds = bounds, UseMnemonic = false, AutoEllipsis = true };
            Content.Controls.Add(label);
            return label;
        }

        protected OptionCard AddOption(string text, string description, bool value, bool framed, Rectangle bounds, Action<bool> changed)
        {
            OptionCard card = new OptionCard(framed) { Text = text, Description = description, Checked = value, Bounds = bounds, AccessibleDescription = description };
            card.CheckedChanged += delegate { changed(card.Checked); };
            Content.Controls.Add(card);
            return card;
        }

        protected DialogResult Ask(string text, MessageBoxButtons buttons, MessageBoxIcon icon)
        {
            return MessageBox.Show(this, text, "Edit Master", buttons, icon);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // Alt+F4 no meio da cópia deixaria uma instalação pela metade.
            if (Working && e.CloseReason == CloseReason.UserClosing) e.Cancel = true;
            base.OnFormClosing(e);
        }

        protected static void DrawMark(Graphics g, RectangleF area)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath shape = Theme.Rounded(area, area.Width * .2f))
            using (SolidBrush brush = new SolidBrush(Theme.Orange)) g.FillPath(brush, shape);
            // Desenhado como forma para ficar igual em qualquer escala e fonte.
            float x = area.X + area.Width * .22f, y = area.Y + area.Height * .24f, w = area.Width * .56f, h = area.Height * .52f, t = w * .2f;
            using (SolidBrush ink = new SolidBrush(Color.FromArgb(16, 12, 8)))
                g.FillPolygon(ink, new PointF[] {
                    new PointF(x, y + h), new PointF(x, y), new PointF(x + t * 1.25f, y), new PointF(x + w / 2, y + h * .58f),
                    new PointF(x + w - t * 1.25f, y), new PointF(x + w, y), new PointF(x + w, y + h), new PointF(x + w - t, y + h),
                    new PointF(x + w - t, y + h * .38f), new PointF(x + w / 2, y + h * .92f), new PointF(x + t, y + h * .38f), new PointF(x + t, y + h) });
        }

        private Button ChromeButton(string text, int x, Color hover)
        {
            Button button = new Button { Text = text, FlatStyle = FlatStyle.Flat, BackColor = Theme.Chrome, ForeColor = Theme.Text, Font = Theme.Ui(10f, false), Bounds = R(x, 0, x == 746 ? 54 : 50, 62), TabStop = false };
            button.FlatAppearance.BorderSize = 0;
            button.FlatAppearance.MouseOverBackColor = hover;
            return button;
        }

        private void DragWindow(object sender, MouseEventArgs e)
        {
            if (e.Button != MouseButtons.Left) return;
            NativeMethods.ReleaseCapture();
            NativeMethods.SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero);
        }

        private void RoundCorners()
        {
            // Só existe no Windows 11; nos outros a janela continua reta.
            int round = 2;
            try { NativeMethods.DwmSetWindowAttribute(Handle, 33, ref round, sizeof(int)); } catch { }
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams parameters = base.CreateParams;
                parameters.ClassStyle |= 0x20000; // CS_DROPSHADOW
                parameters.Style |= 0x20000;      // WS_MINIMIZEBOX: minimizar pela barra de tarefas
                return parameters;
            }
        }
    }

    /// <summary>O que está instalado neste computador.</summary>
    internal sealed class Installation
    {
        public const string AppExe = "edit-master.exe";
        public const string AppFolder = "Edit Master";
        private const string UninstallKey = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Edit Master";

        public string Folder = "";
        public string Version = "";
        public string MediaRoot = "";

        /// <summary>Instalação registrada no Windows, ou null.</summary>
        public static Installation Find()
        {
            foreach (RegistryHive hive in new RegistryHive[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser })
            foreach (RegistryView view in new RegistryView[] { RegistryView.Registry64, RegistryView.Registry32 })
            {
                try
                {
                    using (RegistryKey root = RegistryKey.OpenBaseKey(hive, view))
                    using (RegistryKey key = root.OpenSubKey(UninstallKey))
                    {
                        if (key == null) continue;
                        Installation found = At(Convert.ToString(key.GetValue("InstallLocation", "")).Trim().Trim('"'));
                        if (found == null) continue;
                        found.Version = Convert.ToString(key.GetValue("DisplayVersion", ""));
                        return found;
                    }
                }
                catch { }
            }
            return At(DefaultFolder());
        }

        public static Installation At(string folder)
        {
            if (String.IsNullOrWhiteSpace(folder)) return null;
            bool present = File.Exists(Path.Combine(folder, AppExe)) || File.Exists(Path.Combine(folder, "Edit Master.exe"));
            if (!present) return null;
            return new Installation { Folder = folder.TrimEnd('\\'), MediaRoot = ReadMediaRoot(folder) };
        }

        public static string DefaultFolder()
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), AppFolder);
        }

        private static string ReadMediaRoot(string folder)
        {
            string legacy = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), AppFolder, "MediaTools.ini");
            foreach (string file in new string[] { Path.Combine(folder, "media-tools.ini"), legacy })
            {
                try
                {
                    foreach (string line in File.ReadAllLines(file))
                        if (line.StartsWith("Path=", StringComparison.OrdinalIgnoreCase))
                        {
                            string path = line.Substring(5).Trim().Trim('"');
                            if (Directory.Exists(path)) return path.TrimEnd('\\');
                        }
                }
                catch { }
            }
            return Path.Combine(folder, "resources");
        }

        public bool HasFfmpeg { get { return File.Exists(Path.Combine(MediaRoot, "ffmpeg", "ffmpeg.exe")); } }
        public bool HasWhisper { get { return File.Exists(Path.Combine(MediaRoot, "whisper", "whisper-cli.exe")); } }

        /// <summary>A escolha feita da última vez. Instalações antigas não a guardavam: vale o que está no disco.</summary>
        public bool Had(string part, bool usual)
        {
            try
            {
                foreach (string line in File.ReadAllLines(Path.Combine(Folder, "componentes.ini")))
                    if (line.StartsWith(part + "=", StringComparison.OrdinalIgnoreCase)) return line.Substring(part.Length + 1).Trim() != "0";
            }
            catch { }
            return usual;
        }

        /// <summary>Processos deste aplicativo abertos a partir da pasta instalada.</summary>
        public static bool IsRunning(string folder)
        {
            foreach (Process process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(AppExe)))
            {
                using (process)
                {
                    try
                    {
                        if (!process.MainModule.FileName.StartsWith(folder.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) continue;
                        if (!CloseWaiting(process)) return true;
                    }
                    catch { return true; }
                }
            }
            return false;
        }

        /// <summary>
        /// Encerra o editor que só espera em segundo plano, sem janela e sem projeto aberto.
        /// Com uma janela na tela ele nunca é fechado à força.
        /// </summary>
        private static bool CloseWaiting(Process process)
        {
            // Quem acabou de abrir ainda não mostrou a janela: olha de novo antes de decidir.
            for (int look = 0; look < 4; look++)
            {
                process.Refresh();
                if (process.HasExited) return true;
                if (NativeMethods.ShowsWindow(process.Id)) return false;
                Thread.Sleep(700);
            }
            process.Kill();
            return process.WaitForExit(8000);
        }
    }

    internal static class Tools
    {
        public static bool HasFlag(string[] args, string flag)
        {
            foreach (string arg in args) if (String.Equals(arg, flag, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        public static string Option(string[] args, string prefix)
        {
            foreach (string arg in args) if (arg.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return arg.Substring(prefix.Length).Trim('"');
            return "";
        }

        /// <summary>
        /// Executa um programa e espera, informando quantos bytes ele já gravou.
        /// Devolve o código de saída.
        /// </summary>
        public static int Run(string file, string arguments, Action<long> written)
        {
            ProcessStartInfo start = new ProcessStartInfo(file, arguments) { UseShellExecute = false, WorkingDirectory = Environment.SystemDirectory };
            using (Process process = Process.Start(start))
            {
                while (!process.WaitForExit(150))
                {
                    NativeMethods.IoCounters counters;
                    if (NativeMethods.GetProcessIoCounters(process.Handle, out counters)) written((long)counters.WriteBytes);
                }
                return process.ExitCode;
            }
        }

        /// <summary>Registro para entender uma falha depois que a janela já fechou.</summary>
        public static void Log(string message)
        {
            try { File.AppendAllText(Path.Combine(Path.GetTempPath(), "EditMaster-Setup.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + message + Environment.NewLine); } catch { }
        }

        /// <summary>O WebView2 leva alguns segundos para soltar os arquivos depois que o editor fecha.</summary>
        public static void DeleteFolder(string folder)
        {
            for (int attempt = 0; attempt < 20 && Directory.Exists(folder); attempt++)
            {
                try { Directory.Delete(folder, true); return; }
                catch { Thread.Sleep(300); }
            }
        }

        public static void DeleteQuietly(string file)
        {
            for (int attempt = 0; attempt < 10; attempt++)
            {
                try { if (File.Exists(file)) File.Delete(file); return; }
                catch { Thread.Sleep(200); }
            }
        }

        /// <summary>
        /// Pasta temporária que só administradores podem alterar. Os programas executados a
        /// partir dela rodam com permissão elevada e não podem ser trocados por outro processo.
        /// </summary>
        public static string CreatePrivateFolder()
        {
            string folder = Path.Combine(Path.GetTempPath(), "EditMaster-" + Guid.NewGuid().ToString("N"));
            DirectorySecurity security = new DirectorySecurity();
            security.SetAccessRuleProtection(true, false);
            foreach (WellKnownSidType owner in new WellKnownSidType[] { WellKnownSidType.BuiltinAdministratorsSid, WellKnownSidType.LocalSystemSid })
                security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(owner, null), FileSystemRights.FullControl,
                    InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
            Directory.CreateDirectory(folder, security);
            return folder;
        }

        public static string Size(long bytes)
        {
            double megabytes = bytes / 1048576.0;
            return megabytes >= 1024 ? (megabytes / 1024).ToString("0.0") + " GB" : Math.Max(1, Math.Round(megabytes)).ToString("0") + " MB";
        }
    }

    internal static class NativeMethods
    {
        private delegate bool EachWindow(IntPtr window, IntPtr data);
        [DllImport("user32.dll")] private static extern bool EnumWindows(EachWindow each, IntPtr data);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, System.Text.StringBuilder text, int size);

        /// <summary>
        /// O editor tem uma janela com título na tela? Process.MainWindowHandle não serve:
        /// ele também devolve janelas auxiliares, sem título, que a pessoa nunca vê.
        /// </summary>
        public static bool ShowsWindow(int process)
        {
            bool found = false;
            EnumWindows(delegate(IntPtr window, IntPtr data)
            {
                uint owner;
                GetWindowThreadProcessId(window, out owner);
                System.Text.StringBuilder title = new System.Text.StringBuilder(64);
                if (owner == process && IsWindowVisible(window) && GetWindowText(window, title, title.Capacity) > 0) found = true;
                return !found;
            }, IntPtr.Zero);
            return found;
        }

        [DllImport("user32.dll")] public static extern bool ReleaseCapture();
        [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wide, IntPtr param);
        [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool CredDelete(string target, int type, int flags);
        [DllImport("kernel32.dll", SetLastError = true)] public static extern bool GetProcessIoCounters(IntPtr process, out IoCounters counters);

        [StructLayout(LayoutKind.Sequential)]
        public struct IoCounters
        {
            public ulong Reads, Writes, Others, ReadBytes, WriteBytes, OtherBytes;
        }
    }
}
