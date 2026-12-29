package com.ringpermit.demo;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.annotation.Config;
import android.widget.*;
import android.view.*;
import org.json.JSONObject;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk=35,manifest=Config.NONE,application=PushApp.class)
public class ThreadScreenTest {
 @Test public void exactQuestionAndBlankDraft() throws Exception {
  ThreadActivity a=Robolectric.buildActivity(ThreadActivity.class).create().get();
  String text="क्या हम शुरू करें?  Now?";
  a.open(new JSONObject().put("task","t").put("question",text).put("id","turn"));
  ViewGroup content=a.findViewById(android.R.id.content);
  LinearLayout panel=(LinearLayout)((ScrollView)content.getChildAt(0)).getChildAt(0);
  assertEquals(text,((TextView)panel.getChildAt(2)).getText().toString());
  assertEquals("",((EditText)panel.getChildAt(4)).getText().toString());
  assertTrue(((Button)panel.getChildAt(7)).performClick());
  assertTrue(((TextView)panel.getChildAt(1)).getText().toString().contains("check your answer"));
  assertEquals(android.content.pm.PackageManager.PERMISSION_DENIED,a.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO));
 }
}
