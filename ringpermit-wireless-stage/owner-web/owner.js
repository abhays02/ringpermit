import {initializeApp} from "firebase/app";
import {initializeAuth,inMemoryPersistence,browserPopupRedirectResolver,GoogleAuthProvider,signInWithPopup,signOut} from "firebase/auth";

const $=id=>document.getElementById(id);
const base="https://ringpermit-private-stage.shuklaabhay075.workers.dev";
const status=text=>{$("status").textContent=text};
let codeTimer;
const hide=()=>{clearTimeout(codeTimer);$("code").textContent="";$("clear").hidden=true};
const messages={
 invite:"Replace any pending code with a new one for my phone?",
 revoke:"Disconnect the current phone, cancel its sessions, pairing code and plugin consent?",
 enable:"Allow the separately authorized plugin to send completion alerts to my registered phone?",
 disable:"Block new plugin alerts? Already submitted messages cannot be recalled."
};
async function setup(){
 if(location.origin!=="https://ringpermit-owner.shuklaabhay075.workers.dev"||top!==self||location.search||location.hash||location.protocol!=="https:")throw Error();
 const res=await fetch("./config.json",{credentials:"omit",cache:"no-store",redirect:"error"});
 if(!res.ok)throw Error();
 const {apiKey,appId,origin}=await res.json();
 if(origin!==location.origin||!apiKey||!appId)throw Error();
 const auth=initializeAuth(initializeApp({apiKey,appId,projectId:"ringpermit-dev",authDomain:"ringpermit-dev.firebaseapp.com"}),
  {persistence:inMemoryPersistence});
 const provider=new GoogleAuthProvider();
 provider.setCustomParameters({prompt:"select_account"});
 let timer;
 const reset=async()=>{
  clearTimeout(timer);
  $("controls").hidden=true;
  $("account").textContent="";
  await signOut(auth);
  $("signin").disabled=false;
 };
 $("clear").onclick=hide;
 $("cancel").onclick=()=>{status("Signed out.");void reset()};
 $("signin").disabled=false;
 $("signin").onclick=async()=>{
  hide();status("");$("signin").disabled=true;
  try{
   const {user}=await signInWithPopup(auth,provider,browserPopupRedirectResolver);
   $("account").textContent="Signed in as "+user.email;
   $("controls").hidden=false;
   timer=setTimeout(()=>{status("Sign in again.");void reset()},110000);
  }catch{status("Sign-in did not complete.");await reset()}
 };
 for(const button of document.querySelectorAll("[data-action]"))button.onclick=async()=>{
  const action=button.dataset.action;
  if(!auth.currentUser||!confirm(messages[action]))return;
  clearTimeout(timer);$("controls").hidden=true;
  try{
   const token=await auth.currentUser.getIdToken();
   const result=await fetch(base+"/human/device",{method:"POST",credentials:"omit",cache:"no-store",redirect:"error",
    headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","X-RingPermit-Confirm":"device"},
    body:JSON.stringify({action,confirmed:true})});
   const data=await result.json();
   if(!result.ok){
    status(data.error==="revoke_first"?"A phone is already paired.":data.error==="unregistered"?"Register your phone first.":
     result.status===429?"Too many attempts. Wait a minute.":"Action refused. Check setup and sign in again.");
   }else if(action==="invite"&&/^[0-9a-f]{64}$/.test(data.code)){
    status("Enter this code once in RingPermit within five minutes. Worker URL "+base);
    $("code").textContent=data.code;$("clear").hidden=false;
    codeTimer=setTimeout(hide,300000);
   }else status("Action confirmed.");
  }catch{status("Result unknown. Check your phone before retrying.")}
  finally{
   await reset();
  }
 };
 addEventListener("pagehide",()=>{hide();void reset()});
}
setup().catch(()=>status("Owner sign-in is unavailable."));
