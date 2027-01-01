"""Compile the exact draft receipt class using a JDK and org.json jar; no Android runtime."""
from pathlib import Path
import os, subprocess, tempfile, xml.etree.ElementTree as ET

root = Path(__file__).resolve().parent
source = root / "src/main/java/com/ringpermit/demo"
jar = os.environ["JSON_JAR"]
java = str(Path(os.environ["JAVA_HOME"]) / "bin/java")
javac = str(Path(os.environ["JAVA_HOME"]) / "bin/javac")
with tempfile.TemporaryDirectory() as d:
    test = Path(d) / "ChatDraftCheck.java"
    test.write_text("""
package com.ringpermit.demo;
import org.json.JSONObject;
public final class ChatDraftCheck {
 public static void main(String[] args)throws Exception{
  ChatDraft d=new ChatDraft("a-b","text","hello");
  JSONObject body=d.body();
  if(!body.getString("client_event_id").equals(d.body().getString("client_event_id")))throw new AssertionError("retry id changed");
  JSONObject message=body.put("actor","human").put("seq",1).put("created_at",1000L);
  if(!d.matches(message))throw new AssertionError("correct receipt rejected");
  if(d.matches(message.put("actor","agent")))throw new AssertionError("wrong actor accepted");
  if(d.matches(message.put("actor","human").put("text","wrong")))throw new AssertionError("wrong text accepted");
  if(d.matches(message.put("text","hello").put("conversation_id","other")))throw new AssertionError("wrong thread accepted");
  if(ChatDraft.valid("text","")||ChatDraft.valid("text","é".repeat(401))||ChatDraft.valid("call_request","555"))throw new AssertionError("unsafe draft accepted");
  if(!ChatDraft.valid("text","hello")||!ChatDraft.valid("call_request",""))throw new AssertionError("valid draft rejected");
 }
}
""", encoding="utf-8")
    subprocess.run([javac,"-cp",jar,"-d",d,str(source/"ChatDraft.java"),str(test)],check=True)
    subprocess.run([java,"-cp",d+os.pathsep+jar,"com.ringpermit.demo.ChatDraftCheck"],check=True)
manifest = ET.parse(root/"src/main/AndroidManifest.xml")
a = "{http://schemas.android.com/apk/res/android}"
entry = next(e for e in manifest.findall(".//activity") if e.get(a+"name") == ".ChatActivity")
assert entry.get(a+"exported") == "false" and entry.get(a+"excludeFromRecents") == "true"
assert "ChatActivity.class" in (source/"WirelessActivity.java").read_text()
print("PASS draft validation, retry identity, receipt matching and private entry wiring")
