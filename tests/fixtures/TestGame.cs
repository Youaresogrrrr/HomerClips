// Stand-in game: every two seconds the window turns white and a tone plays at the same time.
using System; using System.Drawing; using System.IO; using System.Media; using System.Windows.Forms;
class TestGame : Form {
  protected override bool ShowWithoutActivation { get { return true; } }
  int tick; readonly SoundPlayer tone;
  TestGame(string name, double hertz) {
    Text = name; ClientSize = new Size(1280, 720); StartPosition = FormStartPosition.Manual; Location = new Point(Screen.AllScreens.Length > 1 ? Screen.AllScreens[1].Bounds.X + 200 : 200, 120); BackColor = Color.FromArgb(20, 40, 90); DoubleBuffered = true; TopMost = true; // A covered window is redrawn too rarely to be measured.
   
    var m = new MemoryStream(); var w = new BinaryWriter(m); int n = 48000 / 5;
    w.Write("RIFF".ToCharArray()); w.Write(36 + n * 2); w.Write("WAVEfmt ".ToCharArray()); w.Write(16); w.Write((short)1); w.Write((short)1); w.Write(48000); w.Write(96000); w.Write((short)2); w.Write((short)16); w.Write("data".ToCharArray()); w.Write(n * 2);
    for (int i = 0; i < n; i++) w.Write((short)(3500 * Math.Sin(i * 2 * Math.PI * hertz / 48000)));
    m.Position = 0; tone = new SoundPlayer(m); tone.Load();
    var t = new Timer { Interval = 15 }; var start = DateTime.UtcNow; int last = -1;
    t.Tick += delegate { tick++; double s = (DateTime.UtcNow - start).TotalSeconds; int beat = (int)(s / 2); bool on = s % 2 < 0.2; if (beat != last) { last = beat; tone.Play(); } BackColor = on ? Color.White : Color.FromArgb(20, 40, 90); Invalidate(); };
    t.Start();
  }
  protected override void OnPaint(PaintEventArgs e) { e.Graphics.FillRectangle(Brushes.Gold, (tick * 6) % 1280, 330, 60, 60); e.Graphics.DrawString("PIXEL RUSH " + tick, new Font("Segoe UI", 30), Brushes.Gray, 40, 40); }
  [STAThread] static void Main(string[] a) { Application.Run(new TestGame(a.Length > 0 ? a[0] : "Pixel Rush", a.Length > 1 ? double.Parse(a[1]) : 660)); }
}
