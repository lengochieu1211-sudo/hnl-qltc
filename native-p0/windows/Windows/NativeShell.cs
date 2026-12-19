using System.Drawing;
using System.Windows.Forms;

namespace Hnl.Native.Windows;

/// <summary>Native navigation only. Placeholder sections do not create a data context or services.</summary>
internal sealed class NativeShell : UserControl
{
    internal const string WorkingModule = "Khối lượng";
    internal const string NotAvailableText = "Chưa có trên bản cài TEST";
    internal static readonly IReadOnlyList<string> Modules = Array.AsReadOnly(new[]
    {
        "Tổng quan", "Công trình", "Mặt bằng", WorkingModule, "Highlight", "Quân số",
        "Kho vật tư", "Nhu cầu vật tư", "Defect", "Thư viện ảnh", "Thùng rác", "Báo cáo",
        "Chat", "HNL AI", "Cài đặt", "Quản lý tài khoản và phân quyền", "Hướng dẫn"
    });
    private static readonly Color Ink = Color.FromArgb(15, 29, 48);
    private static readonly Color Surface = Color.FromArgb(246, 249, 253);
    private static readonly Color Boundary = Color.FromArgb(222, 231, 243);
    private static readonly Color Selection = Color.FromArgb(212, 228, 250);
    private readonly Control _editor;
    private readonly Panel _placeholder = new() { Dock=DockStyle.Fill, BackColor=Surface };
    private readonly Label _title = new() { AutoEllipsis=true, Dock=DockStyle.Fill, TextAlign=ContentAlignment.MiddleLeft };
    private readonly Label _unavailableTitle = new() { Dock=DockStyle.Top, AutoEllipsis=true, Height=43 };
    private readonly Label _unavailableBody = new() { Dock=DockStyle.Top, Height=60, TextAlign=ContentAlignment.TopLeft,
        Text="Bản cài này chỉ thực hiện nghiệp vụ Khối lượng. Mục đang chọn chưa đọc, ghi hoặc đồng bộ dữ liệu." };
    private readonly Panel _page = new() { Dock=DockStyle.Fill, Margin=Padding.Empty, BackColor=Color.White };
    private readonly FlowLayoutPanel _nav = new() { Dock=DockStyle.Fill, FlowDirection=FlowDirection.TopDown,
        WrapContents=false, AutoScroll=true, Padding=new Padding(5), Margin=Padding.Empty };
    private readonly Dictionary<string,Button> _buttons = new(StringComparer.Ordinal);
    private readonly TableLayoutPanel _body = new() { Dock=DockStyle.Fill, ColumnCount=2, RowCount=1, Margin=Padding.Empty };
    private readonly ColumnStyle _navWidth = new(SizeType.Absolute, 244);
    private readonly Button _toggle = new() { Text="Ẩn menu", Dock=DockStyle.Fill, AccessibleName="Ẩn hoặc hiện menu phân hệ" };
    private bool _navVisible=true;
    internal string SelectedModule { get; private set; } = WorkingModule;
    internal bool IsPlaceholderVisible => _placeholder.Visible;
    internal string PlaceholderText => _unavailableTitle.Text;
    internal IEnumerable<string> VisibleMenuLabels => _nav.Controls.OfType<Button>().Select(x=>x.Text);

