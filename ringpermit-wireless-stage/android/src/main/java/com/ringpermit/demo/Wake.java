package com.ringpermit.demo;
import android.app.*;
import android.content.*;
import android.media.*;
import com.google.firebase.messaging.*;
import org.json.JSONObject;
import java.time.Instant;
public class Wake extends FirebaseMessagingService {
 public void onNewToken(String token){
  if(Vault.prefs(this).getBoolean("alerts",false))try{Vault.load(this).push(token);}catch(Exception ignored){}
 }
 public void onMessageReceived(RemoteMessage msg){
  String id=msg.getData().get("request_id");
  if(id==null||!id.matches("[a-f0-9]{32}")||!Vault.prefs(this).getBoolean("alerts",false))return;
  if(!Vault.prefs(this).contains(id)) RefreshJob.schedule(this,id);
 }
 static final String CALLBACK="SIP callback: ring rp-phone and bridge to rp-agent";
 static PendingIntent choice(Context c,String id,String action){
   Intent open=new Intent(c,MainActivity.class).setAction(action)
     .setData(android.net.Uri.parse("ringpermit://review/"+id)).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
   return PendingIntent.getActivity(c,0,open,PendingIntent.FLAG_IMMUTABLE);
 }
 static synchronized void show(Context c,JSONObject item){
  try{
   NotificationManager nm=c.getSystemService(NotificationManager.class);
   if(!nm.areNotificationsEnabled()||!Relay.pending(item))return;
   String id=item.getString("id");SharedPreferences p=Vault.prefs(c);
   if(!p.contains("url")||p.contains(id))return;
   long end=Instant.parse(item.getString("expires_at")).toEpochMilli(),now=System.currentTimeMillis();
   if(end<=now)return;
   if(CALLBACK.equals(item.optString("title"))){
     NotificationChannel calls=new NotificationChannel("callback5","SIP callback requests",NotificationManager.IMPORTANCE_HIGH);
     calls.enableVibration(true);
     calls.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
       new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build());
     nm.createNotificationChannel(calls);
     Notification.Builder alert=new Notification.Builder(c,"callback5")
       .setSmallIcon(android.R.drawable.sym_call_incoming)
       .setContentTitle("RingPermit callback request").setContentText("Unlock to confirm your choice")
       .setVisibility(Notification.VISIBILITY_PRIVATE).setTimeoutAfter(Math.min(60000L,end-now))
       .setAutoCancel(true).setContentIntent(choice(c,id,"review"))
       .addAction(new Notification.Action.Builder(android.R.drawable.ic_delete,"Reject",choice(c,id,"reject")).build())
       .addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_call,"Accept callback",choice(c,id,"approve")).build());
     nm.notify(id,4,alert.build());
     p.edit().putLong(id,end).commit();
     return;
   }
   NotificationChannel ch=new NotificationChannel("approval5","Incoming approval",NotificationManager.IMPORTANCE_HIGH);
   ch.enableVibration(true);ch.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
   ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).build());
   nm.createNotificationChannel(ch);
   PendingIntent review=PendingIntent.getActivity(c,0,new Intent(c,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE);
   Notification n=new Notification.Builder(c,"approval5").setSmallIcon(android.R.drawable.ic_dialog_info)
    .setContentTitle("Incoming RingPermit request").setContentText("Open to review before expiry")
    .setCategory(Notification.CATEGORY_EVENT).setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true)
    .setPublicVersion(new Notification.Builder(c,"approval5").setSmallIcon(android.R.drawable.ic_dialog_info)
      .setContentTitle("RingPermit").setContentText("Unlock to review").build())
    .setContentIntent(review).addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_view,"Review",review).build())
    .setTimeoutAfter(end-now).build();
   nm.notify(id,4,n);p.edit().putLong(id,end).apply();
  }catch(Exception ignored){}
 }
}
