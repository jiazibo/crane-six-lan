const $=id=>document.getElementById(id)
const cache={}
function read(k){try{return JSON.parse(localStorage.getItem('craneLan_'+k))||cache[k]}catch(e){return cache[k]}}
function save(k,v){cache[k]=v;try{localStorage.setItem('craneLan_'+k,JSON.stringify(v))}catch(e){}}
const uid=read('id')||Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
save('id',uid)
let socket,serial=0,connectPromise
const pending=new Map()
function offline(on){$('message').textContent='连接中断，正在重试…';$('message').hidden=!on}
function networkError(message){
  return Object.assign(Error(message),{transient:true})
}
function release(s){
  if(s!==socket)return
  socket=null;connectPromise=null
  if(voice)voice.reset()
  for(const [id,p] of pending){
    if(p.socket!==s)continue
    clearTimeout(p.timer);pending.delete(id)
    p.reject(networkError('连接已断开，正在核对牌桌'))
  }
  if(game.u.mode==='cloud'){offline(true);game.reconnect()}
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
    const timeout=setTimeout(()=>{fail();s.close()},12000)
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
      s.missed=0;offline(false)
      if(data.event==='update'){game.receive(data.room);return}
      const p=pending.get(data.id)
      if(p){clearTimeout(p.timer);pending.delete(data.id);p.resolve(data)}
    }
    s.onclose=fail
    s.onerror=()=>{fail();s.close()}
  })
  return connectPromise
}
async function call(data){
  const ticket=read('ticket_'+data.code)
  const s=await connect(),id=++serial
  return new Promise((resolve,reject)=>{
    if(s!==socket || s.readyState!==1)return reject(networkError('连接已断开，请重试'))
    const timer=setTimeout(()=>{
      pending.delete(id)
      reject(networkError('响应较慢，正在核对牌桌'))
      // Never replay a move after a lost reply. Only recycle a silent socket
      // after two sequential timeouts, not overlapping requests or a late reply.
      if(s!==socket || id!==serial)return
      if(++s.missed>=2){release(s);s.close(4001)}
    },8000)
    pending.set(id,{socket:s,resolve:result=>{
      if(result.room?.ticket)save('ticket_'+result.room.code,result.room.ticket)
      resolve(result)
    },reject,timer})
    try{s.send(JSON.stringify({...data,compact:1,ticket,id,uid,name:read('nickname')||''}))}
    catch{release(s);s.close()}
  })
}
function dialog(mode,code=''){
  const invite=mode==='invite',joining=mode==='join'
  const ticket=read('ticket_'+code)
  const share=$('shareLink')
  share.hidden=!invite;share.textContent='复制邀请链接'
  $('layer').hidden=false
  $('title').textContent=invite?'房号 '+code:joining?'加入好友房':'创建好友房'
  $('tip').textContent=invite?'仅分享给本桌好友，收到链接的人都能入座':joining?(ticket?'输入昵称即可入座':'首次入座请打开房主发的完整邀请链接'):'填好昵称就能开桌，建房后分享邀请链接给好友'
  $('qr').hidden=$('url').hidden=!invite
  if(invite){
    const link=location.origin+'/?room='+code+'#invite='+ticket
    $('url').textContent=$('url').href=link
    $('qr').src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(qr(link))
    share.onclick=async()=>{
      try{await navigator.clipboard.writeText(link);share.textContent='已复制，可发给好友'}
      catch{share.textContent='请长按上方链接复制'}
    }
  }
  $('nick').required=!invite&&!joining
  $('nick').hidden=invite;$('nick').value=read('nickname')||''
  $('code').hidden=!joining;$('code').required=joining;$('code').value=joining?code:''
  $('ok').textContent=invite?'完成':joining?'确认入座':'创建房间'
  $('cancel').hidden=invite
  return new Promise(resolve=>{
    const finish=v=>{$('layer').hidden=true;resolve(v)}
    $('form').onsubmit=e=>{
      e.preventDefault()
      if(!invite && !joining && !/[^\s<>]/.test($('nick').value)){
        $('tip').textContent='请填写昵称，最多四个字'
        return
      }
      if(voice && !invite)voice.unlock()
      if(!invite)save('nickname',$('nick').value.trim())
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
  const show=u.v && u.mode==='cloud' && socket?.readyState===1 && !document.hidden
  bar.hidden=!show || !!u.panel
  if(!show)return
  voice.bind(socket,u.v)
  if(bar.hidden)return
  const r=canvas.getBoundingClientRect(),scale=r.width/u.width,wide=u.width>390
  const table=u.v.state==='playing'||u.motion
  const x=wide?u.width-239:60,y=wide && table?19:25
  Object.assign(bar.style,{left:(r.left+x*scale)+'px',top:(r.top+(y-17)*scale)+'px',
    transform:'scale('+scale+')'})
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
    left:(r.left+scale*hit.x)+'px',top:(r.top+scale*hit.y)+'px',
    width:scale*hit.w+'px',height:scale*hit.h+'px',fontSize:16*scale+'px',borderRadius:12*scale+'px'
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
    offline(false)
    $('layer').hidden=true
    if(typeof history!=='undefined' && location.search)history.replaceState(null,'',location.pathname)
  },
  online:true,read,save,call,confirm:s=>confirm(s),create:()=>dialog('create'),
  ask:()=>dialog('join'),copy:c=>dialog('invite',c)
})
if(voice)game.u.talking=voice.talking
startButton.onclick=()=>game.action('start').catch(()=>{
  $('message').textContent='开局失败，请刷新页面重新入座'
  $('message').hidden=false
})
function fit(){
  const style=getComputedStyle(document.body)
  const px=k=>parseFloat(style[k])||0
  const width=Math.max(1,innerWidth-px('paddingLeft')-px('paddingRight'))
  const height=Math.max(1,innerHeight-px('paddingTop')-px('paddingBottom'))
  const wide=width>height
  let w,h,W
  if(wide){
    // Use the same logical units for the artwork, native start button and taps.
    w=Math.min(width,1320,height*1060/382)
    h=Math.min(height,820,w*640/708)
    W=Math.max(708,382*w/h)
  }else{
    h=Math.min(height-(width>600?30:0),980)
    w=Math.min(width,470,h*390/645)
    W=390
  }
  const dpr=Math.min(3,devicePixelRatio||1)
  canvas.style.width=w+'px';canvas.style.height=h+'px'
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
  const ctx=canvas.getContext('2d')
  const H=h*W/w
  ctx.scale(canvas.width/W,canvas.height/H)
  game.setScreen(ctx,H,W)
}
fit()
const img=new Image();img.onload=()=>game.image(img);img.src='/lake.jpg'
const court=new Image();court.onload=()=>game.court(court);court.src='/court.png'
window.addEventListener('resize',fit)
window.addEventListener('orientationchange',()=>setTimeout(fit,160))
window.addEventListener('pageshow',fit)
function point(e,act){
  const r=canvas.getBoundingClientRect(),scale=game.u.width/r.width
  game[act]((e.clientX-r.left)*scale,(e.clientY-r.top)*scale)
}
canvas.onpointerdown=e=>{
  if(e.isPrimary===false)return
  try{if(canvas.setPointerCapture)canvas.setPointerCapture(e.pointerId)}catch(_){}
  point(e,'down')
}
canvas.onpointermove=e=>point(e,'drag')
canvas.onpointerup=game.up
canvas.onpointercancel=game.cancel
canvas.onwheel=e=>{
  if(game.u.panel!=='log')return
  e.preventDefault()
  const {step,rows}=game.u.logMetrics
  const unit=e.deltaMode===2?rows*step:e.deltaMode===1?step:game.u.width/canvas.getBoundingClientRect().width
  game.scrollLog(e.deltaY*unit)
}
if(!window.PointerEvent && canvas.addEventListener){
  for(const [type,act] of [['touchstart','down'],['touchmove','drag'],['touchend','up'],['touchcancel','cancel']]){
    canvas.addEventListener(type,e=>{
      if(e.cancelable)e.preventDefault()
      if(act==='up'||act==='cancel')game[act]()
      else if(e.touches.length===1)point(e.touches[0],act)
    },{passive:false})
  }
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){if(voice)voice.reset();game.hide()}
  else game.show()
})
window.addEventListener('online',()=>game.reconnect())
window.addEventListener('pageshow',e=>{if(e.persisted)game.show()})
const roomCode=new URLSearchParams(location.search).get('room')
const inviteKey=new URLSearchParams((location.hash||'').slice(1)).get('invite')
if(/^[1-9]\d{5}$/.test(roomCode)&&/^[a-f0-9]{36}$/.test(inviteKey))save('ticket_'+roomCode,inviteKey)
if(/^[1-9]\d{5}$/.test(roomCode))dialog('join',roomCode).then(c=>{if(c)game.join(c)})
else if(read('code') && read('pausedRoom')!==read('code'))game.join(read('code'))
