package com.ringpermit.demo;
import android.app.*;
import android.os.*;
import android.content.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import com.google.firebase.messaging.FirebaseMessaging;
public class WirelessActivity extends Activity {
 LinearLayout panel;
 TextView status;
 Button register,choose;
 String key;
 int dp(int n){return Math.round(getResources().getDisplayMetrics().density*n);}
 TextView text(String s,int size){
   TextView t=new TextView(this); t.setText(s); t.setTextSize(size); t.setTextColor(0xff133e35);
   t.setPadding(0,dp(10),0,dp(10)); panel.addView(t);return t;
 }
 Button button(String label,View.OnClickListener action){
   Button b=new Button(this);b.setText(label);b.setAllCaps(false);b.setOnClickListener(action);panel.addView(b);return b;
 }
 protected void onCreate(Bundle state){
   super.onCreate(state);
   getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
   ScrollView sc=new ScrollView(this); panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);
   panel.setPadding(dp(22),dp(48),dp(22),dp(48));sc.addView(panel);setContentView(sc);
   text("RingPermit",32);
   text("PRIVATE STAGING   /   HTTPS",14);
   String server=Vault.prefs(this).getString("url",null);
   key=getSharedPreferences("push",MODE_PRIVATE).getString("client",null);
   status=text(server==null?"Pair with your own staging Worker. Use a five-minute invitation from its owner.":"Paired with "+server,16);
   if(server==null){
     EditText url=new EditText(this);url.setHint("https://ringpermit-private-stage.…workers.dev");url.setSingleLine();panel.addView(url);
     EditText code=new EditText(this);code.setHint("One-time pairing code");code.setInputType(129);code.setSaveEnabled(false);code.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);panel.addView(code);
     button("Pair this phone",v->{
       String host=url.getText().toString().trim(),invite=code.getText().toString().trim();
       code.setText("");v.setEnabled(false);
       new Thread(()->{
         try{Relay r=new Relay(host,invite);String secret=r.pair();Vault.save(this,host,secret);runOnUiThread(this::recreate);}
         catch(Exception e){runOnUiThread(()->{v.setEnabled(true);status.setText("Pairing failed. Check the staging URL and request a fresh invite. Revoke any stale pairing first.");});}
       }).start();
     });return;
   }
   button("Persistent agent chat",v->startActivity(new Intent(this,ChatActivity.class)));
   button("Task messages and replies",v->startActivity(new Intent(this,ThreadActivity.class)));
   button("Check for voice call",v->{
     v.setEnabled(false);
     new Thread(()->{
       try {
         Relay relay=Vault.load(this);
         if(!relay.origin.equals(AudioLabActivity.STAGE))throw new IOException();
         String result=relay.call("/voice",new org.json.JSONObject().put("op","incoming"));
         String id=new org.json.JSONObject(result).optString("id","");
         runOnUiThread(()->{
           v.setEnabled(true);
           if(!id.matches("[a-f0-9-]{36}"))status.setText("No incoming call.");
           else if(hasWindowFocus())startActivity(new Intent(this,AudioLabActivity.class).putExtra("voice",id));
         });
       } catch(Exception e){
         runOnUiThread(()->{v.setEnabled(true);status.setText("Voice service unavailable.");});
       }
     }).start();
   });
   button("Local audio test (no caller)",v->startActivity(new Intent(this,AudioLabActivity.class)));
   button("Review pending requests",v->{
     if(Build.VERSION.SDK_INT>=33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=android.content.pm.PackageManager.PERMISSION_GRANTED)
       requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},8);
     else startActivity(new Intent(this,MainActivity.class));
   });
   text("Leave review open for 10-second checks. To wake the phone in the background, import the Android client file and enable Firebase alerts.",16);
   choose=button("Choose Firebase Android file",v->startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),7));
   register=button("Enable background alerts",v->{
     if(Build.VERSION.SDK_INT>=33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=android.content.pm.PackageManager.PERMISSION_GRANTED)
       requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},9);
     else connect();
   });
   register.setEnabled(key!=null);
   button("Revoke this phone",v->new AlertDialog.Builder(this).setTitle("Remove this pairing?").setNegativeButton("Cancel",null)
    .setPositiveButton("Revoke",(dialog,w)->new Thread(()->{
      try{Vault.load(this).unlink();forget();}
      catch(Exception e){runOnUiThread(()->status.setText("Could not confirm revocation. Revoke from the owner account, then forget locally."));}
    }).start()).show());
   button("Forget locally",v->new AlertDialog.Builder(this).setTitle("Only clear this phone?").setMessage("Revoke separately on the Worker.").setNegativeButton("Cancel",null).setPositiveButton("Forget",(d,w)->forget()).show());
 }
 void forget(){
   Vault.prefs(this).edit().clear().apply();
   getSystemService(NotificationManager.class).cancelAll();
   runOnUiThread(this::recreate);
 }
 protected void onActivityResult(int req,int result,Intent data){
   super.onActivityResult(req,result,data);
   if(req!=7||result!=RESULT_OK||data==null||data.getData()==null)return;
   android.net.Uri uri=data.getData();
   if(!"content".equals(uri.getScheme()))return;
   register.setEnabled(false);key=null;
   status.setText("Checking client settings…");
   new Thread(()->{
     try(InputStream in=getContentResolver().openInputStream(uri); ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
       byte[] b=new byte[4096]; int n;
       while((n=in.read(b))!=-1){if(bytes.size()+n>262144)throw new IOException();bytes.write(b,0,n);}
       String parsed=Client.parse(bytes.toString("UTF-8"));
       runOnUiThread(()->{key=parsed;register.setEnabled(true);status.setText("Matched ringpermit-dev • com.ringpermit.demo");});
     }catch(Exception e){runOnUiThread(()->status.setText("File rejected. Select the Android client file for ringpermit-dev."));}
   }).start();
 }
 public void onRequestPermissionsResult(int req,String[] names,int[] results){
   super.onRequestPermissionsResult(req,names,results);
   if(req==8){startActivity(new Intent(this,MainActivity.class));return;}
   if(req==9&&results.length==1&&results[0]==0)connect();
   else status.setText("Allow notifications in Android Settings to continue.");
 }
 void connect(){
   if(key==null||!getSystemService(NotificationManager.class).areNotificationsEnabled()){
     status.setText("Check the imported file and Android notification settings.");return;
   }
   register.setEnabled(false);status.setText("Registering with Firebase…");
   getSharedPreferences("push",MODE_PRIVATE).edit().putString("client",key).apply();
   ((PushApp)getApplication()).start(key);
   FirebaseMessaging fcm=FirebaseMessaging.getInstance();
   fcm.setAutoInitEnabled(true);
   fcm.getToken().addOnCompleteListener(this,t->{
     register.setEnabled(true);
     if(!t.isSuccessful()){status.setText("Registration failed. Check connectivity, Google Play services and Firebase key restrictions.");return;}
     new Thread(()->{
       try{
         boolean sender=Vault.load(this).push(t.getResult());
         Vault.prefs(this).edit().putBoolean("alerts",true).apply();
         runOnUiThread(()->status.setText(sender?"Device registered. Send a staging request to test delivery.":"Device registered. Worker still needs FCM sender access."));
       }catch(Exception e){runOnUiThread(()->status.setText("Registration failed at staging. Check your pairing."));}
     }).start();
   });
 }
}
