// HomerClips audio helper. Uses the Windows "process loopback" API (Windows 10 2004 and later) to
// record the sound of one application, or of everything except one application.
//
// stdin, one command per line:   start <slot> <pid> include|exclude     stop <slot>
// stdout, binary frames:         type (1 byte), slot (1 byte), length (4 bytes LE), data
//   type 0 = PCM float stereo 48 kHz, 1 = list of applications using sound, 2 = error, 3 = started
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class AudioTap {
  static readonly Stream Out = Console.OpenStandardOutput();
  static readonly Dictionary<int, Tap> Taps = new Dictionary<int, Tap>();

  public static void Send(byte type, int slot, byte[] data, int length) {
    var head = new byte[6];
    head[0] = type; head[1] = (byte)slot;
    BitConverter.GetBytes(length).CopyTo(head, 2);
    lock (Out) {
      try { Out.Write(head, 0, 6); Out.Write(data, 0, length); Out.Flush(); }
      catch (IOException) { Environment.Exit(0); } // HomerClips closed.
    }
  }
  public static void SendText(byte type, int slot, string text) { var b = Encoding.UTF8.GetBytes(text); Send(type, slot, b, b.Length); }

  [MTAThread]
  static void Main() {
    var watch = new Thread(Watch); watch.IsBackground = true; watch.SetApartmentState(ApartmentState.MTA); watch.Start();
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      var p = line.Split(' ');
      int slot = p.Length > 1 ? int.Parse(p[1]) : 0;
      Tap old;
      if (Taps.TryGetValue(slot, out old)) { old.Stop(); Taps.Remove(slot); }
      if (p[0] == "start") { var tap = new Tap(slot, uint.Parse(p[2]), p[3] == "exclude"); Taps[slot] = tap; tap.Start(); }
    }
    Environment.Exit(0);
  }

  // ---- Applications that currently own an audio session ----
  static void Watch() {
    string last = null; int same = 0;
    while (true) {
      try {
        var text = Sessions();
        if (text != last || ++same > 10) { SendText(1, 0, text); last = text; same = 0; }
      } catch (Exception e) { SendText(2, 255, e.Message); }
      Thread.Sleep(1500);
    }
  }

  static string Sessions() {
    var lines = new SortedDictionary<string, string>();
    var parents = Parents();
    var devices = (IMMDeviceEnumerator)new MMDeviceEnumerator();
    IMMDeviceCollection all;
    Check(devices.EnumAudioEndpoints(0, 1, out all));
    uint count; all.GetCount(out count);
    for (uint d = 0; d < count; d++) {
      IMMDevice device; all.Item(d, out device);
      object o; var iid = typeof(IAudioSessionManager2).GUID;
      if (device.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) continue;
      IAudioSessionEnumerator list;
      if (((IAudioSessionManager2)o).GetSessionEnumerator(out list) != 0) continue;
      int n; list.GetCount(out n);
      for (int i = 0; i < n; i++) {
        IAudioSessionControl2 s; if (list.GetSession(i, out s) != 0) continue;
        uint pid; int state;
        s.GetProcessId(out pid); s.GetState(out state);
        if (pid == 0 || state == 2) continue;
        string path = PathOf(pid);
        if (path.Length == 0) continue;
        uint root = Root(pid, path, parents);
        string key = path.ToLowerInvariant() + "|" + root;
        string old; bool active = state == 1 || (lines.TryGetValue(key, out old) && old.EndsWith("\t1"));
        string main = PathOf(root);
        lines[key] = root + "\t" + (main.Length > 0 ? main : path) + "\t" + (active ? "1" : "0");
      }
    }
    return string.Join("\n", lines.Values);
  }

  /// Discord or a browser plays sound from a child process: climb while the program is the same.
  static uint Root(uint pid, string path, Dictionary<uint, uint> parents) {
    string name = Path.GetFileName(path);
    for (int i = 0; i < 16; i++) {
      uint up;
      if (!parents.TryGetValue(pid, out up) || up == 0 || up == pid || !SameApp(Path.GetFileName(PathOf(up)), name)) break;
      pid = up;
    }
    return pid;
  }

  /// Discord plays voices from discord_media.exe, started by Discord.exe.
  static bool SameApp(string a, string b) {
    return string.Equals(a, b, StringComparison.OrdinalIgnoreCase) || (a.StartsWith("discord", StringComparison.OrdinalIgnoreCase) && b.StartsWith("discord", StringComparison.OrdinalIgnoreCase));
  }

  static Dictionary<uint, uint> Parents() {
    var map = new Dictionary<uint, uint>();
    IntPtr snap = CreateToolhelp32Snapshot(2, 0);
    var e = new PROCESSENTRY32(); e.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32));
    for (bool ok = Process32FirstW(snap, ref e); ok; ok = Process32NextW(snap, ref e)) map[e.pid] = e.parent;
    CloseHandle(snap);
    return map;
  }

  static string PathOf(uint pid) {
    IntPtr h = OpenProcess(0x1000, false, pid);
    if (h == IntPtr.Zero) return "";
    var text = new StringBuilder(1024); int size = text.Capacity;
    bool ok = QueryFullProcessImageNameW(h, 0, text, ref size);
    CloseHandle(h);
    return ok ? text.ToString() : "";
  }

  public static void Check(int hr) { if (hr < 0) Marshal.ThrowExceptionForHR(hr); }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct PROCESSENTRY32 { public uint dwSize, usage, pid; public IntPtr heap; public uint module, threads, parent; public int pri; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe; }
  [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr s, ref PROCESSENTRY32 e);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr s, ref PROCESSENTRY32 e);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr h, uint flags, StringBuilder name, ref int size);
}

