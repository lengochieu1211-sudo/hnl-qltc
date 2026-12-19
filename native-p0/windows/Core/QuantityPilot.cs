using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace Hnl.Native;

public sealed record PilotQuantitySnapshot(string Quantity,string Unit,int Revision);
public sealed record PilotQuantityOperation(string OpId,int BaseRevision,string Quantity,string State);
public sealed record PilotQuantityState(PilotQuantitySnapshot? Server,PilotQuantityOperation? Outbox);

/// <summary>One synthetic m² row; separate SQLite, no Web or production integration.</summary>
public sealed class QuantityPilot : IDisposable
{
    private static readonly Uri Endpoint=new("http://127.0.0.1:4818/v1/quantity");
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    private readonly string _connection;
    private readonly HttpClient _http=new(new HttpClientHandler { AllowAutoRedirect=false, UseProxy=false, UseCookies=false })
        { Timeout=TimeSpan.FromSeconds(2) };
    private readonly SemaphoreSlim _gate=new(1,1);

    private sealed record Response(string Outcome,PilotQuantitySnapshot Snapshot);
    public QuantityPilot(string path)
    {
        path=Path.GetFullPath(path);Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        _connection=new SqliteConnectionStringBuilder{DataSource=path,Mode=SqliteOpenMode.ReadWriteCreate,Pooling=false}.ToString();
        _http.DefaultRequestHeaders.Add("X-HNL-Pilot-Client","windows");
        using var c=Open(); using var cmd=c.CreateCommand();
        cmd.CommandText="""
          CREATE TABLE IF NOT EXISTS pilot_snapshot(id INTEGER PRIMARY KEY CHECK(id=1),
            quantity TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>=1));
          CREATE TABLE IF NOT EXISTS pilot_outbox(id INTEGER PRIMARY KEY CHECK(id=1),
            op_id TEXT NOT NULL, base_revision INTEGER NOT NULL CHECK(base_revision>=1),
            quantity TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','conflict','blocked')));
          """;
        cmd.ExecuteNonQuery();
    }
    private SqliteConnection Open() {
        var c=new SqliteConnection(_connection);c.Open();return c;
    }
    public PilotQuantityState Read() {
        using var c=Open(); using var t=c.BeginTransaction(deferred:true); return Read(c,t);
    }
    private static PilotQuantityState Read(SqliteConnection c,SqliteTransaction t) {
        PilotQuantitySnapshot? s=null; PilotQuantityOperation? p=null;
        using(var x=c.CreateCommand()){
            x.Transaction=t;x.CommandText="SELECT quantity,revision FROM pilot_snapshot WHERE id=1";
            using var r=x.ExecuteReader();if(r.Read())s=new(r.GetString(0),"m²",r.GetInt32(1));
        }
        using(var x=c.CreateCommand()){
            x.Transaction=t;x.CommandText="SELECT op_id,base_revision,quantity,state FROM pilot_outbox WHERE id=1";
            using var r=x.ExecuteReader();if(r.Read())p=new(r.GetString(0),r.GetInt32(1),r.GetString(2),r.GetString(3));
        }
        return new(s,p);
    }
    private static void Write(SqliteConnection c,SqliteTransaction t,string sql,params object[] values) {
        using var x=c.CreateCommand();x.Transaction=t;x.CommandText=sql;
        for(var i=0;i<values.Length;i++)x.Parameters.AddWithValue("$"+i,values[i]);
        x.ExecuteNonQuery();
    }
    private static void PutSnapshot(SqliteConnection c,SqliteTransaction t,PilotQuantitySnapshot snapshot) {
        var current=Read(c,t).Server;
        if(current is not null && snapshot.Revision==current.Revision && snapshot.Quantity!=current.Quantity)
            throw new InvalidDataException("Phiên bản mẫu không khớp; dữ liệu đã lưu được giữ nguyên.");
        Write(c,t,"""
          INSERT INTO pilot_snapshot VALUES(1,$0,$1)
          ON CONFLICT(id) DO UPDATE SET quantity=excluded.quantity,revision=excluded.revision
            WHERE excluded.revision>pilot_snapshot.revision
          """,snapshot.Quantity,snapshot.Revision);
    }
    public void Queue(string raw)
    {
        var q=CanonicalPilotQuantity(raw);
        using var c=Open(); using var t=c.BeginTransaction();
        var state=Read(c,t);
        if(state.Server is null)throw new InvalidOperationException("Cần nhận số liệu mẫu một lần trước khi làm offline.");
        if(state.Outbox is not null)throw new InvalidOperationException("Đang có bản nháp chờ xử lý.");
        Write(c,t,"INSERT INTO pilot_outbox VALUES(1,$0,$1,$2,'pending')",Guid.NewGuid().ToString("D"),state.Server.Revision,q);
        t.Commit();
    }
    public void Resolve(bool keepDraft,int displayedRevision) {
        using var c=Open();using var t=c.BeginTransaction();var s=Read(c,t);
        if(s.Outbox?.State!="conflict"||s.Server?.Revision!=displayedRevision)
            throw new InvalidOperationException("Số liệu máy chủ đã đổi; xem lại trước khi chọn.");
        if(keepDraft)Write(c,t,"UPDATE pilot_outbox SET op_id=$0,base_revision=$1,state='pending' WHERE id=1",
                         Guid.NewGuid().ToString("D"),displayedRevision);
        else Write(c,t,"DELETE FROM pilot_outbox WHERE id=1");
        t.Commit();
    }
    public void RetryBlocked(){
        using var c=Open();using var t=c.BeginTransaction();
        Write(c,t,"UPDATE pilot_outbox SET state='pending' WHERE id=1 AND state='blocked'");t.Commit();
    }
    private static string CanonicalPilotQuantity(string raw) {
        string amount=Contract.CanonicalQuantity(raw);
        int point=amount.IndexOf('.');
        if((point<0 && amount.Length>9)||(point>=0 && (point>9||amount.Length-point-1>4)))
            throw new ArgumentException("Khối lượng mẫu tối đa 9 chữ số nguyên và 4 chữ số thập phân.");
        return amount;
    }
    private static PilotQuantitySnapshot Checked(PilotQuantitySnapshot? s) {
        if(s is null||s.Revision<1||s.Unit!="m²"||string.IsNullOrEmpty(s.Quantity))
            throw new InvalidDataException("Phản hồi máy chủ mẫu không hợp lệ.");
        if(CanonicalPilotQuantity(s.Quantity)!=s.Quantity)
            throw new InvalidDataException("Số lượng mẫu không đúng định dạng.");
        return s;
    }
    public async Task<string> SynchronizeAsync(CancellationToken token=default)
    {
        await _gate.WaitAsync(token).ConfigureAwait(false);
        try {
            try {
                var pending=Read().Outbox;
                string status="Đã đọc dữ liệu mẫu.";
                if(pending?.State=="pending"){
                    using var response=await _http.PostAsJsonAsync(Endpoint,new { pending.OpId,pending.BaseRevision,pending.Quantity },Json,token).ConfigureAwait(false);
                    if(response.StatusCode==HttpStatusCode.Forbidden){
                        using(var c=Open())using(var t=c.BeginTransaction()){
                            Write(c,t,"UPDATE pilot_outbox SET state='blocked' WHERE op_id=$0",pending.OpId);t.Commit();}
                        return "Máy chủ mẫu từ chối ghi. Vẫn giữ bản nháp.";
                    }
                    if(response.StatusCode!=HttpStatusCode.OK&&response.StatusCode!=HttpStatusCode.Conflict)
                        return "Máy chủ mẫu trả lỗi; bản nháp vẫn đang chờ.";
                    var body=await response.Content.ReadFromJsonAsync<Response>(Json,token).ConfigureAwait(false);
                    var s=Checked(body?.Snapshot);
                    if(s.Revision<=pending.BaseRevision)throw new InvalidDataException("Phiên bản xác nhận không hợp lệ.");
                    using var c2=Open();using var t2=c2.BeginTransaction();
                    if(response.StatusCode==HttpStatusCode.OK && (body!.Outcome is "applied" or "duplicate") && s.Quantity==pending.Quantity && (long)s.Revision==(long)pending.BaseRevision+1){
                        PutSnapshot(c2,t2,s);
                        Write(c2,t2,"DELETE FROM pilot_outbox WHERE op_id=$0",pending.OpId);
                        status="Đã xác nhận bản nháp mẫu.";
                    } else if(response.StatusCode==HttpStatusCode.Conflict && body!.Outcome=="conflict"){
                        PutSnapshot(c2,t2,s);
                        Write(c2,t2,"UPDATE pilot_outbox SET state='conflict' WHERE op_id=$0",pending.OpId);
                        status="Có xung đột. Hãy chọn rõ bản muốn giữ.";
                    } else throw new InvalidDataException("Xác nhận trái với bản nháp; giữ nguyên bản chờ.");
                    t2.Commit();
                    return status;
                }
                using var read=await _http.GetAsync(Endpoint,token).ConfigureAwait(false);
                if(read.StatusCode==HttpStatusCode.Forbidden)return "Máy chủ mẫu từ chối đọc; không sửa dữ liệu đã lưu.";
                if(!read.IsSuccessStatusCode)return "Không đọc được máy chủ mẫu.";
                var latest=Checked(await read.Content.ReadFromJsonAsync<PilotQuantitySnapshot>(Json,token).ConfigureAwait(false));
                using var c3=Open();using var t3=c3.BeginTransaction();PutSnapshot(c3,t3,latest);t3.Commit();
                return pending?.State switch {
                    "conflict"=>"Có xung đột. Hãy chọn rõ bản muốn giữ.",
                    "blocked"=>"Lần ghi trước bị từ chối; có thể thử lại thủ công.",
                    _=>status
                };
            } catch(Exception e) when((e is HttpRequestException or TaskCanceledException) && !token.IsCancellationRequested) {
                return "Không kết nối được máy chủ mẫu. Dữ liệu vẫn lưu trên máy.";
            } catch(Exception e) when(e is JsonException or InvalidDataException or ArgumentException) {
                return "Phản hồi máy chủ mẫu không hợp lệ. Dữ liệu vẫn lưu trên máy.";
            }
        } finally {_gate.Release();}
    }
    public void Dispose(){_http.Dispose();_gate.Dispose();}
}
