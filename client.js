const $=id=>document.getElementById(id)
const cache={}
function read(k){try{return JSON.parse(localStorage.getItem('craneLan_'+k))||cache[k]}catch(e){return cache[k]}}
function save(k,v){cache[k]=v;try{localStorage.setItem('craneLan_'+k,JSON.stringify(v))}catch(e){}}
const uid=read('id')||Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
save('id',uid)
let socket,serial=0,connectPromise
const pending=new Map()
// Wait out short handovers. A fresh room snapshot, not just a socket
// opening or a heartbeat, is what confirms recovery.
let offlineTimer,warning=false
function offline(on){
  const box=$('message')
  if(!on){
    clearTimeout(offlineTimer);offlineTimer=null
    if(warning && game.u.mode==='cloud')game.notify('已重新连接')
    warning=false;box.hidden=true
    return
  }
  if(offlineTimer || warning)return
  offlineTimer=setTimeout(()=>{
    warning=true
    box.textContent='网络不稳定，正在恢复牌桌…'
    if(box.style)box.style.pointerEvents='none'
    box.hidden=false
  },3000)
}
function wake(){
  if(game.u.mode!=='cloud')return
  const s=socket
  if(s?.readyState===1){
    clearTimeout(s.probe)
    s.probe=setTimeout(()=>{
      if(s===socket){release(s);s.close(4003)}
    },1800)
    s.probeAt=Date.now()
    try{s.send(JSON.stringify({action:'probe'}))}catch{release(s);s.close()}
  }
  game.reconnect()
}
function leaveSocket(){
  const old=socket
  if(old){release(old);old.close(1000)}
  warning=false;offline(false)
}
function networkError(message){
  return Object.assign(Error(message),{transient:true})
}
function release(s){
  if(s!==socket)return
  clearTimeout(s.probe)
  socket=null;connectPromise=null
  if(voice)voice.reset()
  for(const [id,p] of pending){
    if(p.socket!==s)continue
    clearTimeout(p.slow);clearTimeout(p.timer);pending.delete(id)
    p.reject(networkError('连接已断开，正在核对牌桌'))
  }
  if(game.u.mode==='cloud'){offline(true);game.disconnected()}
}
function connect(){
  if(socket?.readyState===1)return Promise.resolve(socket)
  if(connectPromise)return connectPromise
  if(socket)release(socket)
  const s=socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/socket')
  connectPromise=new Promise((resolve,reject)=>{
    const fail=()=>{
      clearTimeout(timeout)
      release(s)
      reject(networkError('暂时无法连接，请检查网络'))
    }
    const timeout=setTimeout(()=>{fail();s.close()},game.u.mode==='cloud'?4500:8000)
    s.onopen=()=>{
      clearTimeout(timeout)
      if(s!==socket)return s.close()
      connectPromise=null;resolve(s)
    }
    const unpack=require('./wire').unpacker()
    s.binaryType='arraybuffer'
    s.missed=0
    s.onmessage=e=>{
      if(s!==socket)return
      if(typeof e.data!=='string'){if(voice)voice.receive(e.data);return}
      let data
      try{
        data=JSON.parse(e.data)
        if(data.room)data.room=unpack(data.room)
      }catch{fail();s.close(4002);return}
      if(data.event==='alive'){
        clearTimeout(s.probe)
        if(s.probeAt!=null){
          s.sampleAt=Date.now()
          game.latency(Math.max(0,s.sampleAt-s.probeAt));s.probeAt=null
        }
        return
      }
      if(data.event==='signal'){game.signal(data.code,data.levels,data.watchers);return}
      clearTimeout(s.probe)
      s.missed=0
      const p=pending.get(data.id)
      if(p){
        s.sampleAt=Date.now()
        const sample=Math.max(0,s.sampleAt-p.sent)
        data.latency=sample
        s.rtt=s.rtt==null?sample:Math.round(.7*s.rtt+.3*sample)
      }
      if(data.room){
        offline(false)
        // Account for travel after the server sampled the remaining time.
        // Do not mutate the unpacker's cached baseline or advance dealing.
        const room=data.room
        if(room.remaining>0 && room.remaining<=room.turnMs)
          data.room={...room,remaining:Math.max(0,room.remaining-Math.min(1000,Math.round((s.rtt||0)/2)))}
      }
      if(data.event==='update'){
        game.receive(data.room)
        // Frequent pushes can postpone normal sync indefinitely. Only sample
        // an active table with stale timing, using the existing echo message.
        const now=Date.now()
        if(!data.room.left && !document.hidden && s.readyState===1 &&
           now-Math.max(s.sampleAt||0,s.probeAt||0)>=8000){
          s.probeAt=now
          try{s.send(JSON.stringify({action:'probe'}))}catch{release(s);s.close()}
        }
        return
      }
      if(p){clearTimeout(p.timer);pending.delete(data.id);p.resolve(data)}
    }
    s.onclose=fail
    s.onerror=()=>{fail();s.close()}
  })
  return connectPromise
}
async function request(data){
  const ticket=read('ticket_'+data.code)
  const s=socket?.readyState===1?socket:await connect(),id=++serial
  return new Promise((resolve,reject)=>{
    if(s!==socket || s.readyState!==1)return reject(networkError('连接已断开，请重试'))
    const slow=data.action==='play'?setTimeout(()=>game.checking(),700):null
    const timeout=(data.action==='sync'||data.action==='watch' && game.u.v?.spectator)?(s.missed?1100:2300):data.action==='play'?2350:6000
    const timer=setTimeout(()=>{
      clearTimeout(slow);pending.delete(id)
      if(game.u.mode==='cloud')offline(true)
      reject(networkError('响应较慢，正在核对牌桌'))
      // Never replay a move after a lost reply. Only recycle a silent socket
      // after two sequential timeouts, not overlapping requests or a late reply.
      if(s!==socket || id!==serial)return
      if(++s.missed>=2){release(s);s.close(4001)}
    },timeout)
    pending.set(id,{socket:s,sent:Date.now(),slow,resolve:result=>{
      clearTimeout(slow)
      if(result.room?.ticket)save('ticket_'+result.room.code,result.room.ticket)
      resolve(result)
    },reject,timer})
    try{s.send(JSON.stringify({...data,net:1,compact:1,ticket,id,uid,name:read('nickname')||''}))}
    catch{release(s);s.close()}
  })
}
async function call(data){
  // Only retry admission. Never replay a write after an uncertain response.
  for(let attempt=0;;attempt++){
    try{return await request(data)}
    catch(e){
      if(data.action!=='join' || !e.transient || attempt>=2)throw e
      if(socket?.readyState===1){const old=socket;release(old);old.close(4003)}
      game.notify('正在重新连接房间…')
      await new Promise(resolve=>setTimeout(resolve,600*2**attempt))
    }
  }
}
function dialog(mode,code=''){
  const invite=mode==='invite',watching=mode==='watch',joining=mode==='join'||watching
  const share=$('shareLink')
  share.hidden=!invite;share.textContent='复制邀请链接'
  $('layer').hidden=false
  $('title').textContent=invite?'房号 '+code:watching?'观战好友房':joining?'加入好友房':'创建好友房'
  $('tip').textContent=watching?'输入六位房号，可看六家手牌，不占座位':invite?'好友输入六位房号或扫码即可加入，请只分享给牌友':joining?'输入六位房号即可入座，昵称可留空':'知道房号即可观战六家手牌，请只分享给信任的朋友'
  $('qr').hidden=$('url').hidden=!invite
  if(invite){
    const link=location.origin+'/?room='+code
    $('url').textContent=$('url').href=link
    $('qr').src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(qr(link))
    share.onclick=async()=>{
      try{await navigator.clipboard.writeText(link);share.textContent='已复制，可发给好友'}
      catch{share.textContent='请长按上方链接复制'}
    }
  }
  $('nick').placeholder=joining?'昵称（选填）':'昵称（最多四个字）'
  $('nick').required=!invite&&!joining
  $('nick').hidden=invite||watching;$('nick').value=read('nickname')||''
  $('code').hidden=!joining;$('code').required=joining;$('code').value=joining?code:''
  if(joining && !code)$('code').focus?.()
  $('ok').textContent=invite?'完成':watching?'进入观战':joining?'确认入座':'创建房间'
  $('cancel').hidden=invite
  return new Promise(resolve=>{
    const finish=v=>{$('layer').hidden=true;resolve(v)}
    $('form').onsubmit=e=>{
      e.preventDefault()
      if(!invite && !joining && !/[^\s<>]/.test($('nick').value)){
        $('tip').textContent='请填写昵称，最多四个字'
        return
      }
      if(voice && !invite && !watching)voice.unlock()
      if(!invite && !watching)save('nickname',$('nick').value.trim())
      finish(joining?$('code').value:true)
    }
    $('cancel').onclick=()=>finish(null)
  })
}
const canvas=document.querySelector('canvas')
// Keep a native control over the canvas so embedded browsers do not need
// pointer capture or a JavaScript modal to start the table.
const startButton=$('startGame')
const bar=$('voiceBar')
let voiceTimer
const voice=voiceEnabled && require('./voice').create({
  mic:$('mic'),speaker:$('speaker'),bar,label:$('micLabel'),
  redraw:()=>game.render(),
  notify:msg=>{
    const el=$('voiceToast')
    el.textContent=msg;el.hidden=false;clearTimeout(voiceTimer)
    voiceTimer=setTimeout(()=>{el.hidden=true},3200)
  }
})
function drawVoice(u){
  const show=u.v && !u.v.spectator && u.mode==='cloud' && socket?.readyState===1 && !document.hidden
  bar.hidden=!show || !!u.panel
  if(!show)return
  voice.bind(socket,u.v)
  if(bar.hidden)return
  const r=canvas.getBoundingClientRect(),scale=r.width/u.width,wide=u.width>390
  const table=u.v.state==='playing'||u.motion
  const x=wide?u.width-239:60,y=wide && table?19:25
  Object.assign(bar.style,{left:(r.left+x*scale)+'px',top:(r.top+u.insetTop+(y-17)*u.yScale)+'px',
    transform:'scale('+scale+','+u.yScale+')'})
}
if(voice)document.addEventListener('click',e=>{
  if(game.u.mode==='cloud' && !document.hidden && !bar.contains(e.target))voice.unlock()
})
if(voice)window.addEventListener('pagehide',()=>voice.reset())
function drawStart(u){
  if(voice)drawVoice(u)
  const hit=u.hits.find(h=>h.act==='start')
  startButton.hidden=!hit
  if(!hit)return
  const r=canvas.getBoundingClientRect(),scale=r.width/u.width
  Object.assign(startButton.style,{
    left:(r.left+scale*hit.x)+'px',top:(r.top+u.insetTop+u.yScale*hit.y)+'px',
    width:scale*hit.w+'px',height:u.yScale*hit.h+'px',fontSize:16*scale+'px',borderRadius:12*scale+'px'
  })
  const missing=u.v.seated.filter(x=>!x).length
  startButton.disabled=u.starting
  startButton.textContent=u.starting?'正在发牌…':missing?'补 '+missing+' 位电脑 · 开始对局':'六人到齐 · 开始对局'
}
const pageTitle=document.title
const game=require('./controller')({
  drawStart,
  reducedMotion:()=>!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  turnTitle:prompt=>{document.title=prompt?'【'+prompt+'】'+pageTitle:pageTitle},
  roomHome(){
    if(voice){voice.reset();$('voiceToast').hidden=true}
    leaveSocket()
    $('layer').hidden=true
    if(typeof history!=='undefined' && location.search)history.replaceState(null,'',location.pathname)
  },
  online:true,read,save,call,confirm:s=>confirm(s),create:()=>dialog('create'),
  ask:watch=>dialog(watch?'watch':'join'),copy:c=>dialog('invite',c)
})
if(voice)game.u.talking=voice.talking
startButton.onclick=()=>game.action('start').catch(()=>{
  $('message').textContent='开局失败，请刷新页面重新入座'
  $('message').hidden=false
})
window.addEventListener('offline',()=>{
  const old=socket
  if(old?.readyState===1){release(old);old.close(4004)}
})
window.addEventListener('online',wake)
if(typeof navigator!=='undefined')navigator.connection?.addEventListener?.('change',wake)
function fit(){
  const style=getComputedStyle(document.body)
  const px=k=>parseFloat(style[k])||0
  const viewport=window.visualViewport
  const visual=viewport && Math.abs((viewport.scale||1)-1)<.01
  const vw=visual && viewport.width || innerWidth
  const vh=visual && viewport.height || innerHeight
  const width=Math.max(1,vw-px('paddingLeft')-px('paddingRight'))
  const height=Math.max(1,vh-px('paddingTop')-px('paddingBottom'))
  const phone=vw<=500 && vh>=vw
  const wide=!phone && width>height
  let w,h,W
  if(wide){
    w=Math.min(width,1320,height*1060/382)
    h=Math.min(height,820,w*640/708)
    W=Math.max(708,382*w/h)
  }else{
    h=phone?vh:Math.min(height-(width>600?30:0),980)
    w=phone?width:Math.min(width,470,h*390/645)
    W=390
  }
  // Paint to both physical edges. Only the interactive area avoids the
  // sensor housing and the home gesture, including in embedded browsers.
  const top=phone?px('paddingTop'):0,bottom=phone?px('paddingBottom'):0
  const content=Math.max(1,h-top-bottom)
  const H=phone?Math.max(645,content*W/w):h*W/w
  const dpr=Math.min(3,devicePixelRatio||1)
  Object.assign(canvas.style,{width:w+'px',height:h+'px',position:phone?'fixed':'',
    top:phone?'0px':'',left:phone?px('paddingLeft')+'px':'',boxShadow:phone?'none':''})
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
  const ctx=canvas.getContext('2d')
  const u=game.u
  u.insetTop=top;u.yScale=content/H
  u.bleedTop=top/u.yScale;u.bleedBottom=bottom/u.yScale
  ctx.scale(canvas.width/W,canvas.height/h*u.yScale)
  if(top)ctx.translate(0,u.bleedTop)
  game.setScreen(ctx,H,W)
}
fit()
game.appearance(require('./themes').assets(game,path=>'/'+path,()=>new Image(),document.body?.style))
const court=new Image();court.onload=()=>game.court(court);court.src='/court.png'
window.addEventListener('resize',fit)
window.visualViewport?.addEventListener?.('resize',fit)
window.addEventListener('orientationchange',()=>setTimeout(fit,160))
window.addEventListener('pageshow',fit)
function point(e,act){
  const r=canvas.getBoundingClientRect(),scale=game.u.width/r.width
  game[act]((e.clientX-r.left)*scale,(e.clientY-r.top-game.u.insetTop)/game.u.yScale)
}
canvas.onpointerdown=e=>{
  if(e.isPrimary===false)return game.cancel()
  try{if(canvas.setPointerCapture)canvas.setPointerCapture(e.pointerId)}catch(_){}
  point(e,'down')
}
canvas.onpointermove=e=>{if(e.isPrimary!==false)point(e,'drag')}
canvas.onpointerup=e=>{
  if(e?.isPrimary===false)return
  if(e && Number.isFinite(e.clientX))point(e,'up')
  else game.up()
}
canvas.onpointercancel=e=>{if(e?.isPrimary!==false)game.cancel()}
canvas.onlostpointercapture=canvas.onpointercancel
canvas.onwheel=e=>{
  if(game.u.panel!=='log')return
  e.preventDefault()
  const {step,rows}=game.u.logMetrics
  const unit=e.deltaMode===2?rows*step:e.deltaMode===1?step:1/game.u.yScale
  game.scrollLog(e.deltaY*unit)
}
if(!window.PointerEvent && canvas.addEventListener){
  for(const [type,act] of [['touchstart','down'],['touchmove','drag'],['touchend','up'],['touchcancel','cancel']]){
    canvas.addEventListener(type,e=>{
      if(e.cancelable)e.preventDefault()
      if(act==='up' && e.changedTouches?.length===1)point(e.changedTouches[0],act)
      else if(act==='up'||act==='cancel'||e.touches.length>1)game.cancel()
      else if(e.touches.length===1)point(e.touches[0],act)
    },{passive:false})
  }
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){if(voice)voice.reset();game.hide()}
  else {fit();game.show();if(game.u.mode==='cloud')wake()}
})
window.addEventListener('pageshow',e=>{
  if(e.persisted){game.show();if(game.u.mode==='cloud')wake()}
})
const roomCode=new URLSearchParams(location.search).get('room')
if(/^[1-9]\d{5}$/.test(roomCode))dialog('join',roomCode).then(c=>{if(c)game.join(c)})
else if(read('code') && read('pausedRoom')!==read('code'))game.join(read('code'))
