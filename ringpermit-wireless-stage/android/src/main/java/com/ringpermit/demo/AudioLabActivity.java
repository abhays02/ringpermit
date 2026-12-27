package com.ringpermit.demo;

import android.app.*;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import static android.Manifest.permission.RECORD_AUDIO;

/** Non-exported, single-use local test. Never reachable from a push action. */
public final class AudioLabActivity extends Activity {
    static final String ORIGIN = "https://audio.invalid";
    static final int AUTH = 41, MIC = 42;
    enum Phase { IDLE, AUTHENTICATING, PERMISSION, READY, ACTIVE, ENDED }
    Phase phase = Phase.IDLE;
    private final Handler timer = new Handler(Looper.getMainLooper());
    private long deadline;
    private boolean resumed, granted;
    private WebView view;
    private LinearLayout panel;
    Button answer;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(32,64,32,32);
        setContentView(panel);
        TextView info = new TextView(this);
        info.setText("Local WebRTC test • 30 seconds maximum\nAnswer to unlock and use your microphone. You will hear a quiet tone. Audio stays on this device. No person is connected.");
        panel.addView(info);
        answer = new Button(this);
        answer.setText("Answer local test");
        answer.setFilterTouchesWhenObscured(true);
        answer.setOnClickListener(v -> accept());
        panel.addView(answer);
        Button hang = new Button(this);
        hang.setText("Hang up");
        hang.setOnClickListener(v -> end());
        panel.addView(hang);
    }

    private void accept() {
        if (!resumed || phase != Phase.IDLE || !hasWindowFocus()) return;
        answer.setEnabled(false);
        KeyguardManager lock = getSystemService(KeyguardManager.class);
        Intent auth = lock.createConfirmDeviceCredentialIntent("RingPermit audio test","Allow one local microphone session");
        if (auth == null || lock.isDeviceLocked()) { end(); return; }
        deadline = SystemClock.elapsedRealtime()+60000;
        timer.postDelayed(this::end,60000);
        phase = Phase.AUTHENTICATING;
        try { startActivityForResult(auth, AUTH); } catch (RuntimeException failure) { end(); }
    }

    @Override protected void onActivityResult(int code,int result,Intent data) {
        super.onActivityResult(code,result,data);
        if (phase != Phase.AUTHENTICATING || code != AUTH || result != RESULT_OK || expired()) {
            end(); return;
        }
        if (!permitted()) {
            phase = Phase.PERMISSION;
            requestPermissions(new String[]{RECORD_AUDIO},MIC);
        } else ready();
    }

    @Override public void onRequestPermissionsResult(int code,String[] names,int[] results) {
        super.onRequestPermissionsResult(code,names,results);
        if (phase != Phase.PERMISSION || code != MIC || results.length != 1 ||
                results[0] != PackageManager.PERMISSION_GRANTED || !permitted()) { end(); return; }
        ready();
    }

    private boolean expired() { return SystemClock.elapsedRealtime() >= deadline; }
    private boolean permitted() { return checkSelfPermission(RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED; }
    private void ready() { phase=Phase.READY; beginIfVisible(); }
    @Override protected void onResume() { super.onResume(); resumed=true; beginIfVisible(); }
    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) beginIfVisible();
        else if (phase==Phase.ACTIVE) end();
    }
    private boolean allowed() {
        return resumed && hasWindowFocus() && permitted() && !expired() &&
            !getSystemService(KeyguardManager.class).isDeviceLocked();
    }
    private void beginIfVisible() {
        if (phase!=Phase.READY || !resumed || !hasWindowFocus()) return;
        if (!allowed()) { end(); return; }
        phase=Phase.ACTIVE;
        timer.postDelayed(this::end,30000);
        try (InputStream in=getAssets().open("audio.html")) {
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            byte[] block=new byte[4096];
            for (int n; (n=in.read(block))!=-1;) bytes.write(block,0,n);
            String html=new String(bytes.toByteArray(),StandardCharsets.UTF_8);
            view=new WebView(this);
            panel.addView(view);
            WebSettings settings=view.getSettings();
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setBlockNetworkLoads(true);
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setJavaScriptEnabled(true);
            view.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){return true;}
                @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail detail){
                    end(); return true;
                }
            });
            view.setWebChromeClient(new WebChromeClient() {
                @Override public void onPermissionRequest(PermissionRequest req) {
                    if (!granted && phase==Phase.ACTIVE && allowed() &&
                        ORIGIN.equals(req.getOrigin().toString()) &&
                        Arrays.equals(req.getResources(),new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE})) {
                        granted=true;
                        req.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    } else { req.deny(); timer.post(AudioLabActivity.this::end); }
                }
                @Override public void onReceivedTitle(WebView v,String title) {
                    if ("ended".equals(title)) timer.post(AudioLabActivity.this::end);
                }
            });
            view.loadDataWithBaseURL(ORIGIN+"/",html,"text/html","UTF-8",null);
            monitor();
        } catch (RuntimeException | IOException failure) { end(); }
    }
    private void monitor() {
        if (phase!=Phase.ACTIVE) return;
        if (!allowed()) end();
        else timer.postDelayed(this::monitor,250);
    }
    @Override protected void onPause() {
        resumed=false;
        if (phase==Phase.ACTIVE || phase==Phase.READY) end();
        super.onPause();
    }
    void end() {
        if (phase==Phase.ENDED) return;
        phase=Phase.ENDED;
        timer.removeCallbacksAndMessages(null);
        if (view!=null) {
            panel.removeView(view);
            view.destroy();
            view=null;
        }
        finish();
    }
    @Override protected void onDestroy() { end(); super.onDestroy(); }
}
