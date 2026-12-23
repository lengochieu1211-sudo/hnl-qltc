using System;
using System.Collections.Generic;
using System.Linq;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq.Expressions;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace QLTCAnPhu
{
    internal sealed class DesktopWebShellForm : Form
    {
        internal static DesktopWebShellForm Current { get; private set; }

        private readonly TableLayoutPanel rootLayout;
        private readonly Panel toolbarPanel;
        private readonly FlowLayoutPanel navPanel;
        private readonly TableLayoutPanel footerPanel;
        private readonly Panel contentHost;
        private readonly Panel webHost;
        private readonly Panel homeHost;
        private readonly PictureBox brandLogo;
        private readonly Label brandLabel;
        private readonly Label releaseLabel;
        private readonly Label webStatusLabel;
        private readonly Label syncStatusLabel;
        private readonly Button syncButton;
        private readonly Button reloadButton;
        private readonly Button moreButton;
        private readonly Button compactButton;
        private readonly ToolTip chromeToolTip;
        private readonly DesktopLocalStore localStore;
        private readonly FloatingToolsButton floatingToolsButton;
        private FloatingToolsMenuFilter floatingToolsMenuFilter;
        private int? toolsDismissMessageTime;
        private bool floatingPointerProbeStarted;
        private bool toolsOnLeft;
        private double toolsVerticalRatio;
        private Point toolsDragStart;
        private Point toolsDragOrigin;
        private bool toolsDragging;
        private readonly NotifyIcon trayIcon;
        private readonly System.Windows.Forms.Timer maintenanceTimer;
        private Panel downloadNoticePanel;
        private Label downloadTitleLabel;
        private Label downloadPathLabel;
        private Button downloadOpenFileButton;
        private Button downloadOpenFolderButton;
        private Button downloadDismissButton;
        private ToolStripMenuItem recentDownloadMenuItem;
        private string lastDownloadedPath;
        private ContextMenuStrip moreMenu;
        private ContextMenuStrip syncMenu;
        private Program.DesktopUiTheme theme;
        private EmbeddedWebViewRuntime embeddedRuntime;
        private bool webInitializationStarted;
        private bool allowClose;
        private bool compactChrome;
        // Isolated Option A test: only a separately built DEV executable opts in.
        private static bool UseRailToolbar { get { return Program.IsDevBuild(); } }
        private bool railToolbarActive, railToolbarBusy, railWebActive;
        private int railLeft, railHeight, railSmokeStep, railRightGutter;
        private int railScrollbarAttempts;
        private int railInvalidSamples, railTransientSamples, railFallbackTransitions, railSmokeFallbackBaseline, railSmokeTransientBaseline;
        private int railSmokeLocalScanCompleted;
        private string railSmokeLocalScanError;
        private Size railSmokeOriginalSize;
        private string railClipSignature = string.Empty;
        private Rectangle railGroupBounds = Rectangle.Empty;
        private Color railBackdrop = Color.Empty;
        private Color railBackground = Color.Empty;
        private string railSmokePixelSignature = string.Empty;
        private int railSmokePixelAttempts;
        private double railSmokeBaseDpr = 1.0;
        private bool railSmokeFinished, railSmokeRequested;
        private readonly System.Windows.Forms.Timer railToolbarTimer;
        private FormWindowState restoreWindowState = FormWindowState.Normal;
        private int maintenanceRunning;

        private const float NormalHeaderHeight = 38F;
        private const float RailNormalHeaderHeight = 32F;
        private const float RailCompactHeaderHeight = 26F;
        private const float CompactHeaderHeight = 28F;
        private const float NormalFooterHeight = 0F;

        internal DesktopWebShellForm()
        {
            Current = this;
            theme = Program.DesktopUiTheme.ReadFromSystem();

            Text = Program.GetAppDisplayName();
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(980, 680);
            Size = new Size(1280, 820);
            if (!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_SMOKE_FILE")) &&
                !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_PROBE_FILE"))) {
                // CI desktops can be smaller than the default app window; capture all four
                // corners of the actual native group inside the screen, never clipped.
                Rectangle work=Screen.PrimaryScreen.WorkingArea;
                StartPosition=FormStartPosition.Manual;
                MinimumSize=new Size(Math.Min(980,work.Width-16),Math.Min(680,work.Height-16));
                Bounds=new Rectangle(work.Left+8,work.Top+8,Math.Min(1280,work.Width-16),Math.Min(820,work.Height-16));
            }
            Font = new Font("Segoe UI", 10F, FontStyle.Regular, GraphicsUnit.Point);
            AutoScaleMode = AutoScaleMode.Dpi;
            try
            {
                Icon = Program.LoadBrandIcon(32);
                if (Icon == null) Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            KeyPreview = true;

            rootLayout = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 3,
                Padding = new Padding(0),
                Margin = new Padding(0),
                Tag = "root"
            };
            rootLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, NormalHeaderHeight));
            rootLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            rootLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, NormalFooterHeight));
            Controls.Add(rootLayout);

            toolbarPanel = new Panel
            {
                Dock = DockStyle.Fill,
                Padding = new Padding(8, 3, 8, 3),
                Margin = new Padding(0),
                Tag = "header"
            };
            rootLayout.Controls.Add(toolbarPanel, 0, 0);

            if (Icon != null)
            {
                brandLogo = new PictureBox
                {
                    Size = new Size(28, 28),
                    Location = new Point(10, 9),
                    SizeMode = PictureBoxSizeMode.Zoom,
                    Image = Program.LoadBrandBitmap() ?? Icon.ToBitmap(),
                    BackColor = Color.Transparent,
                    Visible = false
                };
                toolbarPanel.Controls.Add(brandLogo);
            }

            brandLabel = new Label
            {
                AutoSize = true,
                Text = Program.GetAppDisplayName(),
                Font = new Font("Segoe UI", 11.5F, FontStyle.Bold),
                Location = new Point(46, 5),
                Tag = "title",
                Visible = false
            };
            toolbarPanel.Controls.Add(brandLabel);

            releaseLabel = new Label
            {
                AutoSize = true,
                Text = Program.GetReleaseTag() + (Program.IsDevBuild() ? " • DEV" : string.Empty),
                Font = new Font("Segoe UI", 8F, FontStyle.Bold),
                Location = new Point(47, 25),
                Tag = "subtle",
                Visible = false
            };
            toolbarPanel.Controls.Add(releaseLabel);

            navPanel = new FlowLayoutPanel
            {
                AutoSize = false,
                Height = 34,
                FlowDirection = FlowDirection.LeftToRight,
                WrapContents = false,
                Location = new Point(8, 3),
                Padding = new Padding(0),
                Margin = new Padding(0),
                Tag = "header"
            };
            // Width/right position are managed explicitly so WinForms DPI scaling cannot
            // apply a second right-anchor adjustment and clip the native action group.
            navPanel.Anchor = AnchorStyles.Top;
            toolbarPanel.Controls.Add(navPanel);
            navPanel.Paint += PaintRailGroupSeparators;
            toolbarPanel.Resize += delegate { PositionToolbarActions(); };

            syncButton = MakeToolbarButton(string.Empty, 30);
            syncButton.Height = 30;
            syncButton.Margin = new Padding(0, 1, 1, 1);
            syncButton.Padding = new Padding(0);
            syncButton.Tag = "toolbar-icon-success";
            SetToolbarGlyph(syncButton, ToolbarGlyph.SyncOk);
            ((RoundedToolbarButton)syncButton).FallbackText = "ĐB";
            syncButton.AccessibleName = "Trạng thái hàng đợi tệp trên máy, không phải trạng thái Cloud";
            syncButton.Click += delegate { ShowSyncMenu(); };
            navPanel.Controls.Add(syncButton);

            reloadButton = MakeToolbarButton(string.Empty, 30);
            reloadButton.Height = 30;
            reloadButton.Margin = new Padding(0, 1, 1, 1);
            reloadButton.Padding = new Padding(0);
            reloadButton.Tag = "toolbar-icon";
            SetToolbarGlyph(reloadButton, ToolbarGlyph.Reload);
            ((RoundedToolbarButton)reloadButton).FallbackText = "Tải";
            reloadButton.AccessibleName = "Tải lại HNL QLTC sau khi kiểm tra đồng bộ";
            reloadButton.Click += delegate { ConfirmNativeReload(); };
            navPanel.Controls.Add(reloadButton);

            moreButton = MakeToolbarButton(string.Empty, 30);
            moreButton.Height = 30;
            moreButton.Margin = new Padding(0, 1, 1, 1);
            moreButton.Padding = new Padding(0);
            moreButton.Tag = "toolbar-icon";
            SetToolbarGlyph(moreButton, ToolbarGlyph.More);
            ((RoundedToolbarButton)moreButton).FallbackText = "Menu";
            moreButton.AccessibleName = "Tùy chọn khác";
            navPanel.Controls.Add(moreButton);

            compactButton = MakeToolbarButton(string.Empty, 30);
            compactButton.Height = 30;
            compactButton.Margin = new Padding(0, 1, 0, 1);
            compactButton.Padding = new Padding(0);
            compactButton.Tag = "toolbar-icon";
            SetToolbarGlyph(compactButton, ToolbarGlyph.Collapse);
            ((RoundedToolbarButton)compactButton).FallbackText = "Gọn";
            compactButton.AccessibleName = "Thu gọn thanh ứng dụng";
            compactButton.Click += delegate { SetCompactChrome(!compactChrome); };
            navPanel.Controls.Add(compactButton);

            chromeToolTip = new ToolTip
            {
                AutoPopDelay = 6000,
                InitialDelay = 400,
                ReshowDelay = 150,
                ShowAlways = true
            };
            chromeToolTip.SetToolTip(syncButton, "Hàng đợi tệp trên máy; trạng thái Firebase/R2 xem trong ứng dụng");
            chromeToolTip.SetToolTip(reloadButton, "Kiểm tra trạng thái đồng bộ trước khi tải lại");
            chromeToolTip.SetToolTip(moreButton, "Công cụ và tùy chọn khác");
            chromeToolTip.SetToolTip(compactButton, "Thu gọn thanh trên và ẩn thanh trạng thái dưới");

            moreMenu = BuildMoreMenu();
            syncMenu = BuildSyncMenu();
            moreButton.Click += delegate { ShowMoreMenu(moreButton); };
            PositionToolbarActions();

            contentHost = new Panel
            {
                Dock = DockStyle.Fill,
                Padding = new Padding(0),
                Margin = new Padding(0),
                Tag = "root"
            };
            rootLayout.Controls.Add(contentHost, 0, 1);

            webHost = new Panel
            {
                Dock = DockStyle.Fill,
                Padding = new Padding(0),
                Margin = new Padding(0),
                Tag = "root"
            };
            contentHost.Controls.Add(webHost);

            homeHost = BuildHomePanel();
            homeHost.Dock = DockStyle.Fill;
            contentHost.Controls.Add(homeHost);

            // DEV only: no extra strip; overlay just one clipped native button.
            if (Program.IsDevBuild() && !UseRailToolbar)
            {
                rootLayout.RowStyles[0].Height = 0F;
                toolbarPanel.Visible = false;
                floatingToolsButton = new FloatingToolsButton();
                contentHost.Controls.Add(floatingToolsButton);
                WireFloatingTools();
            }

            // Download feedback must never sit inside the WebView/content layer because it
            // can cover report dialogs and mobile-style modals. RC2.2.26.10 surfaces
            // completion through the Windows notification area and the persistent
            // "... > File vừa tải" menu instead of mounting an in-content overlay.

            footerPanel = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 2,
                RowCount = 1,
                Padding = new Padding(14, 0, 14, 0),
                Margin = new Padding(0),
                Tag = "root"
            };
            footerPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 55F));
            footerPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 45F));
            rootLayout.Controls.Add(footerPanel, 0, 2);

            webStatusLabel = new Label
            {
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                Text = "Đang chuẩn bị HNL QLTC...",
                Tag = "muted"
            };
            footerPanel.Controls.Add(webStatusLabel, 0, 0);

            syncStatusLabel = new Label
            {
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleRight,
                Text = "Đồng bộ: đang kiểm tra",
                Tag = "muted"
            };
            footerPanel.Controls.Add(syncStatusLabel, 1, 0);
            footerPanel.Visible = false;

            Program.DesktopPaths.EnsureWorkspace();
            if (floatingToolsButton != null)
            {
                LoadFloatingToolsPosition();
                PositionFloatingTools();
            }
            localStore = DesktopLocalStore.TryOpen(Program.DesktopPaths.LocalDatabase);
            RefreshSyncStatus();

            trayIcon = new NotifyIcon
            {
                Text = Program.GetAppDisplayName(),
                Visible = true,
                Icon = Icon
            };
            var trayMenu = new ContextMenuStrip();
            trayMenu.Items.Add("Mở " + Program.GetAppDisplayName(), null, delegate { RestoreFromTray(); ShowWebApp(); });
            trayMenu.Items.Add("Công cụ máy tính", null, delegate { RestoreFromTray(); ShowHome(); });
            trayMenu.Items.Add("Trung tâm đồng bộ", null, delegate { RestoreFromTray(); OpenSyncCenter(); });
            trayMenu.Items.Add(new ToolStripSeparator());
            trayMenu.Items.Add("Thoát", null, delegate { allowClose = true; Close(); });
            trayIcon.ContextMenuStrip = trayMenu;
            trayIcon.DoubleClick += delegate { RestoreFromTray(); ShowWebApp(); };

            maintenanceTimer = new System.Windows.Forms.Timer { Interval = 30000 };
            maintenanceTimer.Tick += delegate { RunBackgroundMaintenance(); };
            maintenanceTimer.Start();

            railToolbarTimer = new System.Windows.Forms.Timer { Interval = 250 };
            railToolbarTimer.Tick += delegate { RefreshRailToolbar(); };
            if (UseRailToolbar)
            {
                contentHost.ClientSizeChanged += delegate { if (railToolbarActive) LayoutRailToolbar(); };
                railToolbarTimer.Start();
            }

            KeyDown += delegate(object sender, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.F11)
                {
                    if (floatingToolsButton != null)
                    {
                        floatingToolsButton.Focus();
                        ShowMoreMenu(floatingToolsButton);
                    }
                    else SetCompactChrome(!compactChrome);
                    e.Handled = true;
                    e.SuppressKeyPress = true;
                }
            };

            Resize += delegate
            {
                if (WindowState == FormWindowState.Minimized)
                {
                    Hide();
                    trayIcon.ShowBalloonTip(1200, "HNL QLTC", "Ứng dụng vẫn đang chạy ở khay hệ thống.", ToolTipIcon.Info);
                }
                else
                {
                    restoreWindowState = WindowState;
                }
            };

            FormClosing += delegate(object sender, FormClosingEventArgs e)
            {
                if (!allowClose && e.CloseReason == CloseReason.UserClosing)
                {
                    e.Cancel = true;
                    Hide();
                    trayIcon.ShowBalloonTip(1200, "HNL QLTC", "Đã thu nhỏ xuống khay hệ thống. Chọn Thoát để đóng hoàn toàn.", ToolTipIcon.Info);
                }
            };

            SystemEvents.UserPreferenceChanged += OnUserPreferenceChanged;
            Shown += delegate
            {
                ApplyTheme();
                BeginInvoke((MethodInvoker)delegate { ShowWebApp(); });
            };
            FormClosed += delegate
            {
                maintenanceTimer.Stop();
                railToolbarTimer.Stop();
                railToolbarTimer.Dispose();
                maintenanceTimer.Dispose();
                if (embeddedRuntime != null) embeddedRuntime.Dispose();
                localStore.Dispose();
                trayIcon.Visible = false;
                trayIcon.Dispose();
                if (floatingToolsMenuFilter != null) Application.RemoveMessageFilter(floatingToolsMenuFilter);
                if (syncMenu != null) syncMenu.Dispose();
                if (moreMenu != null) moreMenu.Dispose();
                chromeToolTip.Dispose();
                SystemEvents.UserPreferenceChanged -= OnUserPreferenceChanged;
                if (ReferenceEquals(Current, this)) Current = null;
            };
        }

        internal void ShowWebApp()
        {
            if (InvokeRequired)
            {
                BeginInvoke((MethodInvoker)ShowWebApp);
                return;
            }

            webHost.BringToFront();
            // ShowWebApp also serves the native scan/open and tray entry points.
            // Raising the WebView HWND must not bury the already-active rail overlay.
            if (UseRailToolbar && railToolbarActive && toolbarPanel.Parent == contentHost)
                toolbarPanel.BringToFront();
            SetNavigationState(true);
            if (!webInitializationStarted)
            {
                InitializeEmbeddedWeb();
                return;
            }

            if (embeddedRuntime != null && embeddedRuntime.IsReady)
            {
                // Preserve the live WebView when returning from the native home/tray.
                // Re-navigating to BuildAppUrl here reloads React and can discard an
                // in-progress form that the user temporarily left to copy information.
                webStatusLabel.Text = "HNL QLTC đang chạy bên trong ứng dụng Windows.";
            }
        }

        private void InitializeEmbeddedWeb()
        {
            webInitializationStarted = true;
            webHost.Controls.Clear();
            webStatusLabel.Text = "Đang khởi tạo WebView2...";

            try
            {
                embeddedRuntime = new EmbeddedWebViewRuntime(
                    webHost,
                    Program.DesktopPaths.WebView2Profile,
                    Program.BuildAppUrl(),
                    delegate(string message)
                    {
                        try
                        {
                            bool ready = message.IndexOf("WebView2 sẵn sàng", StringComparison.OrdinalIgnoreCase) >= 0;
                            if (IsDisposed) return;
                            BeginInvoke((MethodInvoker)delegate
                            {
                                if (ready)
                                {
                                    string smoke = Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_SMOKE_FILE");
                                    if (UseRailToolbar && !string.IsNullOrWhiteSpace(smoke))
                                    {
                                        railSmokeRequested = true;
                                        Activate();
                                        RefreshRailToolbar();
                                    }
                                    else if (!string.IsNullOrWhiteSpace(smoke) && floatingToolsButton != null)
                                    {
                                        PositionFloatingTools();
                                        if (!VerifyFloatingToolsLayout()) WriteWebViewSmokeMarker("FAIL|FLOATING_TOOLS_LAYOUT");
                                        else StartFloatingPointerProbe();
                                    }
                                    else WriteWebViewSmokeMarker("READY|" + Program.GetReleaseTag());
                                }
                                webStatusLabel.Text = message;
                                RefreshSyncStatus();
                            });
                        }
                        catch { }
                    },
                    delegate(string error)
                    {
                        WriteWebViewSmokeMarker("FAIL|" + error);
                        try
                        {
                            if (IsDisposed) return;
                            BeginInvoke((MethodInvoker)delegate { ShowWebViewFailure(error); });
                        }
                        catch { }
                    },
                    delegate(string state, string path, string detail)
                    {
                        ShowDownloadNotice(state, path, detail);
                    }
                );
                embeddedRuntime.Start();
            }
            catch (Exception ex)
            {
                ShowWebViewFailure(ex.Message);
            }
        }

        private void ShowWebViewFailure(string error)
        {
            SetRailToolbarLayout(false, 0, 0);
            webHost.Controls.Clear();
            var card = new Panel
            {
                Width = 680,
                Height = 300,
                Padding = new Padding(28),
                Tag = "card"
            };
            webHost.Controls.Add(card);

            Action centerCard = delegate
            {
                card.Location = new Point(
                    Math.Max(18, (webHost.ClientSize.Width - card.Width) / 2),
                    Math.Max(18, (webHost.ClientSize.Height - card.Height) / 2)
                );
            };
            webHost.Resize += delegate { centerCard(); };
            centerCard();

            var title = new Label
            {
                AutoSize = true,
                Text = "Không thể khởi tạo chế độ nhúng WebView2",
                Font = new Font("Segoe UI", 16F, FontStyle.Bold),
                Location = new Point(28, 28),
                Tag = "title"
            };
            card.Controls.Add(title);

            var body = new Label
            {
                AutoSize = false,
                Width = 610,
                Height = 100,
                Text = "HNL QLTC ưu tiên chạy ngay bên trong EXE để không mở tab trình duyệt mới.\r\n\r\n" +
                       "WebView2 chưa sẵn sàng trên máy này. Bạn có thể thử lại hoặc dùng trình duyệt làm phương án dự phòng.\r\n" +
                       "Chi tiết: " + error,
                Location = new Point(28, 74),
                Tag = "body"
            };
            card.Controls.Add(body);

            var retry = MakeToolbarPrimaryButton("Thử lại WebView2", 160);
            retry.Location = new Point(28, 205);
            retry.Click += delegate
            {
                if (embeddedRuntime != null) embeddedRuntime.Dispose();
                embeddedRuntime = null;
                webInitializationStarted = false;
                InitializeEmbeddedWeb();
            };
            card.Controls.Add(retry);

            var browser = MakeToolbarButton("Mở bằng trình duyệt", 170);
            browser.Location = new Point(202, 205);
            browser.Click += delegate { Program.OpenHnlQltcExternal(); };
            card.Controls.Add(browser);

            Program.DesktopUiTheme.ApplyToForm(this, theme);
            webStatusLabel.Text = "WebView2 chưa sẵn sàng • Trình duyệt chỉ là phương án dự phòng.";
        }

        private Panel BuildHomePanel()
        {
            var panel = new Panel
            {
                Dock = DockStyle.Fill,
                Padding = new Padding(32),
                Tag = "root"
            };

            var heading = new Label
            {
                AutoSize = true,
                Text = "Công cụ máy tính",
                Font = new Font("Segoe UI", 20F, FontStyle.Bold),
                Location = new Point(32, 28),
                Tag = "title"
            };
            panel.Controls.Add(heading);

            var sub = new Label
            {
                AutoSize = true,
                Text = "Chỉ mở khi cần. HNL QLTC vẫn là màn hình làm việc chính.",
                Location = new Point(35, 68),
                Tag = "muted"
            };
            panel.Controls.Add(sub);

            var grid = new TableLayoutPanel
            {
                Location = new Point(32, 112),
                Size = new Size(1050, 250),
                ColumnCount = 2,
                RowCount = 1,
                Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right,
                Tag = "root"
            };
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50F));
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50F));
            grid.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            panel.Controls.Add(grid);

            panel.Resize += delegate
            {
                grid.Size = new Size(Math.Max(620, panel.ClientSize.Width - 64), 250);
            };

            grid.Controls.Add(BuildHomeCard("Dữ liệu HNL trên máy", "Các thư mục người dùng thường cần xem. Công cụ kỹ thuật được ẩn khỏi màn hình này.", new[]
            {
                new HomeAction("Mở Backup", delegate { OpenFolder(Program.DesktopPaths.Backup); }),
                new HomeAction("File đã xuất", delegate { OpenFolder(Program.DesktopPaths.Exports); }),
                new HomeAction("Ảnh local", delegate { OpenFolder(Program.DesktopPaths.Photos); })
            }), 0, 0);

            grid.Controls.Add(BuildHomeCard("Đồng bộ", "Theo dõi dữ liệu local chờ xử lý. Khi mọi thứ bình thường, bạn không cần mở phần chi tiết.", new[]
            {
                new HomeAction("Trung tâm đồng bộ", delegate { OpenSyncCenter(); }),
                new HomeAction("Quét tệp local & mở ứng dụng", delegate { ShowWebApp(); RefreshLocalIndex(false); })
            }), 1, 0);

            var back = MakeToolbarPrimaryButton("← Quay lại HNL QLTC", 180);
            back.Location = new Point(32, 392);
            back.Click += delegate { ShowWebApp(); };
            panel.Controls.Add(back);

            return panel;
        }

        private Panel BuildHomeCard(string title, string description, HomeAction[] actions)
        {
            var card = new Panel
            {
                Dock = DockStyle.Fill,
                Margin = new Padding(8),
                Padding = new Padding(20),
                Tag = "card"
            };

            card.Controls.Add(new Label
            {
                Dock = DockStyle.Top,
                Height = 32,
                Text = title,
                Font = new Font("Segoe UI", 12F, FontStyle.Bold),
                Tag = "section-title"
            });

            card.Controls.Add(new Label
            {
                Dock = DockStyle.Top,
                Height = 70,
                Text = description,
                Tag = "body"
            });

            var buttons = new FlowLayoutPanel
            {
                Dock = DockStyle.Bottom,
                Height = 44,
                FlowDirection = FlowDirection.LeftToRight,
                WrapContents = false,
                Tag = "card"
            };
            card.Controls.Add(buttons);

            foreach (HomeAction action in actions)
            {
                var button = MakeToolbarButton(action.Caption, 0);
                button.AutoSize = true;
                button.Height = 34;
                button.Click += delegate { SafeAction(action.Handler); };
                buttons.Controls.Add(button);
            }

            return card;
        }

        private ContextMenuStrip BuildMoreMenu()
        {
            var menu = new ContextMenuStrip();

            var computer = new ToolStripMenuItem("Công cụ máy tính");
            computer.DropDownItems.Add("Mở Backup", null, delegate { OpenFolder(Program.DesktopPaths.Backup); });
            computer.DropDownItems.Add("File đã xuất", null, delegate { OpenFolder(Program.DesktopPaths.Exports); });
            recentDownloadMenuItem = new ToolStripMenuItem("File vừa tải: chưa có") { Enabled = false };
            recentDownloadMenuItem.Click += delegate { OpenLastDownloadLocation(); };
            computer.DropDownItems.Add(recentDownloadMenuItem);
            computer.DropDownItems.Add("Ảnh local", null, delegate { OpenFolder(Program.DesktopPaths.Photos); });
            computer.DropDownItems.Add(new ToolStripSeparator());
            computer.DropDownItems.Add("Mở màn hình công cụ", null, delegate { ShowHome(); });
            menu.Items.Add(computer);

            var sync = new ToolStripMenuItem("Đồng bộ nâng cao");
            sync.DropDownItems.Add("Hàng đợi tệp trên máy", null, delegate { OpenSyncCenter(); });
            sync.DropDownItems.Add("Quét lại dữ liệu HNL trên máy", null, delegate { RefreshLocalIndex(true); });
            menu.Items.Add(sync);

            var support = new ToolStripMenuItem("Hỗ trợ & kỹ thuật");
            support.DropDownItems.Add("Chẩn đoán", null, delegate { OpenFolder(Program.DesktopPaths.Diagnostics); });
            support.DropDownItems.Add("Logs", null, delegate { OpenFolder(Program.DesktopPaths.Logs); });
            support.DropDownItems.Add("DesktopBridge", null, delegate { OpenFolder(Program.DesktopPaths.DesktopBridge); });
            support.DropDownItems.Add(new ToolStripSeparator());
            support.DropDownItems.Add("Mở bằng trình duyệt", null, delegate { Program.OpenHnlQltcExternal(); });
            menu.Items.Add(support);

            if (Program.IsDevBuild() && !UseRailToolbar)
            {
                menu.Items.Insert(0, new ToolStripMenuItem("Trạng thái đồng bộ", null, delegate { ShowSyncMenu(); }));
                menu.Items.Insert(1, new ToolStripMenuItem("Tải lại", null, delegate { ConfirmNativeReload(); }));
                menu.Items.Insert(2, new ToolStripSeparator());
                menu.Items.Add("Về vị trí mặc định", null, delegate { ResetFloatingTools(); });
                menu.Closing += delegate(object sender, ToolStripDropDownClosingEventArgs e)
                {
                    // Native menu tracking may close first, then dispatch the same
                    // press to the opener. Do not reopen on that press's release.
                    if (e.CloseReason == ToolStripDropDownCloseReason.AppClicked &&
                        floatingToolsButton != null && floatingToolsButton.HitTools(Control.MousePosition))
                        toolsDismissMessageTime = GetMessageTime();
                };
                menu.Opened += delegate { if (floatingToolsButton != null) floatingToolsButton.SetMenuOpen(true); };
                menu.Closed += delegate { if (floatingToolsButton != null) floatingToolsButton.SetMenuOpen(false); };
            }
            else
            {
                var appearance = new ToolStripMenuItem("Giao diện");
                appearance.DropDownItems.Add("Chế độ gọn (F11)", null, delegate { SetCompactChrome(!compactChrome); });
                menu.Items.Add(appearance);
            }

            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Thoát HNL QLTC", null, delegate { allowClose = true; Close(); });
            UpdateRecentDownloadMenu();
            return menu;
        }


        private void BuildDownloadNotice()
        {
            downloadNoticePanel = new Panel
            {
                Visible = false,
                Size = new Size(560, 96),
                Padding = new Padding(12, 9, 12, 9),
                Margin = new Padding(0),
                BorderStyle = BorderStyle.FixedSingle,
                Tag = "card"
            };

            var layout = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 3,
                Padding = new Padding(0),
                Margin = new Padding(0),
                Tag = "card"
            };
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 24F));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 24F));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            downloadNoticePanel.Controls.Add(layout);

            downloadTitleLabel = new Label
            {
                Dock = DockStyle.Fill,
                AutoEllipsis = true,
                TextAlign = ContentAlignment.MiddleLeft,
                Font = new Font("Segoe UI", 9.25F, FontStyle.Bold),
                Text = "Đang tải file...",
                Tag = "title"
            };
            layout.Controls.Add(downloadTitleLabel, 0, 0);

            downloadPathLabel = new Label
            {
                Dock = DockStyle.Fill,
                AutoEllipsis = true,
                TextAlign = ContentAlignment.MiddleLeft,
                Text = string.Empty,
                Tag = "subtle"
            };
            layout.Controls.Add(downloadPathLabel, 0, 1);

            var actions = new FlowLayoutPanel
            {
                Dock = DockStyle.Fill,
                FlowDirection = FlowDirection.RightToLeft,
                WrapContents = false,
                Padding = new Padding(0, 2, 0, 0),
                Margin = new Padding(0),
                Tag = "card"
            };
            layout.Controls.Add(actions, 0, 2);

            downloadDismissButton = MakeToolbarButton("Đóng", 0);
            downloadDismissButton.AutoSize = true;
            downloadDismissButton.Height = 28;
            downloadDismissButton.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            downloadDismissButton.Click += delegate { downloadNoticePanel.Visible = false; };
            actions.Controls.Add(downloadDismissButton);

            downloadOpenFolderButton = MakeToolbarButton("Mở thư mục", 0);
            downloadOpenFolderButton.AutoSize = true;
            downloadOpenFolderButton.Height = 28;
            downloadOpenFolderButton.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            downloadOpenFolderButton.Click += delegate { OpenLastDownloadLocation(); };
            actions.Controls.Add(downloadOpenFolderButton);

            downloadOpenFileButton = MakeToolbarPrimaryButton("Mở file", 0);
            downloadOpenFileButton.AutoSize = true;
            downloadOpenFileButton.Height = 28;
            downloadOpenFileButton.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            downloadOpenFileButton.Click += delegate { OpenLastDownloadedFile(); };
            actions.Controls.Add(downloadOpenFileButton);

            contentHost.Controls.Add(downloadNoticePanel);
            PositionDownloadNotice();
        }

        private void PositionDownloadNotice()
        {
            if (downloadNoticePanel == null || contentHost == null) return;
            int margin = 14;
            int availableWidth = Math.Max(320, contentHost.ClientSize.Width - margin * 2);
            downloadNoticePanel.Width = Math.Min(560, availableWidth);
            downloadNoticePanel.Location = new Point(
                Math.Max(margin, contentHost.ClientSize.Width - downloadNoticePanel.Width - margin),
                Math.Max(margin, contentHost.ClientSize.Height - downloadNoticePanel.Height - margin)
            );
        }

        private void ShowDownloadNotice(string state, string path, string detail)
        {
            if (InvokeRequired)
            {
                try { BeginInvoke((MethodInvoker)delegate { ShowDownloadNotice(state, path, detail); }); } catch { }
                return;
            }
            if (IsDisposed || Disposing) return;

            // Defensive: older sessions/builds used an in-content native panel. Never let
            // that surface cover the embedded web UI again.
            if (downloadNoticePanel != null) downloadNoticePanel.Visible = false;

            string fileName = string.IsNullOrWhiteSpace(path) ? "file" : Path.GetFileName(path);
            bool completed = string.Equals(state, "completed", StringComparison.OrdinalIgnoreCase);
            bool failed = string.Equals(state, "failed", StringComparison.OrdinalIgnoreCase);

            if (completed && !string.IsNullOrWhiteSpace(path))
            {
                lastDownloadedPath = path;
                UpdateRecentDownloadMenu();
                chromeToolTip.SetToolTip(
                    moreButton,
                    "File vừa tải: " + fileName + "\n" + path + "\nMở menu ... để mở file hoặc thư mục."
                );

                try
                {
                    trayIcon.ShowBalloonTip(
                        5000,
                        "HNL QLTC • Đã tải xong",
                        fileName + "\nLưu tại: " + path + "\nMở menu ... > File vừa tải để xem lại.",
                        ToolTipIcon.Info
                    );
                }
                catch { }
                return;
            }

            if (failed)
            {
                string message = fileName +
                    (string.IsNullOrWhiteSpace(detail) ? string.Empty : "\n" + detail);
                try
                {
                    trayIcon.ShowBalloonTip(
                        5000,
                        "HNL QLTC • Tải file chưa hoàn tất",
                        message,
                        ToolTipIcon.Warning
                    );
                }
                catch { }
            }
        }

        private void UpdateRecentDownloadMenu()
        {
            if (recentDownloadMenuItem == null || recentDownloadMenuItem.IsDisposed) return;

            recentDownloadMenuItem.DropDownItems.Clear();
            if (string.IsNullOrWhiteSpace(lastDownloadedPath))
            {
                recentDownloadMenuItem.Text = "File vừa tải: chưa có";
                recentDownloadMenuItem.ToolTipText = string.Empty;
                recentDownloadMenuItem.Enabled = false;
                return;
            }

            string fileName = Path.GetFileName(lastDownloadedPath);
            string folder = Path.GetDirectoryName(lastDownloadedPath);
            if (string.IsNullOrWhiteSpace(folder)) folder = Program.DesktopPaths.Exports;

            recentDownloadMenuItem.Text = "File vừa tải: " + fileName;
            recentDownloadMenuItem.ToolTipText = lastDownloadedPath;
            recentDownloadMenuItem.Enabled = true;

            var locationItem = new ToolStripMenuItem("Lưu tại: " + folder)
            {
                Enabled = false,
                ToolTipText = lastDownloadedPath
            };
            recentDownloadMenuItem.DropDownItems.Add(locationItem);
            recentDownloadMenuItem.DropDownItems.Add(new ToolStripSeparator());
            recentDownloadMenuItem.DropDownItems.Add("Mở file", null, delegate { OpenLastDownloadedFile(); });
            recentDownloadMenuItem.DropDownItems.Add("Mở thư mục", null, delegate { OpenLastDownloadLocation(); });
        }

        private void OpenLastDownloadedFile()
        {
            if (string.IsNullOrWhiteSpace(lastDownloadedPath) || !File.Exists(lastDownloadedPath))
            {
                MessageBox.Show("Không tìm thấy file vừa tải.", "HNL QLTC", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            Process.Start(new ProcessStartInfo { FileName = lastDownloadedPath, UseShellExecute = true });
        }

        private void OpenLastDownloadLocation()
        {
            if (string.IsNullOrWhiteSpace(lastDownloadedPath))
            {
                OpenFolder(Program.DesktopPaths.Exports);
                return;
            }

            string folder = Path.GetDirectoryName(lastDownloadedPath);
            if (string.IsNullOrWhiteSpace(folder)) folder = Program.DesktopPaths.Exports;
            Directory.CreateDirectory(folder);
            if (File.Exists(lastDownloadedPath))
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = "explorer.exe",
                    Arguments = "/select,\"" + lastDownloadedPath + "\"",
                    UseShellExecute = true
                });
            }
            else
            {
                OpenFolder(folder);
            }
        }

        private void ShowMoreMenu(Control owner)
        {
            if (owner == null || owner.IsDisposed || IsDisposed || Disposing) return;

            if (moreMenu == null || moreMenu.IsDisposed)
            {
                moreMenu = BuildMoreMenu();
            }

            if ((owner == floatingToolsButton || (UseRailToolbar && owner == moreButton)) && moreMenu.Visible)
            {
                moreMenu.Close(ToolStripDropDownCloseReason.CloseCalled);
                return;
            }

            try
            {
                ShowNativeToolsMenu(moreMenu, owner);
            }
            catch (ObjectDisposedException)
            {
                if (IsDisposed || Disposing) return;
                moreMenu = BuildMoreMenu();
                ShowNativeToolsMenu(moreMenu, owner);
            }
        }

        private Button MakeToolbarButton(string text, int width)
        {
            var button = new RoundedToolbarButton
            {
                Text = text,
                Height = 32,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 9F, FontStyle.Bold),
                Cursor = Cursors.Hand,
                Margin = new Padding(2, 1, 2, 1),
                Padding = new Padding(8, 0, 8, 0),
                Tag = "secondary",
                TabStop = true
            };
            if (width > 0) button.Width = width;
            return button;
        }

        private Button MakeToolbarPrimaryButton(string text, int width)
        {
            Button button = MakeToolbarButton(text, width);
            button.Tag = "primary";
            return button;
        }

        private static void SetToolbarGlyph(Button button, ToolbarGlyph glyph)
        {
            RoundedToolbarButton rounded = button as RoundedToolbarButton;
            if (rounded != null) rounded.Glyph = glyph;
        }

        private void ShowHome()
        {
            homeHost.BringToFront();
            SetNavigationState(false);
            webStatusLabel.Text = "Trung tâm Windows • HNL QLTC Web vẫn được giữ sẵn ở nền.";
        }

        private void SetNavigationState(bool webActive)
        {
            railWebActive = webActive;
            if (UseRailToolbar)
            {
                if (!webActive) SetRailToolbarLayout(false, 0, 0);
                else RefreshRailToolbar();
            }
            // Reassert the legacy overlay only on builds that use it.
            PositionFloatingTools();
            ApplyTheme();
        }

        private int RailPixels(float logical)
        {
            try { using (Graphics g = CreateGraphics()) return Math.Max(1, (int)Math.Round(logical * g.DpiY / 96F)); }
            catch { return Math.Max(1, (int)Math.Round(logical)); }
        }

        private int RailToolbarHeight()
        {
            int height = RailPixels(compactChrome ? RailCompactHeaderHeight : RailNormalHeaderHeight);
            foreach (Control button in navPanel.Controls)
                if (button.Visible) height = Math.Max(height, button.Height + button.Margin.Vertical);
            return height;
        }

        private void ApplyRailColor()
        {
            if (!railToolbarActive || railBackground.IsEmpty) return;
            if (toolbarPanel.BackColor != railBackground) toolbarPanel.BackColor = railBackground;
            if (navPanel.BackColor != railBackground) navPanel.BackColor = railBackground;
        }

        private void ClearRailToolbarClip()
        {
            railClipSignature = string.Empty;
            railGroupBounds = Rectangle.Empty;
            if (navPanel != null) foreach (Control control in navPanel.Controls) {
                RoundedToolbarButton button = control as RoundedToolbarButton;
                if (button != null) button.SetRailCorners(false, false, 0, Color.Empty);
            }
            if (toolbarPanel != null && toolbarPanel.Region != null) toolbarPanel.Region = null;
        }

        private void UpdateRailToolbarClip()
        {
            if (!railToolbarActive) { ClearRailToolbarClip(); return; }
            // A WinForms HWND cannot use alpha to reveal a sibling WebView HWND.
            // Keep exact A3 geometry and exclude the blank strip from the native
            // window region entirely; WebView paints and receives input there.
            var rectangles = new List<Rectangle>();
            foreach (Control control in navPanel.Controls) {
                if (!control.Visible || control.Width < 1 || control.Height < 1) continue;
                Point p = toolbarPanel.PointToClient(control.PointToScreen(Point.Empty));
                rectangles.Add(new Rectangle(p, control.Size));
            }
            if (rectangles.Count == 0) return;
            rectangles.Sort((a,b) => a.Left.CompareTo(b.Left));
            Rectangle group = rectangles[0]; foreach (Rectangle rect in rectangles) group = Rectangle.Union(group, rect);
            int radius = Math.Min(RailPixels(4), Math.Max(1, group.Height / 3));
            railGroupBounds = group;
            foreach (Control control in navPanel.Controls) {
                RoundedToolbarButton button = control as RoundedToolbarButton;
                if (button == null) continue;
                Point p = toolbarPanel.PointToClient(control.PointToScreen(Point.Empty));
                button.SetRailCorners(control.Visible && p.X == group.Left, control.Visible && p.X + control.Width == group.Right, radius, railBackdrop);
            }
            string signature = group.ToString() + "|" + radius;
            if (signature == railClipSignature && toolbarPanel.Region != null) return;
            using (var path = new GraphicsPath()) {
                // Keep a one-physical-pixel antialias fringe inside the HWND,
                // then paint subpixel coverage for the exact visual radius.
                int clipRadius = Math.Max(2, radius - 1);
                int d = clipRadius * 2;
                path.AddArc(group.Left, group.Top, d, d, 180, 90);
                path.AddArc(group.Right-d, group.Top, d, d, 270, 90);
                path.AddArc(group.Right-d, group.Bottom-d, d, d, 0, 90);
                path.AddArc(group.Left, group.Bottom-d, d, d, 90, 90);
                path.CloseFigure();
                var clipped = new Region(path);
                // GDI's native scan conversion is asymmetric at integer boundaries;
                // explicitly remove the four outermost physical corner pixels.
                clipped.Exclude(new Rectangle(group.Left,group.Top,1,1));
                clipped.Exclude(new Rectangle(group.Right-1,group.Top,1,1));
                clipped.Exclude(new Rectangle(group.Left,group.Bottom-1,1,1));
                clipped.Exclude(new Rectangle(group.Right-1,group.Bottom-1,1,1));
                toolbarPanel.Region = clipped;
            }
            railClipSignature = signature;
            navPanel.Invalidate();
        }

        private void PaintRailGroupSeparators(object sender, PaintEventArgs e)
        {
            if (!railToolbarActive || navPanel == null || railGroupBounds.IsEmpty) return;
            var buttons = navPanel.Controls.Cast<Control>().Where(c => c.Visible).OrderBy(c => c.Left).ToArray();
            using (var brush = new SolidBrush(Color.FromArgb(42, theme.Border))) {
                for (int i=0; i+1<buttons.Length; i++) {
                    int gap=buttons[i+1].Left-buttons[i].Right;
                    if (gap < 1) continue;
                    int h=Math.Max(2, buttons[i].Height/2);
                    e.Graphics.FillRectangle(brush, buttons[i].Right+(gap-1)/2, buttons[i].Top+(buttons[i].Height-h)/2, 1, h);
                }
            }
        }

        private void LayoutRailToolbar()
        {
            if (!railToolbarActive) return;
            toolbarPanel.Bounds = new Rectangle(Math.Max(0, railLeft), 0,
                Math.Max(1, contentHost.ClientSize.Width - railLeft), railHeight);
            PositionToolbarActions();
            ApplyRailColor();
            toolbarPanel.BringToFront();
        }

        private void SetRailToolbarLayout(bool enabled, int left, int height)
        {
            if (!UseRailToolbar) return;
            if (!railWebActive || left < 1 || left >= contentHost.ClientSize.Width - 200 || height < 1)
                enabled = false;
            if (enabled == railToolbarActive)
            {
                if (enabled && (railLeft != left || railHeight != height))
                {
                    railLeft = left; railHeight = height;
                    LayoutRailToolbar();
                }
                else if (enabled && toolbarPanel.Parent == contentHost && contentHost.Controls.GetChildIndex(toolbarPanel) != 0)
                    toolbarPanel.BringToFront();
                return;
            }
            rootLayout.SuspendLayout();
            contentHost.SuspendLayout();
            try
            {
                if (!enabled && railToolbarActive) railFallbackTransitions++;
                railToolbarActive = enabled;
                railInvalidSamples = 0;
                railLeft = left; railHeight = height;
                if (enabled)
                {
                    rootLayout.Controls.Remove(toolbarPanel);
                    rootLayout.RowStyles[0].Height = 0F;
                    toolbarPanel.Dock = DockStyle.None;
                    toolbarPanel.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
                    contentHost.Controls.Add(toolbarPanel);
                    LayoutRailToolbar();
                }
                else
                {
                    ClearRailToolbarClip();
                    contentHost.Controls.Remove(toolbarPanel);
                    toolbarPanel.Dock = DockStyle.Fill;
                    rootLayout.Controls.Add(toolbarPanel, 0, 0);
                    rootLayout.RowStyles[0].Height = RailPixels(compactChrome ? CompactHeaderHeight : NormalHeaderHeight);
                }
                toolbarPanel.Visible = true;
            }
            finally
            {
                contentHost.ResumeLayout(true);
                rootLayout.ResumeLayout(true);
            }
            if (enabled) LayoutRailToolbar();
            else { railBackground = Color.Empty; ApplyTheme(); PositionToolbarActions(); }
        }

        private void RefreshRailToolbar()
        {
            if (!UseRailToolbar || IsDisposed || !railWebActive || railToolbarBusy ||
                embeddedRuntime == null || !embeddedRuntime.IsReady) return;
            int height = RailToolbarHeight();
            railToolbarBusy = true;
            embeddedRuntime.MeasureRailToolbar(height, railToolbarActive && railInvalidSamples < 3, delegate(string result)
            {
                railToolbarBusy = false;
                if (IsDisposed || !railWebActive) return;
                if (result == "RAIL_RETRY" && railToolbarActive) {
                    railInvalidSamples++;
                    railTransientSamples++;
                    return; // retain native parent, HWND clip and WebView viewport during a transient tab/layout frame
                }
                string[] fields = (result ?? "").Split('|');
                int left, cssHeight, railTop, contentLeft, rgb, shellLeft, seamWidth, backdropRgb, gutter;
                if (fields.Length < 12 || fields[0] != "RAIL_OK" || !int.TryParse(fields[1], out left) ||
                    !int.TryParse(fields[2], out cssHeight) || !int.TryParse(fields[3], out railTop) ||
                    !int.TryParse(fields[4], out contentLeft) || !int.TryParse(fields[5], out rgb) ||
                    !int.TryParse(fields[7], out shellLeft) || !int.TryParse(fields[8], out seamWidth) || !int.TryParse(fields[9], out backdropRgb) || backdropRgb < 0 || backdropRgb > 0xffffff || !int.TryParse(fields[10], out gutter) || gutter < 0 || gutter > RailPixels(96) ||
                    cssHeight != height || railTop != 0 || contentLeft > shellLeft + 1 || rgb < 0 || rgb > 0xffffff ||
                    seamWidth < 1 || seamWidth > 8 || left != shellLeft + seamWidth)
                {
                    SetRailToolbarLayout(false, 0, 0);
                    return;
                }
                railInvalidSamples = 0;
                Color nextBackground = Color.FromArgb(255, (rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255);
                Color nextBackdrop = Color.FromArgb(255, (backdropRgb >> 16) & 255, (backdropRgb >> 8) & 255, backdropRgb & 255);
                bool backdropChanged = railBackdrop != nextBackdrop;
                railBackground = nextBackground;
                railBackdrop = nextBackdrop;
                bool gutterChanged = railRightGutter != gutter;
                railRightGutter = gutter;
                SetRailToolbarLayout(true, left, height);
                if (gutterChanged) PositionToolbarActions();
                ApplyRailColor();
                if (backdropChanged || railClipSignature.Length == 0) UpdateRailToolbarClip();
                if (railSmokeRequested && !railSmokeFinished && railToolbarActive)
                    VerifyRailToolbarSmoke(fields);
            });
        }

        private void VerifyRailToolbarSmoke(string[] fields)
        {
            if (railSmokeFinished) return;
            try
            {
                int visible = 0;
                foreach (Control control in navPanel.Controls)
                    if (control.Visible) visible++;
                Rectangle bounds = toolbarPanel.RectangleToScreen(toolbarPanel.ClientRectangle);
                Rectangle host = contentHost.RectangleToScreen(contentHost.ClientRectangle);
                if (webHost.Top != 0 || toolbarPanel.Top != 0 || toolbarPanel.Left != railLeft ||
                    bounds.Left != host.Left + railLeft || bounds.Right != host.Right ||
                    !toolbarPanel.Visible || floatingToolsButton != null ||
                    visible != (compactChrome ? 1 : 4) || toolbarPanel.Height != RailToolbarHeight() ||
                    bounds.Left != host.Left + int.Parse(fields[7]) + int.Parse(fields[8]) || toolbarPanel.BackColor != railBackground || int.Parse(fields[8]) < 1)
                    throw new InvalidOperationException("GEOMETRY");
                Rectangle groupScreen = toolbarPanel.RectangleToScreen(railGroupBounds);
                int gutter = int.Parse(fields[10]);
                int clearGap = host.Right - gutter - groupScreen.Right;
                if (gutter < 1 || clearGap < RailPixels(8) || clearGap > RailPixels(10)) throw new InvalidOperationException("SCROLLBAR_GAP_"+clearGap+"_GUTTER_"+gutter);
                Point scrollbar = new Point(host.Right - Math.Max(1,gutter/2), host.Top + host.Height*3/4);
                Point edgeGap = new Point(groupScreen.Right+Math.Max(1,clearGap/2),bounds.Top+bounds.Height/2);
                if (toolbarPanel.Region.IsVisible(toolbarPanel.PointToClient(scrollbar)) || toolbarPanel.Region.IsVisible(toolbarPanel.PointToClient(edgeGap)) || WindowFromPoint(scrollbar)==toolbarPanel.Handle || WindowFromPoint(edgeGap)==toolbarPanel.Handle) throw new InvalidOperationException("SCROLLBAR_OR_GAP_COVERED");
                Point exposedBorder = new Point(bounds.Left - 1, bounds.Top + bounds.Height / 2);
                double dpr = double.Parse(fields[6], System.Globalization.CultureInfo.InvariantCulture);
                Point transparentSample = new Point(host.Left + (int)Math.Round(185*dpr), bounds.Top + 5);
                if (toolbarPanel.Region == null || toolbarPanel.Region.IsVisible(toolbarPanel.PointToClient(transparentSample)) || WindowFromPoint(transparentSample) == toolbarPanel.Handle)
                    throw new InvalidOperationException("BLANK_STRIP_NOT_TRANSPARENT");
                if (WindowFromPoint(exposedBorder) == toolbarPanel.Handle)
                    throw new InvalidOperationException("DOM_BORDER_COVERED");
                string pixelSignature = railSmokeStep + "|" + fields[1] + "|" + fields[2] + "|" + fields[6];
                if (pixelSignature != railSmokePixelSignature) { railSmokePixelSignature = pixelSignature; railSmokePixelAttempts = 0; return; }
                bool seamOk=VerifyRailFixturePixels(bounds, fields), transparentOk=VerifyTransparentFixturePixel(transparentSample), roundedOk=VerifyRoundedRailGroupPixels(), gapOk=VerifyScrollbarGapPixel(edgeGap);
                if (!seamOk || !transparentOk || !roundedOk || !gapOk) {
                    if (++railSmokePixelAttempts < 12) return;
                    SaveRailFixtureSnapshot(Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_SMOKE_FILE"), "toolbar-rounded-failure.png");
                    throw new InvalidOperationException("PIXEL_MISMATCH_seam="+seamOk+"_transparent="+transparentOk+"_rounded="+roundedOk+"_gap="+gapOk);
                }
                foreach (Control control in navPanel.Controls)
                {
                    if (!control.Visible) continue;
                    Rectangle hit = control.RectangleToScreen(control.ClientRectangle);
                    if (!bounds.Contains(hit)) throw new InvalidOperationException("CLIPPED_BUTTON");
                    Point center = new Point(hit.Left + hit.Width / 2, hit.Top + hit.Height / 2);
                    if (WindowFromPoint(center) != control.Handle)
                        throw new InvalidOperationException("NATIVE_HIT_TARGET_" + control.AccessibleName);
                }
                string marker = Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_SMOKE_FILE");
                if (railSmokeStep == 0)
                {
                    if (compactChrome) throw new InvalidOperationException("START_COMPACT");
                    railSmokeBaseDpr = double.Parse(fields[6], System.Globalization.CultureInfo.InvariantCulture);
                    SaveRailFixtureSnapshot(marker, "toolbar-normal.png");
                    moreButton.PerformClick();
                    if (!moreMenu.Visible) throw new InvalidOperationException("MENU_OPEN");
                    moreButton.PerformClick();
                    if (moreMenu.Visible) throw new InvalidOperationException("MENU_TOGGLE_CLOSE");
                    railSmokeStep = 1;
                    compactButton.PerformClick();
                }
                else if (railSmokeStep == 1)
                {
                    if (!compactChrome) throw new InvalidOperationException("COMPACT");
                    SaveRailFixtureSnapshot(marker, "toolbar-compact.png");
                    railSmokeStep = 2;
                    compactButton.PerformClick();
                }
                else
                {
                    if (compactChrome) throw new InvalidOperationException("EXPAND");
                    SaveRailFixtureSnapshot(marker, "toolbar-restored.png");
                    if (railSmokeStep == 2) { railSmokeStep = 3; embeddedRuntime.SetRailFixtureZoom(1.25); return; }
                    if (railSmokeStep == 3) { if (double.Parse(fields[6], System.Globalization.CultureInfo.InvariantCulture) < railSmokeBaseDpr * 1.2) return; railSmokeStep = 4; SaveRailFixtureSnapshot(marker, "toolbar-125.png"); embeddedRuntime.SetRailFixtureZoom(1.5); return; }
                    if (railSmokeStep == 4) { if (double.Parse(fields[6], System.Globalization.CultureInfo.InvariantCulture) < railSmokeBaseDpr * 1.45) return; railSmokeStep = 5; SaveRailFixtureSnapshot(marker, "toolbar-150.png"); embeddedRuntime.SetRailFixtureZoom(1.0); return; }
                    if (double.Parse(fields[6], System.Globalization.CultureInfo.InvariantCulture) > railSmokeBaseDpr * 1.1) return;
                    if (railSmokeStep == 5) {
                        railSmokeStep = 6; railScrollbarAttempts=0;
                        SetForegroundWindow(Handle); Cursor.Position=scrollbar;
                        if (!SendFloatingMouse(0x0002) || !SendFloatingMouse(0x0004)) throw new InvalidOperationException("SCROLLBAR_CLICK_SEND");
                        return;
                    }
                    if (railSmokeStep == 6) {
                        if (int.Parse(fields[11]) <= 0) { if (++railScrollbarAttempts<24) return; throw new InvalidOperationException("SCROLLBAR_CLICK_NO_SCROLL"); }
                        SaveRailFixtureSnapshot(marker,"toolbar-scrollbar-clicked.png"); railSmokeStep=7; embeddedRuntime.ResetRailFixtureScroll(); return;
                    }
                    if (int.Parse(fields[11]) > 0) return;
                    if (!string.IsNullOrEmpty(railSmokeLocalScanError)) throw new InvalidOperationException("LOCAL_SCAN_"+railSmokeLocalScanError);
                    if (railSmokeStep == 7) {
                        if (maintenanceRunning != 0) return;
                        if (localStore == null || !localStore.IsReady) throw new InvalidOperationException("LOCAL_STORE_NOT_READY");
                        // Workspace is unique for the isolated TEST build, and Exports does
                        // not enqueue upload preparation. Never touch a real project.
                        File.WriteAllText(Path.Combine(Program.DesktopPaths.Exports,"rail-ci-scan-proof.txt"),"Synthetic local scan proof only");
                        syncButton.PerformClick();
                        if (syncMenu == null || !syncMenu.Visible) throw new InvalidOperationException("LOCAL_SCAN_MENU_OPEN");
                        var item = syncMenu.Items.Cast<ToolStripItem>().FirstOrDefault(i=>i.Text=="Quét tệp local & mở ứng dụng");
                        if (item==null) throw new InvalidOperationException("LOCAL_SCAN_MENU_ITEM");
                        item.PerformClick(); if(syncMenu.Visible)syncMenu.Close(ToolStripDropDownCloseReason.CloseCalled);
                        AssertNativeToolbarButtons("LOCAL_SCAN_MENU_RETURN");
                        railSmokeStep=8; return;
                    }
                    if (railSmokeStep == 8) {
                        if (railSmokeLocalScanCompleted<1||maintenanceRunning!=0) return;
                        SaveRailFixtureSnapshot(marker,"toolbar-local-scan-menu-return.png");
                        moreButton.PerformClick();
                        var homeMenu=moreMenu.Items.Cast<ToolStripItem>().OfType<ToolStripMenuItem>().SelectMany(i=>i.DropDownItems.Cast<ToolStripItem>()).FirstOrDefault(i=>i.Text=="Mở màn hình công cụ");
                        if(homeMenu==null)throw new InvalidOperationException("LOCAL_HOME_MENU_ITEM");
                        homeMenu.PerformClick(); if(moreMenu.Visible)moreMenu.Close(ToolStripDropDownCloseReason.CloseCalled);
                        if(railToolbarActive || railWebActive || toolbarPanel.Parent!=rootLayout)throw new InvalidOperationException("LOCAL_HOME_STATE");
                        AssertNativeToolbarButtons("LOCAL_HOME_SCREEN");
                        SaveRailFixtureSnapshot(marker,"toolbar-local-home.png");
                        Button scan=FindButtonByCaption(homeHost,"Quét tệp local & mở ứng dụng");
                        if(scan==null||!scan.Visible)throw new InvalidOperationException("LOCAL_HOME_SCAN_BUTTON");
                        railSmokeStep=9; scan.PerformClick(); return;
                    }
                    if(railSmokeStep==9){
                        if(railSmokeLocalScanCompleted<2||maintenanceRunning!=0)return;
                        AssertNativeToolbarButtons("LOCAL_HOME_SCAN_RETURN");
                        SaveRailFixtureSnapshot(marker,"toolbar-local-home-return.png");
                        railSmokeOriginalSize=Size; Size=new Size(Math.Max(MinimumSize.Width,Width-24),Math.Max(MinimumSize.Height,Height-16)); railSmokeStep=10;return;
                    }
                    if(railSmokeStep==10){
                        AssertNativeToolbarButtons("LOCAL_SCAN_RESIZED");
                        Size=railSmokeOriginalSize;railSmokeStep=11;return;
                    }
                    AssertNativeToolbarButtons("LOCAL_SCAN_RESTORED");
                    if(railSmokeStep==11){
                        railSmokeFallbackBaseline=railFallbackTransitions;railSmokeTransientBaseline=railTransientSamples;
                        railSmokeStep=12;embeddedRuntime.SetRailFixtureTabScenario("dialog");return;
                    }
                    if(railSmokeStep==12){
                        if(fields.Length<13||int.Parse(fields[12])<0)return;
                        if(int.Parse(fields[12])<int.Parse(fields[2])||railFallbackTransitions!=railSmokeFallbackBaseline)
                            throw new InvalidOperationException("SUBTAB_DIALOG_INSET_OR_FALLBACK");
                        SaveRailFixtureSnapshot(marker,"toolbar-subtab-dialog.png");
                        railSmokeStep=13;embeddedRuntime.SetRailFixtureTabScenario("transition");return;
                    }
                    if(railSmokeStep==13){
                        if(railTransientSamples<=railSmokeTransientBaseline||fields.Length<13||int.Parse(fields[12])>=0)return;
                        if(railFallbackTransitions!=railSmokeFallbackBaseline)throw new InvalidOperationException("SUBTAB_TRANSIENT_WHITE_BAND");
                        SaveRailFixtureSnapshot(marker,"toolbar-subtab-restored.png");
                    }
                    railSmokeFinished = true;
                    WriteWebViewSmokeMarker("READY|" + Program.GetReleaseTag() +
                        "|RAIL_LAYOUT_OK|BUTTONS_OK|HIT_OK|COMPACT_OK|MENU_OK|SEAM_ZOOM_OK|DOM_PIXELS_OK|TRANSPARENT_PIXELS_OK|ROUNDED_GROUP_OK|SCROLLBAR_GAP_OK|SCROLLBAR_CLICK_OK|LOCAL_SCAN_MENU_OK|LOCAL_SCAN_HOME_OK|LOCAL_SCAN_RESIZE_OK|TAB_STABLE_OK|GAP="+clearGap+"|GUTTER="+gutter+"|CSS=" + fields[2] + "|RAIL=" + fields[3]);
                    embeddedRuntime.AllowCiRuntimeProbe();
                }
            }
            catch (Exception ex)
            {
                railSmokeFinished = true;
                WriteWebViewSmokeMarker("FAIL|RAIL_TOOLBAR_" + ex.Message);
            }
        }

        private void AssertNativeToolbarButtons(string stage)
        {
            int count=0;
            foreach(Control button in navPanel.Controls) {
                if(!button.Visible)continue;count++;
                Rectangle r=button.RectangleToScreen(button.ClientRectangle);
                if(WindowFromPoint(new Point(r.Left+r.Width/2,r.Top+r.Height/2))!=button.Handle)throw new InvalidOperationException(stage+"_ZORDER");
            }
            if(count!=4)throw new InvalidOperationException(stage+"_COUNT_"+count);
        }

        private static Button FindButtonByCaption(Control root,string caption)
        {
            foreach(Control item in root.Controls){Button b=item as Button;if(b!=null&&b.Text==caption)return b;Button found=FindButtonByCaption(item,caption);if(found!=null)return found;}
            return null;
        }

        private bool VerifyRoundedRailGroupPixels()
        {
            try {
                if (railGroupBounds.IsEmpty || toolbarPanel.Region == null) return false;
                Point[] corners = { new Point(railGroupBounds.Left, railGroupBounds.Top), new Point(railGroupBounds.Right-1, railGroupBounds.Top), new Point(railGroupBounds.Left, railGroupBounds.Bottom-1), new Point(railGroupBounds.Right-1, railGroupBounds.Bottom-1) };
                foreach (Point corner in corners) if (toolbarPanel.Region.IsVisible(corner)) { WriteRailCornerDiagnostic("region corner visible: " + corner); return false; }
                Point screen = toolbarPanel.PointToScreen(railGroupBounds.Location);
                using (var bmp = new Bitmap(railGroupBounds.Width,railGroupBounds.Height))
                using (Graphics g = Graphics.FromImage(bmp)) {
                    g.CopyFromScreen(screen, Point.Empty, bmp.Size);
                    int back=railBackdrop.ToArgb(), group=railBackground.ToArgb();
                    if (bmp.GetPixel(0,0).ToArgb()!=back || bmp.GetPixel(bmp.Width-1,0).ToArgb()!=back || bmp.GetPixel(0,bmp.Height-1).ToArgb()!=back || bmp.GetPixel(bmp.Width-1,bmp.Height-1).ToArgb()!=back) { WriteRailCornerDiagnostic("background expected="+back.ToString("X8")+" actual="+bmp.GetPixel(0,0).ToArgb().ToString("X8")+","+bmp.GetPixel(bmp.Width-1,0).ToArgb().ToString("X8")+","+bmp.GetPixel(0,bmp.Height-1).ToArgb().ToString("X8")+","+bmp.GetPixel(bmp.Width-1,bmp.Height-1).ToArgb().ToString("X8")); return false; }
                    int r=Math.Min(RailPixels(4),bmp.Height/3);
                    bool aa=false;
                    for (int y=0;y<r;y++) for(int x=0;x<r;x++) {
                        int color=bmp.GetPixel(x,y).ToArgb();
                        if(color!=back && color!=group) aa=true;
                    }
                    if (!aa) WriteRailCornerDiagnostic("no intermediate AA pixel in r="+r);
                    return aa;
                }
            } catch(Exception ex) { WriteRailCornerDiagnostic(ex.Message); return false; }
        }

        private void WriteRailCornerDiagnostic(string value) {
            try { string marker=Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_SMOKE_FILE"); if(!string.IsNullOrEmpty(marker))File.AppendAllText(Path.Combine(Path.GetDirectoryName(marker),"rounded-corner-diagnostic.txt"),value+Environment.NewLine); }catch{}
        }

        private bool VerifyScrollbarGapPixel(Point sample) {
            try { using(var bmp=new Bitmap(1,1))using(Graphics g=Graphics.FromImage(bmp)){g.CopyFromScreen(sample,Point.Empty,bmp.Size); return bmp.GetPixel(0,0).ToArgb()==railBackdrop.ToArgb();} }catch{return false;}
        }

        private bool VerifyTransparentFixturePixel(Point sample)
        {
            try {
                using (var bitmap = new Bitmap(1, 1))
                using (Graphics graphics = Graphics.FromImage(bitmap)) {
                    graphics.CopyFromScreen(sample, Point.Empty, bitmap.Size);
                    return bitmap.GetPixel(0,0).ToArgb() == Color.FromArgb(144,180,232).ToArgb();
                }
            } catch { return false; }
        }

        private bool VerifyRailFixturePixels(Rectangle toolbarBounds, string[] fields)
        {
            try {
                int width = int.Parse(fields[8]);
                int x = toolbarBounds.Left - width;
                int top = toolbarBounds.Top;
                int split = toolbarBounds.Bottom;
                using (var bitmap = new Bitmap(width, toolbarBounds.Height + 12))
                using (Graphics g = Graphics.FromImage(bitmap)) {
                    g.CopyFromScreen(x, top, 0, 0, bitmap.Size);
                    int expected = Color.FromArgb(203, 213, 225).ToArgb();
                    for (int i=0; i<width; i++) {
                        int above = bitmap.GetPixel(i, Math.Max(2, toolbarBounds.Height / 2)).ToArgb();
                        int below = bitmap.GetPixel(i, toolbarBounds.Height + 5).ToArgb();
                        if (above != below || above != expected) return false;
                    }
                    return true;
                }
            } catch { return false; }
        }

        private void SaveRailFixtureSnapshot(string marker, string name)
        {
            // This environment variable exists only in the isolated CI smoke fixture.
            // Screenshots are of the synthetic about:blank page, never project data.
            if (string.IsNullOrWhiteSpace(marker)) return;
            try
            {
                Rectangle area = RectangleToScreen(ClientRectangle);
                using (Bitmap image = new Bitmap(area.Width, area.Height))
                using (Graphics g = Graphics.FromImage(image))
                {
                    g.CopyFromScreen(area.Location, Point.Empty, area.Size);
                    image.Save(Path.Combine(Path.GetDirectoryName(marker), name), ImageFormat.Png);
                    if (!railGroupBounds.IsEmpty) {
                        Rectangle closeup = toolbarPanel.RectangleToScreen(railGroupBounds); closeup.Inflate(8, 3);
                        closeup.Intersect(area);
                        using (var crop = new Bitmap(closeup.Width,closeup.Height))
                        using (Graphics cg = Graphics.FromImage(crop)) {
                            cg.CopyFromScreen(closeup.Location,Point.Empty,crop.Size);
                            crop.Save(Path.Combine(Path.GetDirectoryName(marker),Path.GetFileNameWithoutExtension(name)+"-closeup.png"),ImageFormat.Png);
                        }
                    }
                }
            }
            catch { }
        }

        private int CalculateToolbarActionsWidth()
        {
            if (navPanel == null) return 0;
            int width = navPanel.Padding.Horizontal;
            foreach (Control control in navPanel.Controls)
            {
                if (!control.Visible) continue;
                width += control.Width + control.Margin.Horizontal;
            }
            return Math.Max(1, width);
        }

        private void PositionToolbarActions()
        {
            if (toolbarPanel == null || navPanel == null) return;

            int right = UseRailToolbar ? RailPixels(compactChrome ? 8 : 10) : (compactChrome ? 8 : 10);
            if (railToolbarActive) right = Math.Max(right, railRightGutter + RailPixels(8));
            int preferred = CalculateToolbarActionsWidth();
            navPanel.Width = preferred;
            navPanel.Height = railToolbarActive ? railHeight : (UseRailToolbar ? RailPixels(compactChrome ? 26 : 32) : (compactChrome ? 26 : 32));

            int x = Math.Max(8, toolbarPanel.ClientSize.Width - preferred - right);
            navPanel.Location = new Point(x, railToolbarActive ? 0 : (UseRailToolbar ? RailPixels(compactChrome ? 1 : 3) : (compactChrome ? 2 : 4)));
            navPanel.PerformLayout();
            navPanel.BringToFront();
            if (UseRailToolbar) UpdateRailToolbarClip();
        }

        private void ShowNativeToolsMenu(ContextMenuStrip menu, Control owner)
        {
            if (owner == floatingToolsButton)
            {
                Rectangle anchor = owner.RectangleToScreen(owner.ClientRectangle);
                Rectangle work = Screen.FromRectangle(anchor).WorkingArea;
                Size preferred = menu.GetPreferredSize(Size.Empty);
                const int gap = 4;
                int below = work.Bottom - anchor.Bottom;
                int above = anchor.Top - work.Top;
                int x = toolsOnLeft ? anchor.Left : anchor.Right - preferred.Width;
                int y;
                if (below >= preferred.Height + gap)
                    y = anchor.Bottom + gap;
                else if (above >= preferred.Height + gap)
                    y = anchor.Top - gap - preferred.Height;
                else
                {
                    // On very short screens prefer placing the menu alongside the
                    // button; clamping below may cover the opener itself.
                    x = toolsOnLeft ? anchor.Right + gap : anchor.Left - preferred.Width - gap;
                    y = anchor.Top;
                }
                x = ClampTools(x, work.Left, Math.Max(work.Left, work.Right - preferred.Width));
                y = ClampTools(y, work.Top, Math.Max(work.Top, work.Bottom - preferred.Height));
                menu.Show(new Point(x, y));
            }
            else menu.Show(owner, new Point(0, owner.Height + 2));
        }

        private void WireFloatingTools()
        {
            var button = floatingToolsButton;
            floatingToolsMenuFilter = new FloatingToolsMenuFilter(button, delegate { return moreMenu; });
            Application.AddMessageFilter(floatingToolsMenuFilter);
            chromeToolTip.SetToolTip(button, "Công cụ • Bấm để mở, kéo để đổi vị trí");
            button.ConsumeDismissPress = delegate
            {
                bool nativeDismissedThisPress = toolsDismissMessageTime == GetMessageTime();
                toolsDismissMessageTime = null;
                if (nativeDismissedThisPress) return true;
                if (moreMenu == null || !moreMenu.Visible) return false;
                moreMenu.Close(ToolStripDropDownCloseReason.CloseCalled);
                return true;
            };
            button.Click += delegate { ShowMoreMenu(button); };
            button.BeginPointer = delegate(Point screen)
            {
                toolsDragStart = screen;
                toolsDragOrigin = button.Location;
                toolsDragging = false;
            };
            button.MovePointer = delegate(Point screen)
            {
                int dx = screen.X - toolsDragStart.X;
                int dy = screen.Y - toolsDragStart.Y;
                var threshold = SystemInformation.DragSize;
                if (!toolsDragging && Math.Abs(dx) < Math.Max(3, threshold.Width / 2) &&
                    Math.Abs(dy) < Math.Max(3, threshold.Height / 2)) return;
                toolsDragging = true;
                button.Cursor = Cursors.SizeAll;
                Rectangle area = FloatingToolsArea();
                button.Location = new Point(ClampTools(toolsDragOrigin.X + dx, area.Left, area.Right),
                    ClampTools(toolsDragOrigin.Y + dy, area.Top, area.Bottom));
            };
            button.EndPointer = delegate(Point screen, bool released)
            {
                bool wasDragging = toolsDragging;
                toolsDragging = false;
                button.Cursor = Cursors.Hand;
                if (released && wasDragging)
                {
                    Rectangle area = FloatingToolsArea();
                    toolsOnLeft = button.Left - area.Left <= area.Right - button.Left;
                    toolsVerticalRatio = area.Height == 0 ? toolsVerticalRatio :
                        ClampTools(button.Top - area.Top, 0, area.Height) / (double)area.Height;
                    SaveFloatingToolsPosition();
                }
                PositionFloatingTools();
                return released && !wasDragging;
            };
            contentHost.ClientSizeChanged += delegate { if (!toolsDragging) PositionFloatingTools(); };
            LocationChanged += delegate { if (!toolsDragging) PositionFloatingTools(); };
            button.SizeChanged += delegate { if (!toolsDragging) PositionFloatingTools(); };
        }

        private static int ClampTools(int value, int min, int max)
        {
            return Math.Max(min, Math.Min(max, value));
        }

        private Rectangle FloatingToolsArea()
        {
            var size = floatingToolsButton.Size;
            // Scale against the actual WinForms button size, not a second DPI transform.
            int side = Math.Max(6, (int)Math.Round(size.Width * 0.22));
            int right = Math.Max(side, (int)Math.Round(size.Width * 0.55)); // clear the web scrollbar
            int top = Math.Max(6, (int)Math.Round(size.Height * 0.26));
            Rectangle visible = contentHost.ClientRectangle;
            if (contentHost.IsHandleCreated)
            {
                Rectangle screen = contentHost.RectangleToScreen(visible);
                Rectangle usable = Rectangle.Intersect(screen, Screen.FromRectangle(screen).WorkingArea);
                if (usable.Width >= size.Width && usable.Height >= size.Height)
                    visible = contentHost.RectangleToClient(usable);
            }
            // Maximized shell content can extend into the taskbar on Windows.
            // Snap and drag only inside the visible monitor work area.
            int left = visible.Left + Math.Min(side, Math.Max(0, visible.Width - size.Width));
            int y = visible.Top + Math.Min(top, Math.Max(0, visible.Height - size.Height));
            return Rectangle.FromLTRB(left, y,
                Math.Max(left, visible.Right - size.Width - right),
                Math.Max(y, visible.Bottom - size.Height - top));
        }

        private void PositionFloatingTools()
        {
            if (floatingToolsButton == null || floatingToolsButton.IsDisposed || toolsDragging) return;
            Rectangle area = FloatingToolsArea();
            floatingToolsButton.Location = new Point(toolsOnLeft ? area.Left : area.Right,
                area.Top + (int)Math.Round(toolsVerticalRatio * area.Height));
            floatingToolsButton.BringToFront();
        }

        private string FloatingToolsPreferencePath()
        {
            return Path.Combine(Program.DesktopPaths.WorkspaceRoot, "floating-tools-dev.position");
        }

        private void LoadFloatingToolsPosition()
        {
            try
            {
                string path = FloatingToolsPreferencePath();
                var file = new FileInfo(path);
                if (!file.Exists || file.Length > 32) return;
                string[] parts = File.ReadAllText(path).Trim().Split('|');
                int basis;
                if (parts.Length != 2 || (parts[0] != "L" && parts[0] != "R") ||
                    !int.TryParse(parts[1], out basis) || basis < 0 || basis > 10000) return;
                toolsOnLeft = parts[0] == "L";
                toolsVerticalRatio = basis / 10000.0;
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        private void SaveFloatingToolsPosition()
        {
            try
            {
                File.WriteAllText(FloatingToolsPreferencePath(), (toolsOnLeft ? "L|" : "R|") +
                    ((int)Math.Round(toolsVerticalRatio * 10000)).ToString(System.Globalization.CultureInfo.InvariantCulture));
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        private void ResetFloatingTools()
        {
            if (floatingToolsButton == null) return;
            toolsOnLeft = false;
            toolsVerticalRatio = 0;
            PositionFloatingTools();
            SaveFloatingToolsPosition();
        }

        private bool VerifyFloatingToolsLayout()
        {
            var button = floatingToolsButton;
            if (button == null || !button.Visible || contentHost.Controls.GetChildIndex(button) != 0 ||
                rootLayout.GetRowHeights()[0] != 0 || toolbarPanel.Visible || webHost.Bounds != contentHost.ClientRectangle)
                return false;
            Rectangle area = FloatingToolsArea();
            return button.Left == (toolsOnLeft ? area.Left : area.Right) &&
                button.Top >= area.Top && button.Top <= area.Bottom &&
                button.Right < contentHost.ClientSize.Width &&
                button.Region != null && !button.Region.IsVisible(0, 0) &&
                button.Region.IsVisible(button.Width / 2, button.Height / 2);
        }

        private bool VerifyFloatingToolsToggle()
        {
            // CI only: exercise the real native menu and the same opener message
            // filter Windows uses on a second click. No web navigation or reload.
            floatingToolsButton.PerformClick();
            if (moreMenu == null || !moreMenu.Visible) return false;
            floatingToolsButton.PerformClick();
            if (moreMenu.Visible) return false;
            floatingToolsButton.PerformClick();
            if (!moreMenu.Visible) return false;
            var down = Message.Create(floatingToolsButton.Handle, 0x0201, IntPtr.Zero, IntPtr.Zero);
            bool consumed = floatingToolsMenuFilter.PreFilterMessage(ref down);
            return consumed && !moreMenu.Visible;
        }

        [DllImport("user32.dll")]
        private static extern int GetMessageTime();

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);

        [StructLayout(LayoutKind.Sequential)]
        private struct FloatingMouseData
        {
            internal int X, Y;
            internal uint Data, Flags, Time;
            internal UIntPtr ExtraInfo;
        }

        // INPUT's native union starts on a pointer-aligned boundary.
        [StructLayout(LayoutKind.Sequential)]
        private struct FloatingMouseInput
        {
            internal uint Type;
            internal FloatingMouseData Mouse;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint SendInput(uint count, ref FloatingMouseInput input, int inputSize);

        [DllImport("user32.dll")]
        private static extern IntPtr WindowFromPoint(Point point);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder className, int count);

        private static string ProbeWindowClass(IntPtr hwnd)
        {
            var buffer = new System.Text.StringBuilder(128);
            return hwnd != IntPtr.Zero && GetClassName(hwnd, buffer, buffer.Capacity) > 0
                ? buffer.ToString() : "NONE";
        }

        private static bool SendFloatingMouse(uint flags)
        {
            var input = new FloatingMouseInput { Mouse = new FloatingMouseData { Flags = flags } };
            return SendInput(1, ref input, Marshal.SizeOf(typeof(FloatingMouseInput))) == 1;
        }

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hwnd);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hwnd, IntPtr processId);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        [DllImport("user32.dll")]
        private static extern bool AttachThreadInput(uint first, uint second, bool attach);

        private bool FocusFloatingProbeWindow()
        {
            IntPtr foreground = GetForegroundWindow();
            if (foreground == Handle || GetAncestor(foreground, 3) == Handle) return true;
            uint current = GetCurrentThreadId();
            uint other = foreground == IntPtr.Zero ? 0 : GetWindowThreadProcessId(foreground, IntPtr.Zero);
            bool attached = other != 0 && current != other && AttachThreadInput(current, other, true);
            try
            {
                Activate();
                SetForegroundWindow(Handle);
            }
            finally
            {
                if (attached) AttachThreadInput(current, other, false);
            }

            foreground = GetForegroundWindow();
            return foreground == Handle || GetAncestor(foreground, 3) == Handle;
        }

        private void StartFloatingPointerProbe()
        {
            // Smoke-only: dispatch real mouse down/up through Windows, with one
            // separate click per timer tick so double-click cannot hide a failure.
            if (floatingPointerProbeStarted) return;
            floatingPointerProbeStarted = true;
            Point oldCursor = Cursor.Position;
            var timer = new System.Windows.Forms.Timer
                { Interval = Math.Max(550, SystemInformation.DoubleClickTime + 125) };
            int step = 0;
            int attempts = 0;
            int phase = 0;
            bool holdingMouse = false;
            Action<string> finish = delegate(string marker)
            {
                timer.Stop();
                timer.Dispose();
                if (holdingMouse) SendFloatingMouse(0x0004);
                Cursor.Position = oldCursor;
                PositionFloatingTools();
                WriteWebViewSmokeMarker(marker);
            };
            Activate();
            timer.Tick += delegate
            {
                try
                {
                    if (IsDisposed || Disposing) { timer.Dispose(); return; }
                    if (phase == 1)
                    {
                        if (!SendFloatingMouse(0x0002))
                        {
                            finish("FAIL|FLOATING_MOUSE_SEND_DOWN_" + Marshal.GetLastWin32Error());
                            return;
                        }
                        holdingMouse = true;
                        phase = 2;
                        return;
                    }
                    if (phase == 2)
                    {
                        if (!SendFloatingMouse(0x0004))
                        {
                            finish("FAIL|FLOATING_MOUSE_SEND_UP_" + Marshal.GetLastWin32Error());
                            return;
                        }
                        holdingMouse = false;
                        step++;
                        phase = 0;
                        return;
                    }
                    if (step > 0)
                    {
                        bool expectedOpen = (step % 2) == 1;
                        bool open = moreMenu != null && moreMenu.Visible;
                        if (open != expectedOpen)
                        {
                            finish("FAIL|FLOATING_SINGLE_CLICK_STEP_" + step);
                            return;
                        }
                        if (open && moreMenu.Bounds.IntersectsWith(floatingToolsButton.RectangleToScreen(floatingToolsButton.ClientRectangle)))
                        {
                            finish("FAIL|FLOATING_MENU_COVERS_OPENER");
                            return;
                        }
                    }
                    if (step == 4)
                    {
                        PositionFloatingTools();
                        if (!VerifyFloatingToolsToggle()) { finish("FAIL|FLOATING_TOOLS_TOGGLE"); return; }
                        finish("READY|" + Program.GetReleaseTag() + "|FLOATING_TOOLS_OK|FLOATING_TOGGLE_OK|FLOATING_MOUSE_OK");
                        if (embeddedRuntime != null) embeddedRuntime.AllowCiRuntimeProbe();
                        return;
                    }
                    if (step == 2) floatingToolsButton.Top = FloatingToolsArea().Bottom;
                    if (!FocusFloatingProbeWindow())
                    {
                        if (++attempts < 5) return;
                        finish("FAIL|FLOATING_MOUSE_FOREGROUND_STEP_" + step +
                            (GetForegroundWindow() == IntPtr.Zero ? "_NO_ACTIVE_WINDOW" : "_OTHER_WINDOW"));
                        return;
                    }
                    attempts = 0;
                    Point center = floatingToolsButton.PointToScreen(new Point(
                        floatingToolsButton.Width / 2, floatingToolsButton.Height / 2));
                    Cursor.Position = center;
                    if (!floatingToolsButton.HitTools(Cursor.Position))
                    {
                        finish("FAIL|FLOATING_MOUSE_CURSOR");
                        return;
                    }
                    IntPtr hit = WindowFromPoint(Cursor.Position);
                    if (hit != floatingToolsButton.Handle)
                    {
                        finish("FAIL|FLOATING_MOUSE_HIT_TARGET_STEP_" + step +
                            "|HIT=" + ProbeWindowClass(hit) +
                            "|ROOT=" + ProbeWindowClass(GetAncestor(hit, 2)) +
                            "|OWN=" + (GetAncestor(hit, 2) == Handle) +
                            "|AT=" + center.X + "," + center.Y);
                        return;
                    }
                    phase = 1;
                }
                catch (Exception ex) { finish("FAIL|FLOATING_MOUSE_" + ex.GetType().Name); }
            };
            timer.Start();
        }

        private void SetCompactChrome(bool compact)
        {
            compactChrome = compact;
            rootLayout.SuspendLayout();
            toolbarPanel.SuspendLayout();
            navPanel.SuspendLayout();
            try
            {
                rootLayout.RowStyles[0].Height = railToolbarActive ? 0F : (UseRailToolbar ? RailPixels(compact ? CompactHeaderHeight : NormalHeaderHeight) : (compact ? CompactHeaderHeight : NormalHeaderHeight));
                rootLayout.RowStyles[2].Height = 0F;
                footerPanel.Visible = false;

                // Windows already shows HNL QLTC in the native title bar and the embedded
                // web app owns its project/app identity. Repeating logo/title/version in
                // this thin command strip creates a distracting third branding layer.
                // RC2.2.26.9 keeps this native strip action-only on every Windows build.
                if (brandLogo != null) brandLogo.Visible = false;
                brandLabel.Visible = false;
                releaseLabel.Visible = false;

                // Collapsed mode is intentionally a real collapse: keep only a small
                // expand affordance. The previous implementation merely shaved a few
                // pixels from the row, which looked unchanged on high-DPI displays.
                syncButton.Visible = !compact;
                reloadButton.Visible = !compact;
                moreButton.Visible = !compact;
                compactButton.Visible = true;

                navPanel.Height = UseRailToolbar ? RailPixels(compact ? 24 : 32) : (compact ? 24 : 32);
                compactButton.Size = UseRailToolbar ? new Size(RailPixels(compact ? 28 : 30), RailPixels(compact ? 24 : 30)) : (compact ? new Size(28, 24) : new Size(30, 30));
                compactButton.Margin = new Padding(0, 1, 0, 1);
                Size normalButton = UseRailToolbar ? new Size(RailPixels(30), RailPixels(30)) : new Size(30, 30);
                syncButton.Size = normalButton;
                reloadButton.Size = normalButton;
                moreButton.Size = normalButton;

                SetToolbarGlyph(compactButton, compact ? ToolbarGlyph.Expand : ToolbarGlyph.Collapse);
                compactButton.AccessibleName = compact ? "Mở rộng thanh ứng dụng" : "Thu gọn thanh ứng dụng";
                chromeToolTip.SetToolTip(compactButton, compact
                    ? "Mở rộng thanh ứng dụng"
                    : "Thu gọn thanh ứng dụng");

                navPanel.PerformLayout();
                PositionToolbarActions();
                toolbarPanel.Invalidate();
            }
            finally
            {
                navPanel.ResumeLayout(true);
                toolbarPanel.ResumeLayout(true);
                rootLayout.ResumeLayout(true);
            }
            if (UseRailToolbar) RefreshRailToolbar();
        }

        private bool reloadProbeBusy;
        private void ConfirmNativeReload()
        {
            if (reloadProbeBusy) return;
            int localWaiting = -1;
            if (localStore != null && localStore.IsReady && !localStore.IsOperationBusy)
            {
                try { localWaiting = localStore.CountQueuePending() + localStore.CountQueueReady(); }
                catch (Exception) { }
            }
            if (localWaiting != 0 || embeddedRuntime == null || !embeddedRuntime.IsReady)
            {
                MessageBox.Show(this, localWaiting > 0
                    ? "Còn " + localWaiting + " tệp local chờ xử lý. Chờ xong rồi thử lại."
                    : "Chưa xác minh được trạng thái lưu hoặc ứng dụng chưa sẵn sàng. Trang hiện tại được giữ nguyên.",
                    "Kiểm tra trước khi tải lại", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            reloadProbeBusy = true;
            embeddedRuntime.RequestSafeReload(delegate(bool accepted) {
                reloadProbeBusy = false;
                if (!accepted) MessageBox.Show(this,
                    "Trang này chưa hỗ trợ kiểm tra đồng bộ hoặc chưa sẵn sàng. Trang hiện tại được giữ nguyên.",
                    "Kiểm tra trước khi tải lại", MessageBoxButtons.OK, MessageBoxIcon.Information);
            });
        }

        private ContextMenuStrip BuildSyncMenu()
        {
            var menu = new ContextMenuStrip();
            menu.Items.Add(new ToolStripMenuItem("Đang kiểm tra hàng đợi tệp trên máy...") { Enabled = false });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Quét tệp local & mở ứng dụng", null, delegate
            {
                RefreshLocalIndex(false);
                ShowWebApp();
                RefreshSyncStatus();
            });
            menu.Items.Add("Xem chi tiết tệp local", null, delegate { OpenSyncCenter(); });
            menu.Opening += delegate { RefreshSyncMenuStatus(menu); };
            return menu;
        }

        private void RefreshSyncMenuStatus(ContextMenuStrip menu)
        {
            if (menu == null || menu.IsDisposed || menu.Items.Count == 0) return;

            int pending = 0;
            int ready = 0;
            if (localStore != null && localStore.IsReady)
            {
                if (localStore.IsOperationBusy)
                {
                    menu.Items[0].Text = "↻ Đang cập nhật hàng đợi tệp local...";
                    return;
                }
                try
                {
                    pending = localStore.CountQueuePending();
                    ready = localStore.CountQueueReady();
                }
                catch (Exception)
                {
                    menu.Items[0].Text = "⚠ Không thể đọc hàng đợi tệp local (Cloud chưa xác minh)";
                    return;
                }
            }

            int waiting = pending + ready;
            menu.Items[0].Text = waiting == 0
                ? "✓ Tệp local: không còn mục chờ (Cloud chưa xác minh)"
                : "⚠ Tệp local: còn " + waiting + " mục chờ (Cloud chưa xác minh)";
        }

        private void ShowSyncMenu()
        {
            Control owner = floatingToolsButton != null ? (Control)floatingToolsButton : syncButton;
            if (owner == null || owner.IsDisposed || IsDisposed || Disposing) return;

            if (syncMenu == null || syncMenu.IsDisposed)
            {
                syncMenu = BuildSyncMenu();
            }

            RefreshSyncMenuStatus(syncMenu);
            try
            {
                ShowNativeToolsMenu(syncMenu, owner);
            }
            catch (ObjectDisposedException)
            {
                if (IsDisposed || Disposing) return;
                syncMenu = BuildSyncMenu();
                RefreshSyncMenuStatus(syncMenu);
                ShowNativeToolsMenu(syncMenu, owner);
            }
        }

        private void OpenSyncCenter()
        {
            if (localStore == null || !localStore.IsReady)
            {
                MessageBox.Show("Dữ liệu local chưa sẵn sàng.", "HNL QLTC", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            using (var form = new DesktopSyncCenterForm(localStore, Program.DesktopPaths.WorkspaceRoot))
            {
                form.ShowDialog(this);
            }
            RefreshSyncStatus();
        }

        private void RefreshSyncStatus()
        {
            if (localStore == null || !localStore.IsReady)
            {
                syncStatusLabel.Text = "Hàng đợi tệp local: chưa sẵn sàng • Cloud: chưa xác minh";
                if (syncButton != null)
                {
                    syncButton.Text = string.Empty;
                    SetToolbarGlyph(syncButton, ToolbarGlyph.SyncWarning);
                    syncButton.Tag = "toolbar-icon-warning";
                }
                return;
            }

            if (localStore.IsOperationBusy)
            {
                syncStatusLabel.Text = "Hàng đợi tệp local: đang cập nhật • Cloud: chưa xác minh";
                if (syncButton != null)
                {
                    syncButton.Text = string.Empty;
                    SetToolbarGlyph(syncButton, ToolbarGlyph.SyncWarning);
                    syncButton.Tag = "toolbar-icon-warning";
                    chromeToolTip.SetToolTip(syncButton, "Đang xử lý tệp local; không phản ánh trạng thái Firebase/R2");
                }
                return;
            }

            int pending;
            int ready;
            try
            {
                pending = localStore.CountQueuePending();
                ready = localStore.CountQueueReady();
            }
            catch (Exception)
            {
                syncStatusLabel.Text = "Không thể đọc hàng đợi local • Cloud: chưa xác minh";
                if (syncButton != null)
                {
                    SetToolbarGlyph(syncButton, ToolbarGlyph.SyncWarning);
                    syncButton.Tag = "toolbar-icon-warning";
                    chromeToolTip.SetToolTip(syncButton, "Hàng đợi local gặp lỗi đọc; hãy mở Trung tâm đồng bộ");
                }
                return;
            }
            int waiting = pending + ready;
            syncStatusLabel.Text = waiting == 0
                ? "Hàng đợi tệp local: không còn mục chờ • Cloud: chưa xác minh"
                : "Hàng đợi tệp local: còn " + waiting + " mục chờ • Cloud: chưa xác minh";
            if (syncButton != null)
            {
                syncButton.Text = string.Empty;
                SetToolbarGlyph(syncButton, waiting == 0 ? ToolbarGlyph.SyncOk : ToolbarGlyph.SyncWarning);
                syncButton.Tag = waiting == 0 ? "toolbar-icon-success" : "toolbar-icon-warning";
                chromeToolTip.SetToolTip(syncButton, waiting == 0
                    ? "Không có tệp local chờ xử lý. Trạng thái Firebase/R2 chưa được xác minh ở đây."
                    : "Còn " + waiting + " tệp local chờ xử lý. Kiểm tra trạng thái Cloud trong HNL QLTC.");
            }
        }

        private void RefreshLocalIndex(bool showMessage)
        {
            if (localStore == null || !localStore.IsReady) return;
            if (Interlocked.Exchange(ref maintenanceRunning, 1) != 0)
            {
                if (showMessage)
                {
                    MessageBox.Show(
                        "Dữ liệu local đang được cập nhật ở nền. Hãy thử lại sau vài giây.",
                        "HNL QLTC",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Information
                    );
                }
                return;
            }

            syncStatusLabel.Text = "Dữ liệu cục bộ: đang quét nền...";
            ThreadPool.QueueUserWorkItem(delegate
            {
                WorkspaceIndexResult result = null;
                Exception failure = null;
                try
                {
                    result = localStore.RefreshIndex(Program.DesktopPaths.WorkspaceRoot);
                    localStore.RefreshBridgeManifest(Program.DesktopPaths.WorkspaceRoot);
                }
                catch (Exception ex)
                {
                    failure = ex;
                }
                finally
                {
                    Interlocked.Exchange(ref maintenanceRunning, 0);
                    try
                    {
                        BeginInvoke((MethodInvoker)delegate
                        {
                            if (IsDisposed || Disposing) return;
                            RefreshSyncStatus();
                            if (railSmokeRequested && !railSmokeFinished && !showMessage && railSmokeStep>=7) {
                                if (failure != null || result == null || result.IndexedFiles < 1) railSmokeLocalScanError = failure == null ? "INDEX_EMPTY" : failure.Message;
                                else railSmokeLocalScanCompleted++;
                            }
                            if (!showMessage) return;
                            if (failure != null)
                            {
                                MessageBox.Show(failure.Message, "HNL QLTC", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                                return;
                            }
                            MessageBox.Show(
                                "Đã cập nhật dữ liệu local.\n\nFile: " + (result == null ? 0 : result.IndexedFiles) + "\nQueue mới: " + (result == null ? 0 : result.EnqueuedFiles),
                                "HNL QLTC",
                                MessageBoxButtons.OK,
                                MessageBoxIcon.Information
                            );
                        });
                    }
                    catch { }
                }
            });
        }

        private void RunBackgroundMaintenance()
        {
            if (localStore == null || !localStore.IsReady) return;
            if (Interlocked.Exchange(ref maintenanceRunning, 1) != 0) return;

            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    bool bridgeRefreshed = false;
                    if (localStore.IsIndexRefreshDue(TimeSpan.FromMinutes(5)))
                    {
                        localStore.RefreshIndex(Program.DesktopPaths.WorkspaceRoot);
                        bridgeRefreshed = true;
                    }

                    BackgroundQueueResult queueResult = localStore.ProcessOneQueueItem(Program.DesktopPaths.WorkspaceRoot);
                    if (queueResult != null && queueResult.Processed) bridgeRefreshed = true;

                    // Refresh ACK/bridge state once per maintenance tick only when the
                    // preceding operation did not already do it.
                    if (!bridgeRefreshed) localStore.RefreshBridgeManifest(Program.DesktopPaths.WorkspaceRoot);
                    localStore.RunRetentionMaintenanceIfDue();
                }
                catch { }
                finally
                {
                    Interlocked.Exchange(ref maintenanceRunning, 0);
                    try { BeginInvoke((MethodInvoker)RefreshSyncStatus); } catch { }
                }
            });
        }

        private void RestoreFromTray()
        {
            Show();
            WindowState = restoreWindowState == FormWindowState.Minimized
                ? FormWindowState.Normal
                : restoreWindowState;
            Activate();
        }

        private void OnUserPreferenceChanged(object sender, UserPreferenceChangedEventArgs e)
        {
            if (e.Category != UserPreferenceCategory.General &&
                e.Category != UserPreferenceCategory.Color &&
                e.Category != UserPreferenceCategory.VisualStyle) return;

            if (IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke((MethodInvoker)RefreshSystemTheme); } catch { }
                return;
            }
            RefreshSystemTheme();
        }

        private void RefreshSystemTheme()
        {
            theme = Program.DesktopUiTheme.ReadFromSystem();
            ApplyTheme();
        }

        private void ApplyTheme()
        {
            Program.DesktopUiTheme.ApplyToForm(this, theme);
            if (floatingToolsButton != null) floatingToolsButton.SetTheme(theme);
            ApplyRailColor();
        }

        private static void OpenFolder(string path)
        {
            Directory.CreateDirectory(path);
            Process.Start(new ProcessStartInfo { FileName = path, UseShellExecute = true });
        }

        private static void SafeAction(Action action)
        {
            try { action(); }
            catch (Exception ex)
            {
                MessageBox.Show(ex.Message, "HNL QLTC", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }
        private static void WriteWebViewSmokeMarker(string value)
        {
            try
            {
                string marker = Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_SMOKE_FILE");
                if (string.IsNullOrWhiteSpace(marker)) return;
                string directory = Path.GetDirectoryName(marker);
                if (!string.IsNullOrWhiteSpace(directory)) Directory.CreateDirectory(directory);
                File.WriteAllText(marker, value + "|PID=" + Process.GetCurrentProcess().Id);
            }
            catch { }
        }


        private sealed class FloatingToolsMenuFilter : IMessageFilter
        {
            private readonly Control owner;
            private readonly Func<ContextMenuStrip> getMenu;
            internal FloatingToolsMenuFilter(Control owner, Func<ContextMenuStrip> getMenu)
            {
                this.owner = owner;
                this.getMenu = getMenu;
            }

            public bool PreFilterMessage(ref Message m)
            {
                const int MouseDown = 0x0201, MouseDoubleClick = 0x0203;
                if ((m.Msg != MouseDown && m.Msg != MouseDoubleClick) ||
                    owner.IsDisposed || !owner.IsHandleCreated || !owner.Visible) return false;
                var menu = getMenu();
                if (menu == null || menu.IsDisposed || !menu.Visible) return false;
                if (m.HWnd != owner.Handle)
                {
                    // A native menu can temporarily own mouse input even when the
                    // pointer is back over the opener. Leave menu items untouched.
                    Point screen = Control.MousePosition;
                    Point client = owner.PointToClient(screen);
                    if (menu.Bounds.Contains(screen) || !owner.ClientRectangle.Contains(client) ||
                        (owner.Region != null && !owner.Region.IsVisible(client))) return false;
                }
                // Consume the opener press before automatic outside-click handling.
                // Its following MouseUp must not turn into a new toggle/open.
                menu.Close(ToolStripDropDownCloseReason.CloseCalled);
                return true;
            }
        }

        private sealed class FloatingToolsButton : Button
        {
            internal Func<bool> ConsumeDismissPress;
            internal Action<Point> BeginPointer;
            internal Action<Point> MovePointer;
            internal Func<Point, bool, bool> EndPointer;
            private bool pointerDown;
            private bool hover;
            private bool menuOpen;
            private Program.DesktopUiTheme palette;

            // White RGBA glyph masks with alpha coverage pre-rendered at 12x,
            // packaged inline so both the portable EXE and installer are self-contained.
            private static readonly int[] PngSizes = { 42, 53, 63, 74, 84, 105, 126 };
            private static readonly string[] PngMasks =
            {
                // 42px
                "iVBORw0KGgoAAAANSUhEUgAAACoAAAAqCAYAAADFw8lbAAAA10lEQVR42u2XOwrCQBRFT0RII67B1saF2Fq5CRu3FVsXYmNrtiA2EuHaPNAuHxPNyL0wMMyPw7x57yaZJFLQhERkUIMa1KAGNei4NP1w/xJYR/8InAcjldS17SRVeqmKMYZoWYuvpxyYAzdgAZwiIoeY3wAPYAVcgFmDM6/Avc8bzSWVcXNbSfvoF29rihjbx5omKuPsWoZkkunvQp9UMv20PGX+ZxqZM33vaQz1+PtOti7lqU5tytegzlSnNs5lZxp96JNKpp+WJzuTQQ1qUIMa1KD/DfoEIjtlCrt3FzkAAAAASUVORK5CYII=",
                // 53px
                "iVBORw0KGgoAAAANSUhEUgAAADUAAAA1CAYAAADh5qNwAAACJElEQVR42u2XwUsVURTGf4pgFIaUIYJa0kLaRRFRUltJdBcokUF/QZa0Ctq2knZtWrSTAjeiZK1sU1iiSCgitIiUICqJpDBMT4u+gWF4SHfedB8+zgfDmbkz9975vXfume/WmBnVplqqUA7lUA7lUA7lUA7lUA7lUA6VUStwHmipBqhOYBpYBV4CH4EJQUZVTUGbxFZgAThc4t574DSwHguqrgyIg8B3YA24mwJ6AjwHLgM9wDFgGLij8/0B8yTjh8nMQo9LZrZtf3Vfbau6fpN6rs7M3ql9Tm1jFqZtzRf0jrU5107Sb1OxUfFD6rnfwBed1ytu5FjznTHS76FSrxlYUts8cBHo1fEUGADO6P5bxVngZ8BcnzRfRQpFrypdKe2oxL/eayV9ErillEvrF3A9JlCR/1SiE0A/cETfq9HMOtuTUO79HCqCoyhX7cAVoA34LBeyXNjoORxFucc1M9vMOIctM7tZ1ByxC8VZ4NUuad+nz0P09Dsgg9oc0GcJeADcENAOMAg8lukdk5W6LairwDk5ihHgx/9OvyEL1yP1XdT1TGbMxOhu6Ppequ9QDEO7ol86RA0phwHQlMmSdsVvivtSFmslRvpNAUdlav9ViYl9BpwCjgPjSrvulPGdUhyRkc21n4pdKA4Bc9osZvUVOJlrU1jhj+86cKFEhXsBdBUBVGnv1wJ0yPCuFTmwG1qHciiHciiHciiHciiHciiHiqA/659zhdFrXP4AAAAASUVORK5CYII=",
                // 63px
                "iVBORw0KGgoAAAANSUhEUgAAAD8AAAA/CAYAAABXXxDfAAABlElEQVR42u2ZsUrDUBSGv4rF3c1NFHTwMUREiO+gUKijU6lPo7sPYEXER+gkVKHiJl06V0p7XI5wKS5Nm9wb8/9wSXIuIfnIyTn3TxpmRl21QY0leMELXvCCF7zgBS94wQte8IIXvOCrp80SrnEI7ABfwFtdnnwGDHy8BPtZMvRmVsS4MrOZ/a2ZzxN7NAr4gLkPvAJbfjwF3oEDoOmxb+AIGFb5nT8BLhzqAbgFWgH4B3AMfAK7wDOw5/Mt4Aa4BM5yXHsK3AFPMdJ+28wmQTp3Pd4LYu2Fc9rBXM9jXcuvid9HLga1upwaA+dB2o883gdOfb8DPAZp3wnO7/t2BNyvkPbjvAC1LnhFpP0QuAbmftx00F/wuc8Po+d9gX00M7PBQoEaeJz/2ucrs7xt6C+t4NXnU1BpNSKlJ1++BU6k7USxwClU+2grwnVa2mW1qgVOytIuq3VYYFnaFCztslrVAidpaStT8FJI+3gWOBV7GcMCp+jqSlveytIKXvCCF7zgBS94wQte8IIXvOAFL3jBV0U/Tb4pqtK629QAAAAASUVORK5CYII=",
                // 74px
                "iVBORw0KGgoAAAANSUhEUgAAAEoAAABKCAYAAAAc0MJxAAADAUlEQVR42u2aT0iUQRiHn7UVWfRgSTcRK6I2okPkoYKKJII6dahbQRAZdcvoVhSeg05SUZcuQR08FP0hghSsQOkQUUrkitQprKAVCXWnw77iOBgr7rh9tr8fLN/OO7Oz7z7fzPvNvLMp5xxSadUIgUAJlEAJlEAJlCRQAiVQAiVQAiVQkkAJlEAJlEAJlCRQSQVVD3QCg0Ae+AX0A2eAuqSDSlXouGoj8BRY/5f6d8Ah4Gs1g1oLvAWaS7T7CLQBE9U69a4EkCaBR8ATYNqzZ21q/tcjKg1cAvZY+TNwCqgFvgMNZh8HdgPDVm4DeoGMlUeBdfa+B2gs068+oCu4IUuTcy7Gq8PN10OzZwN71wKfvRW0aTT7oIujjhi/MdbUawnKk3ZtCOzjC3w2tNUGfcT27Z/GqJs2bULnRoCCZz8WfGcGOOKVJ4Af9r45gl+j5luinnppiy+1wIwXh3q92AXwDOi2dp3ATq/ugcEE2FKmP1NALkp8qtDyYB/wYhGj9zewA3hfrcuDl8DFEm2mgdNJhVTJLcw14LA3HX0NAHuBu9rCzNc229IUgCFbkSdeKf01UWkWgRKoBCu9gnzNApvt5n6imMMSKE+7gOuWafA1DJwHHuupByeAOyVu6AVbp1UtqK0U8+ul8ukFoN12ACsClL8pLkcf7HofOOrZX9vImQLOAge9uj5b3QNsAlbF3hTHSty1OOdyEZJsOesv7ZzLe/Yh51zG+74a59wrr37GOddkdW+C/lqSlLjrAFoj9PPFrqspHm/Nqof5ibyCjTh/mTN7wjPm2VvNt8Sso8Yi9ZPxckm+mhZoG9ryQR9RfVuuw4Wl6idzGc+cN0onLQYNeHGo34OVB9YY4NvABi92RTlcSPJT7zJw1StPA88pZk/bg5HTDZyr1uVBvY2g7CLi2nbgW7Xu9SaAAyW2KiPA/uWGtFLyUXXASeA4xaRfimLC7x5wgwodwStxpzSLQAmUQAmUQEkCJVACJVACJVACJQmUQAmUQAmUQEkCJVDLoT+d/5hXDplNrwAAAABJRU5ErkJggg==",
                // 84px
                "iVBORw0KGgoAAAANSUhEUgAAAFQAAABUCAYAAAAcaxDBAAACFElEQVR42u2aMUoDQRhGvwTBJjeI2AhB8CxeQLBKYWGKSCpPIAQkKWwsUgm5gE0OsoUEbIK5QRotdm1mYRw2GsismT95DwK7M7tD8pjd+cfPRlEUgng0UYBQhCIUEIpQhAJCEYpQQChCEYpQQChCEQoIRShCAaEIRSggdC+FtiU9SMokfblP5traVoU2dvSfI1eSniW11vSvJN1ImiJ0M5kvGzwduaRra1L/W2hb0tsvM7Nqpp5LWloRelTTuKeetE9J7+64F8jMJT1KmrjzrqSBN3tb7p57d34m6TjSd1xJWkT/5UVRxP6Mip/MvL4s6BtW3D8Mrsm8vlkRl1Hs39+sYWb2g7YP77gT9E0qxgjbOmvGikHffWfq0EOpQxeSxkHbiXc8D/q6FWOEbfM1Y8VgHPs9WseidCdpFCxKJa+SLrzzQfCYd702/56S29QXJcom41vPpdsB5Rtcm7trzcjc1aI0dTug1R8z09wuaZd7+fLx70m69EqjuXtnPlmbmSkIpWwChCIUoYBQhK4vu5LLpKyWTclmUhaFJp1JWROa/B9X/iNT2pa6MimzmdK21JlJmcyUtqXOTKovMqXDqkOrMqVtqTOTGstgphRjUSqJmUntRaa092WTtXdo8pmUxUUp6UzKcgSSZCZFpsQjj1CEAkIRilBAKEIRCghFKEIRCghFKEIBoQhFKCAUoQgFhCLUDN+ob88ZtHBCOgAAAABJRU5ErkJggg==",
                // 105px
                "iVBORw0KGgoAAAANSUhEUgAAAGkAAABpCAYAAAA5gg06AAAClUlEQVR42u2bv2oVQRhHT2JsRSJW4tpZiQgil7RWVgFfQBDtbPIAWpkiL2CnTV5ASGVlmXCRQBCr26lYSSSkvZqxGeGyzmqi+3f2HAjk3vvtktmT7Hwz+8tSCAHpN8teAiWJkpQkShIlKUmUJEpSkihJSaIkUZKSREmiJCWJkkRJShIlKUmUJEpSkihJlKQkUdIoWen5z3cHWAduAheAY+A9sAO8G4ukpZ7+f9Jt4AUw+UPNFHgC7CupfR4AL4Hzp6idA4+BbSW1xzrw+oxz5QlwP94CldQwl4AZsPoPx34DrgOHdnfNslEh6CuwFeefrfi6zGo83r+k/+Ai8DQ2BL/4AdwDvsfXH4GidNwH4G5JzGXgLXCjVPsJuLbQtb4BzjU4pn1gEzhq/OqFEJr+Wg4h7IbfmS3UFCHNpOKck4r6YqFmFppnN46v0WvYxu3uFrCWeP/LwvdF4vOj2GZXtd+p3+Ci4vxNsRbH546D20LNcwDsJd6/UppPUvNY1WJ2Ej8nMS+lzt8Ue3F8Ng5jbxz6tE56HkWmWvBXwGfgKvAoiiqzCTyzBXcxO/rF7CHwMG7znIWTeFyWgvrY3e3ECz4/Zf081me7b9fXFnw7rj+mf6mbxrqsd8D7Niel8KHfACSJOw5KEiUpSZQkSsqMlZGNd5DrrrGskwYdthyDpMGHLXOXlEXYMmdJ2Tyfyrm72yCTsGWXGYe6aTszMYpwZN10EbbMPhxZN12ELQ1HSnuSDkiHI+umi7Bl9uFIGwfXSfmELV3MupjtlGzClrl3d1mELcfQgg8+bDm23J0P/cTbnZJESaIkJYmSRElKEiWJkpQkSlKSKEmUpCRRkihJSaIkJYmSRElKEiWJkpQkShIlKUnq4yfuN6NoxbxmrAAAAABJRU5ErkJggg==",
                // 126px
                "iVBORw0KGgoAAAANSUhEUgAAAH4AAAB+CAYAAADiI6WIAAADRUlEQVR42u2cPU9TURiAHwzIwsBCOkBjUicXg25shsmJn6DRkLiWgcRBJx3cdHXR+A8cmQhbRxIXJwfTOhAWBhas4Tr0Krel5zbQ0NPb8zxJh9P70XCe+56ve17msixD0uOWVaB4UbwoXhQvihfFi+JF8aJ4UbwoXhQvihfFi+JF8aJ4UbwoXhQvihfFi+IVL4oXxYviRfGieFG8KF4UL4oXxYviJRLzM/Dg3gceAPX8uzZwCHwDzlU8W+KXgCbwAlgLnNMBPgIfgFNV9zNXwX93tgl8KRE+7AF4Cuyru7p9/BNg7wrSyc/dy6+VCkb8Zi5w4ZrXd4HHRn61xC8B368Y6aFm/559fnWa+uYI6UfA1/xzNKLZbxrv8SN+EdgAVga+PwCOCw/nz4D4c+Al8B74U5ip7ADvAg92B7hTmOqtAI8m/HcfAy3gLFrNZ1kW6/Mwy7JONpxG4bz1LMxuyf13S65bL5zXyOLQyesgSv3HivhF4AewGhiE3S6UnwGfAs37WiHSh61RdIDakGPPgc+F8u8xBo3j8Au4GyPyY/XxGwHpACcD5XrgvFaJdPJjrcCx+ojfnBSreV04uJPZFt/Km7lhLA+U2yWtRtmS83xJNLVH/OYkm/pWSuLPgK2A/AWgUSgfBu5Ry0fvIXYC/fvgPRsR+/etWCN7p3OJTueqsnL3CngzYgGnVegCaiXnvgbeuoDjkq2DuynmlN6r1e4Y9+jm9/DdfMWmc/vA9jXld/NrfTNXsaa+iBsxEhX/r89v4tar5MQXuyo3WyYoXhIY3IniRfGieFG8KF4UL/+ZtwpGBsZMLhApfjgzvyTsyt1lkngJZB/fTzLZuEZ8f6Qnk42r+Is+PamtXTb1PZoklo07rdurb5oD4m7fNls2UqbqNGTjmi07YaYpG9ds2QlyMlCOmY1rtqykIb4sW/amWR4ox8zGNVt2gkxLNq7Zsk7n0hM/LSSXjav4Hi7ZJkpy2biKvyCpbFyb+ssksRFD8eE+v4lbr5JlZjdbKj7hJ1oUL4oXxYviRfGieFG8KF4UL4oXxYviRfGieFG8KF4UL4oXxYviRfGieFG84kXxonhRvCheFC+KF8WL4kXxonhRvMTgL2WVb628MmeRAAAAAElFTkSuQmCC",
            };
            private static readonly Bitmap[] PngCache = new Bitmap[PngSizes.Length];

            private static void DrawPngGlyph(Graphics graphics, Rectangle bounds, Color ink)
            {
                int size = Math.Min(bounds.Width, bounds.Height);
                int index = 0;
                while (index < PngSizes.Length - 1 && PngSizes[index] < size) index++;
                var bitmap = PngCache[index];
                if (bitmap == null)
                {
                    using (var stream = new MemoryStream(Convert.FromBase64String(PngMasks[index]), false))
                    using (var decoded = new Bitmap(stream))
                        PngCache[index] = bitmap = new Bitmap(decoded);
                }

                var destination = new Rectangle(bounds.X + (bounds.Width - size) / 2,
                    bounds.Y + (bounds.Height - size) / 2, size, size);
                var state = graphics.Save();
                try
                {
                    graphics.InterpolationMode = size == bitmap.Width
                        ? InterpolationMode.NearestNeighbor : InterpolationMode.HighQualityBicubic;
                    graphics.PixelOffsetMode = PixelOffsetMode.Half;
                    using (var attributes = new ImageAttributes())
                    {
                        var matrix = new ColorMatrix();
                        matrix.Matrix00 = ink.R / 255F;
                        matrix.Matrix11 = ink.G / 255F;
                        matrix.Matrix22 = ink.B / 255F;
                        matrix.Matrix33 = ink.A / 255F;
                        attributes.SetColorMatrix(matrix, ColorMatrixFlag.Default, ColorAdjustType.Bitmap);
                        attributes.SetWrapMode(WrapMode.TileFlipXY);
                        graphics.DrawImage(bitmap, destination, 0, 0, bitmap.Width, bitmap.Height,
                            GraphicsUnit.Pixel, attributes);
                    }
                }
                finally { graphics.Restore(state); }
            }

            internal void SetTheme(Program.DesktopUiTheme value) { palette = value; Invalidate(); }
            internal void SetMenuOpen(bool value) { menuOpen = value; Invalidate(); }

            protected override void OnMouseEnter(EventArgs e)
            {
                hover = true;
                Invalidate();
                base.OnMouseEnter(e);
            }

            protected override void OnMouseLeave(EventArgs e)
            {
                hover = false;
                Invalidate();
                base.OnMouseLeave(e);
            }

            private static GraphicsPath TileShape(float x, float y, float w, float h, float radius)
            {
                float d = Math.Min(radius * 2F, Math.Min(w, h));
                var path = new GraphicsPath();
                path.AddArc(x, y, d, d, 180, 90);
                path.AddArc(x + w - d, y, d, d, 270, 90);
                path.AddArc(x + w - d, y + h - d, d, d, 0, 90);
                path.AddArc(x, y + h - d, d, d, 90, 90);
                path.CloseFigure();
                return path;
            }

            internal FloatingToolsButton()
            {
                SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true);
                FlatStyle = FlatStyle.Flat;
                FlatAppearance.BorderSize = 0;
                UseVisualStyleBackColor = false;
                Size = new Size(42, 42);
                AccessibleName = "Công cụ";
                AccessibleDescription = "Bấm để mở menu. Kéo để đổi vị trí.";
                Cursor = Cursors.Hand;
                TabStop = true;
            }

            protected override void OnSizeChanged(EventArgs e)
            {
                if (Width > 1 && Height > 1)
                {
                    using (var path = TileShape(0, 0, Width, Height, Math.Min(Width, Height) / 4.2F))
                    {
                        Region old = Region;
                        Region = new Region(path);
                        if (old != null) old.Dispose();
                    }
                }
                base.OnSizeChanged(e);
            }

            protected override void WndProc(ref Message m)
            {
                // Consume our left-button messages before ButtonBase can reset
                // capture/pressed state or independently synthesize a Click.
                const int down = 0x0201, up = 0x0202, doubleDown = 0x0203;
                if (m.Msg == down || m.Msg == up || m.Msg == doubleDown)
                {
                    int packed = unchecked((int)m.LParam.ToInt64());
                    var args = new MouseEventArgs(MouseButtons.Left, 1,
                        unchecked((short)(packed & 0xffff)), unchecked((short)(packed >> 16)), 0);
                    if (m.Msg == up) OnMouseUp(args);
                    else OnMouseDown(args);
                    m.Result = IntPtr.Zero;
                    return;
                }
                base.WndProc(ref m);
            }

            protected override void OnMouseDown(MouseEventArgs e)
            {
                if (e.Button != MouseButtons.Left) { base.OnMouseDown(e); return; }
                if (ConsumeDismissPress != null && ConsumeDismissPress()) return;
                Focus();
                pointerDown = true;
                if (BeginPointer != null) BeginPointer(MousePosition);
                Capture = true;
            }

            protected override void OnMouseMove(MouseEventArgs e)
            {
                if (pointerDown && MovePointer != null) MovePointer(MousePosition);
                base.OnMouseMove(e);
            }

            protected override void OnMouseUp(MouseEventArgs e)
            {
                if (e.Button != MouseButtons.Left) { base.OnMouseUp(e); return; }
                if (!pointerDown) return;
                Point screen = MousePosition;
                if (MovePointer != null) MovePointer(screen);
                bool inside = ClientRectangle.Contains(PointToClient(screen));
                pointerDown = false;
                Capture = false;
                bool click = EndPointer != null && EndPointer(screen, true);
                if (click && inside) OnClick(EventArgs.Empty);
            }

            internal bool HitTools(Point screen)
            {
                if (!Visible || !IsHandleCreated) return false;
                Point client = PointToClient(screen);
                return ClientRectangle.Contains(client) && (Region == null || Region.IsVisible(client));
            }

            protected override void OnMouseCaptureChanged(EventArgs e)
            {
                if (pointerDown && !Capture)
                {
                    pointerDown = false;
                    if (EndPointer != null) EndPointer(MousePosition, false);
                }
                base.OnMouseCaptureChanged(e);
            }

            protected override void OnPaint(PaintEventArgs e)
            {
                var g = e.Graphics;
                if (Width < 4 || Height < 4) return;
                var colors = palette ?? Program.DesktopUiTheme.ReadFromSystem();
                bool contrast = SystemInformation.HighContrast;
                bool active = hover || menuOpen;
                Color fill = contrast ? (active ? SystemColors.Highlight : SystemColors.Window)
                    : active ? colors.SurfaceAlt : colors.Surface;
                Color ink = contrast ? (active ? SystemColors.HighlightText : SystemColors.WindowText)
                    : active ? (colors.IsDark ? colors.Text : colors.Primary) : colors.Text;
                Color border = contrast ? ink : active ? colors.Primary : colors.Border;
                float scale = Math.Min(Width, Height) / 42F;
                g.Clear(fill);
                g.SmoothingMode = SmoothingMode.AntiAlias;
                using (var tile = TileShape(0.75F, 0.75F, Width - 1.5F, Height - 1.5F, 9.3F * scale))
                using (var outline = new Pen(border, Math.Max(1F, scale)))
                    g.DrawPath(outline, tile);

                DrawPngGlyph(g, ClientRectangle, ink);
                if (Focused && ShowFocusCues)
                {
                    using (var focus = TileShape(3F, 3F, Width - 6F, Height - 6F, 6F * scale))
                    using (var pen = new Pen(border, Math.Max(1F, scale)))
                    {
                        pen.DashStyle = DashStyle.Dot;
                        g.DrawPath(pen, focus);
                    }
                }
            }
        }

        private enum ToolbarGlyph
        {
            None,
            SyncOk,
            SyncWarning,
            Reload,
            More,
            Collapse,
            Expand
        }

        private sealed class RoundedToolbarButton : Button
        {
            private bool hover;
            private bool pressed;
            private ToolbarGlyph glyph;
            private string fallbackText = string.Empty;
            private const int Radius = 7;
            private bool railCornerLeft, railCornerRight;
            private int railCornerRadius;
            private Color railCornerBackdrop;

            internal void SetRailCorners(bool left, bool right, int radius, Color backdrop)
            {
                if (railCornerLeft == left && railCornerRight == right && railCornerRadius == radius && railCornerBackdrop == backdrop) return;
                railCornerLeft=left; railCornerRight=right; railCornerRadius=radius; railCornerBackdrop=backdrop; Invalidate();
            }

            private void PaintRailCornerAntialias(Graphics graphics, Color fill)
            {
                if (railCornerRadius <= 0 || railCornerBackdrop.IsEmpty || (!railCornerLeft && !railCornerRight)) return;
                int r=Math.Min(railCornerRadius,Math.Min(Width/2,Height/2));
                if(r<1)return;
                // Coverage-sample only the four outer group corners; native Region
                // already exposes the genuinely transparent exterior. No bitmap icon.
                var previousSmoothing=graphics.SmoothingMode; var previousOffset=graphics.PixelOffsetMode;
                graphics.SmoothingMode=SmoothingMode.None; graphics.PixelOffsetMode=PixelOffsetMode.None;
                for(int cy=0;cy<2;cy++) for(int cx=0;cx<2;cx++) {
                    if(cx==0&&!railCornerLeft||cx==1&&!railCornerRight)continue;
                    for(int y=0;y<r;y++) for(int x=0;x<r;x++) {
                        int inside=0;
                        for(int sy=0;sy<4;sy++)for(int sx=0;sx<4;sx++) {
                            double dx=r-(x+(sx+0.5)/4.0),dy=r-(y+(sy+0.5)/4.0);
                            if(dx*dx+dy*dy<=r*r)inside++;
                        }
                        if(inside==16)continue;
                        double a=inside/16.0;
                        Color c=Color.FromArgb((int)Math.Round(fill.R*a+railCornerBackdrop.R*(1-a)),(int)Math.Round(fill.G*a+railCornerBackdrop.G*(1-a)),(int)Math.Round(fill.B*a+railCornerBackdrop.B*(1-a)));
                        using(var b=new SolidBrush(c))graphics.FillRectangle(b,cx==0?x:Width-1-x,cy==0?y:Height-1-y,1,1);
                    }
                }
                graphics.SmoothingMode=previousSmoothing; graphics.PixelOffsetMode=previousOffset;
            }

            private const string ToolbarSyncOkAssetBase64 = "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAEXElEQVR42u2Yy09cVRzHv79zHzMDM0B51aiLmjRGk5q2idIWYwgbo1EKLQ6vtLGaSkxc1P/gdnYu3NSFkdRKoYUaRsDGFFo2yMaNJt26MHFlTFMGKDJT5p7Hz8UMiGlEU2aA4vnsZnIzcz6/xzm/cwGLxWKxWCwWi8VisVgsFovFYrFYLBbL/wPniVlpEAhchINzBwQOnAPm5niTp2lvpSkIxCPfcWkk3V0vP5Z00JXSDcNtB3XUOw8YeKt64B599ysYBAJv5ed3d6nMtrhonVO1V99qEhXRKUTdOgiAl/O/Cdd7+X4yfa9o8dhBELtdvu7a26+IishtgOrMcj5vlvIPURl5Rkv1JgiM71u2tI+J3Sy/f/jkMRHx74Bpnwm1IiKfCA6YwRq/AwDuN+6xFliTH+loMr64zUz7WBoFwGGwpCrfN0vh6OIvh88CAFIps3cCUJRvvNZ2nKPeFP+VeYeZJSU8X+fCG0s/HzmDiyneav+XvgWCQIADAYAwlnQeK/OjJ49x1J9mU5AH4DCzFFW+z1k1utR7sw9IoRTy5a+A/3pMrWV+qOMEVzhTzKhhaRQRHGMK8siqkfneiTOFgSjFpZAv3RwQQCAFUzdy+gURcT5h4FnW6usMTX5aqIhNFrxe9qeOI0rTbFDN0ihQMfOJiG+y4fWF3smzpZYvVQUQGDg4/Yb/4EHsR1ETe8msSFClC728einTM/kxxpIOkmnzyMKL8g1ftTcj7t5iRo2RhbInQFJV1OeVcDjTN/FuOeRLswcEAYHAf8wnngZwSC2sKiO1UourIVX4F+pGOi6hK62RToq/ja9rmR/pOIHEetlrInIASKqK+JwLh8opX/IKWFqM/oSYf4gfSgkiF4CiuOfxyuqlTN/NQiV0pQ1mWxy0zqmG66dfRQS32FA1S60hhGBjJMV9Hzl5NdM3+d6/ttDuuA0GYqH/iqrsePEHCO4k10lAsyaCC2mUSESbK9ufr811j09hoN/DOxOqYbi9GTFnyhhRDWk0hBAAq2LPDy70fft+ueVLewoEgUAqZRoG249w3LkDEo2cN4oEOQxWIuF5nFWfz3ePf9Rwo7OZPEyzoSodKk0kBKiw25ucupLpGj+/HfKlPwbXNrXhU4cREzNMopFDo0DsANCi0neRC9MMfg2e+xSvKl3ch6So9n2TlV9muic+2C758swBG4LAMWcGJBo5VKrYbkZUuA7nNVgbU/x/RYmIx9nwcqZnov8fT4wnJgAbglA/1HmUKmkGQL3OF0ZaMDQIgkDEYElx3+dseDnTu/3y5Z0E14Iw2nkUHs+AqJ7zXAhCQVBT3Pc4Fw7Md49/uBPy5b0Ot84pzLa4833jdyHV6wTMi5jrglkSkRHVEY+z8oudlN+e2+DGdohjnFz3OdYME5rPMj3fXNhJ+e19rwegerC9Zv9kV1vtSEfT+mWJ99ob3M3mhM0+7xDbG30GIZ0siHelNSwWi8VisVgsFovFsjP8CSdoPxHxIfdAAAAAAElFTkSuQmCC";
            private const string ToolbarReloadAssetBase64 = "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAH+UlEQVR42u1afYhcVxX/nXvvm5ldrfGjrrSFUDEldo1IWRJi0923u5nsbtOtgvikfkQKKq0WFKOCH8gwoqZaipqSgGItlorRVynYgNnsupmXTYMNjmJtIyjaKH7gpBrSkuzOu/ee4x/zJtksie1uZndjfT/m/THM+zj3d84973fOGSBHjhw5cuTIkSNHjhw5cuTIkSNHjhz/T6DVem6lUqFaraYW/tDT0yNx3CtAlV9+dFcqKgxD81JJys6ll0MEUBRFKo5j3/4+UN7+ZmJ+i5CshdCriURI8G8WPKtBzxw6dOCP7YujKNJxHDMA+Z8jIDPeA8DQ6Oh6sP4ge76dFG7U2hiA2h+ICEQEzNKEyK+F5Ces5QczExP/aAVQRVWr57dGpVJRtVpNJUnil0oOrcTit2wpr9Ul9UVF+v0mCLrYezCzA8gDokWEQAQAnB1GK6WVUnDOPSeCvaeU+/pTk5Nn2vdcSMaVFgGUHdw/vO1Oo8x92pirrXMMkNVaFYkIIgLvPYvIWRIQCK8wppUimBkCzAEoGa3hnHvas//QzPTBY1EUFeI4TreE5VuKXV3v8LPp3iSZOJE9c1GRoJYrwwPggeHR3YWg+JAAV6fOzWltlDG6yMy/9c7vYs/jAtrgyK3X0Ou94G3Ouvc47/eK8J+NNiUASJ2bU1pvMNrUwuGxd8dxnPaXR28LguBgISh8Blp9GQDCMNSLNdYsR7KrVqt+YHjk4UKhsMM6mwpIBcaU2Lk6SH1F0jOPJ0niLnL93wA8BSDeNDb2ue7U7gDh84HW11rnm1qrLiHsGxge3U2Mu0lTydrUCeSV7VfoqhLQzvT9QyP3FwrFHda6JoiMJtI2tbvOnD5ZqdfrNvOW6enpkd7eXqlWq5JFDo4fP06NRoOSAweeB7Dn5nL5sYKX7xaCwq3OWUdE2hjzSec9WMQqIBCCX6rNptMJb2Co/C5jzE5rbUpEmoi0s/bDM7XJB7MI0XEc+4tEgFSr1YU6QCdTU38HMD6wdWyPVvouFvbOewGgJcthCrLkXNapHEBxHHO5XF4D6AdYRAQCpZSxzu6cqU0+2NfXFwDAPC3wYpAkSVwmhljY/4UIBBHKHEedML4jBGTJR1LW9xSKhWsZ0gx0ULDWPnbk0OQ3+vr6gnq97haboSuVikqSxPUPjdxfLJS+6tl7ota6L3Q5yWoSQEmS+M2boy4AdznvhUCB9/6MYtoJgMbHxxctVKIo0tVqlW8ZHqkUS6WdzruzREqALN4JaGkHWt0IiKJIAZCg64V+Y8xaZkmNMZpFfpwkEyeyt8KiBUuj0aDMt69RRNDGdGutjVJKgQgQeBZxIuwzJlYnCZ4zFHIrKSXEDPEMEXrkctyTyVtS3Pxsc5aeJK02gnATQOsJuEYZY7TAmCCA92d5vi0rSkCSJJl35SYRISIqOu/+VdS+DkCyImYpkOz+cwB+mB3YNDb2qmIq6zTzW4VoE4u/xnveBQDJ4CAjSVZUChMACcPQiC79Tmm9jojgnfvl4emJjUuRppcoi/U8sjvaJ+iIDpid7eouXSVXAYJWkqbn5gujy7y9LNAMFzRTenp6JO7tFSyxMOoIAV1dswroVudroGVFWzl2JBI6JYTmQDLb3rpE9NpM9CxbWyuKIt0J+zvhLgIgA1tHnzQm2MTMEO9PzhZo3bGWnu9EHnjR569aBJwrQQXPEEiEpamNeX0p5b52dbgMfQZsHRvfODx823XZ4le9FgCBpkEgIYjSGqT0Bzrt+bboGhgaeYhAx1jLb8Ly2Oa2bF4VAjLBAp9iwjl7WhEVnHNMRHeEo6PXx3HMSzVuQaSZVrU5tj0oFO5MnZ0zWr+OPd8BQC7WYl+pCJAoivSRIwdOiud9WmsFSKqN6YalbwKQ/fv368sJ06wo8uVyeY1S2ON9S2qy9yCSny+1GdKxLdAaZICI6V5n7VmAAmetNUHwzv6hkU/X63Xb19e3pB5/VhRJVm0+oo253jNbo03Relc7PD35eKVSWbLe6FAOqHIURSpJJk4wo2JMoCFg750LguC+gcGxj2WdIFnEsEO1w763tzcIh0d+FATBuPM+1UoZdv6MF7r7SuoKnxt+hEOjPw2KhdtT65pErRY3Mz+Qnj39haNHj77Q9myj0aCFodtoNGhwcJDbFWQYbtsAo79tjLnZOpcqpZRWyjRt871Hpif3zZ87XAltccq0ezcF3QeNCd5unW22qtnA2DT9Awm+ZpR7dGpq6vR/u9FAuXwD2HyEIPdobbodc5MIBaM12WbzE4drk7vDMDSXaK6uGgHtbcXlcnmNg3nUmELZ2tSDlFOKiooI3vm/MuSQiDxBkD+R16c8Oa2U7lGQG4UwCNCgCYIu5xyLwBqji+L9rHPuozO1ye93YvHLRQCAigKqHIahgem6Vyn1KdUablgIWGlVVEoBIq0BiLR2gdIa5wcmjkVaQxRFCs77J5jnPj4zPf2rTi1+GQm4UKIObds+AJYvkdGhUgreObCwFZAnEBGBAAGERMCKSAVa69as0PunGfytZGriewD4cvf8ShJwQWIEgMHy+FaA3yfsB0H0RhMEWS+LACKIMLxzgMgJEB0hqPj5U9f9rF7/jm3rgU7MA1eSgHPv8vnj7TAMSxJ030AKbyLHbwBUCZrmhOSfCurZ2TXdv/9FHM8uuN4vV5iuGLIS9iXNBuaduyz/C1gVAi7V1ZmPTAPIMpfQOXLkyJEjR44c+A/lPi6itlsefwAAAABJRU5ErkJggg==";
            private const string ToolbarMoreAssetBase64 = "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAACSElEQVR42u3WvWsUYRAG8Gfm3dtNwEaQa4yau5jCK7SwEGxOyH3EnCm3trARCyvBziVW/gP2polYB/HCiSmEKETBCDlQL0qwWxFsBO923xmLRDgC4kcuoDC/cnl2eGd2WF7AGGOMMcYYY4wxxhhjjDHGGGOMMcYYY8xfoziOXZIkvM8MkiThOI4dAPpvmt/bwK8yAPh3ao1yCHSAzWulUgmPlctnB3merrbbWz+eD2cAcLN56RwRfW23l1//rGCj0TojzOOP28vP97y/L3wAzTMA1OvzpYkTpXV4rBUo2Kw1WjcB6O4m0E6mXqzPtp5yQGtgbNSaF+8CoKEMV6vVoNGcu+cK7lXB0bPG7Nxqq9U6PKoPOPIBxHFMAJRYboeF8DSg3xxT5BzdqdXmTi0sLEgcxwUASi64MRZF50XRFxEfFsJrM83mzFBGwvFD82EUXQY0V5VBFI1f6Hu9DkCr1ar75wZQqVQUABRSFpGciNmL9JkZ6ujocFZB03meeVUFEWUgguOgBABpmu6cTfUkVFUVuShUxHtHPD3SdR2lbrdLAMDslpgoEJEwcEGUZfkW+f46AErTVHY3eAlEjoki59xYlg2+kOSd3dXOAcCTPBxkWZ+Zx5goEhEHkvsAUCwW9/0PcAcwAAVAW72368cnJzN27oiIvsyRX3nS6XwEwNvb2x4Ave+92yyVpz6R0oQq3gj81c7KykaSJLy4uOgB8IdeLy1NlV+I6CQIn/3A3+qsPHoAgLvdrthNwxhjjDHGGGOMMcaYP/Id/sPik2TFS0YAAAAASUVORK5CYII=";
            private const string ToolbarCollapseAssetBase64 = "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAET0lEQVR42u3Xy2tcVRwH8N/vvG4mLfVRjGKxILoxUVSEKgW5QehCF5a2nE6SmU6Tph03bnzgQsXbi+BGwWI0i9g2TdLM0B5oUemTtnQEF/oHBBcu3AnZCL4m9zxdtBGKD6iZadP2fDZ3dznf3/md370HIIqiKIqiKIqiKIqiKIqiKIqiKIqi6A6Aq2ENUkoCAKCUcnf6BuAq2ZTuy7KMAABIKeno+CtbqqP7Nt+MziQ3I7yUkuZ57oeGhu7npXVfByDnCSHfjNT2HlkuzPLztpsBUkqqlHLl8uhDrIeeYYwPGKM1AmJPqcSLpeJkb4Llqakpk2UZyfPc3zYFSNOUtVotWy7XHqEJO8sZf9RYawgiAiIggOdCCF3o0xT0jpmZmaVuFwFvdHhZqfQL1nOGErrROmcIIqGM0xA8WGMsIvFcCGGMuaT/4FuVmvxtuWtu2RmQphlrtVp2ZGT3U4KWLlLKNnrvDSUERdJDdVEc0MZ8JZKEBQhgjTaC8xdEqTgn5fi9SiknpaS3ZAGuhM/tzsru54CzC5TRB7xzBgCAccGWdPFh8+jh1+67e43UujgruBAAELQuDON8s+jF89u2Vfu6VQRyI8KXK6PPM8rOEcD11loTICDnnBdF8X7jyOdv1et1PjExoU37163G6C8Y5wIQwBpjOOfPrL2rdFHWahu6UQTS7fBD1dEtlNIzCLDOe28QACllrFhqv92YPfhemqZsamrKZlmGSimj27/ssMYcEzzhAQCM1oYx/rjA5JKsVh9WSrk0TdmqHoJplrFWntuhyp6XOafHQwiJu3rmKWPMFMXrjaPTH18tkgOAsPztz/P9AQDDcHVsNkl6dhlrNARAxhi31v7YNubFE82Z75eH6krX2vEzJaWkpycn3VBlbCcX7DgAMEBwhCBSSplx+tXG3PQnaZax1kx+TYBWqxUA9mOWAfl04sCJxwae2CCSZJO/ilC6nhHcPvDk0xdOfXnyJyklXVhYCKvmCGRZRpRSbrg6VuOcHfPOow/BASASQpm1dl9jZvqz5Q75l6YMeZ6HLMtI8+h0XWs9KYTgAAG8c4YS+iBFcmG4Nr5JKeVW+seIndx5pZQb3jX+Euf0lHPeQQgeECkhBJ21uxtzh+f+O/zfb4lKKVep7f1IJOINo7UBACCUcufsz167Z5vNIz9kWYb/92epYx2wuLiIVyrq9xCkDiC0CaWMEOKddeXrDA8AEJRSXkpJ52cPvlksFR8wxngAgBD870nScw9yshUAwuUV5OhYAfr6+gIAQAC8RBmlnIu1AKCNszsac4dUvV7n1xH+miKkacoac4feKXTxLmOMcybWOOfAOf8tAEDfCuZAp78CCABhpDpWZ0IMmHZ7vtmc/a4DE/uv41AeGd2e9JZS1y7Oz88fPgUQEAADrFadvNb+w7uwEzvWlYvP4OAgLCwshE5fYqSUtL+/H7vx7iiKoiiKoiiKoii6Q/wJ9TwdrwLg1q4AAAAASUVORK5CYII=";

            private static readonly Image ToolbarSyncOkAsset = LoadToolbarAsset(ToolbarSyncOkAssetBase64);
            private static readonly Image ToolbarReloadAsset = LoadToolbarAsset(ToolbarReloadAssetBase64);
            private static readonly Image ToolbarMoreAsset = LoadToolbarAsset(ToolbarMoreAssetBase64);
            private static readonly Image ToolbarCollapseAsset = LoadToolbarAsset(ToolbarCollapseAssetBase64);

            internal string FallbackText
            {
                get { return fallbackText; }
                set { fallbackText = value ?? string.Empty; Invalidate(); }
            }

            internal ToolbarGlyph Glyph
            {
                get { return glyph; }
                set
                {
                    if (glyph == value) return;
                    glyph = value;
                    Invalidate();
                }
            }

            internal RoundedToolbarButton()
            {
                SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.SupportsTransparentBackColor, true);
                FlatStyle = FlatStyle.Flat;
                FlatAppearance.BorderSize = 0;
                UseVisualStyleBackColor = false;
            }

            protected override void OnMouseEnter(EventArgs e)
            {
                hover = true;
                Invalidate();
                base.OnMouseEnter(e);
            }

            protected override void OnMouseLeave(EventArgs e)
            {
                hover = false;
                pressed = false;
                Invalidate();
                base.OnMouseLeave(e);
            }

            protected override void OnMouseDown(MouseEventArgs mevent)
            {
                pressed = true;
                Invalidate();
                base.OnMouseDown(mevent);
            }

            protected override void OnMouseUp(MouseEventArgs mevent)
            {
                pressed = false;
                Invalidate();
                base.OnMouseUp(mevent);
            }

            protected override void OnPaint(PaintEventArgs pevent)
            {
                // Always paint the parent surface first. Owner-drawn rounded controls leave
                // pixels outside the rounded path untouched otherwise; on some Windows DPI /
                // compositor combinations those four corner pixels can show up black.
                Color parentBack = Parent != null ? Parent.BackColor : SystemColors.Control;
                pevent.Graphics.Clear(parentBack);
                pevent.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                pevent.Graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
                Rectangle rect = new Rectangle(0, 0, Math.Max(1, Width - 1), Math.Max(1, Height - 1));
                Color fill = pressed && FlatAppearance.MouseDownBackColor != Color.Empty
                    ? FlatAppearance.MouseDownBackColor
                    : hover && FlatAppearance.MouseOverBackColor != Color.Empty
                        ? FlatAppearance.MouseOverBackColor
                        : BackColor;

                string toolbarTag = Tag as string ?? string.Empty;
                bool toolbarIcon = toolbarTag.StartsWith("toolbar-icon", StringComparison.Ordinal);
                Color border = toolbarIcon
                    ? fill
                    : (FlatAppearance.BorderColor == Color.Empty ? fill : FlatAppearance.BorderColor);

                using (GraphicsPath path = CreateRoundedPath(rect, Radius))
                using (var brush = new SolidBrush(fill))
                {
                    pevent.Graphics.FillPath(brush, path);
                    // Icon-only utility buttons are intentionally borderless at rest.
                    // Drawing even a same-color anti-aliased outline can darken corner
                    // pixels on some Windows renderers.
                    if (!toolbarIcon)
                    {
                        using (var pen = new Pen(border))
                        {
                            pevent.Graphics.DrawPath(pen, path);
                        }
                    }
                }

                bool hasText = !string.IsNullOrWhiteSpace(Text);
                bool hasGlyph = glyph != ToolbarGlyph.None;
                // Size glyphs from the actual scaled control height so 125–200% Windows
                // DPI keeps the same visual weight instead of leaving 14px artwork floating
                // inside a much larger auto-scaled button.
                int iconSize = toolbarIcon
                    ? Math.Max(18, Math.Min(22, (int)Math.Round(Height * 0.66F)))
                    : Math.Max(16, Math.Min(24, (int)Math.Round(Height * 0.56F)));
                Rectangle iconRect = Rectangle.Empty;
                Rectangle textRect;

                if (hasGlyph && hasText)
                {
                    int iconLeft = Math.Max(8, Padding.Left);
                    iconRect = new Rectangle(iconLeft, (Height - iconSize) / 2, iconSize, iconSize);
                    int textLeft = iconRect.Right + 6;
                    textRect = new Rectangle(textLeft, 0, Math.Max(1, Width - textLeft - Padding.Right), Height);
                }
                else
                {
                    if (hasGlyph)
                    {
                        iconRect = new Rectangle((Width - iconSize) / 2, (Height - iconSize) / 2, iconSize, iconSize);
                    }
                    textRect = new Rectangle(Padding.Left, 0, Math.Max(1, Width - Padding.Horizontal), Height);
                }

                bool glyphDrawn = false;
                if (hasGlyph)
                {
                    try
                    {
                        DrawToolbarGlyph(pevent.Graphics, glyph, iconRect, ForeColor);
                        glyphDrawn = true;
                    }
                    catch
                    {
                        glyphDrawn = false;
                    }
                }

                if (hasGlyph && !glyphDrawn && !string.IsNullOrWhiteSpace(fallbackText))
                {
                    using (var fallbackFont = new Font("Segoe UI", 7.5F, FontStyle.Bold))
                    {
                        TextRenderer.DrawText(
                            pevent.Graphics,
                            fallbackText,
                            fallbackFont,
                            ClientRectangle,
                            ForeColor,
                            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis
                        );
                    }
                }
                else if (hasText)
                {
                    TextFormatFlags flags = TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine;
                    flags |= hasGlyph ? TextFormatFlags.Left : TextFormatFlags.HorizontalCenter;
                    TextRenderer.DrawText(pevent.Graphics, Text, Font, textRect, ForeColor, flags);
                }

                if (Focused && ShowFocusCues)
                {
                    Rectangle focus = Rectangle.Inflate(rect, -4, -4);
                    ControlPaint.DrawFocusRectangle(pevent.Graphics, focus, ForeColor, fill);
                }
                PaintRailCornerAntialias(pevent.Graphics, fill);
            }

            private static Image LoadToolbarAsset(string base64)
            {
                try
                {
                    byte[] bytes = Convert.FromBase64String(base64);
                    using (var input = new MemoryStream(bytes))
                    using (Image source = Image.FromStream(input))
                        return new Bitmap(source);
                }
                catch { return null; }
            }

            private static bool TryDrawToolbarAsset(Graphics graphics, ToolbarGlyph glyph, Rectangle r, Color color)
            {
                Image source = null;
                switch (glyph)
                {
                    case ToolbarGlyph.SyncOk: source = ToolbarSyncOkAsset; break;
                    case ToolbarGlyph.Reload: source = ToolbarReloadAsset; break;
                    case ToolbarGlyph.More: source = ToolbarMoreAsset; break;
                    case ToolbarGlyph.Collapse:
                    case ToolbarGlyph.Expand: source = ToolbarCollapseAsset; break;
                }
                if (source == null || r.Width <= 0 || r.Height <= 0) return false;

                Image drawImage = source;
                Image rotated = null;
                if (glyph == ToolbarGlyph.Expand)
                {
                    rotated = (Image)source.Clone();
                    rotated.RotateFlip(RotateFlipType.Rotate180FlipNone);
                    drawImage = rotated;
                }

                float red = color.R / 255F;
                float green = color.G / 255F;
                float blue = color.B / 255F;
                var matrix = new ColorMatrix(new[]
                {
                    new[] { 0F, 0F, 0F, 0F, 0F },
                    new[] { 0F, 0F, 0F, 0F, 0F },
                    new[] { 0F, 0F, 0F, 0F, 0F },
                    new[] { 0F, 0F, 0F, 1F, 0F },
                    new[] { red, green, blue, 0F, 1F }
                });

                InterpolationMode oldInterpolation = graphics.InterpolationMode;
                try
                {
                    using (var attributes = new ImageAttributes())
                    {
                        attributes.SetColorMatrix(matrix, ColorMatrixFlag.Default, ColorAdjustType.Bitmap);
                        graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        graphics.DrawImage(
                            drawImage,
                            r,
                            0,
                            0,
                            drawImage.Width,
                            drawImage.Height,
                            GraphicsUnit.Pixel,
                            attributes
                        );
                    }
                    return true;
                }
                finally
                {
                    graphics.InterpolationMode = oldInterpolation;
                    if (rotated != null) rotated.Dispose();
                }
            }

            private static void DrawToolbarGlyph(Graphics graphics, ToolbarGlyph glyph, Rectangle r, Color color)
            {
                if (r.Width <= 0 || r.Height <= 0) return;
                // Preferred path: ChatGPT-generated toolbar artwork is rasterized once at
                // high quality, then tinted/scaled by Windows. This avoids the malformed
                // small-size reload arrow seen with direct 18-22px GDI+ construction.
                if (glyph != ToolbarGlyph.SyncWarning && TryDrawToolbarAsset(graphics, glyph, r, color)) return;
                int left = r.Left;
                int top = r.Top;
                int right = r.Right - 1;
                int bottom = r.Bottom - 1;
                int cx = left + r.Width / 2;
                int cy = top + r.Height / 2;

                float stroke = Math.Max(1.8F, Math.Min(2.4F, r.Width / 8F));
                using (var pen = new Pen(color, stroke))
                using (var brush = new SolidBrush(color))
                {
                    pen.StartCap = LineCap.Round;
                    pen.EndCap = LineCap.Round;
                    pen.LineJoin = LineJoin.Round;

                    switch (glyph)
                    {
                        case ToolbarGlyph.SyncOk:
                            graphics.DrawLines(pen, new[]
                            {
                                new Point(left + 2, cy),
                                new Point(left + r.Width / 2 - 1, bottom - 2),
                                new Point(right - 1, top + 2)
                            });
                            break;

                        case ToolbarGlyph.SyncWarning:
                            graphics.DrawPolygon(pen, new[]
                            {
                                new Point(cx, top + 1),
                                new Point(right - 1, bottom - 1),
                                new Point(left + 1, bottom - 1)
                            });
                            graphics.DrawLine(pen, cx, top + 5, cx, cy + 2);
                            graphics.FillEllipse(brush, cx - 1, bottom - 4, 2, 2);
                            break;

                        case ToolbarGlyph.Reload:
                            // Chrome-like refresh built only from simple GDI+ geometry.
                            // The open arrow head remains recognizable at 100–200% DPI and
                            // avoids font glyphs / custom caps that have rendered inconsistently.
                            float reloadInset = Math.Max(2.5F, r.Width * 0.14F);
                            RectangleF reloadArc = new RectangleF(
                                r.Left + reloadInset,
                                r.Top + reloadInset,
                                Math.Max(1F, r.Width - reloadInset * 2F),
                                Math.Max(1F, r.Height - reloadInset * 2F)
                            );
                            using (var reloadPen = new Pen(color, stroke))
                            {
                                reloadPen.StartCap = LineCap.Round;
                                reloadPen.EndCap = LineCap.Round;
                                reloadPen.LineJoin = LineJoin.Round;
                                graphics.DrawArc(reloadPen, reloadArc, 48F, 292F);

                                float tipX = reloadArc.Right - reloadArc.Width * 0.02F;
                                float tipY = reloadArc.Top + reloadArc.Height * 0.20F;
                                float arm = Math.Max(4F, r.Width * 0.23F);
                                graphics.DrawLine(reloadPen, tipX, tipY, tipX - arm, tipY + arm * 0.02F);
                                graphics.DrawLine(reloadPen, tipX, tipY, tipX - arm * 0.18F, tipY + arm);
                            }
                            break;

                        case ToolbarGlyph.More:
                            float dot = Math.Max(2F, r.Width / 6F);
                            float gap = r.Width / 4F;
                            for (int i = -1; i <= 1; i++)
                            {
                                graphics.FillEllipse(brush, cx + i * gap - dot / 2F, cy - dot / 2F, dot, dot);
                            }
                            break;

                        case ToolbarGlyph.Collapse:
                            graphics.DrawLines(pen, new[]
                            {
                                new Point(left + 3, cy + 2),
                                new Point(cx, cy - 2),
                                new Point(right - 3, cy + 2)
                            });
                            break;

                        case ToolbarGlyph.Expand:
                            graphics.DrawLines(pen, new[]
                            {
                                new Point(left + 3, cy - 2),
                                new Point(cx, cy + 2),
                                new Point(right - 3, cy - 2)
                            });
                            break;
                    }
                }
            }

            private static GraphicsPath CreateRoundedPath(Rectangle rect, int radius)
            {
                int diameter = Math.Max(2, radius * 2);
                var path = new GraphicsPath();
                path.AddArc(rect.Left, rect.Top, diameter, diameter, 180, 90);
                path.AddArc(rect.Right - diameter, rect.Top, diameter, diameter, 270, 90);
                path.AddArc(rect.Right - diameter, rect.Bottom - diameter, diameter, diameter, 0, 90);
                path.AddArc(rect.Left, rect.Bottom - diameter, diameter, diameter, 90, 90);
                path.CloseFigure();
                return path;
            }
        }

        private sealed class HomeAction
        {
            internal string Caption { get; private set; }
            internal Action Handler { get; private set; }

            internal HomeAction(string caption, Action handler)
            {
                Caption = caption;
                Handler = handler;
            }
        }
    }

    internal sealed class EmbeddedWebViewRuntime : IDisposable
    {
        private const string CoreResource = "HNL.QLTC.WebView2.Core";
        private const string WinFormsResource = "HNL.QLTC.WebView2.WinForms";
        private const string LoaderX64Resource = "HNL.QLTC.WebView2.Loader.x64";
        private const string LoaderX86Resource = "HNL.QLTC.WebView2.Loader.x86";

        private readonly Panel host;
        private readonly string userDataFolder;
        private readonly string initialUrl;
        private readonly Action<string> statusCallback;
        private readonly Action<string> failureCallback;
        private readonly Action<string, string, string> downloadStatusCallback;
        private readonly System.Windows.Forms.Timer coreTimer;
        private Control webView;
        private object coreWebView2;
        private bool eventsAttached;
        private bool runtimeProbeStarted;
        private string runtimeDirectory;
        private Type webViewType;

        internal bool IsReady { get { return coreWebView2 != null; } }

        internal EmbeddedWebViewRuntime(Panel host, string userDataFolder, string initialUrl, Action<string> statusCallback, Action<string> failureCallback, Action<string, string, string> downloadStatusCallback)
        {
            this.host = host;
            this.userDataFolder = userDataFolder;
            this.initialUrl = initialUrl;
            this.statusCallback = statusCallback;
            this.failureCallback = failureCallback;
            this.downloadStatusCallback = downloadStatusCallback;
            coreTimer = new System.Windows.Forms.Timer { Interval = 250 };
            coreTimer.Tick += delegate { PollCore(); };
        }

        internal void Start()
        {
            PrepareEmbeddedSdk();

            Assembly winFormsAssembly = Assembly.LoadFrom(Path.Combine(runtimeDirectory, "Microsoft.Web.WebView2.WinForms.dll"));
            webViewType = winFormsAssembly.GetType("Microsoft.Web.WebView2.WinForms.WebView2", true);
            Type creationType = winFormsAssembly.GetType("Microsoft.Web.WebView2.WinForms.CoreWebView2CreationProperties", true);

            object creation = Activator.CreateInstance(creationType);
            creationType.GetProperty("UserDataFolder").SetValue(creation, userDataFolder, null);

            webView = (Control)Activator.CreateInstance(webViewType);
            webView.Dock = DockStyle.Fill;
            webView.Margin = new Padding(0);
            webView.Tag = "root";
            webViewType.GetProperty("CreationProperties").SetValue(webView, creation, null);

            EventInfo initEvent = webViewType.GetEvent("CoreWebView2InitializationCompleted");
            if (initEvent != null)
            {
                Delegate handler = CreateEventDelegate(initEvent.EventHandlerType, OnInitializationCompleted);
                initEvent.AddEventHandler(webView, handler);
            }

            host.Controls.Add(webView);
            webView.BringToFront();
            // The WebView2 plumbing probe is CI-only. Navigation to the DEV Hosting URL
            // can fail or hang in a headless Windows runner before NavigationCompleted
            // fires, so test the trusted popup/download gestures on a deterministic
            // embedded document instead. Normal users still navigate to initialUrl.
            string ciProbe = Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_PROBE_FILE");
            string startupUrl = string.IsNullOrWhiteSpace(ciProbe) ? initialUrl : "about:blank";
            webViewType.GetProperty("Source").SetValue(webView, new Uri(startupUrl), null);
            if (!string.IsNullOrWhiteSpace(ciProbe))
                WriteRuntimeProbeMarker("CI_ISOLATED_DOCUMENT|about:blank");
            coreTimer.Start();
            statusCallback("Đang mở HNL QLTC bên trong EXE...");
        }

        internal void Navigate(string url)
        {
            if (webView == null) return;
            try
            {
                webView.GetType().GetProperty("Source").SetValue(webView, new Uri(url), null);
            }
            catch (Exception ex)
            {
                failureCallback("Không thể điều hướng WebView2: " + ex.Message);
            }
        }

        // The TEST wrapper alone negotiates physical native pixels with Chromium's CSS pixels.
        // Never inject into arbitrary web pages, authentication popups or external protocols.
        internal void SetRailFixtureZoom(double zoom)
        {
            if (webView == null || string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_PROBE_FILE"))) return;
            webViewType.GetProperty("ZoomFactor").SetValue(webView, zoom, null);
        }

        internal void SetRailFixtureTabScenario(string scenario)
        {
            if(coreWebView2==null||ReadStringProperty(coreWebView2, "Source")!="about:blank"||string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_PROBE_FILE")))return;
            string js = scenario=="dialog" ? @"(function(){var html=document.documentElement;html.setAttribute('data-hnl-pc-workspace-pro','gemini');var style=document.createElement('style');style.id='hnl-rail-fixture-modern';style.textContent='html[data-hnl-pc-workspace-pro=gemini] [data-hnl-app-shell=true]{border-left:0!important}';document.head.appendChild(style);var d=document.createElement('div');d.id='hnl-rail-synthetic-dialog';d.className='fixed inset-0';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.style.cssText='position:fixed;inset:0;z-index:100;background:transparent';var button=document.createElement('button');button.textContent='Đóng tab con';button.style.cssText='position:absolute;right:12px;top:4px';d.appendChild(button);document.body.appendChild(d);})()" :
                @"(function(){var d=document.getElementById('hnl-rail-synthetic-dialog');if(d)d.remove();var rail=document.querySelector('[data-hnl-nav-surface=desktop]');if(!rail)return;var old=rail.style.width;rail.style.width='78px';setTimeout(function(){rail.style.width=old;},550);})()";
            coreWebView2.GetType().GetMethod("ExecuteScriptAsync",new[]{typeof(string)}).Invoke(coreWebView2,new object[]{js});
        }

        internal void ResetRailFixtureScroll() {
            if(coreWebView2!=null&&!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_PROBE_FILE")))
                coreWebView2.GetType().GetMethod("ExecuteScriptAsync",new[]{typeof(string)}).Invoke(coreWebView2,new object[]{"window.scrollTo(0,0);"});
        }

        internal void MeasureRailToolbar(int nativeHeight, bool retainLayout, Action<string> completed)
        {
            try
            {
                object core = coreWebView2;
                if (core == null || !Program.IsDevBuild()) { completed(null); return; }
                string source = ReadStringProperty(core, "Source");
                bool fixture = source == "about:blank" &&
                    !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_SMOKE_FILE")) &&
                    !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_PROBE_FILE"));
                Uri uri;
                bool trusted = Uri.TryCreate(source, UriKind.Absolute, out uri) &&
                    uri.Scheme == "https" &&
                    (uri.Host == "hnl-qltc-dev.web.app" || uri.Host == "hnl-qltc-dev.firebaseapp.com") &&
                    uri.Port == 443;
                if (!trusted && !fixture) { completed("INACTIVE"); return; }
                MethodInfo execute = core.GetType().GetMethod("ExecuteScriptAsync", new[] { typeof(string) });
                if (execute == null) { completed(retainLayout ? "RAIL_RETRY" : null); return; }
                string script = @"(function(){
                  var fixture=" + (fixture ? "true" : "false") + @";
                  var nativeHeight=" + nativeHeight.ToString(System.Globalization.CultureInfo.InvariantCulture) + @";
                  var retainLayout=" + (retainLayout ? "true" : "false") + @";
                  if(window.top!==window || (!fixture && (location.origin!=='https://hnl-qltc-dev.web.app' &&
                    location.origin!=='https://hnl-qltc-dev.firebaseapp.com'))) return 'INACTIVE';
                  if(!document.body || !document.documentElement) return retainLayout?'RAIL_RETRY':'INACTIVE';
                  if(fixture && location.href==='about:blank' && !document.getElementById('hnl-synthetic-rail')){
                    var f=document.createElement('div');f.id='hnl-synthetic-rail';
                    f.setAttribute('data-hnl-desktop-native','true');
                    f.style.cssText='box-sizing:border-box;min-height:100vh;padding-left:84px;background:#eef2f7;font:15px Segoe UI,sans-serif;color:#0f172a';
                    var r=document.createElement('aside');r.setAttribute('data-hnl-nav-surface','desktop');
                    r.style.cssText='position:fixed;left:0;top:0;bottom:0;width:84px;background:#fff;border-right:1px solid #cbd5e1;box-sizing:border-box;text-align:center;padding-top:14px';
                    r.innerHTML='<strong>HNL</strong><hr><p>Trang chủ</p><p>Mặt bằng</p><p>Quân số</p><p>Kho vật tư</p><p>Khối lượng</p>';
                    var h=document.createElement('header');h.setAttribute('data-hnl-global-header','true');
                    h.style.cssText='position:sticky;top:0;height:56px;background:#172554;color:white;padding:12px;box-sizing:border-box';
                    h.textContent='HNL QLTC DEV — TEST layout, dữ liệu mô phỏng';
                    var main=document.createElement('main');main.style.cssText='padding:24px;min-height:1800px';document.documentElement.style.overflowY='scroll';document.documentElement.style.scrollbarGutter='stable';main.innerHTML='<h1>Kiểm tra thanh trên Windows</h1><p>Không kết nối Firebase. Rail bên trái là DOM thật trong WebView2.</p><button>Kiểm tra vùng nội dung</button>';
                    var shell=document.createElement('div');shell.setAttribute('data-hnl-app-shell','true');shell.style.cssText='box-sizing:border-box;border-left:1px solid #cbd5e1;min-height:100vh';
                     shell.appendChild(h);shell.appendChild(main);f.appendChild(r);f.appendChild(shell);
                     var proof=document.createElement('div');proof.style.cssText='position:fixed;left:160px;top:0;width:50px;height:16px;background:#90b4e8;pointer-events:none;z-index:1';proof.setAttribute('aria-hidden','true');f.appendChild(proof);
                    document.body.style.margin='0';document.body.appendChild(f);
                  }
                  var html=document.documentElement;
                  var cleanup=function(){html.removeAttribute('data-hnl-native-rail-toolbar');html.style.removeProperty('--hnl-native-rail-top');html.style.removeProperty('--hnl-native-rail-seam');};
                  var inactive=function(){if(retainLayout)return 'RAIL_RETRY';cleanup();return 'INACTIVE';};
                  var root=document.querySelector('[data-hnl-desktop-native=true]');
                  var rail=document.querySelector('[data-hnl-nav-surface=desktop]');
                  var shell=root && root.querySelector('[data-hnl-app-shell=true]');
                  if(!root || !rail || !shell)return inactive();
                  // Keep the clipped toolbar and viewport stable when a trusted app opens
                  // sub-tabs, dialogs and sheets. Reserve the native top inset in overlays
                  // instead of switching the entire WinForms row back to a white band.
                  var dpr=window.devicePixelRatio||1;
                  var b=rail.getBoundingClientRect();
                  if(!isFinite(dpr) || Math.abs(b.top)>1 || Math.abs(b.left)>1 || b.width<20 || b.width>240 || b.height<100){
                    return inactive();
                  }
                  var offset=nativeHeight/dpr;
                  var style=document.getElementById('hnl-native-rail-toolbar-style');
                  if(!style){
                    style=document.createElement('style');style.id='hnl-native-rail-toolbar-style';
                    style.textContent='html[data-hnl-native-rail-toolbar=true] [data-hnl-desktop-native=true] [data-hnl-app-shell=true]{padding-top:var(--hnl-native-rail-top)!important}'+
                      'html[data-hnl-native-rail-toolbar=true] [data-hnl-global-header],html[data-hnl-native-rail-toolbar=true] [data-hnl-cross-module-return=true],html[data-hnl-native-rail-toolbar=true] [data-hnl-pc-home-actions=true]{top:var(--hnl-native-rail-top)!important}'+
                      'html[data-hnl-native-rail-toolbar=true] .fixed.inset-0:not([data-hnl-nav-surface]),html[data-hnl-native-rail-toolbar=true] .fixed.inset-y-0:not([data-hnl-nav-surface]){top:var(--hnl-native-rail-top)!important;max-height:calc(100dvh - var(--hnl-native-rail-top))!important}'+
                      'html[data-hnl-native-rail-toolbar=true] [data-hnl-settings-sheet]{top:max(5dvh,var(--hnl-native-rail-top))!important}'+
                      'html[data-hnl-native-rail-toolbar=true][data-hnl-pc-workspace-pro=gemini] [data-hnl-desktop-native=true] [data-hnl-app-shell=true]{border-left:1px solid var(--hnl-native-rail-seam,#e2e8f0)!important}';
                    (document.head||html).appendChild(style);
                  }
                  var offsetValue=offset+'px', seamColor=getComputedStyle(rail).borderRightColor;
                  if(html.style.getPropertyValue('--hnl-native-rail-top')!==offsetValue)html.style.setProperty('--hnl-native-rail-top',offsetValue);
                  if(html.style.getPropertyValue('--hnl-native-rail-seam')!==seamColor)html.style.setProperty('--hnl-native-rail-seam',seamColor);
                  if(html.getAttribute('data-hnl-native-rail-toolbar')!=='true')html.setAttribute('data-hnl-native-rail-toolbar','true');
                  // Fail closed when a remote CSP or changed DOM contract rejects the
                  // injected style. The native toolbar returns to the original separate row.
                  var actual=parseFloat(getComputedStyle(shell).paddingTop)||0;
                  var finalRail=rail.getBoundingClientRect();
                  var header=root.querySelector('[data-hnl-global-header]');
                  if(Math.abs(actual-offset)>1 || Math.abs(finalRail.top)>1 ||
                    (fixture && (!header || Math.abs(header.getBoundingClientRect().top-offset)>1))){
                    return inactive();
                  }
                  var uncovered=Array.prototype.some.call(document.querySelectorAll('[role=dialog][aria-modal=true]'),function(el){
                    var st=getComputedStyle(el), rect=el.getBoundingClientRect();
                    if(st.position!=='fixed'||st.display==='none'||st.visibility==='hidden'||rect.width<120||rect.height<80)return false;
                    // The known full-height containers and Settings sheets are inset above.
                    // If a future unknown fixed dialog would collide with the tools, fall back safely.
                    return rect.top<offset-1 && rect.right>window.innerWidth-180/dpr;
                  });
                  if(uncovered)return inactive();
                  var rootBounds=root.getBoundingClientRect();
                  var contentLeft=Math.round((rootBounds.left+(parseFloat(getComputedStyle(root).paddingLeft)||0))*dpr);
                  var edge=Math.round(finalRail.right*dpr);
                  var bg=getComputedStyle(rail).backgroundColor.match(/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/);
                  if(!bg || Math.abs(contentLeft-edge)>1)return inactive();
                  var rgb=Number(bg[1])*65536+Number(bg[2])*256+Number(bg[3]);
                  var sb=shell.getBoundingClientRect(), st=getComputedStyle(shell);
                  var shellLeft=Math.round(sb.left*dpr);
                  var border=parseFloat(st.borderLeftWidth)||0;
                  // Preserve WebView's own border pixels, not a separately painted imitation.
                  var inner=Math.ceil((sb.left+border)*dpr-0.001), seamWidth=inner-shellLeft;
                  if(shellLeft<edge-1 || sb.top*dpr>0.5 || sb.bottom*dpr<nativeHeight+2 || st.borderLeftStyle!=='solid' || seamWidth<1 || seamWidth>8)return inactive();
                  var back=st.backgroundColor.match(/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/)||getComputedStyle(root).backgroundColor.match(/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/)||bg;
                  var backdrop=Number(back[1])*65536+Number(back[2])*256+Number(back[3]);
                  // Measure actual viewport gutter and any right-flush scrolling shell.
                  var gutter=Math.max(0,window.innerWidth-html.clientWidth);
                  [root,shell].forEach(function(el){var b=el.getBoundingClientRect(), c=getComputedStyle(el);if(Math.abs(b.right-window.innerWidth)<2&&el.scrollHeight>el.clientHeight&&/(auto|scroll)/.test(c.overflowY)){var w=el.offsetWidth-el.clientWidth-(parseFloat(c.borderLeftWidth)||0)-(parseFloat(c.borderRightWidth)||0);gutter=Math.max(gutter,w);}});
                  return 'RAIL_OK|'+inner+'|'+Math.round(actual*dpr)+'|'+Math.round(finalRail.top*dpr)+'|'+contentLeft+'|'+rgb+'|'+dpr+'|'+shellLeft+'|'+seamWidth+'|'+backdrop+'|'+Math.ceil(gutter*dpr-0.001)+'|'+Math.round(window.scrollY||0)+'|'+(fixture && document.getElementById('hnl-rail-synthetic-dialog')?Math.round(document.getElementById('hnl-rail-synthetic-dialog').getBoundingClientRect().top*dpr):-1);
                })()";
                var task = execute.Invoke(core, new object[] { script }) as System.Threading.Tasks.Task<string>;
                if (task == null) { completed(retainLayout ? "RAIL_RETRY" : null); return; }
                task.ContinueWith(delegate(System.Threading.Tasks.Task<string> t)
                {
                    string result = t.Status == System.Threading.Tasks.TaskStatus.RanToCompletion
                        ? (t.Result ?? "").Trim('"') : (retainLayout ? "RAIL_RETRY" : null);
                    try
                    {
                        if (!host.IsDisposed && host.IsHandleCreated)
                            host.BeginInvoke((MethodInvoker)delegate { completed(result); });
                    }
                    catch { }
                });
            }
            catch { completed(retainLayout ? "RAIL_RETRY" : null); }
        }

        internal void RequestSafeReload(Action<bool> completed)
        {
            try
            {
                object core = coreWebView2;
                Uri uri;
                if (core == null || !Program.IsDevBuild()
                    || !Uri.TryCreate(ReadStringProperty(core, "Source"), UriKind.Absolute, out uri)
                    || uri.Scheme != "https" || uri.Port != 443
                    || (uri.Host != "hnl-qltc-dev.web.app" && uri.Host != "hnl-qltc-dev.firebaseapp.com"))
                { completed(false); return; }
                MethodInfo execute = core.GetType().GetMethod("ExecuteScriptAsync", new[] { typeof(string) });
                if (execute == null) { completed(false); return; }
                const string script = @"(function(){
                  if(window.top!==window || (location.origin!=='https://hnl-qltc-dev.web.app' &&
                    location.origin!=='https://hnl-qltc-dev.firebaseapp.com') ||
                    typeof window.hNLRequestSafeReloadV1!=='function') return false;
                  window.hNLRequestSafeReloadV1(); return true;
                })()";
                var task = execute.Invoke(core, new object[] { script }) as System.Threading.Tasks.Task<string>;
                if (task == null) { completed(false); return; }
                task.ContinueWith(delegate(System.Threading.Tasks.Task<string> t) {
                    try {
                        bool accepted = t.Status == System.Threading.Tasks.TaskStatus.RanToCompletion && t.Result == "true";
                        if (!host.IsDisposed && host.IsHandleCreated)
                            host.BeginInvoke((MethodInvoker)delegate { completed(accepted); });
                    } catch { }
                });
            }
            catch { completed(false); }
        }

        internal void Reload()
        {
            InvokeCoreMethod("Reload");
        }

        internal void GoBack()
        {
            if (!GetCoreBool("CanGoBack")) return;
            InvokeCoreMethod("GoBack");
        }

        internal void GoForward()
        {
            if (!GetCoreBool("CanGoForward")) return;
            InvokeCoreMethod("GoForward");
        }

        private void PollCore()
        {
            if (webView == null || eventsAttached) return;
            try
            {
                object core = webView.GetType().GetProperty("CoreWebView2").GetValue(webView, null);
                if (core == null) return;
                AttachPrimaryCore(core);
            }
            catch { }
        }

        private void OnInitializationCompleted(object sender, object args)
        {
            try
            {
                if (!ReadInitializationSuccess(args))
                {
                    failureCallback(ReadInitializationError(args, "WebView2 Runtime chưa sẵn sàng."));
                    return;
                }

                object core = webView.GetType().GetProperty("CoreWebView2").GetValue(webView, null);
                if (core != null) AttachPrimaryCore(core);
            }
            catch (Exception ex)
            {
                failureCallback("Khởi tạo WebView2 không hoàn tất: " + ex.Message);
            }
        }

        private void AttachPrimaryCore(object core)
        {
            if (eventsAttached || core == null) return;
            coreWebView2 = core;
            eventsAttached = true;
            coreTimer.Stop();
            ConfigureCore(core, null, true);
            statusCallback("HNL QLTC đang chạy bên trong ứng dụng Windows • WebView2 sẵn sàng.");
        }

        private void ConfigureCore(object core, Form popupOwner, bool primary)
        {
            TrySetSetting(core, "IsStatusBarEnabled", false);
            TrySetSetting(core, "AreBrowserAcceleratorKeysEnabled", true);
            TrySetSetting(core, "AreDefaultContextMenusEnabled", true);
            TrySetSetting(core, "IsZoomControlEnabled", true);

            AddCoreEvent(core, "NewWindowRequested", OnNewWindowRequested);
            AddCoreEvent(core, "NavigationStarting", OnNavigationStarting);
            AddCoreEvent(core, "DownloadStarting", OnDownloadStarting);
            AddCoreEvent(core, "PermissionRequested", OnPermissionRequested);

            if (primary)
            {
                AddCoreEvent(core, "NavigationCompleted", OnNavigationCompleted);
                AddCoreEvent(core, "DocumentTitleChanged", OnDocumentTitleChanged);
            }
            else if (popupOwner != null)
            {
                AddCoreEvent(core, "WindowCloseRequested", delegate
                {
                    SafeClosePopup(popupOwner);
                });
                AddCoreEvent(core, "DocumentTitleChanged", delegate(object sender, object args)
                {
                    try
                    {
                        PropertyInfo titleProperty = sender.GetType().GetProperty("DocumentTitle");
                        string title = titleProperty == null ? null : Convert.ToString(titleProperty.GetValue(sender, null));
                        if (string.IsNullOrWhiteSpace(title)) return;
                        if (popupOwner.IsDisposed) return;
                        popupOwner.BeginInvoke((MethodInvoker)delegate { popupOwner.Text = "HNL QLTC • " + title; });
                    }
                    catch { }
                });
            }
        }

        private void OnNewWindowRequested(object sender, object args)
        {
            PropertyInfo handledProperty = null;
            object deferral = null;
            Form popup = null;
            try
            {
                string uri = ReadStringProperty(args, "Uri");
                handledProperty = args.GetType().GetProperty("Handled");

                if (!CanHostInsideWebView(uri))
                {
                    if (handledProperty != null) handledProperty.SetValue(args, true, null);
                    TryOpenAllowedExternalProtocol(uri);
                    return;
                }

                MethodInfo getDeferral = args.GetType().GetMethod("GetDeferral", Type.EmptyTypes);
                if (getDeferral == null) throw new InvalidOperationException("WebView2 popup deferral is unavailable.");
                deferral = getDeferral.Invoke(args, null);

                PropertyInfo environmentProperty = sender == null ? null : sender.GetType().GetProperty("Environment");
                object environment = environmentProperty == null ? null : environmentProperty.GetValue(sender, null);
                if (environment == null) throw new InvalidOperationException("Không lấy được WebView2 environment dùng chung cho popup.");

                popup = BuildPopupForm(uri);
                Control popupWebView = (Control)Activator.CreateInstance(webViewType);
                popupWebView.Dock = DockStyle.Fill;
                popupWebView.Margin = new Padding(0);
                popupWebView.Tag = "root";
                popup.Controls.Add(popupWebView);

                bool completed = false;
                Action<bool, object, string> complete = delegate(bool success, object popupCore, string error)
                {
                    if (completed) return;
                    completed = true;
                    try
                    {
                        if (success && popupCore != null)
                        {
                            ConfigureCore(popupCore, popup, false);
                            PropertyInfo newWindow = args.GetType().GetProperty("NewWindow");
                            if (newWindow == null || !newWindow.CanWrite) throw new InvalidOperationException("WebView2 NewWindow không khả dụng.");
                            newWindow.SetValue(args, popupCore, null);
                            if (handledProperty != null) handledProperty.SetValue(args, true, null);
                            WriteRuntimeProbeMarker("POPUP_READY|" + (uri ?? string.Empty));
                        }
                        else
                        {
                            if (handledProperty != null) handledProperty.SetValue(args, true, null);
                            if (!string.IsNullOrWhiteSpace(error)) statusCallback("Không thể mở cửa sổ WebView2: " + error);
                        }
                    }
                    catch (Exception ex)
                    {
                        try { if (handledProperty != null) handledProperty.SetValue(args, true, null); } catch { }
                        statusCallback("Không thể liên kết cửa sổ WebView2: " + ex.Message);
                        success = false;
                    }
                    finally
                    {
                        CompleteDeferral(deferral);
                        if (!success) SafeClosePopup(popup);
                    }
                };

                EventInfo initEvent = webViewType.GetEvent("CoreWebView2InitializationCompleted");
                if (initEvent == null) throw new InvalidOperationException("Thiếu sự kiện khởi tạo WebView2 popup.");
                Delegate initHandler = CreateEventDelegate(initEvent.EventHandlerType, delegate(object initSender, object initArgs)
                {
                    try
                    {
                        if (!ReadInitializationSuccess(initArgs))
                        {
                            complete(false, null, ReadInitializationError(initArgs, "Khởi tạo popup thất bại."));
                            return;
                        }
                        object popupCore = popupWebView.GetType().GetProperty("CoreWebView2").GetValue(popupWebView, null);
                        complete(popupCore != null, popupCore, popupCore == null ? "Popup chưa có CoreWebView2." : null);
                    }
                    catch (Exception ex)
                    {
                        complete(false, null, ex.Message);
                    }
                });
                initEvent.AddEventHandler(popupWebView, initHandler);

                popup.FormClosed += delegate
                {
                    if (!completed) complete(false, null, "Cửa sổ popup đã đóng trước khi khởi tạo xong.");
                };

                Form owner = host.FindForm();
                if (owner != null && owner.Visible) popup.Show(owner); else popup.Show();

                MethodInfo ensure = FindEnsureCoreMethod(webViewType, environment.GetType());
                if (ensure == null) throw new InvalidOperationException("Không tìm thấy EnsureCoreWebView2Async dùng cùng environment.");
                ensure.Invoke(popupWebView, new object[] { environment });
            }
            catch (Exception ex)
            {
                try { if (handledProperty != null) handledProperty.SetValue(args, true, null); } catch { }
                CompleteDeferral(deferral);
                SafeClosePopup(popup);
                statusCallback("Không thể mở popup WebView2: " + ex.Message);
            }
        }

        private Form BuildPopupForm(string uri)
        {
            var popup = new Form
            {
                Text = "HNL QLTC • Đăng nhập / Liên kết",
                StartPosition = FormStartPosition.CenterParent,
                MinimumSize = new Size(720, 560),
                Size = new Size(940, 760),
                AutoScaleMode = AutoScaleMode.Dpi,
                Font = new Font("Segoe UI", 10F, FontStyle.Regular, GraphicsUnit.Point)
            };
            Form owner = host.FindForm();
            try { if (owner != null && owner.Icon != null) popup.Icon = owner.Icon; } catch { }
            Program.DesktopUiTheme.ApplyToForm(popup, Program.DesktopUiTheme.ReadFromSystem());
            return popup;
        }

        private void OnDownloadStarting(object sender, object args)
        {
            try
            {
                PropertyInfo pathProperty = args.GetType().GetProperty("ResultFilePath");
                if (pathProperty == null || !pathProperty.CanWrite) return;

                string existingPath = Convert.ToString(pathProperty.GetValue(args, null));
                string fileName = SanitizeFileName(Path.GetFileName(existingPath));
                if (string.IsNullOrWhiteSpace(fileName))
                    fileName = "HNL-QLTC-download-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".bin";

                string folder = GetDownloadFolder(fileName);
                Directory.CreateDirectory(folder);
                string target = GetUniqueDownloadPath(folder, fileName);
                pathProperty.SetValue(args, target, null);

                PropertyInfo handled = args.GetType().GetProperty("Handled");
                if (handled != null && handled.CanWrite) handled.SetValue(args, true, null);
                WriteRuntimeProbeMarker("DOWNLOAD|" + target);
                statusCallback("Đang tải " + fileName + " vào " + folder + ".");
                if (downloadStatusCallback != null) downloadStatusCallback("started", target, null);
                AttachDownloadStateWatcher(args, target, fileName);
            }
            catch (Exception ex)
            {
                statusCallback("Không thể định tuyến file tải xuống: " + ex.Message);
                if (downloadStatusCallback != null) downloadStatusCallback("failed", null, ex.Message);
            }
        }

        private void AttachDownloadStateWatcher(object args, string target, string fileName)
        {
            try
            {
                PropertyInfo operationProperty = args == null ? null : args.GetType().GetProperty("DownloadOperation");
                object operation = operationProperty == null ? null : operationProperty.GetValue(args, null);
                if (operation == null) return;

                EventInfo stateChanged = operation.GetType().GetEvent("StateChanged");
                if (stateChanged == null) return;

                bool terminalReported = false;
                Action<object, object> callback = delegate
                {
                    if (terminalReported) return;
                    string state = ReadStringProperty(operation, "State");
                    if (string.Equals(state, "Completed", StringComparison.OrdinalIgnoreCase))
                    {
                        terminalReported = true;
                        statusCallback("Đã tải xong " + fileName + " • " + target);
                        if (downloadStatusCallback != null) downloadStatusCallback("completed", target, null);
                    }
                    else if (string.Equals(state, "Interrupted", StringComparison.OrdinalIgnoreCase))
                    {
                        terminalReported = true;
                        string reason = ReadStringProperty(operation, "InterruptReason");
                        statusCallback("Tải file chưa hoàn tất: " + fileName + (string.IsNullOrWhiteSpace(reason) ? "." : " • " + reason));
                        if (downloadStatusCallback != null) downloadStatusCallback("failed", target, reason);
                    }
                };

                stateChanged.AddEventHandler(operation, CreateEventDelegate(stateChanged.EventHandlerType, callback));
            }
            catch (Exception ex)
            {
                statusCallback("Không thể theo dõi trạng thái file tải xuống: " + ex.Message);
            }
        }

        private void OnPermissionRequested(object sender, object args)
        {
            try
            {
                string origin = ReadStringProperty(args, "Uri");
                PropertyInfo kindProperty = args.GetType().GetProperty("PermissionKind");
                PropertyInfo stateProperty = args.GetType().GetProperty("State");
                if (kindProperty == null || stateProperty == null || !stateProperty.CanWrite) return;

                string kind = Convert.ToString(kindProperty.GetValue(args, null));
                if (!string.Equals(kind, "Camera", StringComparison.OrdinalIgnoreCase) &&
                    !string.Equals(kind, "Microphone", StringComparison.OrdinalIgnoreCase)) return;
                if (!IsHnlAppOrigin(origin)) return;

                string label = string.Equals(kind, "Camera", StringComparison.OrdinalIgnoreCase) ? "camera" : "micro";
                DialogResult result = MessageBox.Show(
                    "HNL QLTC đang yêu cầu quyền sử dụng " + label + ".\n\nCho phép cho thao tác hiện tại?",
                    "HNL QLTC",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question
                );

                object state = Enum.Parse(stateProperty.PropertyType, result == DialogResult.Yes ? "Allow" : "Deny", true);
                stateProperty.SetValue(args, state, null);
                PropertyInfo saves = args.GetType().GetProperty("SavesInProfile");
                if (saves != null && saves.CanWrite) saves.SetValue(args, false, null);
            }
            catch { }
        }

        private void OnNavigationStarting(object sender, object args)
        {
            try
            {
                string uri = ReadStringProperty(args, "Uri");
                if (CanHostInsideWebView(uri)) return;

                PropertyInfo cancel = args.GetType().GetProperty("Cancel");
                if (cancel != null) cancel.SetValue(args, true, null);
                TryOpenAllowedExternalProtocol(uri);
            }
            catch { }
        }

        private void OnNavigationCompleted(object sender, object args)
        {
            try
            {
                PropertyInfo successProperty = args.GetType().GetProperty("IsSuccess");
                bool success = successProperty != null && (bool)successProperty.GetValue(args, null);
                statusCallback(success
                    ? "HNL QLTC đang chạy bên trong ứng dụng Windows."
                    : "Trang chưa tải hoàn tất; kiểm tra kết nối mạng hoặc bấm Tải lại.");
                if (success)
                {
                    ciRuntimeDocumentReady = true;
                    TryRunCiRuntimeProbe(sender);
                }
            }
            catch { }
        }

        private void OnDocumentTitleChanged(object sender, object args)
        {
            // Native window title stays stable as HNL QLTC; page title remains inside WebView2.
        }

        private bool ciRuntimeDocumentReady;
        private bool ciRuntimeProbeAllowed;

        internal void AllowCiRuntimeProbe()
        {
            // The popup/download test creates an owned WebView window. Run it
            // after the mouse probe so it cannot intercept the pointer.
            ciRuntimeProbeAllowed = true;
            if (ciRuntimeDocumentReady) TryRunCiRuntimeProbe(coreWebView2);
        }

        private void TryRunCiRuntimeProbe(object core)
        {
            if (Program.IsDevBuild() && !ciRuntimeProbeAllowed &&
                !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_SMOKE_FILE"))) return;
            string probeFile = Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_PROBE_FILE");
            if (runtimeProbeStarted || string.IsNullOrWhiteSpace(probeFile) || core == null) return;
            runtimeProbeStarted = true;
            try
            {
                // CI-only: simulate a trusted user gesture. ExecuteScriptAsync has
                // no user activation, so Chromium can suppress window.open before
                // NewWindowRequested fires. This path is inactive for normal users.
                MethodInfo evaluate = core.GetType().GetMethod("CallDevToolsProtocolMethodAsync", new[] { typeof(string), typeof(string) });
                if (evaluate == null) throw new InvalidOperationException("WebView2 DevTools Protocol is unavailable for the CI-only user-gesture probe.");
                const string script = @"(function(){
                    var popup = window.open('about:blank', '_blank');
                    if (!popup) throw new Error('popup blocked despite userGesture');
                    setTimeout(function(){ try { popup.close(); } catch(e) {} }, 5000);
                    var blob = new Blob(['HNL QLTC WebView2 runtime probe'], {type:'text/plain'});
                    var url = URL.createObjectURL(blob);
                    var link = document.createElement('a');
                    link.href = url;
                    link.download = 'HNL-WebView2-Runtime-Probe.txt';
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                    setTimeout(function(){ URL.revokeObjectURL(url); }, 5000);
                })();";
                string base64 = Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(script));
                string json = "{\"expression\":\"eval(atob('" + base64 + "'))\",\"userGesture\":true,\"allowUnsafeEvalBlockedByCSP\":true,\"returnByValue\":true}";
                object evaluation = evaluate.Invoke(core, new object[] { "Runtime.evaluate", json });
                System.Threading.Tasks.Task pending = evaluation as System.Threading.Tasks.Task;
                if (pending == null) throw new InvalidOperationException("WebView2 DevTools Protocol task was not started.");
                pending.ContinueWith(delegate(System.Threading.Tasks.Task task)
                {
                    if (task.IsFaulted)
                        WriteRuntimeProbeMarker("SCRIPT_FAIL|CDP|" + (task.Exception == null ? "unknown" : task.Exception.GetBaseException().Message));
                });
                WriteRuntimeProbeMarker("SCRIPT_TRIGGERED|CDP_USER_GESTURE");
            }
            catch (Exception ex)
            {
                WriteRuntimeProbeMarker("SCRIPT_FAIL|" + ex.GetType().Name + "|" + ex.Message);
            }
        }

        private static void WriteRuntimeProbeMarker(string value)
        {
            string path = Environment.GetEnvironmentVariable("HNL_QLTC_WEBVIEW2_PROBE_FILE");
            if (string.IsNullOrWhiteSpace(path)) return;
            try
            {
                string directory = Path.GetDirectoryName(path);
                if (!string.IsNullOrWhiteSpace(directory)) Directory.CreateDirectory(directory);
                File.AppendAllText(path, DateTime.UtcNow.ToString("o") + "|" + value + Environment.NewLine);
            }
            catch { }
        }

        private static bool CanHostInsideWebView(string uri)
        {
            if (string.IsNullOrWhiteSpace(uri)) return true;
            Uri parsed;
            if (!Uri.TryCreate(uri, UriKind.Absolute, out parsed)) return false;
            string scheme = parsed.Scheme == null ? string.Empty : parsed.Scheme.ToLowerInvariant();
            return scheme == "http" || scheme == "https" || scheme == "about" || scheme == "data" || scheme == "blob";
        }

        private static bool TryOpenAllowedExternalProtocol(string uri)
        {
            if (string.IsNullOrWhiteSpace(uri)) return false;
            Uri parsed;
            if (!Uri.TryCreate(uri, UriKind.Absolute, out parsed)) return false;
            string scheme = parsed.Scheme == null ? string.Empty : parsed.Scheme.ToLowerInvariant();
            if (scheme != "tel" && scheme != "mailto" && scheme != "sms" && scheme != "zalo") return false;
            try
            {
                Process.Start(new ProcessStartInfo { FileName = uri, UseShellExecute = true });
                return true;
            }
            catch { return false; }
        }

        private static bool IsHnlAppOrigin(string uri)
        {
            try
            {
                Uri request;
                Uri app;
                if (!Uri.TryCreate(uri, UriKind.Absolute, out request)) return false;
                if (!Uri.TryCreate(Program.BuildAppUrl(), UriKind.Absolute, out app)) return false;
                return string.Equals(request.Scheme, app.Scheme, StringComparison.OrdinalIgnoreCase) &&
                       string.Equals(request.Host, app.Host, StringComparison.OrdinalIgnoreCase);
            }
            catch { return false; }
        }

        private static string GetDownloadFolder(string fileName)
        {
            string extension = Path.GetExtension(fileName).ToLowerInvariant();
            if (extension == ".pdf") return Program.DesktopPaths.Pdf;
            if (extension == ".xlsx" || extension == ".xls" || extension == ".csv") return Program.DesktopPaths.Excel;
            return Program.DesktopPaths.Exports;
        }

        private static string SanitizeFileName(string fileName)
        {
            if (string.IsNullOrWhiteSpace(fileName)) return fileName;
            foreach (char invalid in Path.GetInvalidFileNameChars()) fileName = fileName.Replace(invalid, '_');
            return fileName.Trim();
        }

        private static string GetUniqueDownloadPath(string folder, string fileName)
        {
            string baseName = Path.GetFileNameWithoutExtension(fileName);
            string extension = Path.GetExtension(fileName);
            string candidate = Path.Combine(folder, fileName);
            int index = 2;
            while (File.Exists(candidate))
            {
                candidate = Path.Combine(folder, baseName + " (" + index + ")" + extension);
                index++;
            }
            return candidate;
        }

        private static MethodInfo FindEnsureCoreMethod(Type controlType, Type environmentType)
        {
            foreach (MethodInfo method in controlType.GetMethods(BindingFlags.Instance | BindingFlags.Public))
            {
                if (!string.Equals(method.Name, "EnsureCoreWebView2Async", StringComparison.Ordinal)) continue;
                ParameterInfo[] parameters = method.GetParameters();
                if (parameters.Length != 1) continue;
                if (parameters[0].ParameterType.IsAssignableFrom(environmentType) || environmentType.IsAssignableFrom(parameters[0].ParameterType))
                    return method;
            }
            return null;
        }

        private static bool ReadInitializationSuccess(object args)
        {
            if (args == null) return false;
            PropertyInfo successProperty = args.GetType().GetProperty("IsSuccess");
            return successProperty != null && (bool)successProperty.GetValue(args, null);
        }

        private static string ReadInitializationError(object args, string fallback)
        {
            try
            {
                PropertyInfo exceptionProperty = args == null ? null : args.GetType().GetProperty("InitializationException");
                Exception error = exceptionProperty == null ? null : exceptionProperty.GetValue(args, null) as Exception;
                return error == null ? fallback : error.Message;
            }
            catch { return fallback; }
        }

        private static string ReadStringProperty(object target, string propertyName)
        {
            try
            {
                PropertyInfo property = target == null ? null : target.GetType().GetProperty(propertyName);
                return property == null ? null : Convert.ToString(property.GetValue(target, null));
            }
            catch { return null; }
        }

        private static void CompleteDeferral(object deferral)
        {
            if (deferral == null) return;
            try
            {
                MethodInfo complete = deferral.GetType().GetMethod("Complete", Type.EmptyTypes);
                if (complete != null) complete.Invoke(deferral, null);
            }
            catch { }
        }

        private static void SafeClosePopup(Form popup)
        {
            if (popup == null || popup.IsDisposed) return;
            try
            {
                if (popup.InvokeRequired) popup.BeginInvoke((MethodInvoker)popup.Close);
                else popup.Close();
            }
            catch { }
        }

        private void AddCoreEvent(object core, string eventName, Action<object, object> callback)
        {
            try
            {
                EventInfo evt = core.GetType().GetEvent(eventName);
                if (evt == null) return;
                evt.AddEventHandler(core, CreateEventDelegate(evt.EventHandlerType, callback));
            }
            catch { }
        }

        private static Delegate CreateEventDelegate(Type eventHandlerType, Action<object, object> callback)
        {
            MethodInfo invoke = eventHandlerType.GetMethod("Invoke");
            ParameterInfo[] parameters = invoke.GetParameters();
            var sender = Expression.Parameter(parameters[0].ParameterType, "sender");
            var args = Expression.Parameter(parameters[1].ParameterType, "args");
            MethodInfo callbackInvoke = typeof(Action<object, object>).GetMethod("Invoke");
            var body = Expression.Call(
                Expression.Constant(callback),
                callbackInvoke,
                Expression.Convert(sender, typeof(object)),
                Expression.Convert(args, typeof(object))
            );
            return Expression.Lambda(eventHandlerType, body, sender, args).Compile();
        }

        private static void TrySetSetting(object core, string propertyName, bool value)
        {
            try
            {
                object settings = core.GetType().GetProperty("Settings").GetValue(core, null);
                PropertyInfo property = settings.GetType().GetProperty(propertyName);
                if (property != null && property.CanWrite) property.SetValue(settings, value, null);
            }
            catch { }
        }

        private bool GetCoreBool(string propertyName)
        {
            if (coreWebView2 == null) return false;
            try
            {
                PropertyInfo property = coreWebView2.GetType().GetProperty(propertyName);
                return property != null && (bool)property.GetValue(coreWebView2, null);
            }
            catch { return false; }
        }

        private void InvokeCoreMethod(string methodName)
        {
            if (coreWebView2 == null) return;
            try
            {
                MethodInfo method = coreWebView2.GetType().GetMethod(methodName, Type.EmptyTypes);
                if (method != null) method.Invoke(coreWebView2, null);
            }
            catch { }
        }

        private void PrepareEmbeddedSdk()
        {
            runtimeDirectory = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "QLTCAnPhu",
                "WebView2Bridge",
                Program.GetReleaseTag()
            );
            Directory.CreateDirectory(runtimeDirectory);

            string corePath = Path.Combine(runtimeDirectory, "Microsoft.Web.WebView2.Core.dll");
            string winFormsPath = Path.Combine(runtimeDirectory, "Microsoft.Web.WebView2.WinForms.dll");
            string loaderPath = Path.Combine(runtimeDirectory, "WebView2Loader.dll");

            ExtractResource(CoreResource, corePath);
            ExtractResource(WinFormsResource, winFormsPath);
            ExtractResource(Environment.Is64BitProcess ? LoaderX64Resource : LoaderX86Resource, loaderPath);

            SetDllDirectory(runtimeDirectory);
            Assembly.LoadFrom(corePath);
        }

        private static void ExtractResource(string resourceName, string targetPath)
        {
            Assembly assembly = Assembly.GetExecutingAssembly();
            using (Stream input = assembly.GetManifestResourceStream(resourceName))
            {
                if (input == null) throw new InvalidOperationException("Thiếu thành phần WebView2 nhúng: " + resourceName);

                bool replace = true;
                if (File.Exists(targetPath))
                {
                    try { replace = new FileInfo(targetPath).Length != input.Length; }
                    catch { replace = true; }
                }
                if (!replace) return;

                string tempPath = targetPath + ".new";
                using (FileStream output = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    input.CopyTo(output);
                }
                File.Copy(tempPath, targetPath, true);
                File.Delete(tempPath);
            }
        }

        public void Dispose()
        {
            try { coreTimer.Stop(); } catch { }
            try { coreTimer.Dispose(); } catch { }
            try { if (webView != null) webView.Dispose(); } catch { }
            webView = null;
            coreWebView2 = null;
            eventsAttached = false;
        }

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool SetDllDirectory(string lpPathName);
    }
}
