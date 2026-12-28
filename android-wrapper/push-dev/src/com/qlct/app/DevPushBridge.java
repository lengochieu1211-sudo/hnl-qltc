package com.qlct.app;
import android.Manifest;
import android.app.*;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.webkit.WebView;
import androidx.webkit.*;
import com.google.firebase.messaging.FirebaseMessaging;
import org.json.*;
import java.util.*;

/** Exact DEV origin AND top-level frame only. Requires explicit native dialog and current web session registration. */
final class DevPushBridge {
    private static final String ORIGIN="https://hnl-qltc-dev.web.app";
    private final Activity activity; private final PushStore store;
    private String pendingEvent="",nonce="",pendingUid="",pendingProject="",pendingToken="";
    private Set<String> pendingGroups=Collections.emptySet();
    private long generation;
    private JavaScriptReplyProxy clickHint;
    DevPushBridge(Activity a,WebView view){
        activity=a;store=new PushStore(a);
        if(!"com.qlct.app.dev".equals(a.getPackageName())||!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))return;
        WebViewCompat.addWebMessageListener(view,"HnlAndroidPush",Collections.singleton(ORIGIN),(v,message,source,main,reply)->{
            if(!main||!sameOrigin(source.toString())||!sameOrigin(v.getUrl()))return;
            clickHint=reply;
            try{String raw=message.getData();if(raw==null||raw.length()>16000)return;receive(new JSONObject(raw),reply);}
            catch(Exception e){respond(reply,"","ERROR",null);}
        });
    }
    private static boolean sameOrigin(String url){if(url==null)return false;Uri u=Uri.parse(url);return "https".equals(u.getScheme())&&"hnl-qltc-dev.web.app".equals(u.getHost())&&(u.getPort()==-1||u.getPort()==443)&&u.getUserInfo()==null;}
    private void reset(){generation++;nonce="";pendingUid="";pendingProject="";pendingToken="";pendingGroups=Collections.emptySet();}
    void intent(Intent i){if(i==null)return;String id=i.getStringExtra("hnlPushEventId");if(PushGate.digest(id)&&("com.qlct.app.PUSH_OPEN."+id).equals(i.getAction())){pendingEvent=id;if(clickHint!=null)respond(clickHint,"","EVENT_AVAILABLE",null);}}
    private void receive(JSONObject m,JavaScriptReplyProxy r)throws Exception {
        String req=m.optString("requestId"),op=m.optString("op"),uid=m.optString("uid"),project=m.optString("projectId");
        if(!PushGate.id(req)){return;}
        switch(op){
            case "identity":
                if(!uid.isEmpty()&&!PushGate.id(uid))throw new IllegalArgumentException();
                if(!uid.equals(store.uid())){reset();store.identity(uid);}
                respond(r,req,"OK",null);return;
            case "logout":
                reset();pendingEvent="";store.clear();
                // Suppression is synchronous even offline; token deletion is best effort.
                FirebaseMessaging.getInstance().deleteToken();
                respond(r,req,"OK",null);return;
            case "revoke":
                if(!uid.equals(store.uid())||!PushGate.id(project))throw new IllegalArgumentException();
                reset();store.revoke(project);respond(r,req,"OK",new JSONObject().put("deviceId",store.device()));return;
            case "takeEvent":
                String id=pendingEvent;pendingEvent="";
                JSONObject result=new JSONObject();
                if(store.clickAllowed(id,uid))result.put("eventId",id);
                respond(r,req,"OK",result);return;
            case "prepare":
                if(!PushGate.id(uid)||!uid.equals(store.uid())||!PushGate.id(project))throw new IllegalArgumentException();
                Set<String> groups=readGroups(m.getJSONArray("groups")); if(groups.isEmpty())throw new IllegalArgumentException();
                reset();store.revoke(project);final long requestGeneration=generation;
                new AlertDialog.Builder(activity).setTitle("Thông báo HNL QLTC DEV")
                    .setMessage("Cho phép nhận thông báo hệ thống cho "+groups.size()+" nhóm đã chọn trên thiết bị này?")
                    .setNegativeButton("Hủy",(d,w)->respond(r,req,"CANCELLED",null))
                    .setOnCancelListener(d->respond(r,req,"CANCELLED",null))
                    .setPositiveButton("Cho phép",(d,w)->{
                        if(generation!=requestGeneration||!uid.equals(store.uid()))return;
                        if(Build.VERSION.SDK_INT>=33&&activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
                            activity.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},28171);
                            respond(r,req,"PERMISSION_REQUESTED_RETRY",null);return;
                        }
                        NotificationManager nm=(NotificationManager)activity.getSystemService(Activity.NOTIFICATION_SERVICE);
                        if(nm==null||(Build.VERSION.SDK_INT>=24&&!nm.areNotificationsEnabled())){respond(r,req,"PERMISSION_DENIED",null);return;}
                        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task->{
                            if(generation!=requestGeneration||!uid.equals(store.uid()))return;
                            if(!task.isSuccessful()){respond(r,req,"REGISTRATION_FAILED",null);return;}
                            try{
                                pendingToken=task.getResult();pendingUid=uid;pendingProject=project;pendingGroups=groups;
                                nonce=UUID.randomUUID().toString();
                                JSONObject b=new JSONObject().put("token",pendingToken).put("deviceId",store.device()).put("nonce",nonce);
                                respond(r,req,"TOKEN_READY",b);
                            }catch(Exception e){reset();respond(r,req,"ERROR",null);}
                        });
                    }).show();return;
            case "ack":
                if(nonce.isEmpty()||!nonce.equals(m.optString("nonce"))||!pendingUid.equals(uid)||!pendingProject.equals(project)||!uid.equals(store.uid())||!m.optBoolean("serverConfirmed",false))throw new IllegalArgumentException();
                // A trusted top-level web client must ACK only an authenticated gateway 2xx {"ok":true}.
                final long ackGeneration=generation;
                FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task->{
                    if(generation!=ackGeneration||!uid.equals(store.uid()))return;
                    boolean ok=false;
                    synchronized(PushStore.LOCK){
                        if(task.isSuccessful()&&pendingToken.equals(task.getResult()))ok=store.grant(uid,project,pendingGroups);
                    }
                    reset();respond(r,req,ok?"ACTIVE":"STALE_TOKEN",null);
                });return;
            default:respond(r,req,"UNSUPPORTED",null);
        }
    }
    private static Set<String> readGroups(JSONArray arr)throws JSONException{
        Set<String> r=new LinkedHashSet<>();for(int i=0;i<arr.length();i++){String g=arr.getString(i);if(!PushGate.GROUPS.contains(g)||!r.add(g))throw new IllegalArgumentException();}return r;
    }
    private static void respond(JavaScriptReplyProxy reply,String req,String status,JSONObject details){
        try{JSONObject j=new JSONObject().put("requestId",req).put("status",status);if(details!=null)j.put("data",details);reply.postMessage(j.toString());}catch(Exception ignored){}
    }
}
