package com.ringpermit.demo;
import android.app.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import android.content.*;
import android.text.InputType;
import android.graphics.Color;
import java.util.concurrent.*;
import org.json.*;

public class MainActivity extends Activity {
    final Handler handler=new Handler(Looper.getMainLooper());
    final ExecutorService worker=Executors.newSingleThreadExecutor();
    LinearLayout panel;
    NotificationManager notifications;
    Relay session;
    boolean active,busy,review;
    final Runnable timer=()->sync(null,null);
    int dp(int v){return Math.round(v*getResources().getDisplayMetrics().density);}
    TextView label(String s,int size){
        TextView t=new TextView(this);
        t.setText(s); t.setTextSize(size); t.setTextColor(Color.rgb(18,57,50));
        t.setPadding(0,dp(10),0,dp(10)); panel.addView(t); return t;
    }
    Button button(String s, View.OnClickListener action){
        Button b=new Button(this); b.setText(s); b.setAllCaps(false);
        b.setOnClickListener(action); panel.addView(b); return b;
    }
    protected void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        notifications=getSystemService(NotificationManager.class);
        ScrollView scroll=new ScrollView(this);
        panel=new LinearLayout(this); panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(22),dp(44),dp(22),dp(48));
        scroll.addView(panel); setContentView(scroll);
        try{session=Vault.load(this);}catch(Exception e){login("Pair this device first.");}
    }
    protected void onResume(){super.onResume(); active=true; if(session!=null)sync(null,null);}
    protected void onPause(){active=false; handler.removeCallbacks(timer); super.onPause();}
    protected void onDestroy(){session=null; worker.shutdownNow(); super.onDestroy();}
    void login(String message){
        session=null;  notifications.cancelAll();
        handler.removeCallbacks(timer); panel.removeAllViews();
        label(message,18);
        button("Back to pairing",v->finish());
    }
    void sync(JSONObject item,String choice){
        if(busy||review||session==null||!active)return;
        busy=true; handler.removeCallbacks(timer);
        Relay current=session;
        worker.execute(()->{
            try{
                if(item!=null){current.decide(item,choice);notifications.cancel(item.getString("id"),4);}
                Relay.Inbox inbox=current.refresh();
                handler.post(()->{
                    busy=false;
                    if(session!=current)return;
                    show(inbox,choice);
                    if(active)handler.postDelayed(timer,10000);
                });
            }catch(Exception ex){
                handler.post(()->{
                    busy=false;
                    if(session==current)login(item==null?"Could not authenticate or reach staging.":"Outcome uncertain. Reconnect and check relay state before retrying.");
                });
            }
        });
    }
    void show(Relay.Inbox inbox,String choice){
        panel.removeAllViews(); label("Review requests",28);
        label("Paired  •  Checks every 10 seconds while open",15);
        if(choice!=null)label("Relay confirmed: "+("reject".equals(choice)?"rejected":"approved"),18);
        button("Back to setup",v->finish());
        if(inbox.items.isEmpty()){notifications.cancelAll();label("No pending requests",20);}
        for(JSONObject item:inbox.items){
            label(item.optString("title"),22);label(item.optString("description"),16);
            label("Expires (UTC) "+item.optString("expires_at")+"\n"+item.optString("id"),13);
            button("Reject",v->confirm(item,"reject"));
            button("Approve",v->confirm(item,"approve"));
        }
        if(active)for(JSONObject item:inbox.items) Wake.show(this,item);
        Intent open=getIntent();
        if(active && open.getData()!=null){
            String id=open.getData().getLastPathSegment(), action=open.getAction();
            setIntent(new Intent());
            for(JSONObject item:inbox.items){
                if(item.optString("id").equals(id) && Wake.CALLBACK.equals(item.optString("title"))
                   && ("approve".equals(action)||"reject".equals(action))){
                    confirm(item,action);
                    return;
                }
            }
        }
    }
    void confirm(JSONObject item,String action){
        if(busy||review)return;
        review=true; handler.removeCallbacks(timer);
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle(action.equals("approve")?"Approve this request?":"Reject this request?")
            .setMessage(item.optString("title")+"\n"+item.optString("description")+"\n"+item.optString("id"))
            .setNegativeButton("Cancel",null).setPositiveButton("Confirm "+action,(d,w)->{
                review=false; sync(item,action);
            }).create();
        dialog.setOnDismissListener(d->{review=false;if(!busy&&active)sync(null,null);});
        dialog.show();
    }
}
