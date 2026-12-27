package com.ringpermit.demo;
import org.junit.Test;
import static org.junit.Assert.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.annotation.Config;
import static com.ringpermit.demo.AudioLabActivity.Phase.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk=35,manifest=Config.NONE,application=PushApp.class)
public class AudioLabTest {
    @Test public void launchAndForgedResultNeverActivate(){
        AudioLabActivity a=Robolectric.buildActivity(AudioLabActivity.class).setup().get();
        assertEquals(IDLE,a.phase);
        a.onActivityResult(41,-1,null);
        assertEquals(ENDED,a.phase);
    }
    @Test public void denialIsTerminal(){
        AudioLabActivity a=Robolectric.buildActivity(AudioLabActivity.class).setup().get();
        a.phase=PERMISSION;
        a.onRequestPermissionsResult(42,new String[]{"android.permission.RECORD_AUDIO"},new int[]{-1});
        assertEquals(ENDED,a.phase);
        a.answer.performClick();
        assertEquals(ENDED,a.phase);
    }
    @Test public void backgroundEndsActiveSession(){
        org.robolectric.android.controller.ActivityController<AudioLabActivity> controller=Robolectric.buildActivity(AudioLabActivity.class).setup();
        AudioLabActivity a=controller.get();
        a.phase=ACTIVE;
        controller.pause();
        assertEquals(ENDED,a.phase);
        a.end();
        assertTrue(a.isFinishing());
    }
}
