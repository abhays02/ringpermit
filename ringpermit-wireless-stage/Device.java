package com.ringpermit.demo;
public class Device {
 public static void main(String[] args)throws Exception{
    String url="https://ringpermit-private-stage.test.workers.dev";
    Relay d=new Relay(url,new Relay(url,System.getenv("INVITE")).pair());
    System.out.println("paired");
    System.in.read();
    Relay.Inbox inbox=d.refresh();
    if(inbox.items.size()!=1||!inbox.alert)throw new AssertionError();
    d.decide(inbox.items.get(0),"reject");
    if(!d.refresh().items.isEmpty())throw new AssertionError();
    d.unlink();
    try{d.refresh();throw new AssertionError();}catch(java.io.IOException expected){}
    System.out.println("done");
 }
}
