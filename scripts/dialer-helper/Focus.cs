using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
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
        [StructLayout(LayoutKind.Sequential)] struct LastInput { public uint size, time; }
        [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput info);

        internal static uint InputTime() {
            LastInput input = new LastInput { size = 8 };
            return GetLastInputInfo(ref input) ? input.time : 0;
        }
        internal static bool Uninterrupted(uint last, uint now, uint input, long elapsed) {
            return last != 0 && last == input && unchecked(now - last) >= 65 && elapsed <= 1800;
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
        static Condition Property(AutomationProperty key, object value) {
            return new PropertyCondition(key, value);
        }
        static bool NamedButton(AutomationElement doc, params string[] names) {
            var labels = Array.ConvertAll<string,Condition>(names, name => Property(AutomationElement.NameProperty, name));
            return doc.FindFirst(TreeScope.Descendants, new AndCondition(
                Property(AutomationElement.ControlTypeProperty, ControlType.Button),
                labels.Length == 1 ? labels[0] : new OrCondition(labels))) != null;
        }
        // Look only at the top browser document and known state labels, never input fields.
        // Older Omira releases have the dock timer and campaign controls but no launch title.
        internal static bool Eligible(string address, string title, Func<string[],bool> buttons, Func<bool> ringing) {
            if (!IsOmira(address)) return false;
            if (LaunchTitle(title)) return true;
            string path = new Uri(address).AbsolutePath;
            if (path == "/sales/manual" && title.Contains("Manual dial | OMIRA DATA"))
                return buttons(new[] { "Open Zoom Phone", "Controls connected" }) &&
                    buttons(new[] { "Calling, 0:00", "Calling, 0:01", "Calling, 0:02", "Calling, 0:03" });
            return path == "/sales/dialer" && title.Contains("Dialer | OMIRA DATA") &&
                buttons(new[] { "I did not place this call" }) && buttons(new[] { "Zoom Phone controls" }) && ringing();
        }
        internal static bool ConfirmDial(IntPtr browser) {
            var root = AutomationElement.FromHandle(browser);
            var doc = root.FindFirst(TreeScope.Descendants,
                Property(AutomationElement.ControlTypeProperty, ControlType.Document));
            if (doc == null) return false;
            string address = doc.GetCurrentPropertyValue(ValuePattern.ValueProperty) as string;
            return Eligible(address, Title(browser), names => NamedButton(doc, names), () =>
                doc.FindFirst(TreeScope.Descendants, new OrCondition(Property(AutomationElement.NameProperty, "Ringing"),
                    Property(AutomationElement.NameProperty, "Auto-dial off · Ringing"))) != null);
        }
        internal static bool Visible(IntPtr handle) {
            return IsWindowVisible(handle) && IsWindowEnabled(handle) && !IsIconic(handle);
        }
        // Never close a window or end a phone call. If Windows refuses activation,
        // minimizing normally returns focus to the previous window in the Z order.
        internal static bool ReturnToDialer(IntPtr browser, IntPtr zoom) {
            if (!Visible(browser) || GetForegroundWindow() != zoom) return false;
            if (!ShowWindowAsync(zoom, 6)) return false; // SW_MINIMIZE
            if (GetForegroundWindow() == zoom) SetForegroundWindow(browser);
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
        public void Run() {
            IntPtr prior = IntPtr.Zero;
            bool browser = false;
            long nextEligible = 0;
            long lastSeen = 0;
            var uptime = Stopwatch.StartNew();
            int lastGeneration = 0;
            while (!Stopped) {
                Thread.Sleep(40);
                try {
                    IntPtr current = Focus.GetForegroundWindow();
                    int session = Volatile.Read(ref generation);
                    if (Paused || session != lastGeneration) {
                        prior = IntPtr.Zero; browser = false; lastGeneration = session; continue;
                    }
                    // Windows can report no foreground window briefly during activation.
                    if (current == IntPtr.Zero) continue;
                    if (uptime.ElapsedMilliseconds - lastSeen > 250) browser = false;
                    lastSeen = uptime.ElapsedMilliseconds;
                    if (prior == current) continue;
                    IntPtr from = prior;
                    bool fromBrowser = browser;
                    prior = current;
                    browser = Focus.IsBrowser(Focus.App(current));
                    if (!fromBrowser || browser || uptime.ElapsedMilliseconds < nextEligible ||
                        !Focus.MainZoom(current) || !Focus.Visible(from) ||
                        !Focus.Title(from).Contains("| OMIRA DATA")) continue;
                    uint input = Focus.InputTime(), now = unchecked((uint)Environment.TickCount);
                    var elapsed = Stopwatch.StartNew();
                    // Zoom sometimes comes forward before the live phone dock repaints.
                    while (!Stopped && !Paused && session == Volatile.Read(ref generation) &&
                           Focus.Uninterrupted(input, now, Focus.InputTime(), elapsed.ElapsedMilliseconds) &&
                           Focus.GetForegroundWindow() == current && Focus.Visible(from)) {
                        if (!Focus.ConfirmDial(from)) { Thread.Sleep(90); continue; }
                        if (!Stopped && !Paused && session == Volatile.Read(ref generation) &&
                            Focus.MainZoom(current) && Focus.IsBrowser(Focus.App(from)) &&
                            Focus.Uninterrupted(input, now, Focus.InputTime(), elapsed.ElapsedMilliseconds) &&
                            Focus.ReturnToDialer(from, current)) {
                            nextEligible = uptime.ElapsedMilliseconds + 2200;
                            Status = "Last switch handled at " + DateTime.Now.ToShortTimeString();
                        }
                        break;
                    }
                } catch (Exception) {
                    // A closed, inaccessible or changing window is never a reason to force focus.
                    prior = IntPtr.Zero; browser = false;
                }
            }
        }
    }
}
