import {build} from "esbuild";
import {copyFile,mkdir,readdir,writeFile} from "node:fs/promises";
const {CF_PAGES_BRANCH,OWNER_ORIGIN:origin,FIREBASE_WEB_API_KEY:apiKey,FIREBASE_WEB_APP_ID:appId}=process.env;
if(CF_PAGES_BRANCH!=="pages/owner")throw Error("Production branch required");
if(!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pages\.dev$/.test(origin??""))
 throw Error("Canonical Pages origin required");
if(!/^AIza[\w-]{35}$/.test(apiKey??"")||!/^1:\d+:web:[a-f0-9]+$/.test(appId??""))
 throw Error("Firebase web app fields required");
await mkdir("dist",{recursive:true});
const files=["index.html","owner.css","owner.js","config.json","_headers","404.html"];
if((await readdir("dist",{withFileTypes:true})).some(f=>!f.isFile()||!files.includes(f.name)))
 throw Error("Unexpected output file");
await build({entryPoints:["owner.js"],bundle:true,minify:true,outfile:"dist/owner.js"});
for(const name of ["index.html","owner.css","_headers"])await copyFile(name,"dist/"+name);
await writeFile("dist/404.html","<!doctype html><title>Not found</title>Not found");
await writeFile("dist/config.json",JSON.stringify({origin,apiKey,appId}));
