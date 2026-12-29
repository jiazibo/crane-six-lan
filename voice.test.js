const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm')
const {EventEmitter}=require('node:events')
const {makeHub}=require('./server')
const voice=require('./voice')
const samples=()=>Float32Array.from({length:256},(_,i)=>Math.sin(i*0.18)*0.25)
test('语音采集按 32 毫秒分帧，支持不同设备采样率，丢包后仍可独立解码',()=>{
  for(const rate of [44100,48000,16000]){
    let Worklet
    vm.runInNewContext(fs.readFileSync(require.resolve('./capture.js'),'utf8'),{
      sampleRate:rate,AudioWorkletProcessor:class{},registerProcessor:(name,processor)=>{Worklet=processor}
    })
    const capture=new Worklet(),frames=[]
    capture.port={postMessage:f=>frames.push(f)}
    for(let i=0;i<rate;i+=128)capture.process([[new Float32Array(Math.min(128,rate-i))]])
    assert.equal(frames.length,31);assert.equal(frames[0].length,256)
  }
  const data=samples(),decoded=new Float32Array(256),state={last:0,index:0}
  for(let i=0;i<12;i++)voice.encode(data,'123456',state)
  const packet=voice.encode(data,'123456',state)
  assert.equal(packet.byteLength,136)
  voice.decode(packet,decoded)
  assert(decoded.reduce((v,x,i)=>v+(x-data[i])**2,0)/256<0.0002)
})
function table(){
  const hub=makeHub(undefined,false,true)
  return (n,code)=>{
    const c=new EventEmitter(),uid=String(n).padStart(32,'0')
    c.readyState=1
    c.frames=[];c.send=raw=>{if(Buffer.isBuffer(raw))c.frames.push(Buffer.from(raw))}
    hub.attach(c)
    c.call=(action,opts={})=>hub.handle(c,{action,uid,code:c.code,...opts})
    if(n!==99)c.call(code?'join':'create',{code})
    c.options=(mic,listen)=>c.emit('message',JSON.stringify({action:'voice',code:c.code,mic,listen}),false)
    c.audioFrame=(room=c.code)=>c.emit('message',Buffer.from(voice.encode(samples(),room)),true)
    return c
  }
}
test('全桌五人收听，房外与未入座设备收不到，关麦、禁听、换座、退房即时生效',()=>{
  const make=table(),host=make(1),code=host.code,others=[2,3,4,5,6].map(i=>make(i,code))
  const outside=make(7),stranger=make(99)
  for(const p of others.concat(outside,stranger,host))p.options(false,true)
  host.audioFrame();stranger.audioFrame(code)
  assert(others.every(p=>p.frames.length===0))
  host.options(true,true);host.audioFrame()
  assert(others.every(p=>p.frames.length===1 && p.frames[0][4]===0))
  assert.equal(host.frames.length+outside.frames.length+stranger.frames.length,0)
  const [guest,mute,slow]=others
  mute.options(false,false);slow.bufferedAmount=5000
  host.audioFrame(outside.code);host.audioFrame()
  assert.equal(mute.frames.length+slow.frames.length,2);assert.equal(guest.frames.length,2)
  host.options(false,true);host.audioFrame()
  assert.equal(guest.frames.length,2)
  guest.options(true,true);guest.audioFrame()
  assert.equal(host.frames.at(-1)[4],1)
  guest.call('leave',{rev:guest.call('sync').rev});guest.audioFrame(code)
  assert.equal(host.frames.length,1)
  host.call('seat',{seat:1});host.options(true,true);host.audioFrame()
  assert.equal(others[3].frames.at(-1)[4],1)
  assert.equal(guest.frames.length,2)
  host.call('dismiss',{rev:host.call('sync').rev})
  assert(others.every(p=>p.audio===null))
})
test('异常包及超限帧不转发，语音不改变游戏版本或抢占回合',()=>{
  const make=table(),a=make(1),b=make(2,a.code)
  a.options(true,true);b.options(false,true)
  const rev=a.call('sync').rev
  a.emit('message',Buffer.alloc(10),true)
  const bad=Buffer.from(voice.encode(samples(),a.code));bad[7]=100
  a.emit('message',bad,true)
  assert.equal(b.frames.length,0)
  for(let i=0;i<50;i++)a.audioFrame()
  assert.equal(b.frames.length,40)
  assert.equal(a.call('sync').rev,rev)
  assert.equal(a.call('start',{fill:true,rev}).state,'playing')
})
function browser(permission){
  const mic={},speaker={},label={},bar={},sent=[],notes=[],played=[]
  let processor,asked=0,stops=0
  const track={stop:()=>stops++}
  const media={getTracks:()=>[track],getAudioTracks:()=>[track]}
  const node={connect(){},disconnect(){}}
  class AudioContext{
    constructor(){this.state='running';this.currentTime=1;this.audioWorklet={addModule:async()=>{}}}
    createMediaStreamSource(){return node}
    createBuffer(){return {duration:.032,getChannelData:()=>new Float32Array(256)}}
    createBufferSource(){return {...node,start:at=>played.push(at),stop(){}}}
    async close(){}
  }
  const sim={module:{},setTimeout,clearTimeout,window:{isSecureContext:true,AudioContext},
    navigator:{mediaDevices:{getUserMedia:async()=>{asked++;if(permission)await permission();return media}}},
    AudioWorkletNode:class{constructor(){processor=this;this.port={}} connect(){}disconnect(){}}}
  vm.runInNewContext(fs.readFileSync(require.resolve('./voice'),'utf8'),sim)
  const controls=sim.module.exports.create({mic,speaker,label,bar,redraw(){},notify:m=>notes.push(m)})
  controls.bind({readyState:1,send:msg=>sent.push(msg)},{me:1,code:'123456'})
  return {controls,mic,speaker,label,sent,notes,played,track,asked:()=>asked,stops:()=>stops,
    capture:data=>processor.port.onmessage({data})}
}
test('默认不开麦，允许后连续传音，安静停发，独立禁听，关麦和暂离释放采集',async()=>{
  const a=browser()
  try{
    a.controls.unlock()
    assert.equal(a.asked(),0);assert.equal(a.label.textContent,'开麦')
    await a.mic.onclick()
    assert.equal(a.asked(),1);assert.equal(a.label.textContent,'关麦')
    a.capture(new Float32Array(256));assert.equal(typeof a.sent.at(-1),'string')
    a.capture(samples());a.capture(samples())
    assert(a.controls.talking.has(1))
    const buf=a.sent.at(-1)
    assert.equal(buf.byteLength,136)
    a.controls.receive(buf);a.controls.receive(buf)
    assert(a.controls.talking.has(0));assert.equal(a.played.length,2)
    a.speaker.onclick();a.controls.receive(buf)
    assert.equal(a.played.length,2);assert(!a.controls.talking.has(0))
    for(let i=0;i<30;i++)a.capture(new Float32Array(256))
    assert.equal(a.sent.filter(x=>x.byteLength).length,14)
    await a.mic.onclick();assert.equal(a.stops(),1)
    await a.mic.onclick();a.controls.reset()
    assert.equal(a.stops(),2);assert.equal(a.controls.talking.size,0)
    assert.equal(a.label.textContent,'开麦')
  }finally{a.controls.reset()}
})
test('拒绝权限后仍可收听，等待授权时退房也不会留下麦克风',async()=>{
  const a=browser(()=>{throw Object.assign(Error(),{name:'NotAllowedError'})})
  await a.mic.onclick()
  assert.match(a.notes[0],/允许麦克风/);assert.equal(a.label.textContent,'开麦')
  a.controls.receive(voice.encode(samples(),'123456'));assert.equal(a.played.length,1)
  a.controls.reset()
  let grant
  const b=browser(()=>new Promise(resolve=>grant=resolve))
  const p=b.mic.onclick()
  b.controls.reset();grant();await p
  assert.equal(b.stops(),1);assert.equal(b.label.textContent,'开麦')
})
