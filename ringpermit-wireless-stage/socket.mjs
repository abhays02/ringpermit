import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const cfg=convertV4MiniflareOptions({name:'private-test',modules:true,scriptPath:'.test-dist/index.mjs',compatibilityDate:'2025-10-01',host:'127.0.0.1',port:Number(process.env.TESTPORT),durableObjects:{RELAY:{className:'RingPermitStore',useSQLite:true}},bindings:{RINGPERMIT_AGENT_TOKEN:process.env.AGENT,RINGPERMIT_OWNER_TOKEN:process.env.OWNER}});
cfg.telemetry={enabled:false};
const mf=new Miniflare(cfg);
await mf.ready; (await import("node:fs")).writeFileSync(process.env.FLAG,"ok");
process.on('SIGTERM',async()=>{await mf.dispose();process.exit()});
