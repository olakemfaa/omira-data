using System;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Omira Dialer Helper")]
[assembly: System.Reflection.AssemblyVersion("1.2.0.0")]

namespace Omira {
    internal sealed class Tray : ApplicationContext {
        readonly Watcher watcher = new Watcher();
        readonly Thread thread;
        readonly NotifyIcon icon;
        readonly ContextMenuStrip menu = new ContextMenuStrip();
        readonly ToolStripMenuItem status = new ToolStripMenuItem();
        readonly ToolStripMenuItem pause = new ToolStripMenuItem("Pause");
        readonly ToolStripMenuItem startup = new ToolStripMenuItem("Start when I sign in");
        static readonly string StartupShortcut = Path.Combine(Environment.GetFolderPath(
            Environment.SpecialFolder.Startup), "Omira Dialer Helper.lnk");
        static readonly string Shortcut = Path.Combine(Environment.GetFolderPath(
            Environment.SpecialFolder.Programs), "Omira Dialer Helper.lnk");
        public Tray() {
            status.Enabled = false;
            menu.Items.Add(status);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(pause);
            pause.Click += delegate { watcher.Pause(!watcher.Paused); };
            menu.Items.Add(startup);
            startup.Click += delegate {
                try {
                    if (File.Exists(StartupShortcut)) File.Delete(StartupShortcut);
                    else File.Copy(Shortcut, StartupShortcut);
                } catch (Exception e) { MessageBox.Show(e.Message, "Couldn't update sign-in preference"); }
            };
            menu.Opening += delegate {
                status.Text = watcher.Status;
                pause.Text = watcher.Paused ? "Resume" : "Pause";
                startup.Checked = File.Exists(StartupShortcut);
                startup.Enabled = File.Exists(Shortcut) || startup.Checked;
            };
            menu.Items.Add("Run a no-call check", null, delegate {
                bool wasPaused = watcher.Paused;
                watcher.Pause(true);
                try { Check.Run(); } finally { watcher.Pause(wasPaused); }
            });
            menu.Items.Add("Exit", null, delegate { ExitThread(); });
            icon = new NotifyIcon { Icon = SystemIcons.Application, Text = "Omira Dialer Helper",
                Visible = true, ContextMenuStrip = menu };
            thread = new Thread(watcher.Run) { IsBackground = true };
            thread.SetApartmentState(ApartmentState.MTA);
            thread.Start();
        }
        protected override void ExitThreadCore() {
            watcher.Stopped = true;
            thread.Join(500);
            icon.Visible = false;
            icon.Dispose();
            menu.Dispose();
            base.ExitThreadCore();
        }
        [STAThread]
        static void Main(string[] args) {
            Application.EnableVisualStyles();
            if (args.Length == 1 && args[0] == "--check") { Check.Run(); return; }
            bool first;
            using (var guard = new Mutex(true, @"Local\OmiraData.DialerHelper", out first)) {
                if (!first) { MessageBox.Show("Omira Dialer Helper is already running in your system tray."); return; }
                if (args.Length == 1 && args[0] == "--install") {
                    try {
                        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
                        dynamic link = shell.CreateShortcut(Shortcut);
                        link.TargetPath = Application.ExecutablePath;
                        link.WorkingDirectory = Application.StartupPath;
                        link.Save();
                    } catch (Exception e) {
                        MessageBox.Show(e.Message, "Could not create the Start menu shortcut");
                        return;
                    }
                }
                Application.Run(new Tray());
            }
        }
    }

    // Both windows belong to this check. No browser, Zoom or phone API is involved.
    internal static class Check {
        public static void Run() {
            using (var desk = new Form { Text = "Omira Dialer Helper · No-call check", Width = 485, Height = 215,
                StartPosition = FormStartPosition.CenterScreen, MaximizeBox = false })
            using (var phone = new Form { Text = "Simulated phone window", Width = 340, Height = 130,
                StartPosition = FormStartPosition.CenterScreen })
            using (var timer = new System.Windows.Forms.Timer { Interval = 450 }) {
                var result = new Label { Dock = DockStyle.Fill, Padding = new Padding(24), Font = new Font("Segoe UI", 11),
                    Text = "Checking window focus with two sample windows. No numbers will be dialed." };
                desk.Controls.Add(result);
                phone.Controls.Add(new Label { Text = "Simulating a window switch…", Dock = DockStyle.Fill,
                    TextAlign = ContentAlignment.MiddleCenter });
                int step = 0;
                timer.Tick += delegate {
                    if (step == 0 && Focus.GetForegroundWindow() == desk.Handle) {
                        phone.Show(); phone.Activate(); step++; return;
                    }
                    if (step == 1 && !phone.IsDisposed && Focus.ReturnToDialer(desk.Handle, phone.Handle, () => true)) {
                        step++; return;
                    }
                    timer.Stop();
                    bool minimized = !phone.IsDisposed && Focus.IsIconic(phone.Handle);
                    bool active = Focus.GetForegroundWindow() == desk.Handle;
                    bool ok = Focus.Confirmed(step == 2, minimized, active);
                    if (!phone.IsDisposed) phone.Close();
                    result.Text = ok ? "Sample phone minimized and sample dialer focused. This checks two sample windows only. No live Zoom call or switch detection was tested."
                        : String.Format("Check incomplete at step {0}. Minimized {1}, focused {2}. No call was placed.",step,minimized,active);
                };
                desk.Shown += delegate { timer.Start(); };
                desk.ShowDialog();
            }
        }
    }
}
