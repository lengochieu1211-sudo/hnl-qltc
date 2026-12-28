package com.qlct.app;
import java.util.*;
public final class PushGateTest{
 public static void main(String[] args){
  String id=String.join("",Collections.nCopies(64,"a")),key=PushGate.key("uid","project","device");
  check(key.equals(args[0]));check(PushGate.permits("DEV",id,"crew",key,"uid","uid",Collections.singleton("crew")));
  check(!PushGate.permits("PROD",id,"crew",key,"uid","uid",Collections.singleton("crew")));
  check(!PushGate.permits("DEV",id,"crew",key,"other","uid",Collections.singleton("crew")));
  check(!PushGate.permits("DEV",id,"crew",key,"","uid",Collections.singleton("crew")));
  check(!PushGate.permits("DEV",id,"crew",key,"uid","uid",Collections.emptySet()));
  check(!PushGate.permits("DEV",id,"unknown",key,"uid","uid",PushGate.GROUPS));
  check(!PushGate.permits("DEV","javascript:alert(1)","crew",key,"uid","uid",PushGate.GROUPS));
  check(!PushGate.permits("DEV",id,"crew","wrong","uid","uid",PushGate.GROUPS));
  check(PushGate.GROUPS.size()==7);System.out.println("PushGate 10/10 PASS");
 } static void check(boolean b){if(!b)throw new AssertionError();}
}
