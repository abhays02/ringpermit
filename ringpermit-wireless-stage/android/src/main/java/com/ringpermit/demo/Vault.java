package com.ringpermit.demo;
import android.content.*;
import android.security.keystore.*;
import android.util.Base64;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import java.security.KeyStore;
final class Vault {
 static SharedPreferences prefs(Context c){return c.getSharedPreferences("device4",0);}
 static SecretKey key()throws Exception{
  KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
  if(ks.containsAlias("rp4"))return (SecretKey)ks.getKey("rp4",null);
  KeyGenerator g=KeyGenerator.getInstance("AES","AndroidKeyStore");
  g.init(new KeyGenParameterSpec.Builder("rp4",KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
  return g.generateKey();
 }
 static void save(Context c,String url,String secret)throws Exception{
  Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());
  cipher.updateAAD(url.getBytes("UTF-8"));
  String data=Base64.encodeToString(cipher.doFinal(secret.getBytes("UTF-8")),2);
  if(!prefs(c).edit().putString("url",url).putString("iv",Base64.encodeToString(cipher.getIV(),2)).putString("data",data).commit())throw new java.io.IOException();
 }
 static Relay load(Context c)throws Exception{
  SharedPreferences p=prefs(c);String url=p.getString("url",null);
  if(url==null)throw new IllegalStateException();
  Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
  cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(p.getString("iv",""),2)));
  cipher.updateAAD(url.getBytes("UTF-8"));
  return new Relay(url,new String(cipher.doFinal(Base64.decode(p.getString("data",""),2)),"UTF-8"));
 }
}
