import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli=fileURLToPath(new URL('../scripts/thumbnail.mjs',import.meta.url));
const write=(file,data)=>fs.writeFileSync(file,JSON.stringify(data));
const read=file=>JSON.parse(fs.readFileSync(file));
const checks={subjects:[{id:'hero',requireVisible:true}]};
const scene={format:34,project:{video_width:800,video_height:600,view_main_camera:'camera'},
  timelines:[
    {id:'camera',type:'camera',keyframes:{0:{CAM_FOV:45}}},
    {id:'hero',type:'surface',keyframes:{0:{POS_Y:30}}},
    {id:'bank',type:'block',temp:'bank',keyframes:{0:{POS_X:80,POS_Y:30}}}
  ],templates:[{id:'bank',block:{name:'stone',repeat_enable:true,repeat:[2,1,2]}}],resources:[]};
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mine-phase3-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=name=>path.join(dir,name);
  write(file('Scene.miproject'),scene);
  return file;
}
function decode(code,out,err){return {code,data:JSON.parse(out||err)};}
function run(...args){
  const r=spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
  return decode(r.status,r.stdout,r.stderr);
}
async function asyncRun(...args){
  const child=spawn(process.execPath,[cli,...args],{windowsHide:true});
  let out='',err='';
  child.stdout.on('data',chunk=>out+=chunk);
  child.stderr.on('data',chunk=>err+=chunk);
  return new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('close',code=>resolve(decode(code,out,err)));
  });
}
async function bridge(t,opened){
  const calls=[];
  const server=net.createServer(socket=>socket.once('data',data=>{
    const {cmd,args}=JSON.parse(String(data));
    calls.push(cmd);
    if(cmd==='project_open')opened?.(read(args.path));
    socket.end(JSON.stringify(cmd==='get_status'?{id:1,ok:true,result:{window_state:'ready'}}:
      {id:1,ok:false,error:{message:'Stopped by test bridge'}})+'\n');
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  return {calls,port:server.address().port};
}

test('terrain, camera and subject revisions require a nonempty preflight before writing',t=>{
  const f=fixture(t);
  for(const id of ['bank','camera','hero']){
    for(const preflight of [undefined,{subjects:[]}]){
      write(f('edit.json'),{schema:1,operations:[{op:'transform',id,position:[0,20,0]}],preflight});
      const result=run('revise',f('Scene.miproject'),f('edit.json'),f('output.miproject'));
      assert.equal(result.code,1);
      assert.match(result.data.error,/preflight/i);
      assert.equal(fs.existsSync(f('output.miproject')),false);
    }
  }
  write(f('edit.json'),{schema:1,operations:[{op:'transform',id:'hero',position:[0,25,0]}],preflight:checks});
  assert.equal(run('revise',f('Scene.miproject'),f('edit.json'),f('output.miproject')).data.preflight.ok,true);
});

test('legacy spatial patch and camera placement alias enforce the same gate',t=>{
  const f=fixture(t);
  for(const values of [{POS_X:1},{CAM_FOV:60}]){
    write(f('edit.json'),{schema:1,objects:[{id:'camera',values}]});
    assert.match(run('patch',f('Scene.miproject'),f('edit.json'),f('output.miproject')).data.error??'',/preflight/i);
  }
  write(f('edit.json'),{position:[0,0,30]});
  assert.match(run('place-camera',f('Scene.miproject'),'hero',f('edit.json'),f('output.miproject')).data.error??'',/preflight/i);
  assert.equal(fs.existsSync(f('output.miproject')),false);
});

test('render requires checks and rejects a nonzero frame before contacting the bridge',async t=>{
  const f=fixture(t), listener=await bridge(t);
  for(const options of [{port:listener.port},{preflight:checks,frame:24,port:listener.port}]){
    write(f('options.json'),options);
    const result=await asyncRun('render',f('Scene.miproject'),f('frame.png'),f('options.json'));
    assert.equal(result.code,1);
    assert.match(result.data.error,/preflight|frame 0/i);
    assert.deepEqual(listener.calls,[]);
  }
  write(f('edit.json'),{schema:1,operations:[{op:'transform',id:'hero',position:[0,25,0]}],
    preflight:checks,render:{frame:24,port:listener.port}});
  const revision=await asyncRun('revise',f('Scene.miproject'),f('edit.json'),f('output.miproject'),f('frame.png'));
  assert.match(revision.data.error,/frame 0/i);
  assert.equal(fs.existsSync(f('output.miproject')),false);
  assert.deepEqual(listener.calls,[]);
});

test('frame-zero render reruns a matching receipt and rejects an edited project with a stale receipt',async t=>{
  const f=fixture(t);
  let opened;
  const listener=await bridge(t,p=>opened=p);
  write(f('edit.json'),{schema:1,operations:[{op:'transform',id:'hero',position:[0,25,0]}],preflight:checks,
    render:{supersampling:2}});
  const revised=f('output.miproject');
  assert.equal(run('revise',f('Scene.miproject'),f('edit.json'),revised).code,0);
  write(f('options.json'),{port:listener.port});
  const inherited=await asyncRun('render',revised,f('frame.png'),f('options.json'));
  assert.match(inherited.data.error,/Stopped by test bridge/);
  assert.equal(opened.project.video_width,1600);
  assert.deepEqual(listener.calls,['get_status','project_open']);
  listener.calls.length=0;
  const modified=read(revised);
  modified.timelines.find(t=>t.id==='hero').keyframes[0].POS_Y=-3;
  write(revised,modified);
  const rejected=await asyncRun('render',revised,f('frame.png'),f('options.json'));
  assert.match(rejected.data.error,/matching revision receipt/i);
  assert.deepEqual(listener.calls,[]);
});

test('imported cache tracks region bytes and a legacy or changed project opens with a fresh cache key',async t=>{
  const f=fixture(t);
  fs.mkdirSync(f('region'));
  const region=f('region/r.0.0.mca'),stamp=new Date('2026-12-15T00:00:00Z');
  function regionBytes(value){
    const bytes=Buffer.alloc(12288);
    bytes[4100]=value;
    fs.writeFileSync(region,bytes);
    fs.utimesSync(region,stamp,stamp);
  }
  regionBytes(1);
  write(f('manifest.json'),{name:'Cache fixture',objects:[],world:{
    region:'region',from:[0,60,0],to:[2,64,3],position:[1000,1000,0]
  }});
  const first=run('build',f('manifest.json'),f('World.miproject'));
  assert.equal(first.code,0,JSON.stringify(first.data));
  const saved=read(f('World.miproject')),resource=saved.resources.find(r=>r.type==='fromworld');
  const firstName=resource.filename;
  fs.writeFileSync(f(first.data.terrainCache),'old cache');
  regionBytes(2);
  const second=run('build',f('manifest.json'),f('World.miproject'));
  assert.equal(second.data.cacheHit,false);
  const currentName=read(f('World.miproject')).resources.find(r=>r.type==='fromworld').filename;
  assert.notEqual(currentName,firstName);
  let opened;
  const listener=await bridge(t,p=>opened=p);
  resource.filename='Terrain-legacy';
  fs.writeFileSync(f(resource.filename+'.meshcache'),'legacy cache');
  write(f('Old.miproject'),saved);
  write(f('options.json'),{port:listener.port,preflight:{subjects:[{at:[0,40,0],allowCrop:true}]}});
  const result=await asyncRun('render',f('Old.miproject'),f('frame.png'),f('options.json'));
  assert.match(result.data.error,/Stopped by test bridge/);
  assert.equal(opened.resources.find(r=>r.type==='fromworld').filename,currentName);
  assert.equal(read(f('Old.miproject')).resources.find(r=>r.type==='fromworld').filename,'Terrain-legacy');
  assert.equal(fs.readFileSync(f(resource.filename+'.meshcache'),'utf8'),'legacy cache');
  listener.calls.length=0;
  fs.renameSync(region,f('unavailable.mca'));
  const unavailable=await asyncRun('render',f('Old.miproject'),f('frame.png'),f('options.json'));
  assert.match(unavailable.data.error,/No Anvil region data/);
  assert.deepEqual(listener.calls,[]);
});
