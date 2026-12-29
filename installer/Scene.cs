// O desenho animado ao lado das janelas do instalador e do desinstalador: a marca, um monitor e
// uma timeline em miniatura. Tudo é feito com formas, sem arquivos de imagem.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace EditMaster
{
    /// <summary>Relógio e curvas usados por todas as animações.</summary>
    internal static class Motion
    {
        private static readonly Stopwatch watch = Stopwatch.StartNew();
        /// <summary>Segue a opção "Efeitos de animação" do Windows.</summary>
        public static bool Enabled = NativeMethods.AnimationsEnabled();

        public static double Now { get { return watch.Elapsed.TotalSeconds; } }
        public static float Clamp(double value) { return (float)Math.Max(0, Math.Min(1, value)); }
        public static float Out(double k) { k = Clamp(k); return (float)(1 - Math.Pow(1 - k, 3)); }
        public static float Smooth(double k) { k = Clamp(k); return (float)(k * k * (3 - 2 * k)); }

        /// <summary>Passa um pouco do ponto e volta.</summary>
        public static float Back(double k)
        {
            k = Clamp(k);
            double t = k - 1;
            return (float)(1 + 2.4 * t * t * t + 1.4 * t * t);
        }

        /// <summary>Chega perto do alvo no mesmo ritmo em computadores rápidos e lentos.</summary>
        public static double Approach(double from, double to, double speed, double seconds)
        {
            if (!Enabled || Math.Abs(to - from) < 0.0005) return to;
            return from + (to - from) * (1 - Math.Exp(-speed * seconds));
        }

        public static Color Mix(Color from, Color to, double share)
        {
            float k = Clamp(share);
            return Color.FromArgb((int)(from.R + (to.R - from.R) * k), (int)(from.G + (to.G - from.G) * k), (int)(from.B + (to.B - from.B) * k));
        }

        public static Color Fade(Color color, double alpha) { return Color.FromArgb((int)(color.A * Clamp(alpha)), color.R, color.G, color.B); }
    }

    internal enum Mood { Waiting, Working, Done, Failed }

    /// <summary>Um pedaço da timeline em miniatura.</summary>
    internal sealed class SceneClip
    {
        public string Name = "";
        public readonly Color Tint;
        public readonly int Row;
        public readonly float From, To;
        /// <summary>A pessoa quer esta parte?</summary>
        public bool Wanted = true;
        public double Shown, Fallen;
        /// <summary>O desenho pronto: apagado e aceso. Só é refeito quando o nome muda.</summary>
        public Bitmap Dim, Lit;
        public string Drawn;

        public SceneClip(Color tint, int row, float from, float to)
        {
            Tint = tint; Row = row; From = from; To = to;
        }
    }

    /// <summary>
    /// A cena tem a sua própria linha de execução e a sua própria imagem na memória. A janela pode
    /// estar trocando de tela, ou o disco ocupado com a instalação, e ela continua no mesmo ritmo.
    /// Tudo que não muda é desenhado uma vez só; cada quadro apenas copia.
    /// </summary>
    internal sealed class Scene : Control
    {
        private struct Spark { public double X, Y, Vx, Vy, Turn, Spin, Life; public Color Tint; public float Size; }

        private static readonly Color Ink = Color.FromArgb(14, 12, 10);
        private const float Lower = 28;
        private static readonly RectangleF Screen_ = new RectangleF(34, 214, 232, 131);
        private const float Left_ = 29, Wide = 242, Bench = 384, Row = 36;

        private readonly object gate = new object();
        private readonly List<Spark> sparks = new List<Spark>();
        private readonly Random random = new Random(7);
        private readonly bool removing;
        private readonly Font clipFont = new Font("Segoe UI", 11, FontStyle.Bold, GraphicsUnit.Pixel);
        private readonly StringFormat clipText = new StringFormat(StringFormatFlags.NoWrap) { LineAlignment = StringAlignment.Center, Trimming = StringTrimming.None };
        private double born;
        private Surface surface;
        private Bitmap backdrop, still, largeGlow, smallGlow, brand, asleep, name, shell, bench;
        private double last, sun, playhead, moodSince;
        private double share, wanted;
        private Mood mood = Mood.Waiting;
        public readonly List<SceneClip> Clips = new List<SceneClip>();

        // ---- Ritmo --------------------------------------------------------------------------
        private Thread worker;
        private volatile bool running, hidden;
        private Action beat;
        private double cost, period = 1 / 60.0;
        private int every = 1, heavy;
        private bool simple, clocked;
        private int late;
        private double tick;

        public Scene(bool removing)
        {
            this.removing = removing;
            TabStop = false;
            AccessibleRole = AccessibleRole.Graphic;
            AccessibleName = "Edit Master";
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.Opaque, true);
            SetStyle(ControlStyles.Selectable, false);
            born = last = Motion.Now;
            sun = removing ? 0.85 : 0.35;
        }

        /// <summary>Janela minimizada: ninguém vê, então nada é desenhado.</summary>
        public bool Hidden { set { hidden = value; } }

        /// <summary>Começa a animar. <paramref name="everyFrame"/> é chamado a cada quadro, nesta linha de execução.</summary>
        public void Start(Action everyFrame)
        {
            if (worker != null) return;
            beat = everyFrame;
            born = last = Motion.Now;
            period = 1.0 / NativeMethods.RefreshRate(Handle);
            running = true;
            NativeMethods.FineClock(true);
            IntPtr window = Handle;
            worker = new Thread(delegate() { Live(window); }) { IsBackground = true, Priority = ThreadPriority.AboveNormal, Name = "Cena" };
            worker.Start();
        }

        public void Stop()
        {
            if (running) NativeMethods.FineClock(false);
            running = false;
            if (worker != null && worker != Thread.CurrentThread) worker.Join(1000);
            worker = null;
        }

        private void Live(IntPtr window)
        {
            while (running)
            {
                if (hidden) { Thread.Sleep(60); lock (gate) last = Motion.Now; beat(); continue; }
                if (Motion.Enabled) for (int i = 0; i < every && running; i++) NextRefresh();
                else Thread.Sleep(40);
                if (!running) return;
                double start = Motion.Now, spent;
                try
                {
                    lock (gate)
                    {
                        Step();
                        Draw_();
                        spent = Motion.Now - start;
                        surface.Show(window);
                        if (stamps != null) { stamps.Add(Motion.Now); work += spent; showing += Motion.Now - start - spent; }
                    }
                }
                catch (Exception problem) { Tools.Log("Cena: " + problem.Message); return; }
                Pace(spent);
                beat();
            }
        }

        /// <summary>
        /// Espera a tela ser atualizada, para nunca mostrar meio quadro nem pular um. Em alguns computadores
        /// (duas placas, acesso remoto, tela desenhada pelo processador) o Windows segura essa espera por duas
        /// ou três atualizações, e a cena travava com o desenho pronto. Aí quem marca o ritmo é o relógio.
        /// </summary>
        private void NextRefresh()
        {
            double start = Motion.Now;
            if (!clocked)
            {
                if (NativeMethods.WaitRefresh())
                {
                    double waited = Motion.Now - start;
                    if (waited > 0.001)
                    {
                        late = waited > period * 1.5 ? late + 1 : Math.Max(0, late - 1);
                        if (late >= 6) { clocked = true; tick = Motion.Now; }
                        return;
                    }
                }
            }
            tick = Math.Max(tick + period, Motion.Now - period);
            for (double left = tick - Motion.Now; left > 0.0005; left = tick - Motion.Now) Thread.Sleep(Math.Max(1, (int)(left * 1000)));
        }

        /// <summary>
        /// Um ritmo menor e constante parece mais fluido que um maior que falha. Num computador que não
        /// acompanha, a cena primeiro fica mais simples e só depois passa a pular atualizações, sempre as mesmas.
        /// </summary>
        private void Pace(double spent)
        {
            cost = cost == 0 ? spent : cost * 0.92 + spent * 0.08;
            heavy = cost > period * every * 0.6 ? heavy + 1 : 0;
            if (heavy < 24) return;
            heavy = 0;
            if (period * every < 1 / 70.0) every++;
            else if (!simple) simple = true;
            else if (period * every < 1 / 24.0) every++;
        }

        // ---- Medida de fluidez, usada pelo teste --------------------------------------------
        private List<double> stamps;
        private double work, showing;
        public void Watch() { lock (gate) { work = showing = 0; stamps = new List<double>(); } }

        /// <summary>Quadros por segundo, custo do desenho e intervalo entre quadros, em milissegundos.</summary>
        public double[] Measured()
        {
            List<double> seen;
            double total, shown;
            lock (gate) { seen = stamps; stamps = null; total = work; shown = showing; }
            if (seen == null || seen.Count < 10) return null;
            List<double> gaps = new List<double>();
            for (int i = 1; i < seen.Count; i++) gaps.Add((seen[i] - seen[i - 1]) * 1000);
            gaps.Sort();
            return new double[] { (seen.Count - 1) / (seen[seen.Count - 1] - seen[0]), total * 1000 / seen.Count, gaps[gaps.Count / 2], gaps[(int)(gaps.Count * 0.95)], gaps[gaps.Count - 1], shown * 1000 / seen.Count, every, clocked ? 1 : 0 };
        }

        /// <summary>De 0 a 1. A cena vai até lá suavemente.</summary>
        public double Progress { get { return wanted; } set { wanted = Math.Max(0, Math.Min(1, value)); } }

        public Mood Mood
        {
            get { return mood; }
            set
            {
                lock (gate) Change(value);
            }
        }

        private void Change(Mood value)
        {
            if (mood == value) return;
            mood = value;
            moodSince = Motion.Now;
            if (value == Mood.Working) { share = wanted = 0; foreach (SceneClip clip in Clips) clip.Fallen = 0; }
            if (value == Mood.Failed) foreach (SceneClip clip in Clips) { clip.Shown = clip.Fallen > 0 ? 0 : clip.Shown; clip.Fallen = 0; }
            if (value == Mood.Done && !removing && Motion.Enabled) Burst();
        }

        private void Step()
        {
            double now = Motion.Now, step = Math.Min(0.1, now - last);
            last = now;
            share = Motion.Approach(share, wanted, 4, step);
            double goal;
            if (removing) goal = mood == Mood.Working ? 0.85 * (1 - share) : mood == Mood.Done ? 0 : 0.85;
            else goal = mood == Mood.Working ? 0.08 + 0.92 * share : mood == Mood.Done ? 1 : mood == Mood.Failed ? 0.1 : 0.5 + 0.18 * Math.Sin(now * 0.5);
            sun = Motion.Approach(sun, goal, 3, step);
            double head;
            if (mood == Mood.Working) head = removing ? 1 - share : share;
            else if (removing && mood == Mood.Done) head = 0;
            else head = Motion.Enabled ? ((now - born) / 7) % 1 : 0.4;
            // De volta ao começo é um salto, como numa timeline de verdade.
            playhead = mood == Mood.Waiting || mood == Mood.Done ? head : Motion.Approach(playhead, head, 9, step);
            for (int i = 0; i < Clips.Count; i++)
            {
                SceneClip clip = Clips[i];
                bool there = now - born > 0.7 + i * 0.12 || !Motion.Enabled;
                clip.Shown = Motion.Approach(clip.Shown, there && clip.Wanted ? 1 : 0, 9, step);
                if (!removing) continue;
                bool cut = mood == Mood.Done || (mood == Mood.Working && playhead <= clip.From + 0.02);
                if (cut) clip.Fallen = Motion.Enabled ? Math.Min(1, clip.Fallen + step * 1.6) : 1;
            }
            for (int i = sparks.Count - 1; i >= 0; i--)
            {
                Spark spark = sparks[i];
                spark.Life -= step / 3.2;
                if (spark.Life <= 0) { sparks.RemoveAt(i); continue; }
                spark.Vy += 260 * step; spark.Vx *= 1 - 0.7 * step; spark.Vy *= 1 - 0.7 * step;
                spark.X += spark.Vx * step; spark.Y += spark.Vy * step; spark.Turn += spark.Spin * step;
                sparks[i] = spark;
            }
        }

        private void Burst()
        {
            Color[] tints = { Theme.Orange, Color.FromArgb(255, 196, 92), Color.FromArgb(64, 190, 175), Color.FromArgb(150, 118, 232), Color.White };
            for (int i = 0; i < 90; i++)
            {
                double angle = -Math.PI / 2 + (random.NextDouble() - 0.5) * 2.4, force = 160 + random.NextDouble() * 260;
                sparks.Add(new Spark { X = 150, Y = 130, Vx = Math.Cos(angle) * force, Vy = Math.Sin(angle) * force, Turn = random.NextDouble() * 360, Spin = (random.NextDouble() - 0.5) * 720, Life = 0.7 + random.NextDouble() * 0.3, Tint = tints[i % tints.Length], Size = 4 + (float)random.NextDouble() * 5 });
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                Stop();
                lock (gate)
                {
                    Forget();
                    clipFont.Dispose(); clipText.Dispose();
                    if (surface != null) surface.Dispose();
                    surface = null;
                }
            }
            base.Dispose(disposing);
        }

        private void Forget()
        {
            foreach (Bitmap picture in new Bitmap[] { backdrop, still, largeGlow, smallGlow, brand, asleep, name, shell, bench }) if (picture != null) picture.Dispose();
            foreach (SceneClip clip in Clips) { if (clip.Dim != null) clip.Dim.Dispose(); if (clip.Lit != null) clip.Lit.Dispose(); clip.Dim = clip.Lit = null; clip.Drawn = null; }
        }

        /// <summary>O Windows pede a imagem de novo ao descobrir a janela; vai a última que ficou pronta.</summary>
        protected override void OnPaint(PaintEventArgs e)
        {
            lock (gate)
            {
                if (surface == null) Draw_();
                e.Graphics.CompositingMode = CompositingMode.SourceCopy;
                e.Graphics.DrawImage(surface.Picture, new Rectangle(0, 0, surface.Width, surface.Height), 0, 0, surface.Width, surface.Height, GraphicsUnit.Pixel);
            }
        }

        private void Draw_()
        {
            if (surface == null || surface.Width != Math.Max(1, Width) || surface.Height != Math.Max(1, Height)) Prepare();
            Graphics g = surface.Canvas;
            double now = Motion.Enabled ? Motion.Now - born : 20;
            g.ResetTransform();
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.SmoothingMode = SmoothingMode.None;
            g.CompositingMode = CompositingMode.SourceCopy;
            Put(g, simple ? still : backdrop, 0, 0, 1);
            g.CompositingMode = CompositingMode.SourceOver;
            if (!simple)
            {
                Put(g, largeGlow, Px(150 + 70 * Math.Sin(now * 0.45) - 190), Px(110 + 34 * Math.Cos(now * 0.6) - 190), 1);
                Put(g, smallGlow, Px(170 + 90 * Math.Cos(now * 0.32) - 150), Px(520 + 30 * Math.Sin(now * 0.5) - 150), 1);
            }
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Place(g);
            DrawMonitor(g, now);
            DrawTimeline(g, now);
            DrawBrand(g, now);
            DrawSparks(g);
        }

        private static float Px(double value) { return (float)Math.Round(value * Theme.Scale); }
        /// <summary>Volta a contar em pixels de desenho.</summary>
        private static void Place(Graphics g) { g.ResetTransform(); g.ScaleTransform(Theme.Scale, Theme.Scale); g.TranslateTransform(0, Lower); }

        /// <summary>Copia um desenho pronto. A posição é em pixels reais.</summary>
        private static void Put(Graphics g, Bitmap picture, float x, float y, float alpha)
        {
            if (alpha <= 0.004f) return;
            GraphicsState saved = g.Save();
            g.ResetTransform();
            if (alpha >= 0.996f) g.DrawImage(picture, new RectangleF(x, y, picture.Width, picture.Height), new RectangleF(0, 0, picture.Width, picture.Height), GraphicsUnit.Pixel);
            else
                using (ImageAttributes veil = new ImageAttributes())
                {
                    veil.SetColorMatrix(new ColorMatrix { Matrix33 = alpha });
                    g.DrawImage(picture, new Rectangle((int)Math.Round(x), (int)Math.Round(y), picture.Width, picture.Height), 0, 0, picture.Width, picture.Height, GraphicsUnit.Pixel, veil);
                }
            g.Restore(saved);
        }

        private delegate void Paint_(Graphics g);

        /// <summary>Desenha uma vez, já no tamanho da tela. Largura e altura em pixels de desenho.</summary>
        private static Bitmap Ready(float width, float height, Paint_ paint)
        {
            float unit = Theme.Scale;
            Bitmap picture = new Bitmap(Math.Max(1, (int)Math.Ceiling(width * unit)), Math.Max(1, (int)Math.Ceiling(height * unit)), PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(picture))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                g.ScaleTransform(unit, unit);
                paint(g);
            }
            return picture;
        }

        private void Prepare()
        {
            Forget();
            if (surface != null) surface.Dispose();
            surface = new Surface(Math.Max(1, Width), Math.Max(1, Height));
            float unit = Theme.Scale, width = Width / unit, height = Height / unit;
            largeGlow = Ready(380, 380, delegate(Graphics g) { Glow(g, 380); });
            smallGlow = Ready(300, 300, delegate(Graphics g) { Glow(g, 300); });
            backdrop = Ready(width, height, delegate(Graphics g)
            {
                using (LinearGradientBrush brush = new LinearGradientBrush(new RectangleF(0, -1, width, height + 2), Color.FromArgb(38, 22, 10), Color.FromArgb(11, 11, 12), 90f)) g.FillRectangle(brush, -1, -1, width + 2, height + 2);
                using (Pen edge = new Pen(Color.FromArgb(44, 38, 32), 1 / unit)) g.DrawLine(edge, width - 1 / unit, 0, width - 1 / unit, height);
            });
            still = backdrop.Clone(new Rectangle(0, 0, backdrop.Width, backdrop.Height), PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(still)) { Put(g, largeGlow, Px(-40), Px(-80), 1); Put(g, smallGlow, Px(60), Px(380), 1); }
            brand = Ready(110, 110, delegate(Graphics g) { g.TranslateTransform(55, 55); Brand(g, 88, 9, false); });
            asleep = Ready(110, 110, delegate(Graphics g) { g.TranslateTransform(55, 55); Brand(g, 88, 9, true); });
            name = Ready(300, 44, delegate(Graphics g)
            {
                using (Font font = new Font("Segoe UI", 25, FontStyle.Bold, GraphicsUnit.Pixel))
                using (StringFormat centre = new StringFormat { Alignment = StringAlignment.Center }) g.DrawString("Edit Master", font, Brushes.White, new RectangleF(0, 0, 300, 44), centre);
            });
            // A moldura cobre os cantos: recortar a imagem num formato arredondado custaria muito mais.
            shell = Ready(Screen_.Width + 14, Screen_.Height + 14, delegate(Graphics g)
            {
                RectangleF inside = new RectangleF(7, 7, Screen_.Width, Screen_.Height), outside = new RectangleF(2, 2, Screen_.Width + 10, Screen_.Height + 10);
                using (GraphicsPath edge = Theme.Rounded(outside, 11))
                using (GraphicsPath ring = new GraphicsPath(FillMode.Alternate))
                using (GraphicsPath hole = Theme.Rounded(inside, 7))
                using (SolidBrush brush = new SolidBrush(Color.FromArgb(6, 6, 7)))
                using (Pen pen = new Pen(Color.FromArgb(66, 60, 54)))
                {
                    ring.AddPath(edge, false); ring.AddPath(hole, false);
                    g.FillPath(brush, ring); g.DrawPath(pen, edge);
                }
            });
            bench = Ready(300, 130, delegate(Graphics g) { g.TranslateTransform(0, 16 - Bench); Lanes(g, 1); });
        }

        private static void Glow(Graphics g, float side)
        {
            using (GraphicsPath circle = new GraphicsPath())
            {
                circle.AddEllipse(0, 0, side, side);
                using (PathGradientBrush brush = new PathGradientBrush(circle))
                {
                    brush.CenterColor = Color.FromArgb(74, 255, 122, 0);
                    brush.SurroundColors = new Color[] { Color.FromArgb(0, 255, 122, 0) };
                    brush.Blend = new Blend(5) { Positions = new float[] { 0, 0.25f, 0.5f, 0.75f, 1 }, Factors = new float[] { 0, 0.07f, 0.27f, 0.58f, 1 } };
                    g.FillPath(brush, circle);
                }
            }
        }

        private void DrawBrand(Graphics g, double now)
        {
            double hop = mood == Mood.Done ? Motion.Now - moodSince : 9;
            float lift = Motion.Enabled ? (float)(3 * Math.Sin(now * 1.5) - (hop < 0.7 ? 26 * Math.Sin(Math.PI * hop / 0.7) : 0)) : 0;
            float tilt = mood == Mood.Failed && Motion.Enabled ? (float)(Math.Sin((Motion.Now - moodSince) * 34) * 7 * Math.Max(0, 1 - (Motion.Now - moodSince) / 0.7)) : 0;
            GraphicsState saved = g.Save();
            g.TranslateTransform(150, 92 + lift);
            if (tilt != 0) g.RotateTransform(tilt);
            bool dim = removing && mood == Mood.Done;
            if (now < 1.3) Brand(g, 88, now, dim);
            else
            {
                // Meio pixel de cada vez: sem isto o balanço lento anda aos degraus.
                g.InterpolationMode = InterpolationMode.Bilinear;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                Bitmap picture = dim ? asleep : brand;
                g.DrawImage(picture, new RectangleF(-55, -55, picture.Width / Theme.Scale, picture.Height / Theme.Scale), new RectangleF(0, 0, picture.Width, picture.Height), GraphicsUnit.Pixel);
            }
            g.Restore(saved);
            float ink = Motion.Out((now - 0.75) / 0.5);
            Put(g, name, 0, Px(Lower + 148 + 10 * (1 - ink)), ink);
        }

        /// <summary>A marca E.M, montada peça por peça. A origem é o centro.</summary>
        public static void Brand(Graphics g, float size, double t, bool asleep)
        {
            GraphicsState saved = g.Save();
            float grow = Motion.Back(t / 0.45);
            if (grow <= 0.01f) { g.Restore(saved); return; }
            g.ScaleTransform(size / 256f * grow, size / 256f * grow);
            Color orange = asleep ? Color.FromArgb(120, 104, 90) : Theme.Orange;
            using (GraphicsPath frame = Theme.Rounded(new RectangleF(-118, -118, 236, 236), 42))
            using (SolidBrush brush = new SolidBrush(orange)) g.FillPath(brush, frame);
            using (GraphicsPath inside = Theme.Rounded(new RectangleF(-108, -108, 216, 216), 33))
            using (SolidBrush brush = new SolidBrush(Ink))
            {
                g.FillPath(brush, inside);
                g.SetClip(inside, CombineMode.Intersect);
            }
            float slide = Motion.Out((t - 0.22) / 0.42), drop = Motion.Back((t - 0.38) / 0.5), dot = Motion.Back((t - 0.85) / 0.3);
            using (SolidBrush white = new SolidBrush(Color.FromArgb(250, 250, 250)))
            {
                // E e M com a mesma altura e o mesmo peso; o quadrado laranja é um quadrado de verdade.
                float x = -91 - 130 * (1 - slide);
                g.FillPolygon(white, new PointF[] { new PointF(x, -42), new PointF(x + 66, -42), new PointF(x + 66, -22), new PointF(x + 26, -22), new PointF(x + 26, -10), new PointF(x + 61, -10),
                    new PointF(x + 61, 10), new PointF(x + 26, 10), new PointF(x + 26, 22), new PointF(x + 66, 22), new PointF(x + 66, 42), new PointF(x, 42) });
                g.FillEllipse(white, -12 - 8 * dot, 34 - 8 * dot, 16 * dot, 16 * dot);
            }
            g.TranslateTransform(0, -260 * (1 - drop));
            using (GraphicsPath tile = Theme.Rounded(new RectangleF(3, -46, 92, 92), 16))
            using (SolidBrush brush = new SolidBrush(orange)) g.FillPath(brush, tile);
            using (SolidBrush brush = new SolidBrush(Ink)) g.FillPolygon(brush, Letter(14, -31, 70, 62));
            g.Restore(saved);
        }

        private static PointF[] Letter(float x, float y, float w, float h)
        {
            float t = w * .27f;
            return new PointF[] {
                new PointF(x, y + h), new PointF(x, y), new PointF(x + t * 1.1f, y), new PointF(x + w / 2, y + h * .44f),
                new PointF(x + w - t * 1.1f, y), new PointF(x + w, y), new PointF(x + w, y + h), new PointF(x + w - t, y + h),
                new PointF(x + w - t, y + h * .48f), new PointF(x + w / 2, y + h * .95f), new PointF(x + t, y + h * .48f), new PointF(x + t, y + h) };
        }

        /// <summary>O nascer do sol acompanha a instalação; o pôr do sol, a desinstalação.</summary>
        private void DrawMonitor(Graphics g, double now)
        {
            float open = Motion.Out((now - 0.35) / 0.6);
            if (open <= 0) return;
            RectangleF area = new RectangleF(Screen_.X, Screen_.Y + 24 * (1 - open), Screen_.Width, Screen_.Height);
            GraphicsState saved = g.Save();
            g.SetClip(area, CombineMode.Intersect);
            double day = sun;
            Color high = Motion.Mix(Color.FromArgb(13, 14, 34), Color.FromArgb(58, 78, 132), day), low = Motion.Mix(Color.FromArgb(34, 24, 48), Color.FromArgb(255, 150, 70), day);
            using (LinearGradientBrush sky = new LinearGradientBrush(new RectangleF(area.X, area.Y - 1, area.Width, area.Height + 2), Motion.Fade(high, open), Motion.Fade(low, open), 90f)) g.FillRectangle(sky, area);
            float night = Motion.Clamp(1 - day * 2.2) * open;
            if (night > 0.02f)
                for (int i = 0; i < (simple ? 10 : 26); i++)
                {
                    float x = area.X + (i * 83 % 229) + 2, y = area.Y + (i * 47 % 78) + 3, twinkle = 0.55f + 0.45f * (float)Math.Sin(now * 2 + i * 1.7), side = 1.2f + i % 3 * 0.5f;
                    using (SolidBrush star = new SolidBrush(Motion.Fade(Color.White, night * twinkle))) g.FillEllipse(star, x, y, side, side);
                }
            float sunX = area.X + 146, sunY = area.Y + 128 - 86 * (float)day;
            for (int ring = 3; ring >= 0; ring--)
                using (SolidBrush brush = new SolidBrush(Motion.Fade(ring == 0 ? Color.FromArgb(255, 232, 178) : Color.FromArgb(255, 176, 84), open * (ring == 0 ? 1 : 0.13))))
                    g.FillEllipse(brush, sunX - 15 - ring * 9, sunY - 15 - ring * 9, 30 + ring * 18, 30 + ring * 18);
            Hills(g, area, 82, 24, now * 5, Motion.Fade(Motion.Mix(Color.FromArgb(24, 21, 44), Color.FromArgb(118, 72, 92), day), open));
            Hills(g, area, 100, 17, now * 11 + 90, Motion.Fade(Motion.Mix(Color.FromArgb(14, 13, 27), Color.FromArgb(58, 38, 56), day), open));
            g.Restore(saved);
            Put(g, shell, Px(area.X - 7), Px(Lower + area.Y - 7), open);
        }

        private static void Hills(Graphics g, RectangleF area, float height, float wave, double move, Color color)
        {
            List<PointF> line = new List<PointF>();
            line.Add(new PointF(area.X - 2, area.Bottom + 2));
            for (float x = -2; x <= area.Width + 6; x += 6)
            {
                double at = (x + move) * 0.026;
                line.Add(new PointF(area.X + x, area.Y + height - wave * (float)(0.62 * Math.Sin(at) + 0.38 * Math.Sin(at * 2.3 + 1.1))));
            }
            line.Add(new PointF(area.Right + 6, area.Bottom + 2));
            using (SolidBrush brush = new SolidBrush(color)) g.FillPolygon(brush, line.ToArray());
        }

        private static void Lanes(Graphics g, float open)
        {
            for (int i = 0; i <= 12; i++)
                using (Pen pen = new Pen(Motion.Fade(Color.FromArgb(120, 112, 104), open * (i % 3 == 0 ? 0.9 : 0.45)))) g.DrawLine(pen, Left_ + Wide * i / 12, Bench - 14, Left_ + Wide * i / 12, Bench - (i % 3 == 0 ? 6 : 9));
            for (int i = 0; i < 3; i++)
                using (GraphicsPath lane = Theme.Rounded(new RectangleF(Left_, Bench + i * Row, Wide * open, Row - 6), 6))
                using (SolidBrush brush = new SolidBrush(Color.FromArgb(70, 0, 0, 0))) g.FillPath(brush, lane);
        }

        private void DrawTimeline(Graphics g, double now)
        {
            float open = Motion.Out((now - 0.5) / 0.6);
            if (open <= 0) return;
            const float left = Left_, width = Wide, top = Bench, row = Row;
            if (open < 1) Lanes(g, open); else Put(g, bench, 0, Px(Lower + Bench - 16), 1);

            bool filling = mood == Mood.Working && !removing;
            foreach (SceneClip clip in Clips)
            {
                float shown = Motion.Clamp(clip.Shown), gone = Motion.Clamp(clip.Fallen);
                if (shown < 0.02f || gone >= 1) continue;
                RectangleF area = new RectangleF(left + width * clip.From, top + clip.Row * row, width * (clip.To - clip.From) - 3, row - 6);
                if (gone > 0)
                {
                    GraphicsState saved = g.Save();
                    g.TranslateTransform(area.X + area.Width / 2, area.Y + area.Height / 2 + 120 * gone * gone);
                    g.RotateTransform(gone * (clip.Row % 2 == 0 ? 34 : -28));
                    DrawClip(g, clip, new RectangleF(-area.Width / 2, -area.Height / 2, area.Width, area.Height), shown * (1 - gone), 1);
                    g.Restore(saved);
                    continue;
                }
                string label = clip.Name;
                if (clip.Drawn != label)
                {
                    SceneClip one = clip;
                    RectangleF box = new RectangleF(1, 1, area.Width, area.Height);
                    if (clip.Dim != null) { clip.Dim.Dispose(); clip.Lit.Dispose(); }
                    clip.Dim = Ready(area.Width + 2, area.Height + 2, delegate(Graphics to) { DrawClip(to, one, box, 1, 0.24f); });
                    clip.Lit = Ready(area.Width + 2, area.Height + 2, delegate(Graphics to) { DrawClip(to, one, box, 1, 1); });
                    clip.Drawn = label;
                }
                float x = Px(area.X - 1), y = Px(Lower + area.Y - 1 - 22 * (1 - shown));
                Put(g, filling ? clip.Dim : clip.Lit, x, y, shown);
                if (!filling) continue;
                float done = Motion.Clamp((playhead - clip.From) / (clip.To - clip.From)) * clip.Lit.Width;
                if (done < 1) continue;
                GraphicsState before = g.Save();
                g.ResetTransform();
                g.SetClip(new RectangleF(x, y, done, clip.Lit.Height), CombineMode.Replace);
                Put(g, clip.Lit, x, y, shown);
                g.Restore(before);
            }

            float headX = left + width * Motion.Clamp(playhead);
            using (Pen pen = new Pen(Motion.Fade(Color.White, open), 1.6f)) g.DrawLine(pen, headX, top - 10, headX, top + row * 3 - 2);
            using (SolidBrush brush = new SolidBrush(Motion.Fade(Color.White, open)))
                g.FillPolygon(brush, new PointF[] { new PointF(headX - 6, top - 18), new PointF(headX + 6, top - 18), new PointF(headX + 6, top - 12), new PointF(headX, top - 6), new PointF(headX - 6, top - 12) });
        }

        /// <summary>Um pedaço da timeline. <paramref name="light"/> é a força da cor de fundo.</summary>
        private void DrawClip(Graphics g, SceneClip clip, RectangleF box, float ink, float light)
        {
            using (GraphicsPath shape = Theme.Rounded(box, 6))
            {
                using (SolidBrush brush = new SolidBrush(Motion.Fade(clip.Tint, ink * light))) g.FillPath(brush, shape);
                if (clip.Row == 2) Wave(g, box, ink, clip.From);
                using (Pen pen = new Pen(Motion.Fade(Color.White, ink * 0.25))) g.DrawPath(pen, shape);
            }
            using (SolidBrush brush = new SolidBrush(Motion.Fade(Color.FromArgb(20, 14, 8), ink))) g.DrawString(clip.Name, clipFont, brush, new RectangleF(box.X + 5, box.Y, box.Width + 40, box.Height), clipText);
        }

        private static void Wave(Graphics g, RectangleF box, float ink, float seed)
        {
            using (Pen pen = new Pen(Motion.Fade(Color.Black, ink * 0.16), 1.6f))
                for (float x = 4; x < box.Width - 3; x += 4)
                {
                    float height = (float)Math.Abs(Math.Sin(x * 0.31 + seed * 9) * Math.Cos(x * 0.113)) * (box.Height - 10) / 2 + 1;
                    g.DrawLine(pen, box.X + x, box.Y + box.Height / 2 - height, box.X + x, box.Y + box.Height / 2 + height);
                }
        }

        private void DrawSparks(Graphics g)
        {
            foreach (Spark spark in sparks)
            {
                GraphicsState saved = g.Save();
                g.TranslateTransform((float)spark.X, (float)spark.Y);
                g.RotateTransform((float)spark.Turn);
                using (SolidBrush brush = new SolidBrush(Motion.Fade(spark.Tint, spark.Life * 2))) g.FillRectangle(brush, -spark.Size / 2, -spark.Size / 3, spark.Size, spark.Size * 0.66f);
                g.Restore(saved);
            }
        }
    }

    /// <summary>Uma imagem na memória que o Windows copia direto para a janela, sem conversão.</summary>
    internal sealed class Surface : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct Header { public int Size, Width, Height; public short Planes, Bits; public int Compression, ImageSize, X, Y, Used, Important; }
        [DllImport("gdi32.dll")] private static extern IntPtr CreateCompatibleDC(IntPtr dc);
        [DllImport("gdi32.dll")] private static extern bool DeleteDC(IntPtr dc);
        [DllImport("gdi32.dll")] private static extern IntPtr CreateDIBSection(IntPtr dc, ref Header header, uint usage, out IntPtr bits, IntPtr section, uint offset);
        [DllImport("gdi32.dll")] private static extern IntPtr SelectObject(IntPtr dc, IntPtr thing);
        [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr thing);
        [DllImport("gdi32.dll")] private static extern bool BitBlt(IntPtr to, int x, int y, int width, int height, IntPtr from, int sourceX, int sourceY, uint how);
        [DllImport("gdi32.dll")] private static extern bool GdiFlush();
        [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr window);
        [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr window, IntPtr dc);

        public readonly int Width, Height;
        public readonly Bitmap Picture;
        public readonly Graphics Canvas;
        private readonly IntPtr memory, section, before;

        public Surface(int width, int height)
        {
            Width = width; Height = height;
            Header header = new Header { Size = 40, Width = width, Height = -height, Planes = 1, Bits = 32 };
            IntPtr bits;
            memory = CreateCompatibleDC(IntPtr.Zero);
            section = CreateDIBSection(memory, ref header, 0, out bits, IntPtr.Zero, 0);
            if (section == IntPtr.Zero) { DeleteDC(memory); throw new OutOfMemoryException(); }
            before = SelectObject(memory, section);
            Picture = new Bitmap(width, height, width * 4, PixelFormat.Format32bppPArgb, bits);
            Canvas = Graphics.FromImage(Picture);
        }

        public void Show(IntPtr window)
        {
            Canvas.Flush(FlushIntention.Sync);
            IntPtr screen = GetDC(window);
            if (screen == IntPtr.Zero) return;
            BitBlt(screen, 0, 0, Width, Height, memory, 0, 0, 0x00CC0020);
            ReleaseDC(window, screen);
            GdiFlush();
        }

        public void Dispose()
        {
            Canvas.Dispose(); Picture.Dispose();
            SelectObject(memory, before);
            DeleteObject(section); DeleteDC(memory);
        }
    }
}
