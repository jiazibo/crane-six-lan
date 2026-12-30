'use strict'
const fs=require('node:fs'), path=require('node:path'), http=require('node:http')
const crypto=require('node:crypto')
const {WebSocketServer}=require('./vendor/ws')

const R=require('./room')
const rng=()=>crypto.randomInt(0x100000000)/0x100000000
const load=f=>fs.readFileSync(path.join(__dirname,f))
const scripts=['cards','score','team','bot','game','tribute','room','arrange','deck','paint','controller','wire']
function bundle(voiceEnabled=false){
  const modules=voiceEnabled?[...scripts,'voice']:scripts
  return "const voiceEnabled="+voiceEnabled+";const factories={},loaded={};function require(id){if(!loaded[id]){const m={};factories[id](m,require);loaded[id]=m.exports}return loaded[id]}\n"+
    [...modules,...fs.readdirSync(path.join(__dirname,'vendor/QRCode')).filter(f=>f.endsWith('.js')).map(f=>f.slice(0,-3))].map(id=>"factories['./"+id+"']=function(module,require){\n"+load((modules.includes(id)?'':'vendor/QRCode/')+id+'.js')+"\n}").join('\n')+'\n'+ "const QR=require('./index');"+qr.toString()+"\n"+load('client.js')
}
function qr(text){
  const q=new QR(-1,0);q.addData(text);q.make()
  let shape=''
  for(let y=0;y<q.moduleCount;y++)for(let x=0;x<q.moduleCount;x++)if(q.isDark(y,x))shape+='M'+(x+4)+' '+(y+4)+'h1v1h-1Z'
  const s=q.moduleCount+8
  return '<svg xmlns="http://www.w3.org/2000/svg" width="444" height="444" viewBox="0 0 '+s+' '+s+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path fill="#082924" d="'+shape+'"/></svg>'
}
function makeHub(report=()=>{},inviteOnly=false,voiceEnabled=false){
  const rooms=new Map(), clients=new Set(), creations=new Map()
  const newCode=()=>String(crypto.randomInt(100000,1000000))
  let primary=newCode()
  function view(r,id,now) {return {...R.view(r,id,now),names:r.names}}
  function send(c,data){
    if(c.readyState!==1)return
    if(c.pack && data.room)data={...data,room:c.pack(data.room)}
    c.send(JSON.stringify(data))
  }
  function broadcast(r,exclude,now){
    for(const c of clients)if(c!==exclude && c.code===r.code && r.users.includes(c.uid))
      send(c,{event:'update',room:view(r,c.uid,now)})
  }
  function handle(c,m,now=Date.now()){
    if(!m || !/^[a-f0-9]{32}$/.test(m.uid) || typeof m.uid!=='string')throw Error('请刷新页面')
    if(c.uid && c.uid!==m.uid)throw Error('请重新连接')
    c.uid=m.uid
    const name=Array.from(String(m.name||'').trim().replace(/[\s\u0000-\u001f<>]/g,'')).slice(0,4).join('')
    if(inviteOnly && m.action!=='create'){
      const existing=rooms.get(m.code)
      if(!existing)throw Error('找不到这个房间，请重新开房')
      if(!existing.ticket||m.ticket!==existing.ticket)throw Error('请打开该房间的完整邀请链接')
    }
    if(m.action==='create'||(m.action==='join' && m.code===primary && !rooms.has(primary))){
      if(rooms.size>=64)throw Error('房间已满')
      if(inviteOnly){
        if(!name)throw Error('请输入昵称')
        const recent=(creations.get(c.uid)||[]).filter(t=>now-t<60000)
        if(recent.length>=6)throw Error('开房太频繁，请稍后再试')
        creations.set(c.uid,[...recent,now])
      }
      let code=primary
      if(m.action==='create') do{code=newCode()}while(code===primary||rooms.has(code))
      const r=R.create(c.uid,code,now)
      if(inviteOnly)r.ticket=crypto.randomBytes(18).toString('hex')
      r.names=[name,'','','','','']
      rooms.set(code,r);c.audio=null;c.code=code
      return {...view(r,c.uid,now),ticket:r.ticket}
    }
    const r=rooms.get(m.code)
    if(!r)throw Error('找不到这个房间')
    const old=r.users.indexOf(c.uid)
    let changed=false
    if(m.action==='seat'){
      if(old<0 || r.state!=='waiting'||!Number.isInteger(m.seat)||m.seat<0||m.seat>5||r.users[m.seat])throw Error('该座位不可选')
      r.users[old]=null;r.users[m.seat]=c.uid
      r.names[m.seat]=r.names[old];r.names[old]=''
      if(r.host===old)r.host=m.seat
      changed=true;r.rev++
    }else {
      changed=R.dispatch(r,c.uid,m,now,rng)
      if(m.action==='join' && old<0)r.names[r.users.indexOf(c.uid)]=name
    }
    if(c.code!==r.code)c.audio=null
    c.code=r.code
    if(m.action==='leave'||m.action==='dismiss'){
      const closed=r.state==='closed'
      r.names[old]=''
      const result={code:r.code,rev:r.rev,left:true,closed}
      for(const other of clients){
        if(other.code!==r.code || (!closed && other.uid!==c.uid))continue
        other.audio=null;other.code=null
        if(other!==c)send(other,{event:'update',room:result})
      }
      c.code=null
      if(closed){rooms.delete(r.code);if(r.code===primary)primary=newCode()}
      else broadcast(r,c,now)
      return result
    }
    if(changed)broadcast(r,c,now)
    return view(r,c.uid,now)
  }
  // Voice is bound to the already seated socket, never to a client-supplied identity.
  // A dropped audio frame must not queue behind a slow player's card updates.
  function voiceSettings(c,m){
    const room=rooms.get(c.code)
    if(!room || c.code!==m.code || !room.users.includes(c.uid) || room.expires<Date.now())return
    c.audio={room,mic:m.mic===true,listen:m.listen===true}
  }
  function relay(c,buf){
    const r=rooms.get(c.code),now=Date.now()
    if(!r || r!==c.audio?.room || !c.audio.mic || r.expires<now || buf.length!==136 ||
      buf.readUInt32BE(0)!==Number(c.code) || buf[7]>88)return
    const seat=r.users.indexOf(c.uid)
    if(seat<0)return
    if(!c.voiceWindow || now-c.voiceWindow>=1000){c.voiceWindow=now;c.voiceFrames=0}
    if(++c.voiceFrames>40)return
    buf[4]=seat
    for(const p of clients){
      if(p.uid===c.uid || p.code!==c.code || p.audio?.room!==r || !p.audio.listen ||
        !r.users.includes(p.uid) || p.readyState!==1 || p.bufferedAmount>4096)continue
      p.send(buf)
    }
  }
  function attach(c){
    clients.add(c);c.misses=0
    c.on('error',()=>c.terminate())
    c.on('pong',()=>{c.misses=0})
    c.on('close',code=>{
      clients.delete(c)
      if(c.code && code && code!==1000 && code!==1001){
        const reason=c.misses>=2?'心跳超时':code===4001?'连续请求超时':code===4002?'牌桌解码失败':'连接异常'
        report('牌桌断线，'+reason+'，状态码 '+code)
      }
    })
    c.on('message',(raw,binary)=>{
      c.misses=0
      let m
      try {
        if(binary){if(voiceEnabled)relay(c,raw);return}
        m=JSON.parse(String(raw))
        if(m?.action==='voice'){if(voiceEnabled)voiceSettings(c,m);return}
        const room=handle(c,m)
        if(m.compact===1 && (!c.pack || m.action==='create' || m.action==='join'))
          c.pack=require('./wire').packer()
        send(c,{id:m.id,room})
        if(m.action==='start') report('开局成功，真人 '+room.seated.filter(Boolean).length+' 位，电脑 '+room.seated.filter(x=>!x).length+' 位')
      }catch(e){
        const error=/^[\u4e00-\u9fff]/.test(e.message)?e.message:'操作无效'
        if(m && m.action==='start') report('开局失败，'+error)
        send(c,{id:m&&m.id,error})
      }
    })
  }
  function tick(now=Date.now()){
    for(const [uid,times] of creations)if(now-times.at(-1)>=60000)creations.delete(uid)
    for(const [code,r] of rooms){
      if(r.expires<now){
        rooms.delete(code);if(code===primary)primary=newCode()
        for(const c of clients)if(c.code===code){
          c.code=null;c.audio=null
          send(c,{event:'update',room:{code,rev:r.rev+1,left:true,closed:true}})
        }
        continue
      }
      if(r.state==='playing' && r.deadline<=now && [...clients].some(c=>c.code===code&&r.users.includes(c.uid))){
        R.move(r,R.bot(r.game),now);r.rev++;r.expires=now+14400000;broadcast(r,null,now)
      }
    }
  }
  function ping(){
    for(const c of clients) {
      if(c.misses>=2){c.terminate();continue}
      c.misses++;c.ping()
    }
  }
  return {attach,tick,ping,handle,get primary(){return primary},status:()=>{const r=rooms.get(primary);return {code:primary,seated:r?r.users.map(Boolean):Array(6).fill(false),count:r?r.users.filter(Boolean).length:0,state:r?r.state:'waiting'}}}
}
function makeServer({voiceEnabled=process.env.TABLE_VOICE==='on'}={}){
  const hub=makeHub(msg=>console.info(msg),true,voiceEnabled)
  const html=load('index.html').toString()
  const page=voiceEnabled?html:html.replace(/<!--voice-start-->[\s\S]*?<!--voice-end-->/g,'')
  const routes=new Map([
    ['/', ['text/html; charset=utf-8',page]],
    ['/healthz',['text/plain','ok']],
    ['/lake.jpg',['image/jpeg',load('lake.jpg')]],
    ['/court.png',['image/png',load('court.png')]],
    ['/game.js',['text/javascript; charset=utf-8',Buffer.from(bundle(voiceEnabled))]]
  ])
  if(voiceEnabled)routes.set('/capture.js',['text/javascript; charset=utf-8',load('capture.js')])
  const server=http.createServer((req,res)=>{
    if(!voiceEnabled)res.setHeader('Permissions-Policy','microphone=()')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Robots-Tag','noindex, nofollow')
    const route=routes.get(req.url.split('?')[0])
    if(!route||!['GET','HEAD'].includes(req.method)){res.writeHead(404);res.end();return}
    res.setHeader('Cache-Control',route[0].startsWith('image/')?'public, max-age=86400':'no-store')
    res.writeHead(200,{'Content-Type':route[0]});res.end(req.method==='GET'?route[1]:undefined)
  })
  const ws=new WebSocketServer({noServer:true,maxPayload:4096,perMessageDeflate:false})
  server.on('upgrade',(req,socket,head)=>{
    const host=req.headers.host
    const local=/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
    const origin=(local?'http://':'https://')+host
    if(req.url!=='/socket'||!host||req.headers.origin!==origin||ws.clients.size>=64)return socket.destroy()
    ws.handleUpgrade(req,socket,head,c=>hub.attach(c))
  })
  server.once('listening',()=>{
    const clock=setInterval(()=>hub.tick(),200),heartbeat=setInterval(hub.ping,20000)
    server.once('close',()=>{clearInterval(clock);clearInterval(heartbeat)})
  })
  return {server,hub}
}
if(require.main===module){
  const port=Number(process.env.PORT||3000)
  makeServer().server.listen(port,'0.0.0.0',()=>console.info('六人掼蛋已启动，端口 '+port))
}
module.exports={makeHub,makeServer,bundle}
