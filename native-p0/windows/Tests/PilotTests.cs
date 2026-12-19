using System.Net;
using System.Text.Json;
using Hnl.Native;

internal static class PilotTests
{
    internal static async Task Run()
    {
        string dir=Path.Combine(Path.GetTempPath(),"hnl-windows-sync-test-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        string aPath=Path.Combine(dir,"a.sqlite"), bPath=Path.Combine(dir,"b.sqlite");
        try{
            using var authority=new SyntheticQuantityAuthority();
            authority.Start();
            using var b=new QuantityPilot(bPath);
            using(var a=new QuantityPilot(aPath)){
                Assert(authority.RequestCount==0 && a.Read().Server is null,"Startup reads SQLite only; no GET.");
                await a.SynchronizeAsync();await b.SynchronizeAsync();
                Assert(a.Read().Server is {Quantity:"12",Revision:1} && b.Read().Server is {Quantity:"12",Revision:1},"Two actual clients receive 12 m².");
                authority.Stop();
                a.Queue("13,5");
                var pending=a.Read().Outbox;
                await a.SynchronizeAsync();
                Assert(pending is {Quantity:"13.5",State:"pending"} && a.Read().Outbox==pending,"Offline canonical draft persists before transport.");
            }
            authority.Start();
            using var reopened=new QuantityPilot(aPath);
            Assert(reopened.Read().Outbox is {Quantity:"13.5",BaseRevision:1},"Closing and reopening preserves outbox.");
            b.Queue("18");await b.SynchronizeAsync();
            await reopened.SynchronizeAsync();
            var conflict=reopened.Read();
            Assert(conflict.Server is {Quantity:"18",Revision:2} && conflict.Outbox is {Quantity:"13.5",State:"conflict"},"CAS conflict preserves both sides.");
            using(var again=new QuantityPilot(aPath))
                Assert(again.Read()==conflict,"Persisted conflict survives reopening.");
            reopened.Resolve(true,2);
            var retry=reopened.Read().Outbox;
            Assert(retry is {BaseRevision:2,State:"pending"} && retry.OpId!=conflict.Outbox!.OpId,"Explicit keep-draft starts a new operation at reviewed revision.");
            authority.LoseNextAck=true;
            await reopened.SynchronizeAsync();
            Assert(reopened.Read().Outbox==retry,"Lost ACK leaves stable operation in SQLite.");
            await b.SynchronizeAsync();
            Assert(b.Read().Server is {Quantity:"13.5",Revision:3},"Second client observes revision 3 without reopening.");
            using(var again=new QuantityPilot(aPath)){
                Assert(again.Read().Outbox==retry,"Restart after lost ACK retains exact operation ID.");
                await again.SynchronizeAsync();
                Assert(again.Read().Outbox is null && again.Read().Server is {Quantity:"13.5",Revision:3} && authority.Revision==3,
                       "Duplicate receipt settles draft, no extra revision.");
                again.Queue("26");authority.ForbidPost=true;await again.SynchronizeAsync();
                Assert(again.Read().Outbox is {Quantity:"26",State:"blocked"} && again.Read().Server?.Revision==3,
                       "403 preserves blocked draft and confirmed snapshot.");
            }
        } finally { Directory.Delete(dir,true); }
    }
    private static void Assert(bool valid,string text){
        if(!valid)throw new InvalidDataException(text);
        Console.WriteLine("PASS "+text);
    }
    private sealed class SyntheticQuantityAuthority : IDisposable
    {
        private readonly HttpListener _listener=new();
        private readonly Dictionary<string,PilotQuantitySnapshot> _receipts=new();
        private Task? _loop;
        private PilotQuantitySnapshot _state=new("12","m²",1);
        private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
        public bool LoseNextAck;
        public bool ForbidPost;
        public int RequestCount;
        public int Revision=>_state.Revision;
        public SyntheticQuantityAuthority()=>_listener.Prefixes.Add("http://127.0.0.1:4818/");
        public void Start(){_listener.Start();_loop=Task.Run(Loop);}
        public void Stop(){_listener.Stop();_loop?.GetAwaiter().GetResult();}
        private async Task Loop(){
            while(_listener.IsListening){
                HttpListenerContext ctx;
                try{ctx=await _listener.GetContextAsync();}
                catch(Exception e) when((e is HttpListenerException or ObjectDisposedException) && !_listener.IsListening){return;}
                if(ctx.Request.Url?.AbsolutePath!="/v1/quantity"){ctx.Response.StatusCode=404;ctx.Response.Close();continue;}
                RequestCount++;
                if(ctx.Request.HttpMethod=="GET"){await Write(ctx,200,_state);continue;}
                if(ForbidPost){await Write(ctx,403,new{error="blocked"});continue;}
                using var json=await JsonDocument.ParseAsync(ctx.Request.InputStream);
                var body=json.RootElement;var op=body.GetProperty("opId").GetString()!;
                if(!Guid.TryParseExact(op,"D",out _))throw new InvalidDataException("Corrupt opId.");
                if(_receipts.TryGetValue(op,out var receipt)){await Write(ctx,200,new{outcome="duplicate",snapshot=receipt});continue;}
                if(body.GetProperty("baseRevision").GetInt32()!=_state.Revision){
                    await Write(ctx,409,new{outcome="conflict",snapshot=_state});continue;
                }
                _state=new(body.GetProperty("quantity").GetString()!,"m²",_state.Revision+1);
                _receipts.Add(op,_state);
                if(LoseNextAck){LoseNextAck=false;ctx.Response.Abort();continue;}
                await Write(ctx,200,new{outcome="applied",snapshot=_state});
            }
        }
        private static async Task Write<T>(HttpListenerContext ctx,int status,T body){
            var bytes=JsonSerializer.SerializeToUtf8Bytes(body,Json);ctx.Response.StatusCode=status;
            ctx.Response.ContentType="application/json";ctx.Response.ContentLength64=bytes.Length;
            await ctx.Response.OutputStream.WriteAsync(bytes);ctx.Response.Close();
        }
        public void Dispose(){Stop();_listener.Close();}
    }
}