/// One recording of one application (with its child processes).
class Tap : IActivateAudioInterfaceCompletionHandler, IAgileObject {
  readonly int slot; readonly uint pid; readonly bool exclude;
  readonly ManualResetEvent ready = new ManualResetEvent(false);
  volatile bool stopping;

  public Tap(int slot, uint pid, bool exclude) { this.slot = slot; this.pid = pid; this.exclude = exclude; }
  public void Start() { var t = new Thread(Run); t.IsBackground = true; t.Priority = ThreadPriority.AboveNormal; t.SetApartmentState(ApartmentState.MTA); t.Start(); }
  public void Stop() { stopping = true; }
  public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation) { ready.Set(); }

  void Run() {
    try {
      // AUDIOCLIENT_ACTIVATION_PARAMS { type = process loopback, pid, mode } inside a VT_BLOB PROPVARIANT.
      IntPtr args = Marshal.AllocHGlobal(12);
      Marshal.WriteInt32(args, 0, 1); Marshal.WriteInt32(args, 4, (int)pid); Marshal.WriteInt32(args, 8, exclude ? 1 : 0);
      IntPtr variant = Marshal.AllocHGlobal(24);
      for (int i = 0; i < 24; i += 4) Marshal.WriteInt32(variant, i, 0);
      Marshal.WriteInt16(variant, 0, 65); Marshal.WriteInt32(variant, 8, 12); Marshal.WriteIntPtr(variant, 16, args);

      var iid = typeof(IAudioClient).GUID;
      IActivateAudioInterfaceAsyncOperation operation;
      AudioTap.Check(ActivateAudioInterfaceAsync("VAD\\Process_Loopback", ref iid, variant, this, out operation));
      if (!ready.WaitOne(5000)) throw new Exception("Windows ne répond pas.");
      int result; object unknown;
      AudioTap.Check(operation.GetActivateResult(out result, out unknown));
      AudioTap.Check(result);
      var client = (IAudioClient)unknown;

      var format = new WAVEFORMATEX { tag = 3, channels = 2, rate = 48000, bits = 32, align = 8, bytes = 384000, extra = 0 };
      AudioTap.Check(client.Initialize(0, 0x00020000 | 0x00040000 | 0x80000000, 2000000, 0, ref format, IntPtr.Zero));
      var signal = new AutoResetEvent(false);
      AudioTap.Check(client.SetEventHandle(signal.SafeWaitHandle.DangerousGetHandle()));
      var captureId = typeof(IAudioCaptureClient).GUID;
      object service; AudioTap.Check(client.GetService(ref captureId, out service));
      var capture = (IAudioCaptureClient)service;
      AudioTap.Check(client.Start());
      AudioTap.SendText(3, slot, pid.ToString());

      var data = new byte[48000 * 8];
      while (!stopping) {
        signal.WaitOne(200);
        uint next;
        while (!stopping && capture.GetNextPacketSize(out next) == 0 && next > 0) {
          IntPtr buffer; uint frames, flags; ulong position, time;
          AudioTap.Check(capture.GetBuffer(out buffer, out frames, out flags, out position, out time));
          int size = Math.Min((int)frames * 8, data.Length);
          if ((flags & 2) != 0) Array.Clear(data, 0, size); else Marshal.Copy(buffer, data, 0, size);
          capture.ReleaseBuffer(frames);
          AudioTap.Send(0, slot, data, size);
        }
      }
      client.Stop();
    } catch (Exception e) { if (!stopping) AudioTap.SendText(2, slot, e.Message); }
  }

  [DllImport("Mmdevapi.dll", ExactSpelling = true)]
  static extern int ActivateAudioInterfaceAsync([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid iid, IntPtr args, IActivateAudioInterfaceCompletionHandler handler, out IActivateAudioInterfaceAsyncOperation operation);
}

