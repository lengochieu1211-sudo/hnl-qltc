type BridgeReply={requestId:string,status:string,data?:Record<string,string>};
type NativeBridge={postMessage:(message:string)=>void,onmessage:((event:MessageEvent)=>void)|null};
const pending=new Map<string,{resolve:(x:BridgeReply)=>void,reject:(err:Error)=>void,timer:number}>();
let attached:NativeBridge|undefined;
const bridge=()=>typeof window!=='undefined' && location.origin==='https://hnl-qltc-dev.web.app' ? (window as any).HnlAndroidPush as NativeBridge|undefined : undefined;
export function nativePushAvailable(){return typeof bridge()?.postMessage==='function';}
export function nativePushRequest(body:Record<string,unknown>):Promise<BridgeReply>{
  const b=bridge();if(!b)return Promise.reject(Error('PUSH_NATIVE_REQUIRED'));
  if(attached!==b){
    attached=b;b.onmessage=(event)=>{
      let result:BridgeReply;try{result=JSON.parse(String(event.data));}catch{return;}
      if(!result||typeof result.requestId!=='string'||typeof result.status!=='string')return;
      if(result.requestId===''&&result.status==='EVENT_AVAILABLE'){window.dispatchEvent(new Event('hnl-android-push-event'));return;}
      const waiter=pending.get(result.requestId);if(!waiter)return;
      pending.delete(result.requestId);window.clearTimeout(waiter.timer);waiter.resolve(result);
    };
  }
  return new Promise((resolve,reject)=>{
    const requestId=crypto.randomUUID();
    const timer=window.setTimeout(()=>{pending.delete(requestId);reject(Error('PUSH_NATIVE_TIMEOUT'));},120_000);
    pending.set(requestId,{resolve,reject,timer});
    try{b.postMessage(JSON.stringify({...body,requestId}));}catch{pending.delete(requestId);window.clearTimeout(timer);reject(Error('PUSH_NATIVE_FAILED'));}
  });
}
