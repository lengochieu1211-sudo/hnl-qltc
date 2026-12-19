using Microsoft.Data.Sqlite;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Hnl.Native;

public record Project(string Id, string Name);
public record Item(string Id, string Main, string Child, string Quantity, string Unit);
public record Room(string Id, string Name, IReadOnlyList<Item> Items);
public record Archive(string Format, int Version, Project Project, IReadOnlyList<Room> Rooms);
public record Summary(string Main, string Child, string Unit, decimal Quantity);
public record Rollup(IReadOnlyList<Summary> Totals, IReadOnlyList<string> Warnings);

public static class Contract
{
    public const string Format = "hnl-qltc-native-p0";
    public const int Version = 1;
    public const int MaxFile = 5 * 1024 * 1024;
    private static readonly CultureInfo Invariant = CultureInfo.InvariantCulture;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) {
        WriteIndented = true, UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        PropertyNameCaseInsensitive = false, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };
    public static string NewId() => Guid.NewGuid().ToString("N");
    public static string DecimalString(decimal value) => value.ToString("0.############################", Invariant);
    public static string CanonicalQuantity(string raw)
    {
        var s = raw.Trim().Replace(',', '.');
        if (!Regex.IsMatch(s, @"\A[0-9]+(?:\.[0-9]{1,6})?\z") ||
            !decimal.TryParse(s, NumberStyles.AllowDecimalPoint, Invariant, out var amount) ||
            amount > 999999999999m)
            throw new ArgumentException("Khối lượng phải là số không âm, tối đa 6 chữ số thập phân; không dùng dấu phân cách hàng nghìn.");
        return DecimalString(amount);
    }
    public static string CanonicalUnit(string raw) => raw.Trim().Normalize().ToLowerInvariant() switch {
        "m2" or "m²" => "m²", "m3" or "m³" => "m³", "m" => "m", "bộ" => "bộ",
        "cái" => "cái", "kg" => "kg", "tấm" => "tấm", _ => ""
    };
    public static Archive Empty() => new(Format, Version, new(NewId(),"Công trình mẫu"),
        new[]{new Room(NewId(),"Phòng A", Array.Empty<Item>())});
    public static Archive Example() {
        var a=Empty();
        return a with {Rooms=new[]{a.Rooms[0] with {Items=new[] {
          new Item(NewId(),"Hoàn thiện","Trần","12","m2"), new Item(NewId(),"Hoàn thiện","Trần","8","m²"),
          new Item(NewId(),"Hoàn thiện","Phụ kiện","3","bộ"), new Item(NewId(),"Hoàn thiện","Chưa rõ đơn vị","4","")
        }}}};
    }
    static void Need(bool ok,string message) { if(!ok) throw new InvalidDataException(message); }
    static bool Text(string? s,int max,bool empty=false) => s!=null && s.Length<=max && (empty || !string.IsNullOrWhiteSpace(s));
    static bool Id(string? s) => s!=null && Regex.IsMatch(s,@"\A[A-Za-z0-9_-]{1,64}\z");
    public static Archive Validate(Archive? a) {
        if(a is null || a.Format!=Format || a.Version!=Version) throw new InvalidDataException("Không đúng định dạng JSON thử nghiệm HNL QLTC Native P0.");
        Need(a!.Project != null && Id(a.Project.Id) && Text(a.Project.Name,200),"Thông tin công trình không hợp lệ.");
        Need(a.Rooms!=null && a.Rooms.Count is >= 1 and <=100,"Danh sách phòng không hợp lệ.");
        var rooms=new HashSet<string>(StringComparer.Ordinal); int count=0;
        foreach(var r in a.Rooms!) {
            Need(r!=null && Id(r.Id) && Text(r.Name,200) && rooms.Add(r.Id) && r.Items!=null,"Phòng hoặc mã phòng không hợp lệ/trùng.");
            var ids=new HashSet<string>(StringComparer.Ordinal);
            foreach(var i in r!.Items!) {
                Need(++count<=5000 && i!=null && Id(i.Id) && ids.Add(i.Id) && Text(i.Main,200) && Text(i.Child,200) && Text(i.Quantity,32) && Text(i.Unit,32,true),"Dòng khối lượng hoặc mã dòng không hợp lệ/trùng.");
                try { Need(CanonicalQuantity(i!.Quantity)==i.Quantity,"Khối lượng JSON phải là chuỗi số thập phân chuẩn."); }
                catch(ArgumentException e) { throw new InvalidDataException(e.Message,e); }
            }
        }
        return a;
    }
    static void UniqueProperties(JsonElement node)
    {
        if(node.ValueKind==JsonValueKind.Object) {
            var keys=new HashSet<string>(StringComparer.Ordinal);
            foreach(var p in node.EnumerateObject()) {
                Need(keys.Add(p.Name),"JSON có khóa trùng.");
                UniqueProperties(p.Value);
            }
        } else if(node.ValueKind==JsonValueKind.Array) foreach(var c in node.EnumerateArray()) UniqueProperties(c);
    }
    public static Archive Read(string path) {
        using var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
        Need(file.Length<=MaxFile,"Tệp JSON vượt 5 MiB.");
        using var parsed=JsonDocument.Parse(file,new JsonDocumentOptions{MaxDepth=24});
        UniqueProperties(parsed.RootElement);
        return Validate(parsed.RootElement.Deserialize<Archive>(Json));
    }
    public static void Export(string path,Archive a) {
        Validate(a); path=Path.GetFullPath(path);
        var bytes=JsonSerializer.SerializeToUtf8Bytes(a,Json);
        Need(bytes.Length<=MaxFile,"Bản sao JSON vượt 5 MiB.");
        var temp=Path.Combine(Path.GetDirectoryName(path)!, ".hnl-"+NewId()+".tmp");
        try {
            using(var file=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {file.Write(bytes);file.Flush(true);}
            File.Move(temp,path,true);
        } finally {if(File.Exists(temp))File.Delete(temp);}
    }
    public static Rollup Summarize(IEnumerable<Item> items) {
        var totals = new List<Summary>(); var warnings = new List<string>();
        static string LabelKey(string label) => Regex.Replace(label.Trim().Normalize(), @"\s+", " ").ToUpperInvariant();
        foreach(var group in items.GroupBy(i=>(Main:LabelKey(i.Main),Child:LabelKey(i.Child)))) {
            var exemplar=group.First();
            var rows = group.Select(i=>(Item:i,Unit:CanonicalUnit(i.Unit))).ToList();
            var known = rows.Where(x=>x.Unit!="").Select(x=>x.Unit).Distinct().ToList();
            if(rows.Any(x=>x.Unit=="")) warnings.Add(exemplar.Child+": có dòng thiếu/không nhận dạng đơn vị, không tính dòng đó.");
            if(known.Count>1) warnings.Add(exemplar.Child+": nhiều đơn vị; hiển thị riêng, không quy đổi hoặc cộng chung.");
            foreach(var unit in known) totals.Add(new(exemplar.Main,exemplar.Child,unit,rows.Where(x=>x.Unit==unit).Sum(x=>decimal.Parse(x.Item.Quantity,Invariant))));
        }
        return new(totals,warnings);
    }
}

