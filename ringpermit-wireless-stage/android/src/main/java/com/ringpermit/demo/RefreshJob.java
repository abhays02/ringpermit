package com.ringpermit.demo;

import android.app.job.*;
import android.content.*;
import android.os.*;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONObject;

/** The push is an untrusted hint. Fetch the matching pending item before alerting. */
public final class RefreshJob extends JobService {
    private final ConcurrentHashMap<Integer,Thread> running=new ConcurrentHashMap<>();

    static void schedule(Context context,String id){schedule(context,id,0);}
    static void schedule(Context context,String id,long expiry){
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        int key=id.hashCode() & Integer.MAX_VALUE;
        PersistableBundle extras=new PersistableBundle();
        extras.putString("request",id);
        extras.putLong("voiceExpiry",expiry);
        extras.putLong("created",System.currentTimeMillis());
        JobInfo.Builder job=new JobInfo.Builder(key,new ComponentName(context,RefreshJob.class))
            .setExtras(extras).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
        try {
            if(scheduler.getPendingJob(key)!=null)return;
            if(Build.VERSION.SDK_INT>=31 && scheduler.schedule(job.setExpedited(true).build())==JobScheduler.RESULT_SUCCESS)return;
        } catch(IllegalStateException ignored){}
        if(Build.VERSION.SDK_INT>=31)job.setExpedited(false);
        try {scheduler.schedule(job.setMinimumLatency(0).build());}
        catch(IllegalStateException ignored){} // Foreground review remains available.
    }

    @Override public boolean onStartJob(JobParameters params){
        String id=params.getExtras().getString("request");
        if(id==null || !Vault.prefs(this).getBoolean("alerts",false))return false;
        Thread worker=new Thread(()->{
            boolean retry=false;
            try {
                long expiry=params.getExtras().getLong("voiceExpiry",0);
                if(expiry!=0){
                    if(expiry<=System.currentTimeMillis())return;
                    Relay r=Vault.load(this);
                    if(!AudioLabActivity.STAGE.equals(r.origin))return;
                    JSONObject live=new JSONObject(r.call("/voice",new JSONObject().put("op","incoming")));
                    if(!Thread.currentThread().isInterrupted())Wake.showVoice(this,id,expiry,live);
                    return;
                }
                for(JSONObject item:Vault.load(this).refresh().items){
                    if(Thread.currentThread().isInterrupted())break;
                    if(id.equals(item.getString("id")) && Vault.prefs(this).getBoolean("alerts",false))
                        Wake.show(this,item);
                }
            } catch(Exception ignored){
                retry=System.currentTimeMillis()-params.getExtras().getLong("created")<30000;
            } finally {
                if(running.remove(params.getJobId(),Thread.currentThread()))jobFinished(params,retry);
            }
        });
        running.put(params.getJobId(),worker);
        worker.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params){
        Thread worker=running.remove(params.getJobId());
        if(worker!=null)worker.interrupt();
        return false;
    }
}
