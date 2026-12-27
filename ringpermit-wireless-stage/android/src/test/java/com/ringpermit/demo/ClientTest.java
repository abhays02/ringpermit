package com.ringpermit.demo;
import org.junit.Test;
import org.json.*;
import static org.junit.Assert.*;
public class ClientTest{
 String sample(String project,String pkg,String id)throws Exception{
   JSONObject info=new JSONObject().put("mobilesdk_app_id",id).put("android_client_info",new JSONObject().put("package_name",pkg));
   JSONObject client=new JSONObject().put("client_info",info).put("api_key",new JSONArray().put(new JSONObject().put("current_key","A"+new String(new char[38]).replace((char)0,'_'))));
   return new JSONObject().put("project_info",new JSONObject().put("project_id",project).put("project_number",Client.NUMBER)).put("client",new JSONArray().put(client)).toString();
 }
 String pkg="com.ringpermit.demo";
 @Test public void matchingFixture()throws Exception{assertEquals(39,Client.parse(sample(Client.PROJECT,pkg,Client.ID)).length());}
 @Test public void wrongProject(){assertThrows(IllegalArgumentException.class,()->Client.parse(sample("other",pkg,Client.ID)));}
 @Test public void wrongApp(){assertThrows(IllegalArgumentException.class,()->Client.parse(sample(Client.PROJECT,pkg,"other")));}
 @Test public void wrongPackage(){assertThrows(IllegalArgumentException.class,()->Client.parse(sample(Client.PROJECT,"other",Client.ID)));}
 @Test public void serviceAccount(){assertThrows(IllegalArgumentException.class,()->Client.parse("{\"type\":\"service_account\"}"));}
}
