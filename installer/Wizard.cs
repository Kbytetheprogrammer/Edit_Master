// Janela, controles e consultas ao Windows usados pelo instalador e pelo desinstalador.
// Compilado com o csc.exe do .NET Framework, que vem em todo Windows 10/11 (C# 5).
using System;
using System.Collections.Generic;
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
[assembly: AssemblyVersion("1.0.2.0")]
[assembly: AssemblyFileVersion("1.0.2.0")]

namespace EditMaster
{
    internal static class Theme
    {
        public static readonly Color Background = Color.FromArgb(17, 17, 18);
        public static readonly Color Card = Color.FromArgb(28, 28, 30);
        public static readonly Color CardHover = Color.FromArgb(36, 36, 39);
        public static readonly Color Line = Color.FromArgb(54, 54, 58);
        public static readonly Color Orange = Color.FromArgb(255, 122, 0);
        public static readonly Color OrangeLight = Color.FromArgb(255, 164, 66);
        public static readonly Color OnOrange = Color.FromArgb(24, 13, 2);
        public static readonly Color Text = Color.FromArgb(246, 246, 247);
        public static readonly Color Muted = Color.FromArgb(176, 176, 182);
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
            float d = Math.Max(0.1f, Math.Min(radius * 2, Math.Min(area.Width, area.Height)));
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

    /// <summary>Controle que se move sozinho. Devolve true enquanto precisa ser redesenhado.</summary>
    internal interface IMoving { bool Advance(double step); }

    /// <summary>Controle com texto que precisa caber no espaço dele; usado pelo teste das telas.</summary>
    internal interface IFits { bool Fits(); }

    /// <summary>
    /// Entrada em cena: o conteúdo desliza e clareia. Só o desenho se move; o lugar do controle é
    /// sempre o definitivo, então o clique e o leitor de tela nunca erram.
    /// </summary>
    internal sealed class Entrance
    {
        private double start = -1;
        private int side = 1;
        private bool running;
        public float Share = 1;

        public void Begin(int order, int direction)
        {
            if (!Motion.Enabled) return;
            start = Motion.Now + 0.04 + order * 0.045;
            side = direction; Share = 0; running = true;
        }

        public bool Advance()
        {
            if (!running) return false;
            Share = Motion.Out((Motion.Now - start) / 0.42);
            running = Share < 1;
            return true;
        }

        public void Settle() { Share = 1; running = false; }
        public int Shift { get { return (int)Math.Round(side * 34 * Theme.Scale * (1 - Share)); } }
        public Color Ink(Color color, Color behind) { return Share >= 1 ? color : Motion.Mix(behind, color, Share); }
    }

    /// <summary>Tem uma animação de entrada.</summary>
    internal interface IEnters { Entrance Entry { get; } }

    internal static class Draw
    {
        public const TextFormatFlags Wrap = TextFormatFlags.Left | TextFormatFlags.WordBreak | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;
        public const TextFormatFlags Line = TextFormatFlags.Left | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;

        public static Size Measure(string text, Font font, int width)
        {
            return TextRenderer.MeasureText(text, font, new Size(width, Int32.MaxValue), width >= 100000 ? Line : Wrap);
        }

        public static int WidthOf(string text, Font font) { return Measure(text, font, 100000).Width; }

        public static void Setup(Control control, bool selectable)
        {
            MethodInfo set = typeof(Control).GetMethod("SetStyle", BindingFlags.Instance | BindingFlags.NonPublic);
            set.Invoke(control, new object[] { ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true });
            if (!selectable) set.Invoke(control, new object[] { ControlStyles.Selectable, false });
        }

        public static void Tick(Graphics g, RectangleF box, float share, Color color, float thickness)
        {
            if (share <= 0) return;
            PointF a = new PointF(box.X + box.Width * .27f, box.Y + box.Height * .53f), b = new PointF(box.X + box.Width * .44f, box.Y + box.Height * .69f), c = new PointF(box.X + box.Width * .74f, box.Y + box.Height * .34f);
            using (Pen pen = new Pen(color, thickness))
            {
                pen.StartCap = pen.EndCap = LineCap.Round; pen.LineJoin = LineJoin.Round;
                float first = Math.Min(1, share / 0.4f), second = Math.Max(0, (share - 0.4f) / 0.6f);
                PointF middle = new PointF(a.X + (b.X - a.X) * first, a.Y + (b.Y - a.Y) * first);
                if (second <= 0) g.DrawLine(pen, a, middle);
                else g.DrawLines(pen, new PointF[] { a, b, new PointF(b.X + (c.X - b.X) * second, b.Y + (c.Y - b.Y) * second) });
            }
        }

        /// <summary>Ícones de linha numa grade de 24 por 24.</summary>
        public static void Icon(Graphics g, string name, RectangleF box, Color color)
        {
            GraphicsState saved = g.Save();
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TranslateTransform(box.X, box.Y);
            g.ScaleTransform(box.Width / 24f, box.Height / 24f);
            using (Pen pen = new Pen(color, 1.9f))
            using (SolidBrush brush = new SolidBrush(color))
            {
                pen.StartCap = pen.EndCap = LineCap.Round; pen.LineJoin = LineJoin.Round;
                switch (name)
                {
                    case "cut":
                        g.DrawEllipse(pen, 3, 4, 6, 6); g.DrawEllipse(pen, 3, 14, 6, 6);
                        g.DrawLine(pen, 8.4f, 8.8f, 20, 18.5f); g.DrawLine(pen, 8.4f, 15.2f, 20, 5.5f); break;
                    case "caption":
                        using (GraphicsPath shape = Theme.Rounded(new RectangleF(3, 5, 18, 14), 3)) g.DrawPath(pen, shape);
                        g.DrawLine(pen, 7, 11, 11, 11); g.DrawLine(pen, 14, 11, 17, 11); g.DrawLine(pen, 7, 15, 9, 15); g.DrawLine(pen, 12, 15, 17, 15); break;
                    case "film":
                        using (GraphicsPath shape = Theme.Rounded(new RectangleF(3, 4, 18, 16), 2.5f)) g.DrawPath(pen, shape);
                        g.FillPolygon(brush, new PointF[] { new PointF(10, 8.6f), new PointF(15.6f, 12), new PointF(10, 15.4f) }); break;
                    case "lesson":
                        g.DrawPolygon(pen, new PointF[] { new PointF(12, 4), new PointF(22, 9), new PointF(12, 14), new PointF(2, 9) });
                        g.DrawLines(pen, new PointF[] { new PointF(6.5f, 11.5f), new PointF(6.5f, 16.5f), new PointF(12, 19.5f), new PointF(17.5f, 16.5f), new PointF(17.5f, 11.5f) }); break;
                    case "record":
                        g.DrawEllipse(pen, 3.5f, 3.5f, 17, 17); g.FillEllipse(brush, 8, 8, 8, 8); break;
                    case "folder":
                        g.DrawPolygon(pen, new PointF[] { new PointF(3, 19), new PointF(3, 5), new PointF(9, 5), new PointF(11.5f, 8), new PointF(21, 8), new PointF(21, 19) }); break;
                    case "link":
                        using (GraphicsPath shape = Theme.Rounded(new RectangleF(3, 4, 18, 13), 2.5f)) g.DrawPath(pen, shape);
                        g.DrawLine(pen, 8, 21, 16, 21); g.DrawLine(pen, 12, 17, 12, 21); break;
                    case "key":
                        g.DrawEllipse(pen, 3, 8, 8, 8); g.DrawLines(pen, new PointF[] { new PointF(11, 12), new PointF(21, 12), new PointF(21, 16) }); g.DrawLine(pen, 17, 12, 17, 15); break;
                    default:
                        g.DrawEllipse(pen, 3, 3, 18, 18); g.DrawLine(pen, 12, 7.5f, 12, 13); g.FillEllipse(brush, 10.9f, 15.4f, 2.3f, 2.3f); break;
                }
            }
            g.Restore(saved);
        }
    }

