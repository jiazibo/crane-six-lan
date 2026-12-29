'use strict'
// 32 ms at 16 kHz, IMA ADPCM. Each packet is independently decodable.
// Header: room (4), seat assigned by server (1), predictor (2), step index (1).
const steps=[7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,
  73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,
  544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,
  2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,
  11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767]
const adjust=[-1,-1,-1,-1,2,4,6,8]
function advance(state,bits){
  const step=steps[state.index],m=bits&7
  const d=(step>>3)+(m&4?step:0)+(m&2?step>>1:0)+(m&1?step>>2:0)
  state.last=Math.max(-32768,Math.min(32767,state.last+(bits&8?-d:d)))
  state.index=Math.max(0,Math.min(88,state.index+adjust[m]))
}
function encode(samples,code,state={last:0,index:30}){
  const buf=new ArrayBuffer(264),head=new DataView(buf),data=new Uint8Array(buf,8)
  head.setUint32(0,Number(code));head.setInt16(5,state.last);head.setUint8(7,state.index)
  for(let i=0;i<512;i++){
    const diff=samples[i]*32768-state.last
    const bits=(diff<0?8:0)|Math.min(7,Math.floor(Math.abs(diff)*4/steps[state.index]))
    advance(state,bits)
    data[i>>1]|=bits<<((i&1)*4)
  }
  return buf
}
function decode(buf,samples){
  const head=new DataView(buf),data=new Uint8Array(buf,8)
  const state={last:head.getInt16(5),index:head.getUint8(7)}
  for(let i=0;i<512;i++){
    advance(state,(data[i>>1]>>((i&1)*4))&15)
    samples[i]=state.last/32768
  }
}
function create({mic,speaker,bar,label,notify,redraw}){
  let ctx,ws,code='',seat=-1,wantSound=true,stream,node,input,request=0,pending=false
  let loaded,signature='',tail=0,encoder
  const timers=new Map(),talking=new Set(),next=new Map(),playing=new Set()
  const ready=()=>ctx?.state==='running'
  const online=()=>code && ws?.readyState===1
  function update(){
    const hearing=wantSound && ready()
    label.textContent=pending?'取消':stream?'关麦':'开麦'
    mic.title=pending?'取消开麦':stream?'关闭麦克风':'打开麦克风，全桌可听'
    speaker.title=hearing?'关闭扬声器':'打开扬声器'
    mic.setAttribute?.('aria-pressed',String(!!stream))
    speaker.setAttribute?.('aria-pressed',String(hearing))
    speaker.setAttribute?.('aria-label',speaker.title)
    mic.className=talking.has(seat)?'speaking':''
    const key=[code,!!stream,hearing].join('/')
    if(online() && signature!==key && (signature || stream || hearing)){
      signature=key
      ws.send(JSON.stringify({action:'voice',code,mic:!!stream,listen:hearing}))
    }
  }
  function quiet(i){
    clearTimeout(timers.get(i));timers.delete(i)
    if(talking.delete(i)){update();redraw()}
  }
  function highlight(i){
    clearTimeout(timers.get(i))
    timers.set(i,setTimeout(()=>quiet(i),280))
    if(!talking.has(i)){talking.add(i);update();redraw()}
  }
  function silence(){
    for(const source of playing){source.stop();source.disconnect()}
    playing.clear();next.clear()
    for(const i of timers.keys())if(i!==seat)quiet(i)
  }
  function mute(){
    request++;pending=false
    if(node){node.port.onmessage=null;node.disconnect();node=null}
    if(input){input.disconnect();input=null}
    if(stream){
      for(const track of stream.getTracks()){track.onended=null;track.stop()}
      stream=null
    }
    quiet(seat);update()
  }
  function reset(){
    if(online())ws.send(JSON.stringify({action:'voice',code,mic:false,listen:false}))
    for(const timer of timers.values())clearTimeout(timer)
    timers.clear();talking.clear()
    ws=null;code='';signature=''
    mute();silence();seat=-1
    if(ctx){ctx.onstatechange=null;ctx.close().catch(()=>{});ctx=null}
    loaded=null;bar.hidden=true
  }
  function audio(){
    if(!ctx){
      const Audio=window.AudioContext||window.webkitAudioContext
      ctx=new Audio({latencyHint:'interactive'})
      ctx.onstatechange=update
    }
    if(!ready())ctx.resume().then(update,update)
    update()
    return ctx
  }
  function unlock(){
    if(wantSound && !ready())try{audio()}catch{}
  }
  speaker.onclick=()=>{
    wantSound=!(wantSound && ready())
    if(!wantSound)silence()
    else try{audio()}catch{notify('请使用系统浏览器打开语音')}
    update()
  }
  function capture(samples){
    if(!stream || !ready() || !online() || ws.bufferedAmount>4096)return
    let power=0
    for(const sample of samples)power+=sample*sample
    if(power>samples.length*0.003**2){tail=12;highlight(seat)}
    else if(tail>0)tail--
    else return
    ws.send(encode(samples,code,encoder))
  }
  mic.onclick=async()=>{
    if(stream || pending){mute();return}
    if(!online())return notify('正在连接，请稍后再开麦')
    if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
      return notify('请用系统浏览器打开 HTTPS 链接开麦')
    const id=++request
    pending=true;update()
    try{
      const context=audio()
      if(!context.audioWorklet)throw Error('worklet')
      loaded ||= context.audioWorklet.addModule('/capture.js').then(()=>true,()=>false)
      const media=await navigator.mediaDevices.getUserMedia({video:false,audio:{
        channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
      if(id!==request){media.getTracks().forEach(t=>t.stop());return}
      stream=media
      const track=media.getAudioTracks()[0]
      track.onended=()=>{mute();notify('麦克风已断开')}
      if(!await loaded)throw Error('worklet')
      if(id!==request)return
      if(!ready())await context.resume()
      if(id!==request)return
      if(!online() || track.readyState==='ended')throw Error('offline')
      encoder={last:0,index:30};tail=0
      input=context.createMediaStreamSource(media)
      node=new AudioWorkletNode(context,'crane-mic',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]})
      node.port.onmessage=e=>{if(id===request)capture(e.data)}
      // The processor writes no output. Never play local mic audio back.
      input.connect(node);node.connect(context.destination)
      pending=false;update();notify('已开麦，全桌都能听到你说话')
    }catch(e){
      if(id!==request)return
      loaded=null;mute()
      notify(e.name==='NotAllowedError'?'请在浏览器网站设置中允许麦克风':
        e.name==='NotFoundError'?'未找到麦克风':'开麦失败，请用系统浏览器重试')
    }
  }
  function receive(buf){
    if(!online() || !wantSound || !ready() || buf.byteLength!==264)return
    const head=new DataView(buf),i=head.getUint8(4)
    if(head.getUint32(0)!==Number(code) || i===seat || i>5 || head.getUint8(7)>88)return
    const now=ctx.currentTime,queued=next.get(i)||0
    if(queued>now+0.22)return
    const when=queued<now?now+0.064:queued
    const audio=ctx.createBuffer(1,512,16000)
    decode(buf,audio.getChannelData(0))
    const source=ctx.createBufferSource()
    source.buffer=audio;source.connect(ctx.destination)
    source.onended=()=>{source.disconnect();playing.delete(source)}
    source.start(when);playing.add(source);next.set(i,when+audio.duration)
    highlight(i)
  }
  function bind(socket,view){
    if(ws===socket && code===view.code && seat===view.me)return
    if(ws!==socket || code!==view.code){
      if(code)reset()
      ws=socket;code=view.code;signature=''
    }
    seat=view.me;update()
  }
  return {bind,reset,receive,unlock,talking}
}
module.exports={create,encode,decode}
