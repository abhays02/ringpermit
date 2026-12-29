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
    org.json.JSONObject list=new org.json.JSONObject(d.call("/thread",new org.json.JSONObject().put("op","list")));
    org.json.JSONObject turn=list.getJSONArray("items").getJSONObject(0);
    if(!"Review  now?".equals(turn.getString("question")))throw new AssertionError();
    org.json.JSONObject reply=new org.json.JSONObject().put("op","answer").put("task",turn.getString("task"))
        .put("id",turn.getString("id")).put("source","typed").put("text","हाँ  अभी");
    String result=d.call("/thread",reply);
    if(!result.equals(d.call("/thread",reply)))throw new AssertionError();
    System.out.println("answered");
    System.in.read();
    d.unlink();
    try{d.refresh();throw new AssertionError();}catch(java.io.IOException expected){}
    System.out.println("done");
 }
}
