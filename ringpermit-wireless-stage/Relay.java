package com.ringpermit.demo;
import java.io.*;
import java.net.*;
import java.time.Instant;
import java.util.*;
import org.json.*;

final class Relay {
    private final String token;
    private final Set<String> seen = new HashSet<>();
    private boolean paired;
    final String origin;
    Relay(String url,String key) {
        if(!url.matches("https://ringpermit-private-stage[.][a-z0-9-]+[.]workers[.]dev"))throw new IllegalArgumentException();
        origin=url;
        if (!key.matches("[a-fA-F0-9]{64}")) throw new IllegalArgumentException();
        token=key;
    }
    String call(String path,JSONObject payload) throws Exception {
        HttpURLConnection h=(HttpURLConnection)new URL(origin+"/mobile"+path).openConnection(Proxy.NO_PROXY);
        try {
            h.setInstanceFollowRedirects(false);
            h.setConnectTimeout(4000);
            h.setReadTimeout(5000);
            h.setUseCaches(false);
            // Invite codes are hex; normalize only the pairing request, not stored device credentials.
            String bearer="/pair".equals(path) ? token.toLowerCase(Locale.ROOT) : token;
            h.setRequestProperty("Authorization","Bearer "+bearer);
            if(payload!=null){
                byte[] body=payload.toString().getBytes("UTF-8");
                h.setRequestMethod("POST");
                h.setDoOutput(true);
                h.setFixedLengthStreamingMode(body.length);
                h.setRequestProperty("Content-Type","application/json");
                try(OutputStream out=h.getOutputStream()){out.write(body);}
            }
            if(h.getResponseCode()!=200) throw new IOException();
            try(InputStream in=h.getInputStream(); ByteArrayOutputStream buf=new ByteArrayOutputStream()){
                byte[] block=new byte[8192];
                int n;
                while((n=in.read(block))!=-1){
                    if(buf.size()+n>2097152) throw new IOException();
                    buf.write(block,0,n);
                }
                return buf.toString("UTF-8");
            }
        } finally {h.disconnect();}
    }
    String pair()throws Exception{return new JSONObject(call("/pair",new JSONObject())).getString("secret");}
    boolean push(String fcm)throws Exception{return new JSONObject(call("/push",new JSONObject().put("fcm",fcm))).getBoolean("sender");}
    void unlink()throws Exception{call("/unlink",new JSONObject());}
    static boolean pending(JSONObject item) throws Exception {
        return item.getString("id").matches("[0-9a-f]{32}") && "pending".equals(item.getString("state"))
            && Instant.parse(item.getString("expires_at")).isAfter(Instant.now());
    }
    static class Inbox {
        final List<JSONObject> items=new ArrayList<>();
        boolean alert;
    }
    Inbox refresh() throws Exception {
        paired=false;
        JSONArray data=new JSONArray(call("/requests",null));
        Inbox inbox=new Inbox();
        for(int i=0;i<data.length();i++){
            JSONObject item=data.getJSONObject(i);
            if(pending(item)){
                item.getString("title");
                inbox.items.add(item);
                if(seen.add(item.getString("id"))) inbox.alert=true;
            }
        }
        paired=true;
        return inbox;
    }
    void decide(JSONObject item,String choice) throws Exception {
        if(!paired || !("approve".equals(choice)||"reject".equals(choice)) || !pending(item))
            throw new IllegalStateException();
        paired=false;
        String id=item.getString("id");
        JSONObject receipt=new JSONObject(call("/requests/"+id+"/decision",new JSONObject().put("decision",choice)));
        if(!id.equals(receipt.getString("id")) || !("reject".equals(choice)?"rejected":"approved").equals(receipt.getString("state"))) throw new IOException();
    }
}
