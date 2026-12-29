package com.ringpermit.demo;
import android.app.Activity;
import android.content.*;
import android.os.*;
import android.speech.*;
import android.speech.tts.TextToSpeech;
import android.view.*;
import android.widget.*;
import org.json.*;
import java.util.*;

public final class ThreadActivity extends Activity {
 private LinearLayout panel;
 private TextView status;
 private EditText draft;
 private String heard;
 private TextToSpeech speaker;
 private SpeechRecognizer mic;
 private int generation,audioGeneration;
 protected void onCreate(Bundle b){
  super.onCreate(b);
  getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
  ScrollView scroll=new ScrollView(this);
  panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);
  panel.setPadding(44,92,44,64);scroll.addView(panel);setContentView(scroll);
 }
 private TextView label(String value){
  TextView v=new TextView(this);v.setText(value);v.setTextSize(18);v.setPadding(0,20,0,20);panel.addView(v);return v;
 }
 private void button(String title,View.OnClickListener click){
  Button b=new Button(this);b.setText(title);b.setAllCaps(false);b.setOnClickListener(click);panel.addView(b);
 }
 protected void onStart(){super.onStart();load();}
 protected void onStop(){generation++;stopAudio();super.onStop();}
 private void stopAudio(){
  audioGeneration++;
  if(mic!=null){SpeechRecognizer m=mic;mic=null;m.cancel();m.destroy();}
  if(speaker!=null){speaker.stop();speaker.shutdown();speaker=null;}
 }
 private void header(String title){
  generation++;stopAudio();panel.removeAllViews();label(title).setTextSize(26);status=label("");
 }
 private void load(){
  header("Task messages");button("Refresh",v->load());
  status.setText("Checking paired relay…");
  try{request(new JSONObject().put("op","list"));}catch(Exception e){status.setText("Unavailable");}
 }
 private void request(JSONObject body){
  int ticket=++generation;
  new Thread(()->{
   try{
    JSONObject result=new JSONObject(Vault.load(this).call("/thread",body));
    runOnUiThread(()->{
     if(ticket!=generation)return;
     if(body.optString("op").equals("list"))render(result.optJSONArray("items"));
     else if(result.optString("id").equals(body.optString("id"))&&result.optString("task").equals(body.optString("task")))load();
     else status.setText("Unconfirmed. Refresh messages.");
    });
   }catch(Exception e){runOnUiThread(()->{if(ticket==generation)status.setText("Unconfirmed. Refresh to check the relay and task status.");});}
  }).start();
 }
 private void render(JSONArray items){
  if(items==null){status.setText("Invalid response");return;}
  status.setText(items.length()==0?"No messages":"Select a pending question to reply.");
  Map<String,List<JSONObject>> threads=new LinkedHashMap<>();
  for(int i=items.length()-1;i>=0;i--){
   JSONObject item=items.optJSONObject(i);
   if(item!=null)threads.computeIfAbsent(item.optString("task"),k->new ArrayList<>()).add(item);
  }
  for(String task:threads.keySet()){
   label("Task • "+task).setTextSize(21);
   for(JSONObject item:threads.get(task)){
    label(item.optString("question"));
    if("pending".equals(item.optString("state")))button("Open question",v->open(item));
    else label("answered".equals(item.optString("state"))?"You • "+item.optString("text"):item.optString("state"));
   }
  }
 }
 void open(JSONObject item){
  header("Task • "+item.optString("task"));heard=null;
  label(item.optString("question"));
  button("Read question aloud",v->{
   stopAudio();
   int ticket=audioGeneration;
   TextToSpeech engine=new TextToSpeech(this,code->runOnUiThread(()->{
    if(ticket!=audioGeneration)return;
    if(speaker==null||code!=TextToSpeech.SUCCESS){status.setText("Offline voice unavailable");return;}
    android.speech.tts.Voice voice=speaker.getVoice();
    if(voice==null||voice.isNetworkConnectionRequired()){status.setText("Offline voice unavailable");return;}
    if(speaker.speak(item.optString("question"),TextToSpeech.QUEUE_FLUSH,null,"question")<0)status.setText("Speech unavailable");
   }));
   speaker=engine;
  });
  draft=new EditText(this);draft.setHint("Type or dictate your answer");draft.setSaveEnabled(false);
  draft.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);panel.addView(draft);
  button("Dictate on device",v->{
   if(checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
    requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO},71);
    status.setText("After granting permission, tap Dictate again.");return;
   }
   dictate();
  });
  button("Stop audio",v->{stopAudio();status.setText("Stopped");});
  button("Confirm and send reply",v->{
   String value=draft.getText().toString();
   if(value.trim().isEmpty()||value.length()>800||mic!=null){status.setText("Finish dictation and check your answer (1–800 characters).");return;}
   try{stopAudio();request(reply(item,value,heard));status.setText("Sending…");}catch(Exception ignored){status.setText("Could not send");}
  });
  button("Decline question",v->{try{stopAudio();request(key(item).put("op","decline"));}catch(Exception ignored){status.setText("Could not decline");}});
  button("Back to messages",v->load());
 }
 private static JSONObject key(JSONObject q)throws JSONException{
  return new JSONObject().put("task",q.getString("task")).put("id",q.getString("id"));
 }
 static JSONObject reply(JSONObject q,String value,String heard)throws JSONException{
  return key(q).put("op","answer").put("source",value.equals(heard)?"speech":"typed").put("text",value);
 }
 private void dictate(){
  stopAudio();
  if(Build.VERSION.SDK_INT<31||!SpeechRecognizer.isOnDeviceRecognitionAvailable(this)){
   status.setText("Offline dictation unavailable. Type your reply.");return;
  }
  try{
   SpeechRecognizer session=SpeechRecognizer.createOnDeviceSpeechRecognizer(this);mic=session;
   session.setRecognitionListener(new RecognitionListener(){
    public void onResults(Bundle b){
     if(mic!=session)return;
     ArrayList<String> words=b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
     stopAudio();
     if(words==null||words.isEmpty()){status.setText("No answer heard");return;}
     heard=words.get(0);draft.setText(heard);status.setText("Review your words before sending.");
    }
    public void onError(int e){if(mic==session){stopAudio();status.setText("No final transcript. Retry or type.");}}
    public void onReadyForSpeech(Bundle b){} public void onBeginningOfSpeech(){} public void onRmsChanged(float f){}
    public void onBufferReceived(byte[] b){} public void onEndOfSpeech(){} public void onPartialResults(Bundle b){} public void onEvent(int i,Bundle b){}
   });
   session.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
    .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true));
   status.setText("Listening on this device…");
  }catch(RuntimeException e){stopAudio();status.setText("Offline dictation unavailable");}
 }
}
