import {spawn,execFileSync} from "node:child_process";
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,copyFileSync,rmSync} from "node:fs";
import path from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {createInterface} from "node:readline";
import assert from "node:assert/strict";
import {parsePolicy,review,sample} from "./swap.mjs";
const root=path.dirname(fileURLToPath(import.meta.url));
const bin=(s)=>path.join(root,"node_modules/.bin",s);
const work=mkdtempSync(path.join(tmpdir(),"rotaproof-"));
const pub=path.join(work,"publisher"),rec=path.join(work,"receiver");
const evidence=path.join(root,"evidence");
mkdirSync(pub);mkdirSync(rec);mkdirSync(path.join(pub,"managed"));
mkdirSync(path.join(rec,"audit"));mkdirSync(path.join(rec,"image"));mkdirSync(evidence,{recursive:true});
const env=(home)=>({PATH:process.env.PATH,HOME:home,TZ:"UTC",LANG:"C.UTF-8"});
function run(tool,args,home) {return execFileSync(bin(tool),args,{env:env(home),encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:60000})}
const json=(p)=>JSON.parse(readFileSync(p,"utf8"));
const save=(name,value)=>writeFileSync(path.join(evidence,name),JSON.stringify(value,null,2)+"\n");
let child;
try {
  const boxCfg=path.join(pub,"box.config.json");
  run("knolo-box",["init","--config",boxCfg,"--skills",path.join(root,"skills"),"--managed-skills",path.join(pub,"managed"),"--agent","rotaproof-publisher"],pub);
  run("knolo-box",["build","--config",boxCfg],pub);
  const out=path.join(pub,".knolo/box");
  const pins=json(path.join(out,"pins.json"));
  assert.deepEqual(Object.keys(pins.scopes),["skills"]);
  const pin=pins.scopes.skills;
  const image=path.join(rec,"image/skills.v5"),policy=path.join(rec,"image/policy.json");
  copyFileSync(path.join(out,"skills.v5"),image);
  copyFileSync(path.join(out,"policy.json"),policy);
  run("knolo",["verify",image],rec);
  const config=path.join(rec,"knolo-mcp.json");
  run("knolo",["mount","add","sha256:"+pin.sha256,"--path",image,"--policy",policy,"--config",config,"--id","skills","--agent","rotaproof-reviewer","--audit-dir",path.join(rec,"audit")],rec);
  child=spawn(bin("knolo-mcp"),["--config",config],{env:env(rec),stdio:["pipe","pipe","pipe"]});
  let stderr="";child.stderr.on("data",v=>stderr+=v);
  const pending=new Map();let serial=0;
  createInterface({input:child.stdout}).on("line",line=> {
    let val;try{val=JSON.parse(line)}catch{return}
    if(pending.has(val.id)){pending.get(val.id)(val);pending.delete(val.id)}
  });
  async function rpc(method,params) {
    const id=++serial;
    const value=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(Error("RPC timeout: "+method+" "+stderr))},20000);
      pending.set(id,x=>{clearTimeout(timer);resolve(x)});
      child.stdin.write(JSON.stringify({jsonrpc:"2.0",id,method,params})+"\n");
    });
    assert.ok(!value.error,JSON.stringify(value));
    assert.notEqual(value.result?.isError,true,JSON.stringify(value));
    return value.result;
  }
  await rpc("initialize",{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"rotaproof",version:"0.1.0"}});
  child.stdin.write(JSON.stringify({jsonrpc:"2.0",method:"notifications/initialized"})+"\n");
  const rules={};const receipts={};
  for(const key of ["consent","rest","qualification"]) {
    const q=await rpc("tools/call",{name:"knolo_search",arguments:{query:"swap-"+key+"-v1",imageIds:["skills"]}});
    const hit=q.structuredContent.hits.find(h=>h.excerpt.includes("swap-"+key+"-v1"));
    assert.ok(hit,JSON.stringify(q));
    const get=await rpc("tools/call",{name:"knolo_get",arguments:{imageId:hit.imageId,objectId:hit.objectId,stateRoot:hit.stateRoot}});
    const retrieved=get.structuredContent.content;
    const rule=parsePolicy(retrieved);
    assert.equal(rule.rule,key);rules[key]=rule;
    const audit=q.structuredContent.receipts[0].receiptId;
    const bundle=path.join(rec,key+".receipt.json");
    run("knolo",["receipt","export",audit,"--config",config,"--out",bundle,"--redact"],rec);
    const v=JSON.parse(run("knolo",["receipt","verify",bundle,"--pack",image],rec));
    const c=JSON.parse(run("knolo",["receipt","cite",bundle,"--pack",image],rec));
    assert.equal(v.ok,true,JSON.stringify(v));
    copyFileSync(bundle,path.join(evidence,key+".receipt.json"));
    save(key+".verify.json",v);save(key+".cite.json",c);
    receipts[key]={receiptId:audit,verified:true,sourceObject:hit.objectId};
  }
  const good=sample();
  const bad=sample();bad.shifts[2].start="2027-02-03T00:00:00Z";
  const stale=sample();stale.revision="r5";
  const cases={eligible:review(good,rules),restConflict:review(bad,rules),staleConsent:review(stale,rules)};
  assert.equal(cases.eligible.status,"READY_FOR_MANAGER_REVIEW");
  assert.ok(cases.restConflict.reasons.some(v=>v.includes("Insufficient rest")));
  assert.ok(cases.staleConsent.reasons.some(v=>v.includes("Stale proposal")));
  save("report.json",{rules,receipts,cases,meaning:"Receipt verifies the retrieved policy, not the truth of a roster or authority to publish changes."});
  save("pins.json",{sha256:pin.sha256,stateRoot:pin.stateRoot});
  copyFileSync(image,path.join(evidence,"skills.v5"));copyFileSync(policy,path.join(evidence,"policy.json"));
  const changed=path.join(rec,"tampered.v5");const bytes=readFileSync(image);bytes[bytes.length-1]^=1;writeFileSync(changed,bytes);
  let rejected=false;try{run("knolo",["receipt","verify",path.join(evidence,"rest.receipt.json"),"--pack",changed],rec)}catch{rejected=true}
  assert.equal(rejected,true,"Changed image should not verify");save("negative-check.json",{changedImageRejected:rejected});
  console.log(JSON.stringify({pin:{sha256:pin.sha256,stateRoot:pin.stateRoot},cases,verifiedReceipts:Object.keys(receipts),changedImageRejected:rejected},null,2));
} catch(e) {console.error(e.message,e.stderr?.toString()??"");process.exitCode=1;}
finally {child?.kill();rmSync(work,{force:true,recursive:true})}
