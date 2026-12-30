// What's in front on this computer, for the Temple's time on the computer (vite-plugins/activity/watcher.mjs).
// Loaded through PowerShell's Add-Type; every few seconds it writes one line of JSON: the app in front (its
// program and the name it gives itself), its window title, how long since the keyboard or mouse was last used,
// and whether the screen is locked. Nothing else: no keys, no screen, no other windows.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class LiferosActivityWatch
{
    [StructLayout(LayoutKind.Sequential)]
    private struct LastInput { public uint Size; public uint Time; }

    private delegate bool EnumProc(IntPtr window, IntPtr data);

    [DllImport("user32.dll")] private static extern bool GetLastInputInfo(ref LastInput info);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr data);
    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool SetThreadDesktop(IntPtr desktop);
    [DllImport("user32.dll")] private static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetUserObjectInformation(IntPtr obj, int index, StringBuilder info, int length, out int needed);
    [DllImport("kernel32.dll")] private static extern IntPtr OpenProcess(uint access, bool inherit, uint processId);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref uint size);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);

    private const uint MaximumAllowed = 0x02000000, QueryLimited = 0x1000;
    private const int ObjectName = 2;

    // A program's path -> the name it gives itself ("Visual Studio Code" for Code.exe).
    private static readonly Dictionary<string, string> Names = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    private static IntPtr current = IntPtr.Zero;

    /** Watches until `parent` (LiferOS's dev server) has gone: every `everyMs`, slower while away or locked. */
    public static void Run(int parent, int everyMs)
    {
        // A thread of its own, moved to the desktop on screen each time (a LiferOS started by an editor's agent
        // runs on a desktop that's never shown, where the window in front is nobody's).
        var watch = new Thread(() =>
        {
            while (Alive(parent))
            {
                int wait = everyMs;
                try
                {
                    wait = Sample(everyMs);
                }
                catch (Exception error)
                {
                    Write("{\"t\":" + Now() + ",\"problem\":" + Json(error.Message) + "}");
                }
                Thread.Sleep(wait);
            }
        });
        watch.IsBackground = false;
        watch.Start();
        watch.Join();
    }

    private static bool Alive(int parent)
    {
        try
        {
            using (var p = Process.GetProcessById(parent)) return !p.HasExited;
        }
        catch
        {
            return false;
        }
    }

    private static long Now() { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); }

    /** One look; answers how long until the next. */
    private static int Sample(int everyMs)
    {
        var info = new LastInput { Size = (uint)Marshal.SizeOf(typeof(LastInput)) };
        GetLastInputInfo(ref info);
        uint idle = unchecked((uint)Environment.TickCount - info.Time);
        long now = Now();

        IntPtr desktop = OpenInputDesktop(0, false, MaximumAllowed);
        string name = desktop == IntPtr.Zero ? "" : DesktopName(desktop);
        if (!string.Equals(name, "Default", StringComparison.OrdinalIgnoreCase))
        {
            if (desktop != IntPtr.Zero) CloseDesktop(desktop);
            Write("{\"t\":" + now + ",\"idle\":" + idle + ",\"locked\":true}");
            return everyMs * 3;
        }
        if (!SetThreadDesktop(desktop))
        {
            CloseDesktop(desktop);
            Write("{\"t\":" + now + ",\"idle\":" + idle + ",\"problem\":\"This computer's screen can't be seen from where LiferOS runs.\"}");
            return everyMs * 3;
        }
        if (current != IntPtr.Zero) CloseDesktop(current);
        current = desktop;

        IntPtr window = GetForegroundWindow();
        if (window == IntPtr.Zero)
        {
            Write("{\"t\":" + now + ",\"idle\":" + idle + "}");
            return idle > 300000 ? everyMs * 3 : everyMs;
        }
        var title = new StringBuilder(512);
        GetWindowText(window, title, title.Capacity);
        uint pid;
        GetWindowThreadProcessId(window, out pid);
        string path = PathOf(pid);
        // Store apps sit inside ApplicationFrameHost: the app is the child window from another process.
        if (Path.GetFileNameWithoutExtension(path).Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase))
        {
            uint inner = 0;
            EnumChildWindows(window, (child, data) =>
            {
                uint other;
                GetWindowThreadProcessId(child, out other);
                if (other != pid) { inner = other; return false; }
                return true;
            }, IntPtr.Zero);
            if (inner != 0) path = PathOf(inner);
        }
        string exe = Path.GetFileNameWithoutExtension(path);
        // Windows 10 and 11 draw the lock screen as an app on the same desktop.
        if (exe.Equals("LockApp", StringComparison.OrdinalIgnoreCase))
        {
            Write("{\"t\":" + now + ",\"idle\":" + idle + ",\"locked\":true}");
            return everyMs * 3;
        }
        Write("{\"t\":" + now + ",\"idle\":" + idle + ",\"exe\":" + Json(exe) + ",\"app\":" + Json(NameOf(path, exe)) + ",\"title\":" + Json(title.ToString()) + "}");
        return idle > 300000 ? everyMs * 3 : everyMs;
    }

    private static string DesktopName(IntPtr desktop)
    {
        var name = new StringBuilder(64);
        int needed;
        GetUserObjectInformation(desktop, ObjectName, name, name.Capacity * 2, out needed);
        return name.ToString();
    }

    private static string PathOf(uint pid)
    {
        IntPtr process = OpenProcess(QueryLimited, false, pid);
        if (process == IntPtr.Zero) return "";
        try
        {
            var name = new StringBuilder(1024);
            uint size = (uint)name.Capacity;
            return QueryFullProcessImageName(process, 0, name, ref size) ? name.ToString() : "";
        }
        finally
        {
            CloseHandle(process);
        }
    }

    private static string NameOf(string path, string exe)
    {
        if (string.IsNullOrEmpty(path)) return exe;
        string name;
        if (Names.TryGetValue(path, out name)) return name;
        try
        {
            name = FileVersionInfo.GetVersionInfo(path).FileDescription;
        }
        catch
        {
            name = null;
        }
        if (string.IsNullOrWhiteSpace(name)) name = exe;
        Names[path] = name.Trim();
        return Names[path];
    }

    private static void Write(string line)
    {
        Console.Out.WriteLine(line);
        Console.Out.Flush();
    }

    private static string Json(string text)
    {
        var s = new StringBuilder("\"");
        foreach (char c in text ?? "")
        {
            if (c == '"') s.Append("\\\"");
            else if (c == '\\') s.Append("\\\\");
            else if (c < ' ') s.Append("\\u").Append(((int)c).ToString("x4"));
            else s.Append(c);
        }
        return s.Append('"').ToString();
    }
}
