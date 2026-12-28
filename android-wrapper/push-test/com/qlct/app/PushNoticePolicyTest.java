package com.qlct.app;
public class PushNoticePolicyTest {
    public static void main(String[] args){
        String id="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        int n=0;
        for(String group:new String[]{"crew","warehouse_in","warehouse_out","acceptance","floorplan","defect","checklist"}){
            if(!PushNotice.valid(id,group,"DEV"))throw new AssertionError(group);n++;
        }
        if(PushNotice.valid(id,"crew","PROD"))throw new AssertionError("cross env");n++;
        if(PushNotice.valid("../a","crew","DEV"))throw new AssertionError("bad ID");n++;
        if(PushNotice.valid(id,"https://example.com","DEV"))throw new AssertionError("arbitrary route");n++;
        System.out.println(n+" native validation tests PASS");
    }
}
