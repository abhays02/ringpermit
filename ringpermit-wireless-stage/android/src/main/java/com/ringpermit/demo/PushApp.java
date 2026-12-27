package com.ringpermit.demo;
import android.app.*;
import com.google.firebase.*;
public class PushApp extends Application {
 public void onCreate(){
   super.onCreate();
   String key=getSharedPreferences("push",MODE_PRIVATE).getString("client",null);
   if(key!=null)start(key);
 }
 void start(String key){
   NotificationChannel channel=new NotificationChannel("test_push","Private test messages",NotificationManager.IMPORTANCE_HIGH);
   channel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
   getSystemService(NotificationManager.class).createNotificationChannel(channel);
   if(FirebaseApp.getApps(this).isEmpty()){
      FirebaseApp.initializeApp(this,new FirebaseOptions.Builder().setApplicationId(Client.ID)
        .setProjectId(Client.PROJECT).setGcmSenderId(Client.NUMBER).setApiKey(key).build());
   }
 }
}
