using System.Globalization;
using Hnl.Native;

CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("vi-VN");
CultureInfo.CurrentUICulture = CultureInfo.GetCultureInfo("vi-VN");
if(args.Length==1 && args[0]=="--sync-pilot") {await PilotTests.Run();return;}
if(args.Length==1 && args[0] is "--sync-bridge" or "--observe-sync-bridge") {await FixtureBridgeTests.Run(args[0]=="--observe-sync-bridge");return;}
var tmp = Path.Combine(Path.GetTempPath(),"hnl-native-p0-test-"+Contract.NewId());
Directory.CreateDirectory(tmp);
static void Check(bool condition,string label) {
    if(!condition)throw new Exception(label);
    Console.WriteLine("PASS "+label);
}
try {
    var a=Contract.Example();
    var sample = a.Rooms[0].Items.ToList();
    sample[1] = sample[1] with { Main="  hoàn   thiện ",Child="  TRẦN ", Unit=" M² "};
    sample.Add(new(Contract.NewId(),"Hạng mục khác","Trần","6","m2"));
    sample.Add(new(Contract.NewId(),"Mâu thuẫn","Cùng mục","9","m²"));
    sample.Add(new(Contract.NewId(),"Mâu thuẫn","Cùng mục","7","bộ"));
    sample.Add(new(Contract.NewId(),"Hoàn thiện","Trần","50",""));
    a = a with {Rooms=new[]{a.Rooms[0] with {Items=sample}}};
    var path=Path.Combine(tmp,"first.db");
    var store=new Store(path);
    Check(store.Load() is null,"new SQLite starts empty and offline");
    store.Save(a);
    var reopened=new Store(path).Load()!;
    Check(reopened.Rooms[0].Items.SequenceEqual(sample),"saved rows and missing unit survive close/reopen on SQLite");
    Check(Contract.CanonicalQuantity("12,50")=="12.5","Vietnamese decimal input becomes canonical dot");
    var roll=Contract.Summarize(reopened.Rooms[0].Items);
    Check(roll.Totals.Single(x=>x.Child=="Trần"&&x.Main=="Hoàn thiện")==new Summary("Hoàn thiện","Trần","m²",20),"aliases, trimmed/cased names, 12 + 8 m²; blank excluded");
    Check(roll.Totals.Any(x=>x.Child=="Phụ kiện"&&x.Quantity==3&&x.Unit=="bộ"),"3 bộ remains separate");
    Check(roll.Totals.Any(x=>x.Child=="Trần"&&x.Main=="Hạng mục khác"&&x.Quantity==6),"same child in distinct main stays separate");
    Check(roll.Totals.Count(x=>x.Main=="Mâu thuẫn")==2&&roll.Warnings.Count==3,"mixed known units separate; blanks excluded with warning");
    var invalid = a with { Rooms=new[]{a.Rooms[0] with {Items=sample.Append(sample[0]).ToArray()}} };
    try {store.Save(invalid);throw new Exception("duplicate accepted");}catch(InvalidDataException){}
    Check(store.Load()!.Rooms[0].Items.SequenceEqual(sample),"failed save preserves prior committed draft");
    using(var db=new Microsoft.Data.Sqlite.SqliteConnection("Data Source="+path+";Pooling=False")) {
        db.Open(); using var trigger=db.CreateCommand();
        trigger.CommandText="CREATE TRIGGER fail_test BEFORE INSERT ON item WHEN NEW.id='fail-test' BEGIN SELECT RAISE(ABORT,'synthetic rollback'); END;";
        trigger.ExecuteNonQuery();
    }
    var failMidTransaction = a with { Rooms=new[]{a.Rooms[0] with {Items=sample.Append(new Item("fail-test","Hoàn thiện","Lỗi mẫu","1","m²")).ToArray()}} };
    try {store.Save(failMidTransaction);throw new Exception("forced failure accepted");}catch(Microsoft.Data.Sqlite.SqliteException){}
    Check(store.Load()!.Rooms[0].Items.SequenceEqual(sample),"mid-transaction SQLite error rolls back complete prior draft");
    string json=Path.Combine(tmp,"read-only.json");
    Contract.Export(json,reopened);
    Check(Contract.Read(json).Rooms[0].Items.SequenceEqual(sample),"UTF-8 JSON round-trip preserves rows and canonical decimal strings");
    Check(store.Load()!.Rooms[0].Items.SequenceEqual(sample),"preview did not import or mutate SQLite");
    foreach(var arg in args) {
        var file=Contract.Read(arg);
        var target=new Store(Path.Combine(tmp,Contract.NewId()+".db"));
        target.Save(file);
        var local=target.Load()!;
        string output=Environment.GetEnvironmentVariable("HNL_NATIVE_TEST_EXPORT")??Path.Combine(tmp,Contract.NewId()+".json");
        Contract.Export(output,local);
        Check(Contract.Read(output).Rooms.SelectMany(x=>x.Items).SequenceEqual(file.Rooms.SelectMany(x=>x.Items)),"shared fixture SQLite and JSON row parity");
        var totals=Contract.Summarize(local.Rooms.SelectMany(x=>x.Items));
        if(file.Project.Id=="p0-demo") {
           Check(totals.Totals.Any(x=>x.Main=="Trần chính"&&x.Unit=="m²"&&x.Quantity==20),"shared fixture Windows rollup m² aliases across rooms = 20");
           Check(totals.Totals.Any(x=>x.Main=="Trần chính"&&x.Unit=="bộ"&&x.Quantity==3),"shared fixture Windows rollup keeps 3 bộ separate");
        }
        foreach(var total in totals.Totals) Console.WriteLine($"TOTAL {total.Main} | {total.Child} | {Contract.DecimalString(total.Quantity)} {total.Unit}");
        foreach(var warning in totals.Warnings) Console.WriteLine("WARNING "+warning);
    }
} finally {Directory.Delete(tmp,true);}