public sealed class Store
{
    private readonly string _connection;
    public Store(string path) {
        path=Path.GetFullPath(path); Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        _connection=new SqliteConnectionStringBuilder{DataSource=path,Mode=SqliteOpenMode.ReadWriteCreate,Pooling=false}.ToString();
        using var c=Open();using var cmd=c.CreateCommand();
        cmd.CommandText="""
        CREATE TABLE IF NOT EXISTS project(id TEXT PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS room(id TEXT PRIMARY KEY, name TEXT NOT NULL, seq INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS item(id TEXT NOT NULL, room_id TEXT NOT NULL REFERENCES room(id), main TEXT NOT NULL, child TEXT NOT NULL, quantity TEXT NOT NULL, unit TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY(room_id,id));
        """;
        cmd.ExecuteNonQuery();
    }
    private SqliteConnection Open() {
        var c=new SqliteConnection(_connection);c.Open();using var cmd=c.CreateCommand();
        cmd.CommandText="PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;";cmd.ExecuteNonQuery();return c;
    }
    private static void Exec(SqliteConnection c,SqliteTransaction tx,string text,params object[] args) {
        using var cmd=c.CreateCommand();cmd.Transaction=tx;cmd.CommandText=text;
        for(int i=0;i<args.Length;i++)cmd.Parameters.AddWithValue("$"+i,args[i]);
        cmd.ExecuteNonQuery();
    }
    public void Save(Archive archive) {
        Contract.Validate(archive);
        using var c=Open();using var tx=c.BeginTransaction();
        Exec(c,tx,"DELETE FROM item; DELETE FROM room; DELETE FROM project;");
        Exec(c,tx,"INSERT INTO project(id,name) VALUES($0,$1);",archive.Project.Id,archive.Project.Name);
        for(int r=0;r<archive.Rooms.Count;r++) {
            var room=archive.Rooms[r];Exec(c,tx,"INSERT INTO room(id,name,seq) VALUES($0,$1,$2);",room.Id,room.Name,r);
            for(int i=0;i<room.Items.Count;i++) {
                var x=room.Items[i];Exec(c,tx,"INSERT INTO item(id,room_id,main,child,quantity,unit,seq) VALUES($0,$1,$2,$3,$4,$5,$6);",x.Id,room.Id,x.Main,x.Child,x.Quantity,x.Unit,i);
            }
        }
        tx.Commit();
    }
    public Archive? Load() {
        using var c=Open(); using var tx=c.BeginTransaction(); Project? project=null;
        using(var cmd=c.CreateCommand()) {cmd.Transaction=tx;cmd.CommandText="SELECT id,name FROM project;";
          using var r=cmd.ExecuteReader(); if(r.Read()) project=new(r.GetString(0),r.GetString(1));
          if(r.Read())throw new InvalidDataException("CSDL P0 chứa nhiều công trình.");}
        if(project is null)return null;
        var rooms=new List<Room>();var items=new Dictionary<string,List<Item>>(StringComparer.Ordinal);
        using(var cmd=c.CreateCommand()){cmd.Transaction=tx;cmd.CommandText="SELECT id,name FROM room ORDER BY seq,id;";
          using var rr=cmd.ExecuteReader(); while(rr.Read()){var id=rr.GetString(0);var list=new List<Item>();items.Add(id,list);rooms.Add(new(id,rr.GetString(1),list));}}
        using(var cmd=c.CreateCommand()){cmd.Transaction=tx;cmd.CommandText="SELECT id,room_id,main,child,quantity,unit FROM item ORDER BY seq,id;";
          using var rr=cmd.ExecuteReader(); while(rr.Read()) items[rr.GetString(1)].Add(new(rr.GetString(0),rr.GetString(2),rr.GetString(3),rr.GetString(4),rr.GetString(5)));}
        tx.Commit();
        return Contract.Validate(new Archive(Contract.Format,Contract.Version,project,rooms));
    }
}
