// O desenho animado ao lado das janelas do instalador e do desinstalador: a marca, um monitor e
// uma timeline em miniatura. Tudo é feito com formas, sem arquivos de imagem.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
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

        public SceneClip(Color tint, int row, float from, float to)
        {
            Tint = tint; Row = row; From = from; To = to;
        }
    }

    internal sealed class Scene : Control
    {
        private struct Spark { public double X, Y, Vx, Vy, Turn, Spin, Life; public Color Tint; public float Size; }

        private static readonly Color Ink = Color.FromArgb(14, 12, 10);
        private readonly List<Spark> sparks = new List<Spark>();
        private readonly Random random = new Random(7);
        private readonly bool removing;
        private readonly double born;
        private Bitmap backdrop, glow;
        private double last, sun, playhead, moodSince;
        private double share, wanted;
        private Mood mood = Mood.Waiting;
        public readonly List<SceneClip> Clips = new List<SceneClip>();
        /// <summary>Quanto tempo o último desenho levou, em segundos.</summary>
        public double Cost;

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

        /// <summary>De 0 a 1. A cena vai até lá suavemente.</summary>
        public double Progress { get { return wanted; } set { wanted = Math.Max(0, Math.Min(1, value)); } }

        public Mood Mood
        {
            get { return mood; }
            set
            {
                if (mood == value) return;
                mood = value;
                moodSince = Motion.Now;
                if (value == Mood.Working) { share = wanted = 0; foreach (SceneClip clip in Clips) clip.Fallen = 0; }
                if (value == Mood.Failed) foreach (SceneClip clip in Clips) { clip.Shown = clip.Fallen > 0 ? 0 : clip.Shown; clip.Fallen = 0; }
                if (value == Mood.Done && !removing && Motion.Enabled) Burst();
            }
        }

        // ---- Medida de fluidez, usada pelo teste --------------------------------------------
        private List<double> stamps;
        private double spent;
        public void Watch() { spent = 0; stamps = new List<double>(); }
        public string Report()
        {
            List<double> seen = stamps; stamps = null;
            if (seen == null || seen.Count < 2) return "nenhum quadro";
            List<double> gaps = new List<double>();
            for (int i = 1; i < seen.Count; i++) gaps.Add((seen[i] - seen[i - 1]) * 1000);
            gaps.Sort();
            return String.Format("{0:0} quadros por segundo, desenho {1:0.0} ms, intervalo comum {2:0.0} ms, 95% até {3:0.0} ms, maior {4:0.0} ms", (seen.Count - 1) / (seen[seen.Count - 1] - seen[0]), spent * 1000 / seen.Count, gaps[gaps.Count / 2], gaps[(int)(gaps.Count * 0.95)], gaps[gaps.Count - 1]);
        }

        public void Advance()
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
            Invalidate();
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
            if (disposing) { if (backdrop != null) backdrop.Dispose(); if (glow != null) glow.Dispose(); }
            base.Dispose(disposing);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            double start = Motion.Now;
            Graphics g = e.Graphics;
            if (backdrop == null || backdrop.Size != ClientSize) Prepare();
            g.CompositingMode = CompositingMode.SourceCopy;
            g.DrawImageUnscaled(backdrop, 0, 0);
            g.CompositingMode = CompositingMode.SourceOver;
            float unit = Theme.Scale;
            double now = Motion.Enabled ? start - born : 20;
            g.InterpolationMode = InterpolationMode.Low;
            DrawGlow(g, 150 + 70 * Math.Sin(now * 0.45), 110 + 34 * Math.Cos(now * 0.6), 190);
            DrawGlow(g, 170 + 90 * Math.Cos(now * 0.32), 520 + 30 * Math.Sin(now * 0.5), 150);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.ScaleTransform(unit, unit);
            g.TranslateTransform(0, 28);
            DrawBrand(g, now);
            DrawMonitor(g, now);
            DrawTimeline(g, now);
            DrawSparks(g);
            g.ResetTransform();
            Cost = Cost * 0.9 + (Motion.Now - start) * 0.1;
            if (stamps != null) { stamps.Add(Motion.Now); spent += Motion.Now - start; }
        }

        private void Prepare()
        {
            if (backdrop != null) backdrop.Dispose();
            backdrop = new Bitmap(Math.Max(1, Width), Math.Max(1, Height), PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(backdrop))
            using (LinearGradientBrush brush = new LinearGradientBrush(new Rectangle(0, -1, Width, Height + 2), Color.FromArgb(38, 22, 10), Color.FromArgb(11, 11, 12), 90f))
            {
                g.FillRectangle(brush, 0, 0, Width, Height);
                using (Pen edge = new Pen(Color.FromArgb(44, 38, 32))) g.DrawLine(edge, Width - 1, 0, Width - 1, Height);
            }
            if (glow != null) return;
            glow = new Bitmap(96, 96, PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(glow))
            using (GraphicsPath circle = new GraphicsPath())
            {
                circle.AddEllipse(0, 0, 96, 96);
                using (PathGradientBrush brush = new PathGradientBrush(circle))
                {
                    brush.CenterColor = Color.FromArgb(74, 255, 122, 0);
                    brush.SurroundColors = new Color[] { Color.FromArgb(0, 255, 122, 0) };
                    g.FillPath(brush, circle);
                }
            }
        }

        private void DrawGlow(Graphics g, double x, double y, double radius)
        {
            float unit = Theme.Scale;
            g.DrawImage(glow, (float)(x - radius) * unit, (float)(y - radius) * unit, (float)radius * 2 * unit, (float)radius * 2 * unit);
        }

        private void DrawBrand(Graphics g, double now)
        {
            const float size = 88;
            double hop = mood == Mood.Done ? Motion.Now - moodSince : 9;
            float lift = Motion.Enabled ? (float)(3 * Math.Sin(now * 1.5) - (hop < 0.7 ? 26 * Math.Sin(Math.PI * hop / 0.7) : 0)) : 0;
            float tilt = mood == Mood.Failed && Motion.Enabled ? (float)(Math.Sin((Motion.Now - moodSince) * 34) * 7 * Math.Max(0, 1 - (Motion.Now - moodSince) / 0.7)) : 0;
            GraphicsState saved = g.Save();
            g.TranslateTransform(150, 92 + lift);
            g.RotateTransform(tilt);
            Brand(g, size, Motion.Enabled ? now : 9, removing && mood == Mood.Done);
            g.Restore(saved);

            float ink = Motion.Out((now - 0.75) / 0.5);
            using (Font font = new Font("Segoe UI", 25, FontStyle.Bold, GraphicsUnit.Pixel))
            using (StringFormat centre = new StringFormat { Alignment = StringAlignment.Center })
            using (SolidBrush brush = new SolidBrush(Motion.Fade(Color.White, ink)))
                g.DrawString("Edit Master", font, brush, new RectangleF(0, 148 + 10 * (1 - ink), 300, 40), centre);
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
            RectangleF area = new RectangleF(34, 214 + 24 * (1 - open), 232, 131);
            using (GraphicsPath shell = Theme.Rounded(new RectangleF(area.X - 5, area.Y - 5, area.Width + 10, area.Height + 10), 11))
            {
                using (SolidBrush brush = new SolidBrush(Motion.Fade(Color.FromArgb(6, 6, 7), open))) g.FillPath(brush, shell);
                using (Pen pen = new Pen(Motion.Fade(Color.FromArgb(66, 60, 54), open))) g.DrawPath(pen, shell);
            }
            using (GraphicsPath screen = Theme.Rounded(area, 7))
            {
                GraphicsState saved = g.Save();
                g.SetClip(screen, CombineMode.Intersect);
                double day = sun;
                Color high = Motion.Mix(Color.FromArgb(13, 14, 34), Color.FromArgb(58, 78, 132), day), low = Motion.Mix(Color.FromArgb(34, 24, 48), Color.FromArgb(255, 150, 70), day);
                using (LinearGradientBrush sky = new LinearGradientBrush(new RectangleF(area.X, area.Y - 1, area.Width, area.Height + 2), Motion.Fade(high, open), Motion.Fade(low, open), 90f)) g.FillRectangle(sky, area);
                float night = Motion.Clamp(1 - day * 2.2) * open;
                if (night > 0.02f)
                    for (int i = 0; i < 26; i++)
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
            }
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

        private void DrawTimeline(Graphics g, double now)
        {
            float open = Motion.Out((now - 0.5) / 0.6);
            if (open <= 0) return;
            const float left = 29, width = 242, top = 384, row = 36;
            for (int i = 0; i <= 12; i++)
                using (Pen pen = new Pen(Motion.Fade(Color.FromArgb(120, 112, 104), open * (i % 3 == 0 ? 0.9 : 0.45)))) g.DrawLine(pen, left + width * i / 12, top - 14, left + width * i / 12, top - (i % 3 == 0 ? 6 : 9));
            for (int i = 0; i < 3; i++)
                using (GraphicsPath lane = Theme.Rounded(new RectangleF(left, top + i * row, width * open, row - 6), 6))
                using (SolidBrush brush = new SolidBrush(Color.FromArgb(70, 0, 0, 0))) g.FillPath(brush, lane);

            bool filling = mood == Mood.Working && !removing;
            using (Font font = new Font("Segoe UI", 11, FontStyle.Bold, GraphicsUnit.Pixel))
            using (StringFormat middle = new StringFormat(StringFormatFlags.NoWrap) { LineAlignment = StringAlignment.Center, Trimming = StringTrimming.None })
                foreach (SceneClip clip in Clips)
                {
                    float shown = Motion.Clamp(clip.Shown), gone = Motion.Clamp(clip.Fallen);
                    if (shown < 0.02f || gone >= 1) continue;
                    RectangleF area = new RectangleF(left + width * clip.From, top + clip.Row * row, width * (clip.To - clip.From) - 3, row - 6);
                    GraphicsState saved = g.Save();
                    g.TranslateTransform(area.X + area.Width / 2, area.Y + area.Height / 2 - 22 * (1 - shown) + 120 * gone * gone);
                    g.RotateTransform(gone * (clip.Row % 2 == 0 ? 34 : -28));
                    RectangleF box = new RectangleF(-area.Width / 2, -area.Height / 2, area.Width, area.Height);
                    float ink = shown * (1 - gone);
                    using (GraphicsPath shape = Theme.Rounded(box, 6))
                    {
                        using (SolidBrush brush = new SolidBrush(Motion.Fade(clip.Tint, ink * (filling ? 0.24 : 1)))) g.FillPath(brush, shape);
                        if (filling)
                        {
                            float done = Motion.Clamp((playhead - clip.From) / (clip.To - clip.From));
                            GraphicsState cut = g.Save();
                            g.SetClip(new RectangleF(box.X, box.Y, box.Width * done, box.Height), CombineMode.Intersect);
                            using (SolidBrush brush = new SolidBrush(Motion.Fade(clip.Tint, ink))) g.FillPath(brush, shape);
                            g.Restore(cut);
                        }
                        if (clip.Row == 2) Wave(g, box, ink, clip.From);
                        using (Pen pen = new Pen(Motion.Fade(Color.White, ink * 0.25))) g.DrawPath(pen, shape);
                    }
                    using (SolidBrush brush = new SolidBrush(Motion.Fade(Color.FromArgb(20, 14, 8), ink))) g.DrawString(clip.Name, font, brush, new RectangleF(box.X + 5, box.Y, box.Width + 40, box.Height), middle);
                    g.Restore(saved);
                }

            float headX = left + width * Motion.Clamp(playhead);
            using (Pen pen = new Pen(Motion.Fade(Color.White, open), 1.6f)) g.DrawLine(pen, headX, top - 10, headX, top + row * 3 - 2);
            using (SolidBrush brush = new SolidBrush(Motion.Fade(Color.White, open)))
                g.FillPolygon(brush, new PointF[] { new PointF(headX - 6, top - 18), new PointF(headX + 6, top - 18), new PointF(headX + 6, top - 12), new PointF(headX, top - 6), new PointF(headX - 6, top - 12) });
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
}
