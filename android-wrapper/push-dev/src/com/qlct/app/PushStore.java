package com.qlct.app;
import android.content.*;
import android.app.NotificationManager;
import java.util.*;

/** Disk-backed local grant and receipt gate. Serializes receiver, logout and preference updates. */
final class PushStore {
    static final Object LOCK=new Object();
    private final Context c; private final SharedPreferences p;
    PushStore(Context c){this.c=c.getApplicationContext();p=this.c.getSharedPreferences("hnl_push_dev_v1",Context.MODE_PRIVATE);}
    String device(){synchronized(LOCK){String d=p.getString("device","");if(!PushGate.id(d)){d=UUID.randomUUID().toString();if(!p.edit().putString("device",d).commit())throw new IllegalStateException("Cannot store device");}return d;}}
    String uid(){return p.getString("uid","");}
    private void resetGrants(String uid){String d=p.getString("device","");SharedPreferences.Editor e=p.edit().clear().putString("device",d);if(PushGate.id(uid))e.putString("uid",uid);if(!e.commit())throw new IllegalStateException("Cannot reset local grants");cancelAll();}
    void identity(String uid){synchronized(LOCK){if(uid.isEmpty()||!uid.equals(uid()))resetGrants(uid);}}
    void clear(){synchronized(LOCK){resetGrants("");}}
    void invalidate(){synchronized(LOCK){resetGrants(uid());}}
    void revoke(String project){synchronized(LOCK){if(!PushGate.id(uid())||!PushGate.id(project))return;String key=PushGate.key(uid(),project,device());if(!p.edit().remove("group:"+key).remove("uid:"+key).commit())throw new IllegalStateException("Cannot revoke local grant");cancelAll();}}
    boolean grant(String uid,String project,Set<String> groups){synchronized(LOCK){if(!uid.equals(uid())||groups.isEmpty()||!PushGate.GROUPS.containsAll(groups))return false;String k=PushGate.key(uid,project,device());return p.edit().putString("uid:"+k,uid).putStringSet("group:"+k,new HashSet<>(groups)).commit();}}
    boolean allow(String env,String event,String group,String key){return PushGate.permits(env,event,group,key,uid(),p.getString("uid:"+key,""),p.getStringSet("group:"+key,Collections.emptySet()));}
    boolean seen(String event){return p.contains("seen:"+event);}
    void posted(String event,String key,String group){long now=System.currentTimeMillis();
        SharedPreferences.Editor e=p.edit();
        for(Map.Entry<String,?> row:p.getAll().entrySet())if(row.getKey().startsWith("seen:")&&row.getValue() instanceof Long&&now-(Long)row.getValue()>86_400_000L){
            String id=row.getKey().substring(5);e.remove(row.getKey()).remove("eventKey:"+id).remove("eventGroup:"+id);
        }
        e.putLong("seen:"+event,now).putString("eventKey:"+event,key).putString("eventGroup:"+event,group).commit();
    }
    boolean clickAllowed(String event,String uid){synchronized(LOCK){return uid.equals(uid())&&PushGate.digest(event)&&seen(event)&&allow("DEV",event,p.getString("eventGroup:"+event,""),p.getString("eventKey:"+event,""));}}
    private void cancelAll(){NotificationManager n=(NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);if(n!=null)n.cancelAll();}
}
