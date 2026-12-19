using System.Diagnostics;
using System.Net.Http.Json;
using Hnl.Native;

internal static class FixtureBridgeTests
{
    private static readonly Uri ControlUri=new("http://127.0.0.1:4818/_test/");
    private sealed record Stats(int Reads,int Writes);
    private static void Check(bool pass,string description) {
        if(!pass)throw new InvalidDataException(description);
        Console.WriteLine("PASS "+description);
    }
    public static async Task Run(bool observe)
    {
        var dir=Path.Combine(Path.GetTempPath(),"hnl-p1-bridge-win-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try {
            if(observe){await Observe(dir);return;}
            using var control=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseProxy=false})
                {BaseAddress=ControlUri,Timeout=TimeSpan.FromSeconds(3)};
            async Task<Stats> ReadStats()=>await control.GetFromJsonAsync<Stats>("stats")??throw new InvalidDataException("Missing fixture stats.");
            async Task Command(string name){using var r=await control.PostAsync(name,null);r.EnsureSuccessStatusCode();}
            var before=await ReadStats(); // Requires explicit test-control bridge, never falls back.
            var aPath=Path.Combine(dir,"client-a.sqlite");
            var bPath=Path.Combine(dir,"client-b.sqlite");
            var p0=Path.Combine(dir,"workspace-p0.db");
            new Store(p0).Save(Contract.Example());
            var p0Bytes=File.ReadAllBytes(p0);
            using var b=new QuantityPilot(bPath);
            using(var a=new QuantityPilot(aPath)){
                Check(await ReadStats()==before && a.Read().Server is null,"Pilot startup performs no bridge GET.");
                await a.SynchronizeAsync();await b.SynchronizeAsync();
                Check(a.Read().Server is {Quantity:"12",Revision:1} && b.Read().Server is {Quantity:"12",Revision:1},"Two C# native cores load 12 m² from fresh Firestore fixture.");
                before=await ReadStats();
                a.Queue("13,5");
                Check(await ReadStats()==before,"Persisting local draft contacts no endpoint.");
            }
            using var again=new QuantityPilot(aPath);
            Check(again.Read().Outbox is {Quantity:"13.5",State:"pending",BaseRevision:1},"Closed/reopened native SQLite outbox retains draft.");
            b.Queue("18");await b.SynchronizeAsync();await again.SynchronizeAsync();
            var clash=again.Read();
            Check(clash.Server is {Quantity:"18",Revision:2} && clash.Outbox is {Quantity:"13.5",State:"conflict"},"Firestore CAS conflict keeps both values.");
            again.Resolve(true,2);
            var pending=again.Read().Outbox;
            Check(pending is {State:"pending",BaseRevision:2} && pending.OpId!=clash.Outbox!.OpId,"Manual decision starts fresh operation at reviewed revision.");
            await Command("drop-ack-once");
            await again.SynchronizeAsync();
            Check(again.Read().Outbox==pending,"Actual bridge loses ACK; exact outbox operation remains.");
            await b.SynchronizeAsync();
            Check(b.Read().Server is {Quantity:"13.5",Revision:3},"Another client receives accepted revision 3.");
            using var retry=new QuantityPilot(aPath);
            Check(retry.Read().Outbox==pending,"Reopened outbox keeps original retry operation.");
            await retry.SynchronizeAsync();await b.SynchronizeAsync();
            Check(retry.Read().Outbox is null && retry.Read().Server?.Revision==3 && b.Read().Server?.Revision==3,"Idempotent receipt confirms only revision 3.");
            await Command("block-writes");
            try {
                retry.Queue("26");await retry.SynchronizeAsync();
                Check(retry.Read().Outbox is {Quantity:"26",State:"blocked"} && retry.Read().Server?.Revision==3,"Actual bridge denies write while preserving the draft.");
            } finally {await Command("allow-writes");}
            Check(File.ReadAllBytes(p0).SequenceEqual(p0Bytes),"Existing P0 database bytes unchanged.");
        } finally {Directory.Delete(dir,true);}
    }
    private static async Task Observe(string directory)
    {
        using var client=new QuantityPilot(Path.Combine(directory,"observer.sqlite"));
        await client.SynchronizeAsync();
        Check(client.Read() is {Server:{Quantity:"12",Revision:1},Outbox:null},"OBSERVING 12 m² rev1 via native Windows Core.");
        var watch=Stopwatch.StartNew();
        while(watch.Elapsed<TimeSpan.FromSeconds(180)){
            await Task.Delay(250);await client.SynchronizeAsync();
            var state=client.Read();
            if(state is {Server:{Quantity:"13.5",Revision:2},Outbox:null}){
                Check(true,"Cross-client observer received 13.5 m² rev2 without reopening or writing.");return;
            }
            if(state.Server?.Revision>2)break;
        }
        throw new InvalidDataException("Did not observe expected revision 2 / 13.5 m².");
    }
}
