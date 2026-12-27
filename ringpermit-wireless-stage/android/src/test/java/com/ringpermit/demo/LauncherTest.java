package com.ringpermit.demo;
import org.junit.Test;
import static org.junit.Assert.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.annotation.Config;
import android.app.*;
import android.widget.*;
import android.content.*;
import java.time.*;
import org.json.*;
@RunWith(RobolectricTestRunner.class)
@Config(sdk=35,manifest=Config.NONE,application=PushApp.class)
public class LauncherTest{
 @Test public void noAutoRegistration(){
   WirelessActivity a=Robolectric.buildActivity(WirelessActivity.class).setup().get();
   assertNull(a.register);
   assertEquals("https://ringpermit-private-stage.shuklaabhay075.workers.dev",new Relay("https://ringpermit-private-stage.shuklaabhay075.workers.dev","a".repeat(64)).origin);
   assertEquals("Pair this phone",((Button)a.panel.getChildAt(5)).getText().toString());
   assertThrows(IllegalArgumentException.class,()->new Relay("http://127.0.0.1","a".repeat(64)));
   assertThrows(IllegalArgumentException.class,()->new Relay("https://ringpermit.abhays02.tech","a".repeat(64)));
 }
 @Test public void callbackConsent()throws Exception{
   WirelessActivity a=Robolectric.buildActivity(WirelessActivity.class).setup().get();
   Shadows.shadowOf(a.getApplication()).grantPermissions("android.permission.POST_NOTIFICATIONS");
   NotificationManager nm=a.getSystemService(NotificationManager.class);
   Vault.prefs(a).edit().putString("url","test").apply();
   JSONObject item=new JSONObject().put("title","SIP callback: ring rp-phone and bridge to rp-agent").put("id","e".repeat(32)).put("state","pending").put("expires_at",Instant.now().plusSeconds(60).toString());
   Wake.show(a,item);Wake.show(a,item);assertEquals(1,nm.getActiveNotifications().length);
   Notification n=nm.getActiveNotifications()[0].getNotification();
   assertEquals(2,n.actions.length);assertEquals(Notification.VISIBILITY_PRIVATE,n.visibility);
   assertNotEquals(n.actions[0].actionIntent,n.actions[1].actionIntent);
   assertEquals(NotificationManager.IMPORTANCE_HIGH,nm.getNotificationChannel(n.getChannelId()).getImportance());
 }
 @Test public void backgroundRefresh()throws Exception{
   WirelessActivity a=Robolectric.buildActivity(WirelessActivity.class).setup().get();
   Wake w=Robolectric.buildService(Wake.class).create().get();
   Vault.prefs(w).edit().putBoolean("alerts",true).putString("url","test").apply();
   com.google.firebase.messaging.RemoteMessage msg=new com.google.firebase.messaging.RemoteMessage.Builder("test").addData("request_id","d".repeat(32)).build();
   w.onMessageReceived(msg);w.onMessageReceived(msg);
   java.util.List<android.app.job.JobInfo> jobs=w.getSystemService(android.app.job.JobScheduler.class).getAllPendingJobs();
   assertEquals(1,jobs.size());assertTrue(jobs.get(0).isExpedited());
 }
 @Test public void alertGate()throws Exception{
   WirelessActivity a=Robolectric.buildActivity(WirelessActivity.class).setup().get();
   Shadows.shadowOf(a.getApplication()).grantPermissions("android.permission.POST_NOTIFICATIONS");
   NotificationManager nm=a.getSystemService(NotificationManager.class);
   JSONObject item=new JSONObject().put("id","b".repeat(32)).put("state","pending").put("expires_at",Instant.now().plusSeconds(60).toString());
   Wake.show(a,item);assertEquals(0,nm.getActiveNotifications().length);
   Vault.prefs(a).edit().putString("url","test").apply();
   Wake.show(a,item);assertEquals(1,nm.getActiveNotifications().length);
   assertEquals(1,nm.getActiveNotifications()[0].getNotification().actions.length);
   assertEquals(Notification.VISIBILITY_PRIVATE,nm.getActiveNotifications()[0].getNotification().visibility);
   assertNotNull(nm.getActiveNotifications()[0].getNotification().publicVersion);
   nm.cancelAll();Wake.show(a,item);assertEquals(0,nm.getActiveNotifications().length);
   item.put("id","c".repeat(32)).put("expires_at",Instant.EPOCH.toString());
   Wake.show(a,item);assertEquals(0,nm.getActiveNotifications().length);
 }
}