    /// <summary>Texto que entra em cena e sabe dizer se cabe no espaço que recebeu.</summary>
    internal sealed class Words : Label, IMoving, IEnters, IFits
    {
        private readonly Entrance enter = new Entrance();
        public bool SingleLine;
        public Entrance Entry { get { return enter; } }

        public Words() { UseMnemonic = false; AutoSize = false; Draw.Setup(this, false); }

        public bool Advance(double step) { return enter.Advance(); }

        public bool Fits()
        {
            if (SingleLine) return Draw.WidthOf(Text, Font) <= Width + 1;
            Size size = Draw.Measure(Text, Font, Width);
            return size.Height <= Height + 1 && size.Width <= Width + 1;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Color behind = Parent == null ? Theme.Background : Parent.BackColor;
            e.Graphics.Clear(behind);
            if (enter.Share <= 0) return;
            Rectangle area = ClientRectangle;
            area.Offset(enter.Shift, 0);
            TextRenderer.DrawText(e.Graphics, Text, Font, area, enter.Ink(ForeColor, behind), SingleLine ? Draw.Line | TextFormatFlags.PathEllipsis | (TextAlign == ContentAlignment.MiddleLeft ? TextFormatFlags.VerticalCenter : 0) : Draw.Wrap);
        }
    }

    /// <summary>Botão plano que mantém o contraste também quando está desativado.</summary>
    internal class FlatActionButton : Button, IMoving, IFits
    {
        private readonly bool primary;
        private double hover, press, sweep = -1;
        private bool over, down;

        public FlatActionButton(string text, bool primary)
        {
            this.primary = primary;
            Text = text;
            Font = Theme.Ui(9.5f, true);
            Cursor = Cursors.Hand;
            UseMnemonic = false;
            Draw.Setup(this, true);
        }

        public bool Advance(double step)
        {
            if (!Visible) return false;
            double h = hover, p = press;
            hover = Motion.Approach(hover, over && Enabled ? 1 : 0, 14, step);
            press = Motion.Approach(press, down ? 1 : 0, 26, step);
            bool shine = primary && Enabled && Motion.Enabled;
            // Um brilho passa pelo botão principal de tempos em tempos.
            if (shine) { sweep += step / 0.9; if (sweep > 5) sweep = 0; }
            return h != hover || p != press || (shine && sweep >= 0 && sweep <= 1.1);
        }

        public virtual bool Fits() { return Draw.WidthOf(Text, Font) <= Width - (int)(12 * Theme.Scale); }

