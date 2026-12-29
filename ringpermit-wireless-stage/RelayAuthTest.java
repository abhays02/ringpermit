package com.ringpermit.demo;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

public final class RelayAuthTest {
    private static final String ORIGIN = "https://ringpermit-private-stage.test.workers.dev";
    private static final String INVITE = "aB01".repeat(16);
    private static final String SECRET = "c".repeat(64);
    private static String lastAuthorization;

    public static void main(String[] args) throws Exception {
        // Observe real request headers at the URL connection boundary without contacting any host.
        URL.setURLStreamHandlerFactory(protocol -> "https".equals(protocol) ? new URLStreamHandler() {
            @Override protected URLConnection openConnection(URL url) {
                return openConnection(url, Proxy.NO_PROXY);
            }

            @Override protected URLConnection openConnection(URL url, Proxy proxy) {
                return new HttpURLConnection(url) {
                    @Override public void connect() {}
                    @Override public void disconnect() {}
                    @Override public boolean usingProxy() { return false; }
                    @Override public OutputStream getOutputStream() { return new ByteArrayOutputStream(); }

                    @Override public int getResponseCode() {
                        lastAuthorization = getRequestProperty("Authorization");
                        if ("/mobile/pair".equals(url.getPath())) {
                            return ("Bearer " + INVITE.toLowerCase(Locale.ROOT)).equals(lastAuthorization) ? 200 : 401;
                        }
                        return 200;
                    }

                    @Override public InputStream getInputStream() {
                        String body = "/mobile/pair".equals(url.getPath()) ? "{\"secret\":\"" + SECRET + "\"}" : "[]";
                        return new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8));
                    }
                };
            }
        } : null);

        // Both mixed-case and canonical invitations must pair with the lowercase-only server.
        for (String invite : new String[]{INVITE, INVITE.toLowerCase(Locale.ROOT)}) {
            if (!SECRET.equals(new Relay(ORIGIN, invite).pair())) throw new AssertionError("pair failed");
            if (!("Bearer " + INVITE.toLowerCase(Locale.ROOT)).equals(lastAuthorization))
                throw new AssertionError("noncanonical invitation header");
        }

        // Other credentials remain opaque outside pairing.
        new Relay(ORIGIN, INVITE).call("/requests", null);
        if (!("Bearer " + INVITE).equals(lastAuthorization))
            throw new AssertionError("non-pair credential changed");
        try {
            new Relay(ORIGIN, "g".repeat(64));
            throw new AssertionError("invalid hex accepted");
        } catch (IllegalArgumentException expected) {}
        System.out.println("PASS Android mixed-case invitation and unchanged non-pair authorization header");
    }
}
