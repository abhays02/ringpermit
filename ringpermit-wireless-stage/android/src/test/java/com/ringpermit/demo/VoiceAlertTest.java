package com.ringpermit.demo;

import android.app.*;
import android.app.job.JobScheduler;
import com.google.firebase.messaging.RemoteMessage;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk=35,manifest=Config.NONE,application=PushApp.class)
public class VoiceAlertTest {
    final String id="aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    RemoteMessage hint(long expiry){
        return new RemoteMessage.Builder("fixture").addData("voice_id",id)
            .addData("expires_ms",String.valueOf(expiry)).build();
    }
    @Test public void hintNeedsLiveMatchingOffer() throws Exception {
        Wake w=Robolectric.buildService(Wake.class).create().get();
        Shadows.shadowOf(w.getApplication()).grantPermissions("android.permission.POST_NOTIFICATIONS");
        JobScheduler jobs=w.getSystemService(JobScheduler.class);
        NotificationManager nm=w.getSystemService(NotificationManager.class);
        long end=System.currentTimeMillis()+30000;
        w.onMessageReceived(hint(end));
        assertTrue(jobs.getAllPendingJobs().isEmpty());
        Vault.prefs(w).edit().putBoolean("alerts",true).putString("url",AudioLabActivity.STAGE).commit();
        w.onMessageReceived(hint(1));
        assertTrue(jobs.getAllPendingJobs().isEmpty());
        w.onMessageReceived(hint(end)); w.onMessageReceived(hint(end));
        assertEquals(1,jobs.getAllPendingJobs().size());
        assertEquals(end,jobs.getAllPendingJobs().get(0).getExtras().getLong("voiceExpiry"));
        assertEquals(0,nm.getActiveNotifications().length);
        JSONObject live=new JSONObject().put("id",id).put("expires",end);
        Wake.showVoice(w,id,end,new JSONObject());
        Wake.showVoice(w,id,end-1,live);
        assertEquals(0,nm.getActiveNotifications().length);
        Wake.showVoice(w,id,end,live);
        assertEquals(1,nm.getActiveNotifications().length);
        Notification n=nm.getActiveNotifications()[0].getNotification();
        assertEquals(Notification.CATEGORY_CALL,n.category);
        assertEquals(Notification.VISIBILITY_PRIVATE,n.visibility);
        assertEquals(NotificationManager.IMPORTANCE_HIGH,nm.getNotificationChannel(n.getChannelId()).getImportance());
        assertNotNull(n.publicVersion);
        assertNull(n.fullScreenIntent);
        assertTrue(n.contentIntent.isImmutable());
        assertEquals(AudioLabActivity.class.getName(),Shadows.shadowOf(n.contentIntent).getSavedIntent().getComponent().getClassName());
        assertNull(Shadows.shadowOf(w.getApplication()).getNextStartedActivity());
        nm.cancelAll();
        Wake.showVoice(w,id,end,live);
        assertEquals(0,nm.getActiveNotifications().length);
    }
}
