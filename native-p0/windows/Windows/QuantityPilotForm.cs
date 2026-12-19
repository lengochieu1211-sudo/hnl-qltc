using System.Windows.Forms;
using System.Drawing;
using Hnl.Native;

namespace Hnl.Native.Windows;

internal sealed class QuantityPilotForm : Form
{
    private readonly QuantityPilot _pilot;
    private readonly System.Windows.Forms.Timer _timer=new(){Interval=2000};
    private readonly Label _snapshot=new(){Dock=DockStyle.Fill,AutoEllipsis=true};
    private readonly Label _draft=new(){Dock=DockStyle.Fill,AutoEllipsis=true};
    private readonly Label _notice=new(){Dock=DockStyle.Fill,AutoEllipsis=true};
    private readonly TextBox _input=new(){Width=140,MaxLength=24,AccessibleName="Khối lượng mẫu",PlaceholderText="Ví dụ: 13,5"};
    private readonly Button _save=new(){Text="Lưu bản nháp mẫu",AutoSize=true};
    private readonly Button _retry=new(){Text="Kiểm tra / thử lại",AutoSize=true};
    private readonly Button _mine=new(){Text="Giữ bản nháp",AutoSize=true};
    private readonly Button _server=new(){Text="Dùng bản máy chủ",AutoSize=true};
    private PilotQuantityState? _state;
    internal bool SmokeCheck()=> Text.Contains("Đồng bộ mẫu",StringComparison.Ordinal) && _input.AccessibleName=="Khối lượng mẫu";
    private bool _busy;
    private bool _closing;
    private CancellationTokenSource? _request;
    internal QuantityPilotForm(QuantityPilot pilot)
    {
        _pilot=pilot;
        Text="Đồng bộ mẫu • Khối lượng TEST"; AccessibleName=Text;
        StartPosition=FormStartPosition.CenterParent; MinimumSize=new Size(505,345); Size=new Size(620,370);
        AutoScaleMode=AutoScaleMode.Dpi;
        var layout=new TableLayoutPanel{Dock=DockStyle.Fill,Padding=new Padding(16),ColumnCount=1,RowCount=7,AutoScroll=true};
        foreach(var h in new[]{45,33,45,45,45,45,45})layout.RowStyles.Add(new(SizeType.Absolute,h));
        var title=new Label{Dock=DockStyle.Fill,Text="Một dòng mẫu m² • Chỉ localhost • Không đồng bộ công trình thật"};
        var row=new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false};
        var choices=new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false};
        row.Controls.AddRange(new Control[]{_input,_save,_retry});choices.Controls.AddRange(new Control[]{_mine,_server});
        layout.Controls.Add(title,0,0);layout.Controls.Add(_snapshot,0,1);layout.Controls.Add(_draft,0,2);
        layout.Controls.Add(row,0,3);layout.Controls.Add(choices,0,4);layout.Controls.Add(_notice,0,5);
        Controls.Add(layout);
        _save.Click+=async(_,_)=>{var raw=_input.Text;await DoAsync(()=>{_pilot.Queue(raw);return "Đã lưu SQLite. Bản nháp mẫu đang chờ gửi.";},save:true);};
        _retry.Click+=async(_,_)=>await SyncAsync(retry:true);
        _mine.Click+=async(_,_)=>await Choose(true);
        _server.Click+=async(_,_)=>await Choose(false);
        _timer.Tick+=async(_,_)=>await SyncAsync();
        Shown+=async(_,_)=>{
            await DoAsync(()=>"Đã đọc SQLite trên máy. Chỉ mở kết nối khi đang xem màn hình này.");
            if(!IsDisposed&&!_closing){_timer.Start();await SyncAsync();}
        };
        Deactivate+=(_,_)=>_request?.Cancel();
        Resize+=(_,_)=>{if(WindowState==FormWindowState.Minimized)_request?.Cancel();};
        FormClosing+=(_,e)=>{
            _closing=true;_timer.Stop();_request?.Cancel();
            if(_busy)e.Cancel=true;
        };
        FormClosed+=(_,_)=>_timer.Dispose();
        Render("Đang mở dữ liệu mẫu.");
    }
    private Task DoAsync(Func<string> action,bool save=false)=>DoAsync(()=>Task.Run(action),save);
    private async Task DoAsync(Func<Task<string>> action,bool save=false)
    {
        if(_busy)return;
        _busy=true; UpdateButtons();
        string message;
        try{
            message=await action();
            if(save)_input.Clear();
        } catch(OperationCanceledException) { message="Tạm dừng nhận dữ liệu mẫu."; }
        catch(Exception e) when(e is ArgumentException or InvalidOperationException or IOException or Microsoft.Data.Sqlite.SqliteException) {
            message="Không thay đổi dữ liệu. "+e.Message;
        }
        try {_state=await Task.Run(_pilot.Read);}
        catch(Exception e) when(e is Microsoft.Data.Sqlite.SqliteException or IOException) {message="Không đọc được SQLite mẫu: "+e.Message;}
        _busy=false;
        if(_closing){Close();return;}
        Render(message);
    }
    private async Task SyncAsync(bool retry=false)
    {
        if(_busy||_closing||!Visible||ActiveForm!=this||WindowState==FormWindowState.Minimized)return;
        using var request=new CancellationTokenSource();
        _request=request;
        try {
            await DoAsync(()=>Task.Run(async()=>{
                if(retry)_pilot.RetryBlocked();
                return await _pilot.SynchronizeAsync(request.Token);
            }));
        } finally { _request=null; }
    }
    private async Task Choose(bool keep)
    {
        var revision=_state?.Server?.Revision;
        if(!revision.HasValue||_state?.Outbox is not { State:"conflict" } draft)return;
        var choice=keep
            ?"Giữ bản nháp "+draft.Quantity+" m² và chuẩn bị gửi theo phiên bản máy chủ vừa hiển thị?"
            :"Dùng số liệu máy chủ và bỏ bản nháp mẫu "+draft.Quantity+" m²?";
        if(MessageBox.Show(this,choice,"Xác nhận xử lý bản nháp TEST",MessageBoxButtons.YesNo,
                MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
        await DoAsync(()=>{_pilot.Resolve(keep,revision.Value);return keep?"Đã lưu lựa chọn. Chờ gửi lại.":"Đã giữ bản máy chủ.";});
    }
    private void UpdateButtons() {
        _save.Enabled=!_busy&&_state?.Server is not null&&_state.Outbox is null;
        _retry.Enabled=!_busy;
        _mine.Visible=_server.Visible=_state?.Outbox?.State=="conflict";
        _mine.Enabled=_server.Enabled=!_busy;
    }
    private void Render(string status)
    {
        var s=_state?.Server;var d=_state?.Outbox;
        _snapshot.Text=s is null?"Máy chủ mẫu: chưa có phiên bản đã đọc.":$"Máy chủ mẫu: {s.Quantity} m²  •  phiên bản {s.Revision}";
        _draft.Text=d is null?"Bản nháp trên máy: không có.":$"Bản nháp trên máy: {d.Quantity} m²  •  "+(d.State switch {
            "conflict"=>"Xung đột, chưa gửi lại","blocked"=>"Ngừng gửi do bị từ chối",_=>"Đang chờ xác nhận"
        });
        _notice.Text=status;UpdateButtons();
    }
}
