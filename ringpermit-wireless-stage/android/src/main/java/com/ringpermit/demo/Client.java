package com.ringpermit.demo;
import org.json.*;
final class Client {
 static final String PROJECT="ringpermit-dev", NUMBER="658674980315", ID="1:658674980315:android:b7a269acdd3dbbac7b03fe";
 static String parse(String text)throws Exception{
   JSONObject root=new JSONObject(text);
   if(root.has("private_key")||root.has("type")) throw new IllegalArgumentException();
   JSONObject project=root.getJSONObject("project_info");
   if(!PROJECT.equals(project.getString("project_id"))||!NUMBER.equals(project.getString("project_number")))throw new IllegalArgumentException();
   JSONArray clients=root.getJSONArray("client");
   for(int i=0;i<clients.length();i++){
     JSONObject c=clients.getJSONObject(i),info=c.getJSONObject("client_info");
     if(ID.equals(info.getString("mobilesdk_app_id"))&&"com.ringpermit.demo".equals(info.getJSONObject("android_client_info").getString("package_name"))){
       String key=c.getJSONArray("api_key").getJSONObject(0).getString("current_key");
       if(key.matches("A[\\w-]{38}"))return key;
     }
   }
   throw new IllegalArgumentException();
 }
}
