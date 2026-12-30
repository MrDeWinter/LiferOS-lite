// Windows' own folder window (the one File Explorer uses), for LiferOS's "Browse…" buttons.
// Loaded by vite-plugins/folderPicker.mjs through PowerShell's Add-Type; prints the chosen path.
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class LiferosFolderPicker
{
    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
    private class FileOpenDialogCoClass { }

    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOpenDialog
    {
        [PreserveSig] int Show(IntPtr parent);
        void SetFileTypes(uint count, IntPtr filterSpec);
        void SetFileTypeIndex(uint index);
        void GetFileTypeIndex(out uint index);
        void Advise(IntPtr events, out uint cookie);
        void Unadvise(uint cookie);
        void SetOptions(uint options);
        void GetOptions(out uint options);
        void SetDefaultFolder(IShellItem item);
        void SetFolder(IShellItem item);
        void GetFolder(out IShellItem item);
        void GetCurrentSelection(out IShellItem item);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
        void GetResult(out IShellItem item);
        void AddPlace(IShellItem item, int placement);
        void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string extension);
        void Close(int result);
        void SetClientGuid(ref Guid guid);
        void ClearClientData();
        void SetFilter(IntPtr filter);
        void GetResults(out IntPtr items);
        void GetSelectedItems(out IntPtr items);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem
    {
        void BindToHandler(IntPtr bindContext, ref Guid handler, ref Guid interfaceId, out IntPtr result);
        void GetParent(out IShellItem parent);
        void GetDisplayName(uint form, [MarshalAs(UnmanagedType.LPWStr)] out string name);
        void GetAttributes(uint mask, out uint attributes);
        void Compare(IShellItem other, uint hint, out int order);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    private delegate bool EnumWindowsProc(IntPtr window, IntPtr data);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(string path, IntPtr bindContext, ref Guid interfaceId, out IShellItem item);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out RECT rect);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateWindowEx(uint exStyle, string className, string title, uint style, int x, int y, int width, int height, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
    [DllImport("user32.dll")] private static extern bool DestroyWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr data);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder name, int size);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern IntPtr GetProcessWindowStation();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetUserObjectInformation(IntPtr obj, int index, StringBuilder info, int length, out int needed);
    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] private static extern IntPtr OpenDesktop(string name, uint flags, bool inherit, uint access);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool SetThreadDesktop(IntPtr desktop);
    [DllImport("user32.dll")] private static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentProcessId();

    private const uint PickFolders = 0x20, ForceFileSystem = 0x40, PathMustExist = 0x800;
    private const uint FileSystemPath = 0x80058000;
    private const uint ToolWindow = 0x80, TopMost = 0x8, Popup = 0x80000000;
    private const int Hide = 0;
    private static readonly IntPtr AlwaysOnTop = new IntPtr(-1);
    private const uint NoSize = 0x1, NoMove = 0x2, ShowIt = 0x40;
    private const uint MaximumAllowed = 0x02000000;
    private const int ObjectName = 2;

    private static Exception OffScreen(int error)
    {
        return new InvalidOperationException("Windows didn't let it open on your screen (error " + error + "). Type the folder's full path instead.");
    }

    /**
     * The desktop on screen. A LiferOS started by another program (an editor's agent, say) can run on a
     * desktop of its own that's never shown, where a window opens unseen; so the folder window goes to the
     * desktop with the keyboard and mouse (while the screen is locked, the person's own: "Default").
     */
    private static IntPtr ScreenDesktop()
    {
        var station = new StringBuilder(64);
        int needed;
        GetUserObjectInformation(GetProcessWindowStation(), ObjectName, station, station.Capacity * 2, out needed);
        if (!string.Equals(station.ToString(), "WinSta0", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("LiferOS is running where no window can be shown. Type the folder's full path instead.");
        IntPtr desktop = OpenInputDesktop(0, false, MaximumAllowed);
        if (desktop == IntPtr.Zero) desktop = OpenDesktop("Default", 0, false, MaximumAllowed);
        if (desktop == IntPtr.Zero) throw OffScreen(Marshal.GetLastWin32Error());
        return desktop;
    }

    /** The folder window, once it's there: a visible dialog of this process. */
    private static IntPtr FindDialog()
    {
        IntPtr found = IntPtr.Zero;
        uint me = GetCurrentProcessId();
        EnumWindows((window, data) =>
        {
            uint owner;
            GetWindowThreadProcessId(window, out owner);
            if (owner != me || !IsWindowVisible(window)) return true;
            var name = new StringBuilder(64);
            GetClassName(window, name, name.Capacity);
            if (name.ToString() == "#32770") { found = window; return false; }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    /** The chosen folder's path, or null when the window is closed without choosing. */
    public static string Pick(string title, string startIn)
    {
        IntPtr desktop = ScreenDesktop();
        string chosen = null;
        Exception failed = null;
        // The window gets a thread of its own, moved to that desktop first: once a thread has a window or
        // a COM object, Windows won't move it.
        var ui = new Thread(() =>
        {
            try
            {
                if (!SetThreadDesktop(desktop)) throw OffScreen(Marshal.GetLastWin32Error());
                chosen = Show(title, startIn, desktop);
            }
            catch (Exception error)
            {
                failed = error;
            }
        });
        ui.SetApartmentState(ApartmentState.STA);
        ui.Start();
        ui.Join();
        CloseDesktop(desktop);
        if (failed != null) throw failed;
        return chosen;
    }

    private static string Show(string title, string startIn, IntPtr desktop)
    {
        // Its owner: an invisible, always-on-top window in the middle of the window in front (the browser
        // with LiferOS), so the folder window opens there, in front. Shown (hidden) first: a process started
        // with its windows hidden hides the first window it shows, which would otherwise be the folder window.
        RECT area;
        IntPtr front = GetForegroundWindow();
        if (front == IntPtr.Zero || !GetWindowRect(front, out area)) { area.Left = 0; area.Top = 0; area.Right = 1280; area.Bottom = 800; }
        IntPtr owner = CreateWindowEx(ToolWindow | TopMost, "Static", "LiferOS", Popup, (area.Left + area.Right) / 2 - 1, (area.Top + area.Bottom) / 2 - 1, 2, 2, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        ShowWindow(owner, Hide);

        // Once the folder window is there, it's put on top (another app is in front, so it can't take the focus by itself).
        var raise = new Thread(() =>
        {
            if (!SetThreadDesktop(desktop)) return;
            for (int i = 0; i < 100; i++)
            {
                IntPtr dialog = FindDialog();
                if (dialog != IntPtr.Zero)
                {
                    SetWindowPos(dialog, AlwaysOnTop, 0, 0, 0, 0, NoMove | NoSize | ShowIt);
                    SetForegroundWindow(dialog);
                    return;
                }
                Thread.Sleep(50);
            }
        });
        raise.IsBackground = true;
        raise.Start();

        try
        {
            var picker = (IFileOpenDialog)new FileOpenDialogCoClass();
            picker.SetOptions(PickFolders | ForceFileSystem | PathMustExist);
            if (!string.IsNullOrEmpty(title)) picker.SetTitle(title);
            if (!string.IsNullOrEmpty(startIn) && System.IO.Directory.Exists(startIn))
            {
                var id = typeof(IShellItem).GUID;
                IShellItem start;
                SHCreateItemFromParsingName(startIn, IntPtr.Zero, ref id, out start);
                picker.SetFolder(start);
            }
            int shown = picker.Show(owner);
            if (shown == unchecked((int)0x800704C7)) return null; // closed without choosing
            if (shown != 0) throw new COMException("The folder window couldn't be shown", shown);
            IShellItem result;
            picker.GetResult(out result);
            string path;
            result.GetDisplayName(FileSystemPath, out path);
            return path;
        }
        finally
        {
            DestroyWindow(owner);
        }
    }
}