    internal NativeShell(Control editor)
    {
        _editor=editor;
        Dock=DockStyle.Fill; Margin=Padding.Empty; BackColor=Surface; ForeColor=Ink;
        var shell=new TableLayoutPanel{Dock=DockStyle.Fill,Margin=Padding.Empty,ColumnCount=1,RowCount=3};
        shell.RowStyles.Add(new(SizeType.Absolute,68)); shell.RowStyles.Add(new(SizeType.Percent,100));
        shell.RowStyles.Add(new(SizeType.Absolute,34));
        var header=new TableLayoutPanel{ColumnCount=2,RowCount=1,Dock=DockStyle.Fill,Padding=new Padding(12,8,12,8),BackColor=Color.White,Margin=Padding.Empty};
        header.ColumnStyles.Add(new(SizeType.Absolute,114));header.ColumnStyles.Add(new(SizeType.Percent,100));
        _toggle.FlatStyle=FlatStyle.Flat;_toggle.FlatAppearance.BorderColor=Boundary;
        _toggle.Click+=(_,_)=>SetMenu(!_navVisible);
        _title.Font=new Font(SystemFonts.MessageBoxFont!.FontFamily,15f,FontStyle.Bold);
        _title.Name="ActiveModuleTitle";_title.Padding=new Padding(8,0,0,0);
        header.Controls.Add(_toggle,0,0);header.Controls.Add(_title,1,0);
        var footer=new Label{Dock=DockStyle.Fill,Margin=Padding.Empty,Padding=new Padding(12,0,8,0),
            BackColor=Color.FromArgb(231,239,250),TextAlign=ContentAlignment.MiddleLeft,AutoEllipsis=true,
            Text="HNL QLTC Native • BẢN TEST • Chỉ lưu trên máy • Chưa đồng bộ"};
        footer.Name="TestLocalStatus";
        shell.Controls.Add(header,0,0);shell.Controls.Add(_body,0,1);shell.Controls.Add(footer,0,2);
        Controls.Add(shell);

        _body.ColumnStyles.Add(_navWidth);_body.ColumnStyles.Add(new(SizeType.Percent,100));
        _body.Controls.Add(_nav,0,0);_body.Controls.Add(_page,1,0);
        _nav.Name="ModuleNavigation";_nav.BackColor=Surface;_nav.AccessibleName="Danh mục phân hệ TEST";
        foreach(var module in Modules)
        {
            var button=new Button{Text=module,TextAlign=ContentAlignment.MiddleLeft,FlatStyle=FlatStyle.Flat,
                Margin=new Padding(4,2,4,2),Padding=new Padding(8,0,8,0),UseVisualStyleBackColor=false,
                AccessibleName=module,AccessibleDescription=module==WorkingModule?"Có thể nhập và lưu trên máy.":NotAvailableText};
            button.FlatAppearance.BorderColor=Boundary;
            button.Click+=(_,_)=>SelectModule(module);
            _buttons.Add(module,button);_nav.Controls.Add(button);
        }
        _nav.SizeChanged+=(_,_)=>ResizeButtons();
        _nav.FontChanged+=(_,_)=>ResizeButtons();
        ResizeButtons();

        var card=new Panel{Dock=DockStyle.Fill,Padding=new Padding(22,18,22,12),BackColor=Surface};
        _unavailableTitle.Font=new Font(SystemFonts.MessageBoxFont!.FontFamily,13f,FontStyle.Bold);
        _unavailableTitle.Text=NotAvailableText;
        card.Controls.Add(_unavailableBody);card.Controls.Add(_unavailableTitle);
        _placeholder.Controls.Add(card);_placeholder.Name="ModuleNotAvailable";
        _editor.Dock=DockStyle.Fill;
        _page.Controls.Add(_placeholder);
        _page.Controls.Add(_editor);
        SelectModule(WorkingModule);
    }
    private void ResizeButtons()
    {
        int width=Math.Max(144,_nav.ClientSize.Width-_nav.Padding.Horizontal-SystemInformation.VerticalScrollBarWidth-9);
        foreach(var b in _buttons.Values) {
            b.Width=width;b.Height=Math.Max(34,(b.Text.Length>23?2:1)*b.Font.Height+12);
        }
    }
    private void SetMenu(bool shown)
    {
        _navVisible=shown;_nav.Visible=shown;_navWidth.Width=shown?244:0;
        _toggle.Text=shown?"Ẩn menu":"Hiện menu";
    }
    private void SelectModule(string module)
    {
        if(!_buttons.ContainsKey(module)) throw new ArgumentOutOfRangeException(nameof(module));
        SelectedModule=module;
        _title.Text=module;
        foreach(var (label,button) in _buttons)
        {
            bool active=label==module;
            button.BackColor=active?Selection:Color.White;
            button.FlatAppearance.BorderColor=active?Color.FromArgb(116,151,203):Boundary;
        }
        var working=module==WorkingModule;
        _editor.Visible=working;
        _placeholder.Visible=!working;
        if(working)_editor.BringToFront(); else _placeholder.BringToFront();
    }
    internal void ActivateMenuButtonForSmoke(string module) => _buttons[module].PerformClick();
    internal void ToggleMenuForSmoke() => _toggle.PerformClick();
    internal bool IsMenuVisible => _nav.Visible;
}
