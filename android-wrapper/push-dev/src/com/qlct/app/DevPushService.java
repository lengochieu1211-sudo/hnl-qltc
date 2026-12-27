package com.qlct.app;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.*;
/** Data-only messages; never post private record values, use notification payloads, or subscribe to topics. */
public final class DevPushService extends FirebaseMessagingService {
    @Override public void onMessageReceived(RemoteMessage m){
        if(!"com.qlct.app.dev".equals(getPackageName())||m.getNotification()!=null)return;
        Map<String,String> d=m.getData();
        if(!d.keySet().equals(new HashSet<>(Arrays.asList("eventId","group","environment","deliveryKey"))))return;
        String id=d.get("eventId"), group=d.get("group"), env=d.get("environment"), key=d.get("deliveryKey");
        synchronized(PushStore.LOCK){
            PushStore s=new PushStore(this);
            if(!s.allow(env,id,group,key)||s.seen(id))return;
            if(PushNotice.present(this,id,group,env,true,true,R.drawable.hnl_push_small)==PushNotice.Result.POSTED)s.posted(id,key,group);
        }
    }
    @Override public void onNewToken(String token){new PushStore(this).invalidate(); /* re-opt in, no stale token grant */}
}