        protected override void OnMouseEnter(EventArgs e) { over = true; base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { over = false; down = false; base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { down = true; base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { down = false; base.OnMouseUp(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnTextChanged(EventArgs e) { Invalidate(); base.OnTextChanged(e); }

        protected virtual void Inside(Graphics g, Color ink)
        {
            TextRenderer.DrawText(g, Text, Font, ClientRectangle, ink, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent == null ? Theme.Background : Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float unit = Theme.Scale, inset = 1 + (float)press * 1.6f * unit;
            RectangleF area = new RectangleF(inset, inset, Width - 1 - 2 * inset, Height - 1 - 2 * inset);
            Color ink = primary ? Theme.OnOrange : Theme.Text;
            if (!Enabled) ink = Color.FromArgb(125, 125, 130);
            using (GraphicsPath shape = Theme.Rounded(area, 9 * unit))
            {
                if (!Enabled) using (SolidBrush brush = new SolidBrush(Color.FromArgb(34, 34, 36))) g.FillPath(brush, shape);
                else if (primary)
                {
                    using (LinearGradientBrush brush = new LinearGradientBrush(new RectangleF(0, -1, Width, Height + 2), Motion.Mix(Color.FromArgb(255, 146, 38), Color.FromArgb(255, 178, 92), hover), Motion.Mix(Theme.Orange, Color.FromArgb(255, 140, 32), hover), 90f)) g.FillPath(brush, shape);
                    if (sweep >= 0 && sweep <= 1)
                    {
                        GraphicsState saved = g.Save();
                        g.SetClip(shape, CombineMode.Intersect);
                        float at = (float)(-0.3 + 1.6 * sweep) * Width, wide = 20 * unit;
                        using (SolidBrush brush = new SolidBrush(Color.FromArgb(64, 255, 255, 255)))
                            g.FillPolygon(brush, new PointF[] { new PointF(at, 0), new PointF(at + wide, 0), new PointF(at + wide - Height * .5f, Height), new PointF(at - Height * .5f, Height) });
                        g.Restore(saved);
                    }
                }
                else
                {
                    using (SolidBrush brush = new SolidBrush(Motion.Mix(Theme.Card, Color.FromArgb(50, 50, 54), hover))) g.FillPath(brush, shape);
                    using (Pen border = new Pen(Motion.Mix(Theme.Line, Color.FromArgb(92, 92, 98), hover))) g.DrawPath(border, shape);
                }
                if (Focused && ShowFocusCues) using (Pen ring = new Pen(primary ? Color.White : Theme.Orange, 2f)) g.DrawPath(ring, shape);
            }
            Inside(g, ink);
        }
    }

    /// <summary>Botão que abre uma lista escura, no lugar da caixa branca do Windows.</summary>
    internal sealed class Picker : FlatActionButton, IEnters
    {
        private readonly List<string> items = new List<string>();
        private readonly Entrance enter = new Entrance();
        private int selected = -1;
        public event EventHandler Changed;

        public Picker() : base("", false) { Font = Theme.Ui(9.5f, false); }
        public Entrance Entry { get { return enter; } }
        public void Add(string text) { items.Add(text); }

        public int Selected
        {
            get { return selected; }
            set { selected = value; Text = value < 0 ? "" : items[value]; if (Changed != null) Changed(this, EventArgs.Empty); }
        }

        public override bool Fits() { foreach (string item in items) if (Draw.WidthOf(item, Font) > Width - (int)(38 * Theme.Scale)) return false; return true; }

        protected override void OnClick(EventArgs e)
        {
            base.OnClick(e);
            ContextMenuStrip menu = new ContextMenuStrip { Renderer = new DarkRenderer(), ShowImageMargin = false, Font = Font, BackColor = Theme.Card };
            for (int i = 0; i < items.Count; i++)
            {
                int index = i;
                ToolStripMenuItem item = new ToolStripMenuItem(items[i]) { ForeColor = i == selected ? Theme.OrangeLight : Theme.Text, AutoSize = false, Size = new Size(Width - 2, (int)(32 * Theme.Scale)) };
                item.Click += delegate { Selected = index; };
                menu.Items.Add(item);
            }
            menu.Show(this, new Point(0, Height + 2));
        }

        protected override void Inside(Graphics g, Color ink)
        {
            float unit = Theme.Scale;
            Rectangle area = new Rectangle((int)(12 * unit), 0, Width - (int)(38 * unit), Height);
            TextRenderer.DrawText(g, Text, Font, area, ink, Draw.Line | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis);
            float x = Width - 20 * unit, y = Height / 2f - 2 * unit;
            using (Pen pen = new Pen(Theme.Muted, 1.8f * unit)) { pen.StartCap = pen.EndCap = LineCap.Round; g.DrawLines(pen, new PointF[] { new PointF(x - 4 * unit, y), new PointF(x, y + 4 * unit), new PointF(x + 4 * unit, y) }); }
        }

        private sealed class DarkRenderer : ToolStripProfessionalRenderer
        {
            protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e) { e.Graphics.Clear(Theme.Card); }
            protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e) { using (Pen pen = new Pen(Theme.Line)) e.Graphics.DrawRectangle(pen, 0, 0, e.ToolStrip.Width - 1, e.ToolStrip.Height - 1); }
            protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e) { if (e.Item.Selected) using (SolidBrush brush = new SolidBrush(Color.FromArgb(56, 56, 60))) e.Graphics.FillRectangle(brush, 1, 0, e.Item.Width - 2, e.Item.Height); }
        }
    }

    /// <summary>Opção com chave deslizante; a área inteira responde ao clique e à barra de espaço.</summary>
    internal sealed class OptionCard : CheckBox, IMoving, IEnters, IFits
    {
        private readonly Entrance enter = new Entrance();
        private readonly Font small = Theme.Ui(9f, false);
        private double hover, on;
        private bool over, ready;
        /// <summary>Ícone à esquerda e uma frase embaixo do título. Os dois podem faltar.</summary>
        public string Glyph = "", Description = "", Detail = "";

        public OptionCard()
        {
            AutoSize = false;
            Cursor = Cursors.Hand;
            UseMnemonic = false;
            Font = Theme.Ui(10.5f, true);
            Draw.Setup(this, true);
        }

        public Entrance Entry { get { return enter; } }

        public bool Advance(double step)
        {
            double h = hover, o = on;
            if (!ready) { on = Checked ? 1 : 0; ready = true; }
            hover = Motion.Approach(hover, over ? 1 : 0, 14, step);
            on = Motion.Approach(on, Checked ? 1 : 0, 16, step);
            return enter.Advance() | (h != hover || o != on);
        }

        private int TextLeft { get { return (int)((Glyph.Length > 0 ? 54 : 16) * Theme.Scale); } }
        private int TextWidth { get { return Width - TextLeft - (int)(66 * Theme.Scale); } }

        public bool Fits()
        {
            int title = Draw.WidthOf(Text, Font) + (Detail.Length > 0 ? Draw.WidthOf(Detail, small) + (int)(10 * Theme.Scale) : 0);
            int tall = Font.Height + (Description.Length > 0 ? small.Height : 0);
            return title <= TextWidth && Draw.WidthOf(Description, small) <= TextWidth && tall <= Height - 4;
        }

        protected override void Dispose(bool disposing) { if (disposing) small.Dispose(); base.Dispose(disposing); }
        protected override void OnMouseEnter(EventArgs e) { over = true; base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { over = false; base.OnMouseLeave(e); }
        protected override void OnCheckedChanged(EventArgs e) { Invalidate(); base.OnCheckedChanged(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Color behind = Parent == null ? Theme.Background : Parent.BackColor;
            g.Clear(behind);
            if (enter.Share <= 0) return;
            if (!ready) { on = Checked ? 1 : 0; ready = true; }
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float unit = Theme.Scale;
            int move = enter.Shift;
            Color card = enter.Ink(Motion.Mix(Theme.Card, Theme.CardHover, hover), behind);
            using (GraphicsPath shape = Theme.Rounded(new RectangleF(1 + move, 1, Width - 3, Height - 3), 11 * unit))
            using (SolidBrush brush = new SolidBrush(card))
            using (Pen border = new Pen(enter.Ink(Focused && ShowFocusCues ? Theme.Text : Motion.Mix(Theme.Line, Color.FromArgb(168, 92, 24), on), behind), Focused && ShowFocusCues ? 2f : 1.2f))
            {
                g.FillPath(brush, shape);
                g.DrawPath(border, shape);
            }
            if (Glyph.Length > 0)
            {
                float side = 22 * unit;
                Draw.Icon(g, Glyph, new RectangleF(17 * unit + move, (Height - side) / 2, side, side), enter.Ink(Motion.Mix(Color.FromArgb(130, 130, 136), Theme.OrangeLight, on), behind));
            }
            float wide = 38 * unit, tall = 21 * unit, left = Width - wide - 15 * unit + move, top = (Height - tall) / 2 - 0.5f;
            using (GraphicsPath track = Theme.Rounded(new RectangleF(left, top, wide, tall), tall / 2))
            using (SolidBrush brush = new SolidBrush(enter.Ink(Motion.Mix(Color.FromArgb(72, 72, 78), Theme.Orange, on), behind))) g.FillPath(brush, track);
            float knob = tall - 6 * unit;
            using (SolidBrush brush = new SolidBrush(enter.Ink(Color.White, behind))) g.FillEllipse(brush, left + 3 * unit + (wide - tall) * (float)on, top + 3 * unit, knob, knob);

            int block = Font.Height + (Description.Length > 0 ? small.Height : 0), y = (Height - block) / 2 - 1, x = TextLeft + move;
            TextRenderer.DrawText(g, Text, Font, new Rectangle(x, y, TextWidth, Font.Height), enter.Ink(Theme.Text, behind), Draw.Line | TextFormatFlags.EndEllipsis);
            if (Detail.Length > 0) TextRenderer.DrawText(g, Detail, small, new Rectangle(x + Draw.WidthOf(Text, Font) + (int)(10 * unit), y, TextWidth, Font.Height), enter.Ink(Theme.OrangeLight, behind), Draw.Line | TextFormatFlags.VerticalCenter);
            if (Description.Length > 0) TextRenderer.DrawText(g, Description, small, new Rectangle(x, y + Font.Height, TextWidth, small.Height), enter.Ink(Theme.Muted, behind), Draw.Line | TextFormatFlags.EndEllipsis);
        }
    }

    /// <summary>Linha de apresentação: ícone num quadrado, título e frase.</summary>
    internal sealed class FeatureRow : Control, IMoving, IEnters, IFits
    {
        private readonly Entrance enter = new Entrance();
        private readonly Font small = Theme.Ui(9.5f, false);
        private readonly string glyph, description;

        public FeatureRow(string glyph, string title, string description)
        {
            this.glyph = glyph; this.description = description;
            Text = title; Font = Theme.Ui(11f, true); TabStop = false;
            AccessibleName = title + ". " + description; AccessibleRole = AccessibleRole.StaticText;
            Draw.Setup(this, false);
        }

        public Entrance Entry { get { return enter; } }
        public bool Advance(double step) { return enter.Advance(); }
        private int Left_ { get { return (int)(60 * Theme.Scale); } }
        public bool Fits() { return Draw.WidthOf(Text, Font) <= Width - Left_ && Draw.WidthOf(description, small) <= Width - Left_ && Font.Height + small.Height <= Height; }
        protected override void Dispose(bool disposing) { if (disposing) small.Dispose(); base.Dispose(disposing); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Color behind = Parent == null ? Theme.Background : Parent.BackColor;
            g.Clear(behind);
            if (enter.Share <= 0) return;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float unit = Theme.Scale, side = 44 * unit * (0.7f + 0.3f * Motion.Back(enter.Share)), middle = 22 * unit;
            RectangleF box = new RectangleF(middle - side / 2 + enter.Shift, Height / 2f - side / 2, side - 1, side - 1);
            using (GraphicsPath shape = Theme.Rounded(box, 12 * unit))
            using (SolidBrush brush = new SolidBrush(enter.Ink(Color.FromArgb(54, 34, 14), behind))) g.FillPath(brush, shape);
            float icon = side * 0.5f;
            Draw.Icon(g, glyph, new RectangleF(box.X + (box.Width - icon) / 2, box.Y + (box.Height - icon) / 2, icon, icon), enter.Ink(Theme.OrangeLight, behind));
            int x = Left_ + enter.Shift, y = (Height - Font.Height - small.Height) / 2;
            TextRenderer.DrawText(g, Text, Font, new Rectangle(x, y, Width - Left_, Font.Height), enter.Ink(Theme.Text, behind), Draw.Line);
            TextRenderer.DrawText(g, description, small, new Rectangle(x, y + Font.Height, Width - Left_, small.Height), enter.Ink(Theme.Muted, behind), Draw.Line);
        }
    }

    /// <summary>Uma fase do trabalho: à espera, em andamento ou pronta.</summary>
    internal sealed class StageRow : Control, IMoving, IEnters, IFits
    {
        private readonly Entrance enter = new Entrance();
        private double active, done;
        public bool Active { get; set; }
        public bool Done { get; set; }

        public StageRow(string text) { Text = text; Font = Theme.Ui(10.5f, false); TabStop = false; AccessibleRole = AccessibleRole.StaticText; Draw.Setup(this, false); }
        public Entrance Entry { get { return enter; } }
        public bool Fits() { return Draw.WidthOf(Text, Font) <= Width - (int)(36 * Theme.Scale) && Font.Height <= Height; }

        public bool Advance(double step)
        {
            double a = active, d = done;
            active = Motion.Approach(active, Active || Done ? 1 : 0, 10, step);
            done = Motion.Approach(done, Done ? 1 : 0, 7, step);
            return enter.Advance() | a != active | d != done | (Active && !Done && Motion.Enabled);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Color behind = Parent == null ? Theme.Background : Parent.BackColor;
            g.Clear(behind);
            if (enter.Share <= 0) return;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float unit = Theme.Scale, side = 20 * unit;
            RectangleF box = new RectangleF(1 + enter.Shift, (Height - side) / 2, side, side);
            using (Pen pen = new Pen(enter.Ink(Color.FromArgb(70, 70, 76), behind), 2 * unit)) g.DrawEllipse(pen, box.X + unit, box.Y + unit, side - 2 * unit, side - 2 * unit);
            if (Active && !Done)
                using (Pen pen = new Pen(enter.Ink(Theme.Orange, behind), 2.4f * unit)) { pen.StartCap = pen.EndCap = LineCap.Round; g.DrawArc(pen, box.X + unit, box.Y + unit, side - 2 * unit, side - 2 * unit, (float)(Motion.Now * 400 % 360), 100); }
            if (done > 0.01)
            {
                float grow = side * Motion.Back(done);
                using (SolidBrush brush = new SolidBrush(Theme.Orange)) g.FillEllipse(brush, box.X + (side - grow) / 2, box.Y + (side - grow) / 2, grow, grow);
                Draw.Tick(g, box, Motion.Clamp(done * 1.6 - 0.6), Theme.OnOrange, 2.2f * unit);
            }
            TextRenderer.DrawText(g, Text, Font, new Rectangle((int)(34 * unit) + enter.Shift, 0, Width, Height), enter.Ink(Motion.Mix(Color.FromArgb(128, 128, 134), Theme.Text, active), behind), Draw.Line | TextFormatFlags.VerticalCenter);
        }
    }

    internal sealed class ProgressLine : Control, IMoving, IEnters
    {
        private readonly Entrance enter = new Entrance();
        private double shown;
        /// <summary>De 0 a 100.</summary>
        public double Value;

        public ProgressLine() { TabStop = false; AccessibleRole = AccessibleRole.ProgressBar; Draw.Setup(this, false); }
        public Entrance Entry { get { return enter; } }
        public double Shown { get { return shown; } }

        public bool Advance(double step)
        {
            double before = shown;
            shown = Motion.Approach(shown, Math.Max(0, Math.Min(100, Value)), 5, step);
            return enter.Advance() | before != shown | Motion.Enabled;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Color behind = Parent == null ? Theme.Background : Parent.BackColor;
            g.Clear(behind);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float radius = (Height - 1) / 2f;
            using (GraphicsPath track = Theme.Rounded(new RectangleF(0, 0, (Width - 1) * Math.Max(0.02f, enter.Share), Height - 1), radius))
            using (SolidBrush brush = new SolidBrush(enter.Ink(Color.FromArgb(46, 46, 50), behind))) g.FillPath(brush, track);
            float filled = (float)((Width - 1) * shown / 100);
            if (filled < Height || enter.Share < 0.2f) return;
            using (GraphicsPath bar = Theme.Rounded(new RectangleF(0, 0, filled, Height - 1), radius))
            {
                using (LinearGradientBrush brush = new LinearGradientBrush(new RectangleF(-1, 0, Width + 2, Height), Color.FromArgb(255, 104, 0), Color.FromArgb(255, 186, 92), 0f)) g.FillPath(brush, bar);
                if (!Motion.Enabled || shown >= 99.9) return;
                g.SetClip(bar, CombineMode.Intersect);
                float wide = 90 * Theme.Scale, at = (float)(Motion.Now * 0.55 % 1) * (filled + 2 * wide) - wide;
                using (LinearGradientBrush light = new LinearGradientBrush(new RectangleF(at, 0, wide, Height), Color.Transparent, Color.Transparent, 0f))
                {
                    ColorBlend blend = new ColorBlend(3);
                    blend.Colors = new Color[] { Color.FromArgb(0, 255, 255, 255), Color.FromArgb(130, 255, 255, 255), Color.FromArgb(0, 255, 255, 255) };
                    blend.Positions = new float[] { 0, 0.5f, 1 };
                    light.InterpolationColors = blend;
                    g.FillRectangle(light, at + 1, 0, wide - 2, Height);
                }
            }
        }
    }

    /// <summary>Quanto do disco já está ocupado e quanto a instalação vai usar.</summary>
    internal sealed class SpaceBar : Control, IMoving, IEnters
    {
        private readonly Entrance enter = new Entrance();
        private double used, extra;
        public double Used { get; set; }
        public double Extra { get; set; }

        public SpaceBar() { TabStop = false; AccessibleRole = AccessibleRole.Graphic; Draw.Setup(this, false); }
        public Entrance Entry { get { return enter; } }

        public bool Advance(double step)
        {
            double u = used, x = extra;
            used = Motion.Approach(used, Used, 6, step);
            extra = Motion.Approach(extra, Extra, 6, step);
            return enter.Advance() | u != used | x != extra;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Color behind = Parent == null ? Theme.Background : Parent.BackColor;
            g.Clear(behind);
            if (enter.Share <= 0) return;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath track = Theme.Rounded(new RectangleF(0, 0, Width - 1, Height - 1), Height / 2f))
            {
                using (SolidBrush brush = new SolidBrush(enter.Ink(Color.FromArgb(46, 46, 50), behind))) g.FillPath(brush, track);
                g.SetClip(track, CombineMode.Intersect);
            }
            float taken = (float)(Width * used), need = Math.Max(4 * Theme.Scale, (float)(Width * extra));
            using (SolidBrush brush = new SolidBrush(enter.Ink(Color.FromArgb(98, 98, 106), behind))) g.FillRectangle(brush, 0, 0, taken, Height);
            using (SolidBrush brush = new SolidBrush(enter.Ink(Theme.Orange, behind))) g.FillRectangle(brush, taken, 0, need, Height);
        }
    }

    /// <summary>O círculo do final: certo ou problema.</summary>
    internal sealed class BigSign : Control, IMoving
    {
        private readonly double born = Motion.Now;
        private readonly bool good;

        public BigSign(bool good) { this.good = good; TabStop = false; AccessibleRole = AccessibleRole.Graphic; Draw.Setup(this, false); }
        public bool Advance(double step) { return Motion.Enabled && Motion.Now - born < 2; }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent == null ? Theme.Background : Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            double t = Motion.Enabled ? Motion.Now - born : 9;
            float unit = Theme.Scale, side = 64 * unit, x = 14 * unit, y = (Height - side) / 2;
            Color tint = good ? Theme.Orange : Theme.Warning;
            // Uma onda se abre em volta quando o círculo se completa.
            float wave = Motion.Out((t - 0.45) / 0.7);
            if (wave > 0 && wave < 1)
                using (Pen ring = new Pen(Motion.Mix(tint, Theme.Background, wave), 3 * unit)) { float grow = 10 * unit * wave; g.DrawEllipse(ring, x - grow, y - grow, side + 2 * grow, side + 2 * grow); }
            using (SolidBrush brush = new SolidBrush(Motion.Mix(Theme.Background, tint, Motion.Out((t - 0.4) / 0.25) * (good ? 1 : 0.22)))) g.FillEllipse(brush, x + unit, y + unit, side - 2 * unit, side - 2 * unit);
            using (Pen pen = new Pen(tint, 4 * unit)) { pen.StartCap = pen.EndCap = LineCap.Round; g.DrawArc(pen, x + 2 * unit, y + 2 * unit, side - 4 * unit, side - 4 * unit, -90, 360 * Motion.Smooth((t - 0.05) / 0.45)); }
            if (good) Draw.Tick(g, new RectangleF(x, y, side, side), Motion.Out((t - 0.5) / 0.35), Theme.OnOrange, 5.5f * unit);
            else if (t > 0.45)
                using (SolidBrush brush = new SolidBrush(tint)) { g.FillRectangle(brush, x + side / 2 - 3 * unit, y + 17 * unit, 6 * unit, 20 * unit * Motion.Out((t - 0.45) / 0.3)); g.FillEllipse(brush, x + side / 2 - 3.5f * unit, y + 42 * unit, 7 * unit, 7 * unit); }
        }
    }

    /// <summary>Português, English ou Español, sempre à vista.</summary>
    internal sealed class LanguageTabs : Control, IMoving
    {
        private static readonly string[] shortNames = { "PT", "EN", "ES" };
        private double at = Language.Current;
        public event EventHandler Changed;

        public LanguageTabs()
        {
            Font = Theme.Ui(9f, true);
            Cursor = Cursors.Hand;
            AccessibleRole = AccessibleRole.PageTabList;
            Describe();
            Draw.Setup(this, true);
        }

        private void Describe() { AccessibleName = "Idioma / Language / Idioma: " + Language.Names[Language.Current]; }
        public bool Advance(double step) { double before = at; at = Motion.Approach(at, Language.Current, 14, step); return before != at; }

        private void Choose(int index)
        {
            if (index < 0 || index > 2 || index == Language.Current) return;
            Language.Current = index;
            Describe();
            if (Changed != null) Changed(this, EventArgs.Empty);
            Invalidate();
        }

        protected override void OnMouseDown(MouseEventArgs e) { Choose(e.X * 3 / Math.Max(1, Width)); base.OnMouseDown(e); }
        protected override bool IsInputKey(Keys key) { return key == Keys.Left || key == Keys.Right || base.IsInputKey(key); }
        protected override void OnKeyDown(KeyEventArgs e) { if (e.KeyCode == Keys.Left) Choose(Language.Current - 1); if (e.KeyCode == Keys.Right) Choose(Language.Current + 1); base.OnKeyDown(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent == null ? Theme.Background : Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float unit = Theme.Scale, third = (Width - 1) / 3f;
            using (GraphicsPath shape = Theme.Rounded(new RectangleF(0, 0, Width - 1, Height - 1), 8 * unit))
            using (SolidBrush brush = new SolidBrush(Theme.Card))
            using (Pen pen = new Pen(Focused && ShowFocusCues ? Theme.Orange : Theme.Line)) { g.FillPath(brush, shape); g.DrawPath(pen, shape); }
            using (GraphicsPath shape = Theme.Rounded(new RectangleF(third * (float)at + 2.5f * unit, 2.5f * unit, third - 5 * unit, Height - 1 - 5 * unit), 6 * unit))
            using (SolidBrush brush = new SolidBrush(Enabled ? Color.FromArgb(70, 70, 76) : Color.FromArgb(44, 44, 47))) g.FillPath(brush, shape);
            for (int i = 0; i < 3; i++)
                TextRenderer.DrawText(g, shortNames[i], Font, new Rectangle((int)(third * i), 0, (int)third, Height), i == Language.Current ? Theme.Text : Theme.Muted, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        }
    }

    /// <summary>Em que etapa a pessoa está.</summary>
    internal sealed class StepDots : Control, IMoving
    {
        private double at;
        public int Count { get; set; }
        public int Current { get; set; }

        public StepDots() { TabStop = false; AccessibleRole = AccessibleRole.StaticText; Draw.Setup(this, false); }
        public bool Advance(double step) { double before = at; at = Motion.Approach(at, Current, 10, step); return before != at; }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent == null ? Theme.Background : Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float unit = Theme.Scale, x = 0, tall = 8 * unit;
            for (int i = 0; i < Count; i++)
            {
                float near = Motion.Clamp(1 - Math.Abs(at - i)), wide = tall + 20 * unit * near;
                using (GraphicsPath shape = Theme.Rounded(new RectangleF(x, (Height - tall) / 2, wide, tall), tall / 2))
                using (SolidBrush brush = new SolidBrush(Motion.Mix(i < at ? Color.FromArgb(150, 84, 24) : Color.FromArgb(66, 66, 72), Theme.Orange, near))) g.FillPath(brush, shape);
                x += wide + 7 * unit;
            }
        }
    }

    /// <summary>Fechar e minimizar, desenhados para combinar com o resto.</summary>
    internal sealed class ChromeButton : Button, IMoving
    {
        private readonly bool closes;
        private double hover;
        private bool over;

        public ChromeButton(bool closes) { this.closes = closes; TabStop = false; Draw.Setup(this, false); }
        public bool Advance(double step) { double before = hover; hover = Motion.Approach(hover, over && Enabled ? 1 : 0, 16, step); return before != hover; }
        protected override void OnMouseEnter(EventArgs e) { over = true; base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { over = false; base.OnMouseLeave(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Color behind = Parent == null ? Theme.Background : Parent.BackColor;
            g.Clear(Motion.Mix(behind, closes ? Color.FromArgb(196, 43, 28) : Color.FromArgb(48, 48, 52), hover));
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float unit = Theme.Scale, x = Width / 2f, y = Height / 2f, arm = 5 * unit;
            using (Pen pen = new Pen(Enabled ? Theme.Text : Color.FromArgb(92, 92, 96), 1.3f * unit))
            {
                if (!closes) { g.DrawLine(pen, x - arm, y, x + arm, y); return; }
                g.DrawLine(pen, x - arm, y - arm, x + arm, y + arm);
                g.DrawLine(pen, x - arm, y + arm, x + arm, y - arm);
            }
        }
    }

    /// <summary>Base das duas janelas: a cena à esquerda, o conteúdo à direita e os botões embaixo.</summary>
    internal abstract class WizardForm : Form
    {
        private const int WindowWidth = 920, WindowHeight = 620, SceneWidth = 300, TopHeight = 52, FooterHeight = 80;
        private const int Margin_ = 44;
        /// <summary>Largura livre para o conteúdo, em pixels de desenho.</summary>
        protected const int ContentWidth = WindowWidth - SceneWidth - 2 * Margin_;
        /// <summary>Escala imposta pelo teste das telas; zero usa a do Windows.</summary>
        public static float ForcedScale;

        protected readonly Panel Content = new Panel();
        protected readonly Scene Picture;
        protected readonly StepDots Steps = new StepDots();
        protected readonly FlatActionButton Back, CancelAction, Next;
        private readonly LanguageTabs languages;
        private readonly ChromeButton close, minimize;
        private readonly float scale;
        private double last = Motion.Now;
        /// <summary>Altura em que entra o próximo controle, em pixels reais.</summary>
        private int cursor;
        private int order, direction = 1;
        protected int Page;
        protected bool Working;

        protected WizardForm(string caption, bool removing)
        {
            using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) scale = g.DpiX / 96f;
            // Em telas baixas com escala alta a janela encolhe para caber.
            Rectangle screen = Screen.PrimaryScreen.WorkingArea;
            scale = Math.Min(scale, Math.Min(screen.Width / (WindowWidth + 20f), screen.Height / (WindowHeight + 16f)));
            if (ForcedScale > 0) scale = ForcedScale;
            Theme.Scale = scale;
            AutoScaleMode = AutoScaleMode.None;
            Text = caption;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Theme.Background;
            ForeColor = Theme.Text;
            Font = Theme.Ui(10f, false);
            ClientSize = new Size(S(WindowWidth), S(WindowHeight));
            KeyPreview = true;
            DoubleBuffered = true;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            int right = WindowWidth - SceneWidth;
            Picture = new Scene(removing) { Bounds = R(0, 0, SceneWidth, WindowHeight) };
            Panel top = new Panel { Bounds = R(SceneWidth, 0, right, TopHeight), BackColor = Theme.Background, TabIndex = 2 };
            languages = new LanguageTabs { Bounds = R(right - 104 - 126, 13, 114, 28) };
            languages.Changed += delegate { if (!Working) { direction = 1; ShowPage(Page); } };
            minimize = new ChromeButton(false) { Bounds = R(right - 100, 0, 50, 40), AccessibleName = "Minimizar / Minimize" };
            minimize.Click += delegate { WindowState = FormWindowState.Minimized; };
            close = new ChromeButton(true) { Bounds = R(right - 50, 0, 50, 40), AccessibleName = "Fechar / Close / Cerrar" };
            close.Click += delegate { Close(); };
            top.Controls.AddRange(new Control[] { languages, minimize, close });
            foreach (Control surface in new Control[] { top, Picture }) surface.MouseDown += DragWindow;

            Panel footer = new Panel { Bounds = R(SceneWidth, WindowHeight - FooterHeight, right, FooterHeight), BackColor = Theme.Background, TabIndex = 1 };
            Steps.Bounds = R(Margin_, 20, 92, 42);
            Back = new FlatActionButton("", false) { Bounds = R(right - Margin_ - 150 - 2 * 122, 20, 112, 42), TabIndex = 2 };
            CancelAction = new FlatActionButton("", false) { Bounds = R(right - Margin_ - 150 - 122, 20, 112, 42), TabIndex = 3 };
            Next = new FlatActionButton("", true) { Bounds = R(right - Margin_ - 150, 20, 150, 42), TabIndex = 1 };
            Back.Click += delegate { if (!Working && Page > 0) { direction = -1; ShowPage(Page - 1); } };
            CancelAction.Click += delegate { Close(); };
            Next.Click += delegate { if (!Working) { direction = 1; Advance(); } };
            footer.Controls.AddRange(new Control[] { Steps, Back, CancelAction, Next });

            Content.Bounds = R(SceneWidth, TopHeight, right, WindowHeight - TopHeight - FooterHeight);
            Content.BackColor = Theme.Background;
            Content.TabIndex = 0;
            Controls.AddRange(new Control[] { Content, footer, top, Picture });
            AcceptButton = Next;
            RoundCorners();
        }

        private int waiting;

        /// <summary>
        /// A cena marca o ritmo da janela inteira, junto com a tela. Se a janela ainda está ocupada com o
        /// quadro anterior, o pedido é descartado em vez de fazer fila.
        /// </summary>
        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            Picture.Start(delegate
            {
                if (Interlocked.Exchange(ref waiting, 1) == 1) return;
                try { BeginInvoke((MethodInvoker)delegate { waiting = 0; AdvanceAll(); }); } catch (InvalidOperationException) { }
            });
        }

        protected int S(double value) { return (int)Math.Round(value * scale); }
        protected Rectangle R(double x, double y, double width, double height) { return new Rectangle(S(x), S(y), S(width), S(height)); }
        protected static string T(string portuguese, string english, string spanish) { return Language.T(portuguese, english, spanish); }

        protected abstract void BuildPage(int page);
        protected abstract void Advance();
        /// <summary>Chamado a cada quadro, para textos que acompanham uma animação.</summary>
        protected virtual void Frame() { }

        private void AdvanceAll()
        {
            if (IsDisposed) return;
            bool minimized = WindowState == FormWindowState.Minimized;
            Picture.Hidden = minimized;
            if (minimized) { last = Motion.Now; return; }
            double now = Motion.Now, step = Math.Min(0.1, now - last);
            last = now;
            Animate(this, step);
            Frame();
        }

        private static void Animate(Control parent, double step)
        {
            foreach (Control child in parent.Controls)
            {
                IMoving moving = child as IMoving;
                if (moving != null && moving.Advance(step)) child.Invalidate();
                if (child.HasChildren) Animate(child, step);
            }
        }

        protected void ShowPage(int page)
        {
            Page = page;
            Content.SuspendLayout();
            for (int i = Content.Controls.Count - 1; i >= 0; i--)
            {
                Control old = Content.Controls[i];
                Content.Controls.RemoveAt(i);
                old.Dispose();
            }
            cursor = S(8);
            order = 0;
            Back.Text = T("VOLTAR", "BACK", "VOLVER");
            CancelAction.Text = T("CANCELAR", "CANCEL", "CANCELAR");
            BuildPage(page);
            Content.ResumeLayout();
            if (Next.Visible) Next.Focus();
        }

        /// <summary>Põe o controle abaixo do anterior. Nada recebe posição fixa, então nada se encavala.</summary>
        protected T_ Place<T_>(T_ control, double height, double gap) where T_ : Control
        {
            return PlaceAt(control, 0, ContentWidth, S(height), S(gap));
        }

        private T_ PlaceAt<T_>(T_ control, double left, double width, int height, int gap) where T_ : Control
        {
            control.Bounds = new Rectangle(S(Margin_ + left), cursor, S(width), height);
            control.TabIndex = Content.Controls.Count;
            Content.Controls.Add(control);
            cursor += height + gap;
            IEnters enters = control as IEnters;
            if (enters != null) enters.Entry.Begin(order++, direction);
            return control;
        }

        /// <summary>O círculo começa um pouco antes da margem para a onda caber e ele alinhar com o texto.</summary>
        protected void PlaceSign(bool good) { PlaceAt(new BigSign(good), -14, ContentWidth, S(92), S(12)); }

        /// <summary>Dois controles na mesma linha: o segundo ocupa o que sobrar.</summary>
        protected void PlacePair(Control first, double firstWidth, Control second, double height, double gap)
        {
            int line = cursor;
            PlaceAt(first, 0, firstWidth, S(height), 0);
            cursor = line;
            PlaceAt(second, firstWidth + 10, ContentWidth - firstWidth - 10, S(height), S(gap));
        }

        protected Words AddText(string text, Color color, float points, bool bold, double gap)
        {
            Words words = new Words { Text = text, ForeColor = color, Font = Theme.Ui(points, bold) };
            return PlaceAt(words, 0, ContentWidth, Draw.Measure(text, words.Font, S(ContentWidth)).Height, S(gap));
        }

        /// <summary>Caminhos e números que mudam: uma linha só, com reticências no meio se faltar espaço.</summary>
        protected Words AddLine(string text, Color color, float points, double gap)
        {
            Words words = new Words { Text = text, ForeColor = color, Font = Theme.Ui(points, false), SingleLine = true };
            return PlaceAt(words, 0, ContentWidth, words.Font.Height, S(gap));
        }

        protected void Headline(string heading, string lead)
        {
            AddText(heading, Theme.Text, 21f, true, 5);
            if (lead.Length > 0) AddText(lead, Theme.Muted, 10.5f, false, 18);
        }

        protected void Skip(double height) { cursor += S(height); }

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

        protected OptionCard AddOption(string glyph, string text, string detail, string description, bool value, double height, double gap, Action<bool> changed)
        {
            OptionCard card = new OptionCard { Glyph = glyph, Text = text, Detail = detail, Description = description, Checked = value, AccessibleName = (text + " " + detail).Trim(), AccessibleDescription = description };
            card.CheckedChanged += delegate { changed(card.Checked); };
            return Place(card, height, gap);
        }

        protected DialogResult Ask(string text, MessageBoxButtons buttons, MessageBoxIcon icon)
        {
            using (Notice notice = new Notice(text, buttons == MessageBoxButtons.RetryCancel)) return notice.ShowDialog(this);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // Alt+F4 no meio da cópia deixaria uma instalação pela metade.
            if (Working && e.CloseReason == CloseReason.UserClosing) e.Cancel = true;
            base.OnFormClosing(e);
        }

        protected override void Dispose(bool disposing) { if (disposing) Picture.Stop(); base.Dispose(disposing); }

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

        // ---- Teste das telas ----------------------------------------------------------------

        /// <summary>Vai direto para uma tela, sem instalar nada.</summary>
        protected abstract void Rehearse(int page, bool failed);
        protected abstract int PageCount { get; }

        /// <summary>
        /// Procura controles encavalados, fora da janela ou com texto cortado, e fotografa cada tela.
        /// Foi assim que passou a versão em que o atalho cobria a escolha do disco.
        /// </summary>
        public void Inspect(string name, string folder, List<string> problems)
        {
            Show();
            for (int page = 0; page < PageCount * 2; page++)
            {
                bool failed = page >= PageCount;
                if (failed && page != PageCount * 2 - 1) continue;
                Rehearse(page % PageCount, failed);
                string place = name + ", tela " + (page % PageCount + 1) + (failed ? " com falha" : "");
                Check(this, place, problems);
                if (folder.Length == 0) continue;
                // As animações andam de verdade até o fim antes da foto.
                double until = Motion.Now + 2.2;
                while (Motion.Now < until) { Application.DoEvents(); Thread.Sleep(5); }
                Size whole = new Size(S(WindowWidth), S(WindowHeight));
                using (Bitmap picture = new Bitmap(whole.Width, whole.Height))
                {
                    using (Graphics g = Graphics.FromImage(picture)) { g.Clear(BackColor); Photograph(this, g, 0, 0); }
                    picture.Save(Path.Combine(folder, name + "-" + (page % PageCount + 1) + (failed ? "-falha" : "") + ".png"));
                }
            }
        }

        /// <summary>
        /// /MEDIR=arquivo: quantos quadros por segundo a cena faz de verdade neste computador, parada,
        /// trocando de tela e com o disco ocupado. Falha se o desenho custar caro ou o ritmo falhar.
        /// </summary>
        public int Measure(string report)
        {
            // O Windows de servidor vem com as animações desligadas, e aí a cena fica parada de propósito.
            bool asked = Motion.Enabled;
            Motion.Enabled = true;
            // Quantas vezes por segundo esta tela atualiza sem nenhum desenho nosso: é o teto da cena.
            double began = Motion.Now;
            int beats = 0;
            while (Motion.Now - began < 1.5) { if (!NativeMethods.WaitRefresh()) Thread.Sleep(16); beats++; }
            double ceiling = beats / (Motion.Now - began);
            Show();
            List<string> lines = new List<string>();
            lines.Add(String.Format(CultureInfo.InvariantCulture, "esta tela: {0:0} atualizações por segundo de verdade, {1:0} declaradas, animações do Windows {2}", ceiling, NativeMethods.RefreshRate(Handle), asked ? "ligadas" : "desligadas"));
            bool bad = false;
            for (int page = -1; page < PageCount; page++)
            {
                if (page >= 0) Rehearse(page, false);
                Picture.Watch();
                double until = Motion.Now + 2.5;
                while (Motion.Now < until) { Application.DoEvents(); Thread.Sleep(1); }
                double[] seen = Picture.Measured();
                string place = page < 0 ? "abertura" : "tela " + (page + 1);
                if (seen == null) { lines.Add(place + ": a cena parou"); bad = true; continue; }
                lines.Add(place + String.Format(CultureInfo.InvariantCulture, ": {0:0} quadros por segundo, desenho {1:0.00} ms, intervalo comum {2:0.0} ms, 95% até {3:0.0} ms, maior {4:0.0} ms, copiar para a tela {5:0.00} ms, a cada {6:0} atualizações, ritmo {7}", seen[0], seen[1], seen[2], seen[3], seen[4], seen[5], seen[6], seen[7] > 0 ? "do relógio" : "da tela"));
                bad |= seen[1] > 10 || seen[0] < Math.Min(24, ceiling * 0.8);
            }
            File.WriteAllText(report, String.Join(Environment.NewLine, lines.ToArray()) + Environment.NewLine);
            return bad ? 3 : 0;
        }

        private static void Photograph(Control parent, Graphics g, int left, int top)
        {
            for (int i = parent.Controls.Count - 1; i >= 0; i--)
            {
                Control child = parent.Controls[i];
                if (!child.Visible || child.Width < 1 || child.Height < 1) continue;
                if (child.HasChildren) using (SolidBrush brush = new SolidBrush(child.BackColor)) g.FillRectangle(brush, left + child.Left, top + child.Top, child.Width, child.Height);
                else
                    using (Bitmap one = new Bitmap(child.Width, child.Height))
                    {
                        child.DrawToBitmap(one, new Rectangle(Point.Empty, child.Size));
                        g.DrawImageUnscaled(one, left + child.Left, top + child.Top);
                    }
                Photograph(child, g, left + child.Left, top + child.Top);
            }
        }

        private void Check(Control parent, string place, List<string> problems)
        {
            List<Control> shown = new List<Control>();
            foreach (Control child in parent.Controls)
            {
                // Visible também é falso quando o pai está escondido; aqui a janela está aberta.
                if (!child.Visible) continue;
                foreach (Control other in shown)
                    if (other.Bounds.IntersectsWith(child.Bounds)) problems.Add(place + ": \"" + Title(child) + "\" fica por cima de \"" + Title(other) + "\"");
                // O Windows corta a janela no tamanho do monitor; vale o tamanho para o qual ela foi desenhada.
                Rectangle room = parent is WizardForm ? new Rectangle(0, 0, S(WindowWidth), S(WindowHeight)) : parent.ClientRectangle;
                if (!room.Contains(child.Bounds)) problems.Add(place + ": \"" + Title(child) + "\" sai da área " + room + ", está em " + child.Bounds);
                IFits fits = child as IFits;
                if (fits != null && !fits.Fits()) problems.Add(place + ": o texto \"" + Title(child) + "\" não cabe");
                shown.Add(child);
                if (child.HasChildren) Check(child, place, problems);
            }
        }

        private static string Title(Control control) { return control.Text.Length > 0 ? control.Text : control.AccessibleName ?? control.GetType().Name; }

        /// <summary>
        /// /CONFERIR=arquivo.txt [/FOTOS=pasta] confere as telas nos três idiomas e em quatro escalas.
        /// Devolve o código de saída: 0 sem problemas, 3 com problemas.
        /// </summary>
        public static int InspectAll(string report, string folder, Dictionary<string, Func<WizardForm>> windows)
        {
            List<string> problems = new List<string>();
            int count = 0;
            foreach (float size in new float[] { 1f, 1.25f, 1.5f, 2f })
                for (int language = 0; language < 3; language++)
                    foreach (KeyValuePair<string, Func<WizardForm>> window in windows)
                    {
                        ForcedScale = size;
                        Language.Current = language;
                        using (WizardForm form = window.Value())
                        {
                            bool photo = folder.Length > 0 && ((size == 1.5f && language == 0) || (size == 1f && language == 2));
                            form.Inspect(window.Key + "-" + new string[] { "pt", "en", "es" }[language] + "-" + (size * 100) + "%", photo ? folder : "", problems);
                            count += form.PageCount + 1;
                        }
                    }
            File.WriteAllText(report, count + " telas conferidas, " + problems.Count + " problemas" + Environment.NewLine + String.Join(Environment.NewLine, problems.ToArray()) + Environment.NewLine);
            return problems.Count == 0 ? 0 : 3;
        }
    }

    /// <summary>Aviso no mesmo visual da janela.</summary>
    internal sealed class Notice : Form
    {
        public Notice(string text, bool retry)
        {
            float unit = Theme.Scale;
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterParent;
            ShowInTaskbar = false;
            Text = "Edit Master";
            BackColor = Theme.Card;
            int width = (int)(460 * unit), pad = (int)(28 * unit), high = (int)(42 * unit);
            Words words = new Words { Text = text, ForeColor = Theme.Text, Font = Theme.Ui(10.5f, false) };
            words.Bounds = new Rectangle(pad, pad, width - 2 * pad, Draw.Measure(text, words.Font, width - 2 * pad).Height);
            ClientSize = new Size(width, words.Bottom + pad + high + pad);
            int button = (int)(140 * unit), y = words.Bottom + pad;
            FlatActionButton accept = new FlatActionButton(retry ? Language.T("REPETIR", "RETRY", "REINTENTAR") : "OK", true) { Bounds = new Rectangle(width - pad - button, y, button, high), DialogResult = retry ? DialogResult.Retry : DialogResult.OK };
            Controls.Add(words); Controls.Add(accept);
            AcceptButton = accept;
            if (retry)
            {
                FlatActionButton cancel = new FlatActionButton(Language.T("CANCELAR", "CANCEL", "CANCELAR"), false) { Bounds = new Rectangle(width - pad - 2 * button - (int)(10 * unit), y, button, high), DialogResult = DialogResult.Cancel };
                Controls.Add(cancel);
                CancelButton = cancel;
            }
            else CancelButton = accept;
            System.Media.SystemSounds.Asterisk.Play();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            using (Pen pen = new Pen(Theme.Orange, 2)) e.Graphics.DrawRectangle(pen, 1, 1, Width - 2, Height - 2);
        }
    }

    /// <summary>O que está instalado neste computador.</summary>
    internal sealed class Installation
    {
        public const string AppExe = "edit-master.exe";
        public const string AppFolder = "Edit Master";
        public const string UninstallKey = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Edit Master";

        /// <summary>Onde o pacote NSIS guarda a pasta da última instalação.</summary>
        public const string ProductKey = @"SOFTWARE\editmaster\Edit Master";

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

        /// <summary>Devolve a pasta final ou null quando o caminho não serve.</summary>
        public static string Normalize(string typed)
        {
            try
            {
                string path = Path.GetFullPath(Environment.ExpandEnvironmentVariables(typed.Trim().Trim('"')));
                if (path.Length < 3 || path[1] != ':' || path.Length > 180 || path.IndexOf('/') >= 0) return null;
                if (new DriveInfo(path.Substring(0, 1)).DriveType != DriveType.Fixed) return null;
                path = path.TrimEnd('\\');
                // Sempre uma pasta própria: a desinstalação nunca encosta em arquivos de outros programas.
                if (!String.Equals(Path.GetFileName(path), AppFolder, StringComparison.OrdinalIgnoreCase))
                    path = Path.Combine(path + "\\", AppFolder);
                string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
                return path.StartsWith(windows + "\\", StringComparison.OrdinalIgnoreCase) ? null : path;
            }
            catch { return null; }
        }

        /// <summary>
        /// O instalador roda como administrador. Pelo Explorer o editor abre com a permissão normal da
        /// pessoa; elevado, o Windows bloquearia arrastar arquivos para ele.
        /// </summary>
        public static void Open(string folder)
        {
            string explorer = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
            Process.Start(new ProcessStartInfo(explorer, "\"" + Path.Combine(folder, AppExe) + "\"") { UseShellExecute = false });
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

        [DllImport("user32.dll")] private static extern bool SystemParametersInfo(uint action, uint size, out int value, uint change);

        /// <summary>A pessoa deixou as animações do Windows ligadas?</summary>
        public static bool AnimationsEnabled()
        {
            int on;
            try { return !SystemParametersInfo(0x1042, 0, out on, 0) || on != 0; } catch { return true; }
        }

        [DllImport("dwmapi.dll")] private static extern int DwmFlush();
        [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr window);
        [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr window, IntPtr dc);
        [DllImport("gdi32.dll")] private static extern int GetDeviceCaps(IntPtr dc, int what);

        /// <summary>Espera o Windows terminar de montar a tela. Falso quando ele não oferece isso.</summary>
        public static bool WaitRefresh() { try { return DwmFlush() == 0; } catch { return false; } }

        [DllImport("winmm.dll")] private static extern uint timeBeginPeriod(uint milliseconds);
        [DllImport("winmm.dll")] private static extern uint timeEndPeriod(uint milliseconds);
        /// <summary>Relógio de 1 ms em vez de 15, só enquanto a cena anima.</summary>
        public static void FineClock(bool on) { try { if (on) timeBeginPeriod(1); else timeEndPeriod(1); } catch (EntryPointNotFoundException) { } catch (DllNotFoundException) { } }

        /// <summary>Atualizações por segundo do monitor.</summary>
        public static int RefreshRate(IntPtr window)
        {
            IntPtr screen = GetDC(window);
            int rate = screen == IntPtr.Zero ? 0 : GetDeviceCaps(screen, 116);
            if (screen != IntPtr.Zero) ReleaseDC(window, screen);
            return rate < 24 || rate > 1000 ? 60 : rate;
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
