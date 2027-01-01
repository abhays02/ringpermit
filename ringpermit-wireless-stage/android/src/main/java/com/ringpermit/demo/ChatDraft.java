package com.ringpermit.demo;

import org.json.JSONObject;
import org.json.JSONException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** A plain-text, locally held event; retries never mint a second event ID. */
final class ChatDraft {
 final String conversation,kind,text,event=UUID.randomUUID().toString();
 ChatDraft(String conversation,String kind,String text){
  if(!valid(kind,text))throw new IllegalArgumentException("invalid message");
  this.conversation=conversation;this.kind=kind;this.text=text;
 }
 static boolean valid(String kind,String text){
  if("call_request".equals(kind))return "".equals(text);
  if(!"text".equals(kind)||text==null||text.codePoints().allMatch(c->Character.isWhitespace(c)||Character.isSpaceChar(c)||c==0xFEFF)||text.getBytes(StandardCharsets.UTF_8).length>800)return false;
  for(int i=0;i<text.length();i++){
   char c=text.charAt(i);
   if((c<32&&c!='\n'&&c!='\t')||c==127)return false;
   if(Character.isHighSurrogate(c)){
    if(i+1>=text.length()||!Character.isLowSurrogate(text.charAt(++i)))return false;
   }else if(Character.isLowSurrogate(c))return false;
  }
  return true;
 }
 JSONObject body()throws JSONException{
  return new JSONObject().put("op","send").put("conversation_id",conversation)
   .put("client_event_id",event).put("kind",kind).put("text",text);
 }
 boolean matches(JSONObject m){
  return m!=null&&conversation.equals(m.optString("conversation_id"))&&event.equals(m.optString("client_event_id"))
    &&"human".equals(m.optString("actor"))&&kind.equals(m.optString("kind"))
    &&text.equals(m.optString("text"))&&m.optInt("seq")>0&&m.optInt("seq")<=1000&&m.optLong("created_at")>0;
 }
}
