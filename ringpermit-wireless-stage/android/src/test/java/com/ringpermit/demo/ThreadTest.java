package com.ringpermit.demo;
import org.junit.Test;
import static org.junit.Assert.*;
import org.json.*;
public class ThreadTest {
 @Test public void onlyConfirmedFinalText()throws Exception{
  JSONObject q=new JSONObject().put("id","turn").put("task","task").put("question","PRIVATE QUESTION");
  JSONObject out=ThreadActivity.reply(q,"हाँ  अभी","हाँ  अभी");
  assertEquals("speech",out.getString("source"));
  assertEquals("हाँ  अभी",out.getString("text"));
  assertEquals("turn",out.getString("id"));
  assertEquals("task",out.getString("task"));
  assertFalse(out.has("question"));
  assertEquals("typed",ThreadActivity.reply(q,"edited","original").getString("source"));
 }
}
