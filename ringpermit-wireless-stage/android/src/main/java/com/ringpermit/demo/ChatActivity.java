package com.ringpermit.demo;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.*;
import org.json.*;
import java.io.IOException;

/** Native, paired chat. Never requests microphone permission or dials automatically. */
public final class ChatActivity extends Activity {
 private final Handler handler=new Handler(Looper.getMainLooper());
 private LinearLayout panel,messages;
 private ScrollView history;
 private TextView status,threadId;
 private EditText draft;
 private Button enable,disable,refresh,send,call,retry,discard,voice;
 private String conversation;
 private ChatDraft pending;
 private int generation,cursor;
 private long revision=-1;
 private boolean active,busy;
 private final Runnable poll=()->{if(active&&!busy&&conversation!=null)list();};
 private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
 protected void onCreate(Bundle b){
  super.onCreate(b);
  getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
  panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);
  panel.setPadding(dp(16),dp(24),dp(16),dp(12));setContentView(panel);
  TextView title=label(panel,"Agent chat");title.setTextSize(26);
  status=label(panel,"Checking private pairing…");
  threadId=label(panel,"");threadId.setTextSize(12);threadId.setTextIsSelectable(true);
  enable=button(panel,"Enable persistent chat",v->request("enable"));
  disable=button(panel,"Disable and delete chat",v->new AlertDialog.Builder(this)
   .setTitle("Delete persistent conversation?").setMessage("This removes its messages from the relay. Copies already read by an agent cannot be recalled.")
   .setNegativeButton("Cancel",null).setPositiveButton("Delete",(d,w)->request("disable")).show());
  refresh=button(panel,"Refresh messages",v->{if(conversation==null)request("status");else list();});
  history=new ScrollView(this);messages=new LinearLayout(this);messages.setOrientation(LinearLayout.VERTICAL);
  history.addView(messages);panel.addView(history,new LinearLayout.LayoutParams(-1,0,1));
  draft=new EditText(this);draft.setHint("Write a message (800 UTF-8 bytes max)");
  draft.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);
  draft.setMinLines(2);draft.setMaxLines(4);draft.setSaveEnabled(false);
  draft.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);panel.addView(draft);
  // Retain unsent content across activity recreation in memory only, never in saved instance state.
  Object retained=getLastNonConfigurationInstance();
  if(retained instanceof Retained){
   Retained r=(Retained)retained;pending=r.pending;draft.setText(r.draft);
  }
  send=button(panel,"Send message",v->submit("text",draft.getText().toString()));
  call=button(panel,"Ask agent to call",v->new AlertDialog.Builder(this)
   .setTitle("Request a call?").setMessage("This sends a chat request only. The agent must offer a separate call and you must accept.")
   .setNegativeButton("Cancel",null).setPositiveButton("Send request",(d,w)->submit("call_request","")).show());
  retry=button(panel,"Retry unconfirmed send",v->sendPending());
  discard=button(panel,"Discard pending retry",v->new AlertDialog.Builder(this)
   .setTitle("Discard retry?").setMessage("The previous send may already have reached the relay. This will not delete it.")
   .setNegativeButton("Cancel",null).setPositiveButton("Discard",(d,w)->{pending=null;controls();}).show());
  voice=button(panel,"Check for call",v->checkVoice());
  controls();
 }
 private static final class Retained {
  final ChatDraft pending;final String draft;
  Retained(ChatDraft p,String d){pending=p;draft=d;}
 }
 @Override public Object onRetainNonConfigurationInstance(){return new Retained(pending,draft.getText().toString());}
 private TextView label(LinearLayout parent,String text){
  TextView v=new TextView(this);v.setText(text);v.setTextSize(16);v.setPadding(0,dp(5),0,dp(5));parent.addView(v);return v;
 }
 private Button button(LinearLayout parent,String text,View.OnClickListener action){
  Button b=new Button(this);b.setText(text);b.setAllCaps(false);b.setOnClickListener(action);parent.addView(b);return b;
 }
 protected void onStart(){super.onStart();active=true;if(!busy)request("status");}
 protected void onStop(){
  active=false;generation++;handler.removeCallbacks(poll);
  messages.removeAllViews();cursor=0;conversation=null;revision=-1;threadId.setText("");controls();super.onStop();
 }
 private void controls(){
  boolean ready=active&&!busy&&conversation!=null;
  enable.setEnabled(active&&!busy&&conversation==null&&revision>=0);
  disable.setEnabled(ready);refresh.setEnabled(active&&!busy);draft.setEnabled(ready&&pending==null);
  send.setEnabled(ready&&pending==null);call.setEnabled(ready&&pending==null);
  retry.setEnabled(ready&&pending!=null&&conversation.equals(pending.conversation));
  discard.setEnabled(active&&!busy&&pending!=null);voice.setEnabled(active&&!busy);
 }
 private void schedule(long delay){handler.removeCallbacks(poll);if(active)handler.postDelayed(poll,delay);}
 private void submit(String kind,String text){
  if(conversation==null||pending!=null||busy)return;
  if(!ChatDraft.valid(kind,text)){status.setText("Check the message (1–800 UTF-8 bytes).");return;}
  pending=new ChatDraft(conversation,kind,text);sendPending();
 }
 private void sendPending(){
  if(pending==null||!pending.conversation.equals(conversation)||busy)return;
  try{exchange("/chat",pending.body());}catch(JSONException e){status.setText("Invalid message");}
 }
 private void request(String op){
  try{
   JSONObject command=new JSONObject().put("op",op);
   if("enable".equals(op)||"disable".equals(op)){
    if(revision<0)return;
    command.put("expected_revision",revision);
   }
   exchange("/chat",command);
  }catch(JSONException e){status.setText("Unavailable");}
 }
 private void list(){
  if(conversation==null||busy)return;
  try{exchange("/chat",new JSONObject().put("op","list").put("conversation_id",conversation).put("after",cursor).put("limit",50));}
  catch(JSONException e){status.setText("Unavailable");}
 }
 private void checkVoice(){try{exchange("/voice",new JSONObject().put("op","incoming"));}catch(JSONException e){status.setText("Unavailable");}}
 private void exchange(String path,JSONObject body){
  if(!active||busy)return;
  handler.removeCallbacks(poll);busy=true;int ticket=++generation;controls();
  if(!"list".equals(body.optString("op")))status.setText("Checking relay…");
  new Thread(()->{
   JSONObject result=null;
   try{Relay relay=Vault.load(this);
    if("/voice".equals(path)&&!AudioLabActivity.STAGE.equals(relay.origin))throw new IOException();
    result=new JSONObject(relay.call(path,body));
   }catch(Exception ignored){}
   final JSONObject reply=result;
   runOnUiThread(()->finish(ticket,path,body,reply));
  }).start();
 }
 private void accept(JSONObject message){
  if(pending!=null&&pending.matches(message)){
   if("text".equals(pending.kind))draft.setText("");
   pending=null;
  }
 }
 private void finish(int ticket,String path,JSONObject body,JSONObject answer){
  busy=false;
  if(!active||ticket!=generation){if(active)request("status");return;}
  try{
   if(answer==null)throw new IOException();
   String op=body.getString("op");
   if("/voice".equals(path)){
    String id=answer.optString("id","");
    if(id.matches("[a-f0-9-]{36}")&&hasWindowFocus()){
     startActivity(new Intent(this,AudioLabActivity.class).putExtra("voice",id));
    }else status.setText("No incoming call.");
    controls();schedule(15000);return;
   }
   switch(op){
    case "enable":case "disable":case "status":{
     boolean enabled=answer.getBoolean("enabled");
     revision=answer.getLong("revision");if(revision<0)throw new IOException();
     String id=enabled?answer.getString("conversation_id"):null;
     if(enabled&&!id.matches("[a-f0-9-]{36}"))throw new IOException();
     if(!enabled&&!answer.isNull("conversation_id"))throw new IOException();
     if(id==null||!id.equals(conversation)){messages.removeAllViews();cursor=0;}
     conversation=id;threadId.setText(enabled?"Conversation ID: "+id:"");
     if("disable".equals(op)){pending=null;draft.setText("");}
     status.setText(enabled?"Private conversation enabled.":"Chat is off. Enable to start a new conversation.");
     controls();if(enabled)list();return;
    }
    case "send":
     if(pending==null||!pending.matches(answer.getJSONObject("message")))throw new IOException();
     accept(answer.getJSONObject("message"));controls();list();return;
    case "list":{
     if(!body.getString("conversation_id").equals(answer.getString("conversation_id")))throw new IOException();
     JSONArray rows=answer.getJSONArray("items");
     int previous=cursor;
     if(rows.length()>50)throw new IOException();
     for(int i=0;i<rows.length();i++){
      JSONObject m=rows.getJSONObject(i);
      if(!conversation.equals(m.getString("conversation_id"))||m.getInt("seq")!=cursor+1)throw new IOException();
      String actor=m.getString("actor"),kind=m.getString("kind"),value=m.getString("text");
      if(!("human".equals(actor)||"agent".equals(actor))||!ChatDraft.valid(kind,value))throw new IOException();
      label(messages,("human".equals(actor)?"You":"Agent")+"  •  "+m.getInt("seq")).setTextColor(0xff315b70);
      TextView bubble=label(messages,"call_request".equals(kind)?"Call requested (not connected)":value);
      bubble.setTextIsSelectable(true);cursor++;accept(m);
     }
     if(answer.getInt("next_after")!=cursor)throw new IOException();
     boolean more=answer.getBoolean("has_more");
     if(more&&cursor==previous)throw new IOException();
     status.setText(pending!=null?"Send unconfirmed. Retry the same event or discard the retry.":(cursor==0?"No messages yet.":"Messages stored on relay."));
     controls();
     if(cursor!=previous)history.post(()->history.fullScroll(View.FOCUS_DOWN));
     schedule(more?250:15000);return;
    }
    default:throw new IOException();
   }
  }catch(Exception e){
   // A network failure may mean revocation. Hide cached transcript and require a fresh status check.
   messages.removeAllViews();cursor=0;conversation=null;revision=-1;threadId.setText("");
   status.setText(pending==null?"Unable to confirm pairing. Refresh.":"Send unconfirmed. Refresh before retry; draft retained.");
   controls();
  }
 }
}