[StructLayout(LayoutKind.Sequential, Pack = 2)]
struct WAVEFORMATEX { public ushort tag, channels; public uint rate, bytes; public ushort align, bits, extra; }

[ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateAudioInterfaceCompletionHandler { void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation); }
// Marker telling Windows the callback can be called from any thread.
[ComImport, Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAgileObject { }
[ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateAudioInterfaceAsyncOperation { [PreserveSig] int GetActivateResult(out int result, [MarshalAs(UnmanagedType.IUnknown)] out object unknown); }
[ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient {
  [PreserveSig] int Initialize(int share, uint flags, long duration, long period, ref WAVEFORMATEX format, IntPtr session);
  [PreserveSig] int GetBufferSize(out uint frames);
  [PreserveSig] int GetStreamLatency(out long latency);
  [PreserveSig] int GetCurrentPadding(out uint frames);
  [PreserveSig] int IsFormatSupported(int share, IntPtr format, IntPtr closest);
  [PreserveSig] int GetMixFormat(out IntPtr format);
  [PreserveSig] int GetDevicePeriod(out long normal, out long minimum);
  [PreserveSig] int Start();
  [PreserveSig] int Stop();
  [PreserveSig] int Reset();
  [PreserveSig] int SetEventHandle(IntPtr handle);
  [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
}
[ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioCaptureClient {
  [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong position, out ulong time);
  [PreserveSig] int ReleaseBuffer(uint frames);
  [PreserveSig] int GetNextPacketSize(out uint frames);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int state, out IMMDeviceCollection devices); }
[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceCollection { [PreserveSig] int GetCount(out uint count); [PreserveSig] int Item(uint index, out IMMDevice device); }
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int context, IntPtr args, [MarshalAs(UnmanagedType.IUnknown)] out object result); }
[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 {
  [PreserveSig] int GetAudioSessionControl(IntPtr id, int flags, out IntPtr control);
  [PreserveSig] int GetSimpleAudioVolume(IntPtr id, int flags, out IntPtr volume);
  [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
}
[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int count); [PreserveSig] int GetSession(int index, out IAudioSessionControl2 session); }
[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
  [PreserveSig] int GetState(out int state);
  [PreserveSig] int GetDisplayName(out IntPtr name);
  [PreserveSig] int SetDisplayName(IntPtr name, IntPtr context);
  [PreserveSig] int GetIconPath(out IntPtr path);
  [PreserveSig] int SetIconPath(IntPtr path, IntPtr context);
  [PreserveSig] int GetGroupingParam(out Guid group);
  [PreserveSig] int SetGroupingParam(IntPtr group, IntPtr context);
  [PreserveSig] int RegisterAudioSessionNotification(IntPtr events);
  [PreserveSig] int UnregisterAudioSessionNotification(IntPtr events);
  [PreserveSig] int GetSessionIdentifier(out IntPtr id);
  [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr id);
  [PreserveSig] int GetProcessId(out uint pid);
}
