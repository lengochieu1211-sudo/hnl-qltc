package com.qlct.app;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

/** Pure DEV notification identity/scope policy. No token or network side effects. */
final class PushGate {
    static final Set<String> GROUPS=Collections.unmodifiableSet(new LinkedHashSet<>(Arrays.asList(
        "crew","warehouse_in","warehouse_out","acceptance","floorplan","defect","checklist")));
    static boolean id(String s){return s!=null&&s.length()<=150&&s.matches("[A-Za-z0-9._:-]+")&&!s.equals(".")&&!s.equals("..");}
    static boolean digest(String s){return s!=null&&s.matches("[a-f0-9]{64}");}
    static String key(String uid,String project,String device) {
        if(!id(uid)||!id(project)||!id(device))throw new IllegalArgumentException("Invalid scope");
        try {
            byte[] bytes=MessageDigest.getInstance("SHA-256").digest(("[\""+uid+"\",\""+project+"\",\""+device+"\"]").getBytes(StandardCharsets.UTF_8));
            StringBuilder out=new StringBuilder();for(byte b:bytes)out.append(String.format(Locale.ROOT,"%02x",b&255));return out.toString();
        }catch(Exception e){throw new IllegalStateException(e);}
    }
    static boolean permits(String env,String event,String group,String key,String activeUid,String grantUid,Set<String> grants){
        return "DEV".equals(env)&&digest(event)&&GROUPS.contains(group)&&digest(key)&&id(activeUid)&&activeUid.equals(grantUid)&&grants!=null&&grants.contains(group);
    }
}
