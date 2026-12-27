package com.qlct.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import java.util.Map;
import java.util.LinkedHashMap;

/** DEV candidate presenter only. Not part of current wrapper build. No FCM credentials.
 * Adapter must check device registration against signed-in DEV account and group preferences.
 * Tapping opens MainActivity; resolver MUST re-check live RBAC before navigating to any record.
 */
public final class PushNotice {
    private static final Map<String,String> LABELS = new LinkedHashMap<>();
    static {
        LABELS.put("crew","Nhân công");
        LABELS.put("warehouse_in","Nhập kho");
        LABELS.put("warehouse_out","Xuất kho");
        LABELS.put("acceptance","Nghiệm thu");
        LABELS.put("floorplan","Mặt bằng");
        LABELS.put("defect","Defect");
        LABELS.put("checklist","Checklist");
    }
    private PushNotice() {}
    public enum Result { POSTED, DISABLED, INVALID, DENIED }
    public static boolean valid(String id,String group,String environment) {
        return "DEV".equals(environment) && id!=null && id.matches("[0-9a-f]{64}") && LABELS.containsKey(group);
    }
    public static void createChannels(Context c) {
        if(Build.VERSION.SDK_INT<26)return;
        NotificationManager nm=(NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);
        if(nm==null)return;
        for(Map.Entry<String,String> entry:LABELS.entrySet()){
            NotificationChannel ch=new NotificationChannel(channel(entry.getKey()),entry.getValue(),NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Thông báo hệ thống HNL QLTC DEV");
            ch.enableVibration(true);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
              new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
            nm.createNotificationChannel(ch); // preserves user overrides on future calls
        }
    }
    private static String channel(String group){return "hnl.qltc.dev.push."+group+".v1";}
    public static Result present(Context c,String eventId,String group,String environment,boolean authorizedRegistration,boolean enabledGroup,int smallIcon) {
        if(!valid(eventId,group,environment)||smallIcon==0)return Result.INVALID;
        if(!authorizedRegistration||!enabledGroup)return Result.DISABLED;
        NotificationManager nm=(NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);
        if(nm==null)return Result.DENIED;
        if(Build.VERSION.SDK_INT>=33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return Result.DENIED;
        if(Build.VERSION.SDK_INT>=24&&!nm.areNotificationsEnabled())return Result.DENIED;
        createChannels(c);
        if(Build.VERSION.SDK_INT>=26 && nm.getNotificationChannel(channel(group)).getImportance()==NotificationManager.IMPORTANCE_NONE)return Result.DENIED;
        // Explicit target only, no URL from push. No project, names or record data in notification.
        Intent open=new Intent().setClassName(c,"com.qlct.app.MainActivity")
            .setAction("com.qlct.app.PUSH_OPEN."+eventId).putExtra("hnlPushEventId",eventId)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi=PendingIntent.getActivity(c,0,open,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(c,channel(group)):new Notification.Builder(c);
        b.setSmallIcon(smallIcon).setContentTitle("HNL QLTC")
          .setContentText("Có cập nhật mới: "+LABELS.get(group)).setAutoCancel(true)
          .setContentIntent(pi).setVisibility(Notification.VISIBILITY_PRIVATE)
          .setCategory(Notification.CATEGORY_STATUS).setOnlyAlertOnce(true);
        if(Build.VERSION.SDK_INT<26)b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_SOUND|Notification.DEFAULT_VIBRATE);
        try{nm.notify(eventId,1,b.build());return Result.POSTED;}catch(SecurityException e){return Result.DENIED;}
    }
}
