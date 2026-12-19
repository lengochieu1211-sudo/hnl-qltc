using System.ComponentModel;
using System.Drawing;
using System.Windows.Forms;
using Hnl.Native;

namespace Hnl.Native.Windows;

internal static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        if(args.Length>0) return args.Length==2 && args[0]=="--smoke-window" ? Smoke(args[1]) : 2;
        try
        {
            var root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HNL","QLTC-Native-P0","windows-dev");
            // Pilot owns this distinct path; never opens existing HNL SQLite/WebView/bridge folders.
            using var mutex=new Mutex(true,@"Local\HNL_QLTC_Native_P0_Windows_DEV",out var first);
            if(!first){MessageBox.Show("Bản thử nghiệm đã mở; không khởi chạy thêm phiên ghi.","HNL QLTC Native P0");return 2;}
            var store=new Store(Path.Combine(root,"workspace-p0.db"));
            Application.Run(new MainForm(store, Path.Combine(root,"sync-pilot-p1.db")));
            return 0;
        }
        catch(Exception e){MessageBox.Show(e.Message,"Không mở được HNL QLTC Native P0",MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;}
    }
    private static int Smoke(string output)
    {
        var directory=Path.Combine(Path.GetTempPath(),"hnl-native-p0-window-smoke-"+Contract.NewId());
        try
        {
            var path=Path.Combine(directory,"fixture.db");
            var store=new Store(path);store.Save(Contract.Example());
            using var form=new MainForm(store, Path.Combine(directory,"sync-pilot-p1.db"));
            var passed=false;
            using var watchdog=new System.Windows.Forms.Timer{Interval=15000};
            watchdog.Tick+=(_,_)=>form.Close();
            form.Shown+=(_,_)=>form.BeginInvoke(new Action(()=>{
                passed=form.IsHandleCreated && form.Visible && form.SmokeCheck();
                form.Close();
            }));
            watchdog.Start();
            Application.Run(form);
            watchdog.Stop();
            File.WriteAllText(output,passed?"PASS: native WinForms controls loaded 4 fixture rows and 2 totals; 17 menu routes and draft navigation checked":"FAIL: native WinForms shell or offline Khối lượng check failed");
            return passed ? 0 : 1;
        }
        catch(Exception e){File.WriteAllText(output,"FAIL: "+e.Message);return 1;}
        finally {if(Directory.Exists(directory)) Directory.Delete(directory,true);}
    }
}

internal sealed class MainForm : Form
{
    readonly Store _store;
    Archive _draft;
    Item? _item;
    bool _syncingControls=true;
    bool _dirty;
    readonly NativeShell _shell;
    readonly string _pilotPath;
    readonly TextBox _project=new(){Dock=DockStyle.Fill,MaxLength=200,AccessibleName="Tên công trình"};
    readonly TextBox _room=new(){Dock=DockStyle.Fill,MaxLength=200,AccessibleName="Tên phòng"};
    readonly TextBox _main=new(){Dock=DockStyle.Fill,MaxLength=200,AccessibleName="Hạng mục chính"};
    readonly TextBox _child=new(){Dock=DockStyle.Fill,MaxLength=200,AccessibleName="Hạng mục con"};
    readonly TextBox _qty=new(){Dock=DockStyle.Fill,MaxLength=32,AccessibleName="Khối lượng"};
    readonly ComboBox _unit=new(){Dock=DockStyle.Fill,DropDownStyle=ComboBoxStyle.DropDown,MaxLength=32,AccessibleName="Đơn vị"};
    readonly Label _status=new(){Dock=DockStyle.Fill,AutoSize=true,ForeColor=Color.FromArgb(24,67,122)};
    readonly DataGridView _rows=MakeGrid();
    readonly DataGridView _totals=MakeGrid();
    readonly TextBox _warnings=new(){Dock=DockStyle.Fill,Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,AccessibleName="Cảnh báo tổng hợp"};

