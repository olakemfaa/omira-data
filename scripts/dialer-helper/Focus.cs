using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using System.Threading;
using System.Windows.Automation;

namespace Omira {
    // Only a direct switch from an Omira dial to Zoom's main window is eligible.
    // No global input hooks, audio, call data, network service or browser privileges.
    internal static class Focus {
        [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
        [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint relation);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int id);
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder title, int size);
        [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int mode);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
        [DllImport("user32.dll")] internal static extern IntPtr WindowFromPoint(System.Drawing.Point point);
        [DllImport("user32.dll")] internal static extern IntPtr GetAncestor(IntPtr window, uint flags);
        internal static bool Modifier() {
            return GetAsyncKeyState(0x12)<0 || GetAsyncKeyState(0x5B)<0 || GetAsyncKeyState(0x5C)<0;
        }
        internal static string Title(IntPtr handle) {
            var text = new StringBuilder(512);
            GetWindowText(handle, text, text.Capacity);
            return text.ToString();
        }
        internal static string App(IntPtr handle) {
            int pid;
            if (GetWindowThreadProcessId(handle, out pid) == 0) return "";
            using (var process = Process.GetProcessById(pid)) return process.ProcessName.ToLowerInvariant();
        }
        internal static bool IsBrowser(string name) { return name == "chrome" || name == "msedge"; }
        internal static bool IsMain(string name, string title, bool owned) {
            return name == "zoom" && title == "Zoom Workplace" && !owned;
        }
        internal static bool MainZoom(IntPtr handle) {
            return IsMain(App(handle), Title(handle), GetWindow(handle, 4) != IntPtr.Zero)
                && IsWindowEnabled(handle) && !IsIconic(handle);
        }
        internal static bool IsOmira(string address) {
            Uri uri;
            return Uri.TryCreate(address, UriKind.Absolute, out uri) && uri.Scheme == "https"
                && uri.IsDefaultPort && uri.Host == "omiradata.com" && uri.UserInfo == "";
        }
        internal static bool LaunchTitle(string title) {
            return title.Contains("Dialing with Zoom | OMIRA DATA");
        }
        internal static bool ConfirmDial(IntPtr browser) {
            var root = AutomationElement.FromHandle(browser);
            var doc = root.FindFirst(TreeScope.Descendants,
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document));
            return doc != null && IsOmira(doc.GetCurrentPropertyValue(ValuePattern.ValueProperty) as string);
        }
        internal static bool Visible(IntPtr handle) {
            return IsWindowVisible(handle) && IsWindowEnabled(handle) && !IsIconic(handle);
        }
        // SW_MINIMIZE asks Windows to activate the next window. Only permit
        // this fallback when that window is the verified dialer itself.
        internal static int MinimizeMode(bool accepted, bool dialerFront, bool zoomFront, bool next, bool valid) {
            if (!valid) return 0;
            if (accepted && dialerFront) return 7;
            return !accepted && zoomFront && next ? 6 : 0;
        }
        static bool NextIsDialer(IntPtr zoom, IntPtr browser) {
            var window = zoom;
            for (int i=0; i<64; i++) {
                window = GetWindow(window,2); // GW_HWNDNEXT
                if (window == IntPtr.Zero) break;
                if (IsWindowVisible(window) && !IsIconic(window)) return window == browser;
            }
            return false;
        }
        internal static bool ReturnToDialer(IntPtr browser, IntPtr zoom, Func<bool> authorized) {
            if (!Visible(browser) || GetForegroundWindow() != zoom || !authorized()) return false;
            bool accepted = SetForegroundWindow(browser);
            bool next = !accepted && NextIsDialer(zoom,browser);
            if (!Visible(browser) || !authorized()) return false;
            var front = GetForegroundWindow();
            int mode = MinimizeMode(accepted,front==browser,front==zoom,next,true);
            if (mode==0 || (mode==6 && !NextIsDialer(zoom,browser))) return false;
            return authorized() && GetForegroundWindow()==front && ShowWindowAsync(zoom,mode);
        }
        internal static bool Confirmed(bool requested, bool minimized, bool inFront) {
            return requested && minimized && inFront;
        }
    }

    // A message-only window, registered only for the short launch interval.
    // Mouse only. Retain a single cancellation bit, never coordinates or text.
    internal sealed class MouseGuard : NativeWindow, IDisposable {
        [StructLayout(LayoutKind.Sequential)] struct Device {
            public ushort page, usage; public uint flags; public IntPtr target;
        }
        [StructLayout(LayoutKind.Sequential)] struct Header {
            public uint type, size; public IntPtr device, parameter;
        }
        [StructLayout(LayoutKind.Sequential)] struct Packet {
            public Header header; public uint flags, buttons, raw; public int x,y; public uint extra;
        }
        [DllImport("user32.dll")] static extern bool RegisterRawInputDevices(ref Device device, uint count, uint size);
        [DllImport("user32.dll")] static extern uint GetRawInputData(IntPtr handle, uint command, out Packet packet, ref uint bytes, uint header);
        [DllImport("user32.dll")] static extern uint GetMessagePos();
        readonly IntPtr browser;
        readonly Launch attempt;
        readonly bool registered;
        public MouseGuard(IntPtr browser, Launch attempt) {
            this.browser = browser;
            this.attempt = attempt;
            CreateHandle(new CreateParams { Parent=new IntPtr(-3) }); // HWND_MESSAGE
            registered = Register(0x100, Handle); // RIDEV_INPUTSINK
            if (!registered) attempt.Cancel();
        }
        static bool Register(uint flags, IntPtr target) {
            var d = new Device { page=1, usage=2, flags=flags, target=target };
            return RegisterRawInputDevices(ref d, 1, (uint)Marshal.SizeOf(typeof(Device)));
        }
        protected override void WndProc(ref Message message) {
            if (message.Msg == 0xff) { // WM_INPUT
                Packet packet;
                uint size = (uint)Marshal.SizeOf(typeof(Packet));
                if (GetRawInputData(message.LParam,0x10000003,out packet,ref size,
                    (uint)Marshal.SizeOf(typeof(Header))) != (uint)Marshal.SizeOf(typeof(Packet)) || packet.header.type!=0)
                    attempt.Cancel();
                else if (Launch.Press(packet.buttons)) {
                    uint position = GetMessagePos();
                    var point = new System.Drawing.Point(unchecked((short)position),unchecked((short)(position >> 16)));
                    attempt.Pointer(packet.buttons,Focus.GetAncestor(Focus.WindowFromPoint(point),2)==browser);
                }
            }
            base.WndProc(ref message);
        }
        public void Dispose() {
            if (registered) Register(1, IntPtr.Zero); // RIDEV_REMOVE
            DestroyHandle();
        }
    }

    internal sealed class Launch {
        bool cancelled, spent;
        long observed = -1;
        internal static bool Press(uint buttons) { return (buttons & 0x155) != 0; }
        internal void Pointer(uint buttons,bool inside) { if (Press(buttons) && !inside) Cancel(); }
        internal void Cancel() { cancelled=true; }
        internal bool Valid(long ms,bool signal,bool modifier,bool otherApp) {
            if (ms<0 || ms>=1800 || !signal || modifier || otherApp) Cancel();
            return !cancelled;
        }
        internal bool Take(long ms,bool signal,bool modifier,bool otherApp,bool mainZoom) {
            if (!Valid(ms,signal,modifier,otherApp) || spent) return false;
            if (!mainZoom) { if (observed>=0) Cancel(); return false; }
            if (observed<0) observed=ms;
            if (ms-observed<40) return false;
            spent=true;
            return true;
        }
    }

    internal sealed class Watcher {
        public volatile bool Paused;
        public volatile bool Stopped;
        public volatile string Status = "Ready for an Omira call";
        int generation;
        public void Pause(bool paused) {
            Paused = paused;
            Interlocked.Increment(ref generation);
            Status = paused ? "Paused" : "Ready for an Omira call";
        }
        void WatchLaunch(IntPtr browser) {
            var elapsed = Stopwatch.StartNew();
            var launch = new Launch();
            int session = Volatile.Read(ref generation);
            if (Focus.Modifier() || Focus.GetForegroundWindow()!=browser) return;
            using (var mouse = new MouseGuard(browser,launch)) {
                if (!Focus.ConfirmDial(browser)) return;
                Func<bool> valid = () => {
                    Application.DoEvents(); // pump the mouse-only queue on this worker
                    return !Paused && !Stopped && session == Volatile.Read(ref generation)
                        && launch.Valid(elapsed.ElapsedMilliseconds,Focus.Visible(browser)
                            && Focus.LaunchTitle(Focus.Title(browser)),Focus.Modifier(),false);
                };
                while (valid()) {
                    var front = Focus.GetForegroundWindow();
                    bool other = front!=IntPtr.Zero && front!=browser;
                    bool zoom = other && Focus.MainZoom(front);
                    if (other && !zoom) return;
                    if (!launch.Take(elapsed.ElapsedMilliseconds,true,false,false,zoom)) { Thread.Sleep(8); continue; }
                    bool requested = Focus.ReturnToDialer(browser,front,()=>valid() && Focus.MainZoom(front));
                    for (int i=0; requested && i<25 && !Stopped && !Paused; i++) {
                        if (Focus.IsIconic(front) && Focus.GetForegroundWindow() == browser) break;
                        Thread.Sleep(12);
                    }
                    if (!Stopped && !Paused && session == Volatile.Read(ref generation))
                        Status = Focus.Confirmed(requested,Focus.IsIconic(front),Focus.GetForegroundWindow()==browser)
                            ? "Omira in front, Zoom minimized at " + DateTime.Now.ToShortTimeString()
                            : "Could not confirm focus and minimization";
                    return;
                }
            }
        }
        public void Run() {
            IntPtr consumed = IntPtr.Zero;
            while (!Stopped) {
                Thread.Sleep(20);
                try {
                    if (consumed != IntPtr.Zero && !Focus.LaunchTitle(Focus.Title(consumed))) consumed = IntPtr.Zero;
                    var window = Focus.GetForegroundWindow();
                    if (window == IntPtr.Zero || window == consumed || !Focus.LaunchTitle(Focus.Title(window))
                        || !Focus.IsBrowser(Focus.App(window))) continue;
                    consumed = window;
                    if (!Paused && !Stopped) WatchLaunch(window);
                } catch (Exception) {
                    // Never retry a switch when the browser or window changed.
                    Status = "Could not verify the dialer window";
                }
            }
        }
    }
}