    record DisplayRow(string Main,string Child,string Quantity,string Unit);
    public MainForm(Store store,string pilotPath)
    {
        _store=store; _pilotPath=pilotPath; _draft=store.Load()??Contract.Empty();
        Text="HNL QLTC Native • Windows TEST";MinimumSize=new Size(760,640);Size=new Size(1180,805);
        BackColor=Color.White;
        StartPosition=FormStartPosition.CenterScreen;Font=new Font("Segoe UI",10); AutoScaleMode=AutoScaleMode.Dpi;
        _unit.Items.AddRange(new object[]{"","m²","m³","m","bộ","cái","kg","tấm"});
        var root=new TableLayoutPanel{Dock=DockStyle.Fill,Padding=new Padding(12,6,12,6),ColumnCount=1,RowCount=8,AutoScroll=true};
        root.Name="QuantityWorkspace";
        root.RowStyles.Add(new(SizeType.Absolute,32));root.RowStyles.Add(new(SizeType.Absolute,37));
        root.RowStyles.Add(new(SizeType.Absolute,37));root.RowStyles.Add(new(SizeType.Absolute,37));
        root.RowStyles.Add(new(SizeType.Absolute,76));root.RowStyles.Add(new(SizeType.Percent,55));
        root.RowStyles.Add(new(SizeType.Percent,45));root.RowStyles.Add(new(SizeType.Absolute,34));
        root.Controls.Add(new Label{Dock=DockStyle.Fill,Text="Một công trình thử • Một phòng • Lưu dữ liệu nội bộ",AutoEllipsis=true,Font=new Font(Font,FontStyle.Bold)},0,0);
        var metadata=Columns(1.15f,3,1.05f,3);
        Attach(metadata,0,"Công trình",_project);Attach(metadata,2,"Phòng",_room);
        root.Controls.Add(metadata,0,1);
        var category=Columns(1.4f,3,1.4f,3);
        Attach(category,0,"Hạng mục chính",_main);Attach(category,2,"Hạng mục con",_child);
        root.Controls.Add(category,0,2);
        var quantity=Columns(1.4f,3,1.4f,3);
        Attach(quantity,0,"Khối lượng",_qty);Attach(quantity,2,"Đơn vị",_unit);
        root.Controls.Add(quantity,0,3);
        var buttons=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.LeftToRight,WrapContents=true,AutoScroll=true};
        void Add(string title,Action run){var b=new Button{Text=title,AutoSize=true,Height=34};b.Click+=(_,_)=>Run(run);buttons.Controls.Add(b);}
        Add("Lưu công trình",SaveNames);
        Add("Lưu dòng",SaveItem);
        Add("Dòng mới",()=>{if(ConfirmDiscard())ClearInput();});
        Add("Nạp dữ liệu mẫu",LoadExample);
        Add("Xuất JSON P0",Export);
        Add("Xem JSON chỉ đọc",OpenArchive);
        Add("Đồng bộ mẫu",OpenQuantityPilot);
        root.Controls.Add(buttons,0,4);
        var detail=new GroupBox{Text="Các dòng đã lưu • bấm đúp để sửa",Dock=DockStyle.Fill};
        detail.Controls.Add(_rows);root.Controls.Add(detail,0,5);
        var rollup=new GroupBox{Text="Tổng theo hạng mục và đơn vị",Dock=DockStyle.Fill};
        var split=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=2,RowCount=1};
        split.ColumnStyles.Add(new(SizeType.Percent,62));split.ColumnStyles.Add(new(SizeType.Percent,38));
        split.Controls.Add(_totals,0,0);split.Controls.Add(_warnings,1,0);rollup.Controls.Add(split);root.Controls.Add(rollup,0,6);
        root.Controls.Add(_status,0,7);
        _shell=new NativeShell(root);
        Controls.Add(_shell);
        WireGrid(_rows);WireGrid(_totals);
        _rows.CellDoubleClick+=(_,e)=>{if(e.RowIndex<0||e.RowIndex>=_draft.Rooms[0].Items.Count||!ConfirmDiscard())return; Edit(_draft.Rooms[0].Items[e.RowIndex]);};
        foreach(var x in new Control[]{_main,_child,_qty,_unit,_project,_room})x.TextChanged+=(_,_)=>{if(!_syncingControls)_dirty=true;};
        FormClosing+=(_,e)=>{if(!ConfirmDiscard())e.Cancel=true;};
        _project.Text=_draft.Project.Name;_room.Text=_draft.Rooms[0].Name;_syncingControls=false;
        Render(_store.Load()==null?"Bản thử nghiệm mới. Có thể nạp dữ liệu mẫu hoặc tự nhập.":"Đã mở lại dữ liệu SQLite trên máy.");
    }
    private void OpenQuantityPilot()
    {
        using var pilot=new QuantityPilot(_pilotPath);
        using var view=new QuantityPilotForm(pilot);
        view.ShowDialog(this);
    }
    internal bool SmokeCheck()
    {
        var exactMenu = new[] {"Tổng quan","Công trình","Mặt bằng","Khối lượng","Highlight","Quân số","Kho vật tư","Nhu cầu vật tư","Defect","Thư viện ảnh","Thùng rác","Báo cáo","Chat","HNL AI","Cài đặt","Quản lý tài khoản và phân quyền","Hướng dẫn"};
        if(!_shell.VisibleMenuLabels.SequenceEqual(exactMenu) || _shell.IsPlaceholderVisible ||
            _project.Text!="Công trình mẫu" || _rows.Rows.Count!=4 || _totals.Rows.Count!=2 ||
            !_warnings.Text.Contains("thiếu",StringComparison.Ordinal)) return false;
        if(File.Exists(_pilotPath))return false;
        using(var pilot=new QuantityPilot(_pilotPath))
        using(var view=new QuantityPilotForm(pilot))
            if(!view.SmokeCheck()||pilot.Read().Server is not null)return false;
        string draft=_qty.Text;bool oldDirty=_dirty;
        try
        {
            _qty.Text="17,25"; // Unsaved text stays in memory, not written to the SQLite fixture.
            foreach(var name in exactMenu.Where(x=>x!=NativeShell.WorkingModule))
            {
                _shell.ActivateMenuButtonForSmoke(name);
                if(_shell.SelectedModule!=name || !_shell.IsPlaceholderVisible || _rows.Visible ||
                    _shell.PlaceholderText!="Chưa có trên bản cài TEST")return false;
            }
            _shell.ActivateMenuButtonForSmoke(NativeShell.WorkingModule);
            if(_shell.SelectedModule!=NativeShell.WorkingModule||_shell.IsPlaceholderVisible||!_rows.Visible||
                _qty.Text!="17,25"||!_dirty||_store.Load()!.Rooms[0].Items.Count!=4)return false;
            _shell.ToggleMenuForSmoke();
            if(_shell.IsMenuVisible || !_rows.Visible)return false;
            _shell.ToggleMenuForSmoke();
            return _shell.IsMenuVisible && _rows.Rows.Count==4 && _totals.Rows.Count==2;
        }
        finally
        {
            _qty.Text=draft;
            _dirty=oldDirty;
        }
    }
    private static TableLayoutPanel Columns(params float[] widths)
    {
        var p=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=widths.Length,RowCount=1};
        var count=widths.Sum();
        foreach(var w in widths)p.ColumnStyles.Add(new(SizeType.Percent,w/count*100));
        return p;
    }
    private static void Attach(TableLayoutPanel p,int i,string name,Control input)
    {
        p.Controls.Add(new Label{Text=name,Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,AutoEllipsis=true},i,0);
        p.Controls.Add(input,i+1,0);
    }
    private static DataGridView MakeGrid()=>new(){
        Dock=DockStyle.Fill,ReadOnly=true,AllowUserToAddRows=false,AllowUserToDeleteRows=false,
        AutoGenerateColumns=false,SelectionMode=DataGridViewSelectionMode.FullRowSelect,
        AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill,RowHeadersVisible=false,MultiSelect=false,BackgroundColor=Color.White
    };
    private static void WireGrid(DataGridView g) {
        foreach(var (property,title) in new[]{("Main","Hạng mục chính"),("Child","Hạng mục con"),("Quantity","Khối lượng"),("Unit","Đơn vị")})
          g.Columns.Add(new DataGridViewTextBoxColumn{DataPropertyName=property,HeaderText=title,SortMode=DataGridViewColumnSortMode.NotSortable});
    }
    private void Run(Action run)
    {
        try{run();}
        catch(Exception e) when(e is ArgumentException or InvalidDataException or IOException or UnauthorizedAccessException or Microsoft.Data.Sqlite.SqliteException or System.Text.Json.JsonException)
        {MessageBox.Show(this,e.Message,"Chưa hoàn tất",MessageBoxButtons.OK,MessageBoxIcon.Warning);}
    }
    private bool ConfirmDiscard()=>!_dirty||MessageBox.Show(this,"Có nội dung chưa lưu. Bỏ nội dung đang sửa?","Chưa lưu",MessageBoxButtons.YesNo,MessageBoxIcon.Warning)==DialogResult.Yes;
    private static IReadOnlyList<Room> ChangeRoom(Archive a,Room current)=>a.Rooms.Select((r,i)=>i==0?current:r).ToArray();
    private Archive WithNames(Archive a)=>a with{Project=a.Project with{Name=_project.Text.Trim()},Rooms=ChangeRoom(a,a.Rooms[0] with {Name=_room.Text.Trim()})};
    private void SaveNames(){
        var hasRowEdits=_item is null ? (_main.Text.Length+_child.Text.Length+_qty.Text.Length+_unit.Text.Length)>0 :
          _main.Text!=_item.Main||_child.Text!=_item.Child||_qty.Text!=_item.Quantity||_unit.Text!=_item.Unit;
        Persist(WithNames(_draft),"Đã lưu công trình và tên phòng.");
        _dirty=hasRowEdits;
    }
    private void SaveItem(){
        var item=new Item(_item?.Id??Contract.NewId(),_main.Text.Trim(),_child.Text.Trim(),Contract.CanonicalQuantity(_qty.Text),_unit.Text.Trim());
        var named=WithNames(_draft); var list=named.Rooms[0].Items.ToList();
        if(_item is null)list.Add(item); else list[list.FindIndex(x=>x.Id==_item.Id)]=item;
        Persist(named with {Rooms=ChangeRoom(named,named.Rooms[0] with {Items=list})},"Đã lưu dòng vào SQLite.");
        ClearInput();
    }
    private void Persist(Archive next,string message){_store.Save(next);_draft=next;_dirty=false;Render(message);}
    private void ClearInput(){_syncingControls=true;_item=null;_main.Clear();_child.Clear();_qty.Clear();_unit.Text="";_syncingControls=false;_dirty=_project.Text.Trim()!=_draft.Project.Name||_room.Text.Trim()!=_draft.Rooms[0].Name;_main.Focus();}
    private void Edit(Item item){_syncingControls=true;_item=item;_main.Text=item.Main;_child.Text=item.Child;_qty.Text=item.Quantity;_unit.Text=item.Unit;_syncingControls=false;_dirty=_project.Text.Trim()!=_draft.Project.Name||_room.Text.Trim()!=_draft.Rooms[0].Name;_qty.Focus();}
    private void LoadExample(){
        if(_draft.Rooms[0].Items.Count>0)throw new InvalidDataException("Chỉ nạp mẫu vào kho trống. Không ghi đè dòng đã lưu.");
        if(!ConfirmDiscard())return; var example=Contract.Example();
        Persist(_draft with {Rooms=ChangeRoom(_draft,_draft.Rooms[0] with {Items=example.Rooms[0].Items})},"Đã nạp bốn dòng mẫu.");
        _syncingControls=true;_project.Text=_draft.Project.Name;_room.Text=_draft.Rooms[0].Name;_syncingControls=false;ClearInput();
    }
    private void Export() {
        if(_dirty)throw new InvalidDataException("Hãy lưu nội dung đang sửa trước khi xuất JSON.");
        var saved=_store.Load()??throw new InvalidDataException("Chưa có dữ liệu công trình đã lưu.");
        using var dlg=new SaveFileDialog{Filter="HNL QLTC Native P0 (*.json)|*.json",FileName="HNL-QLTC-Native-P0.json",DefaultExt="json",AddExtension=true,OverwritePrompt=true};
        if(dlg.ShowDialog(this)!=DialogResult.OK)return;
        Contract.Export(dlg.FileName,saved); _status.Text="Đã xuất bản sao P0 UTF-8. Đây không phải JSON của ứng dụng Web/PROD.";
    }
    private void OpenArchive() {
        using var dlg=new OpenFileDialog{Filter="JSON thử nghiệm (*.json)|*.json",CheckFileExists=true};
        if(dlg.ShowDialog(this)!=DialogResult.OK)return;
        var archive=Contract.Read(dlg.FileName);
        using var view=new Form{Text="Xem JSON chỉ đọc • "+archive.Project.Name,Size=new Size(760,490),StartPosition=FormStartPosition.CenterParent,Font=Font};
        var list=MakeGrid();WireGrid(list);
        list.DataSource=new BindingList<DisplayRow>(archive.Rooms.SelectMany(r=>r.Items.Select(x=>new DisplayRow(r.Name+" • "+x.Main,x.Child,x.Quantity,x.Unit))).ToList());
        view.Controls.Add(list);
        view.ShowDialog(this);
        _status.Text="Đã xem bản sao chỉ đọc; dữ liệu đang làm không thay đổi.";
    }
    private void Render(string message){
        var items=_draft.Rooms[0].Items;
        _rows.DataSource=new BindingList<DisplayRow>(items.Select(x=>new DisplayRow(x.Main,x.Child,x.Quantity,x.Unit==""?"(thiếu)":x.Unit)).ToList());
        var totals=Contract.Summarize(items);
        _totals.DataSource=new BindingList<DisplayRow>(totals.Totals.Select(x=>new DisplayRow(x.Main,x.Child,Contract.DecimalString(x.Quantity),x.Unit)).ToList());
        _warnings.Text=totals.Warnings.Count>0?string.Join(Environment.NewLine,totals.Warnings):"Không có cảnh báo.";
        _status.Text=message;
    }
}
