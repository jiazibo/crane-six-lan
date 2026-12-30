const test=require('node:test')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const WebSocket=require('./vendor/ws')
const {makeServer}=require('./server')
for(const voiceEnabled of [false,true])test('六人开房、断线回桌与语音开关 '+voiceEnabled, {timeout:10000}, async t=>{
  const {server}=makeServer({voiceEnabled})
  const clients=new Set()
  const streams=new Set()
  t.after(()=>{for(const c of clients)c.terminate();for(const s of streams)s.destroy()})
  function createConnection(){
    const [a,b]=require('node:stream').duplexPair()
    streams.add(a);streams.add(b)
    server.emit('connection',b)
    return a
  }
  const base='cards.example'
  for(const url of ['/','/game.js','/healthz','/capture.js','/court.png','/lake.jpg']){
    let content
    const headers={}
    server.emit('request',{url,method:'GET'},{setHeader(k,v){headers[k]=v},writeHead(n){
      assert.equal(n,!voiceEnabled && url==='/capture.js'?404:200)
    },end(v){content=v}})
    if(!voiceEnabled)assert.equal(headers['Permissions-Policy'],'microphone=()')
    if(url==='/')assert.equal(String(content).includes('id="mic"'),voiceEnabled)
    if(url==='/game.js')assert.equal(String(content).includes('getUserMedia'),voiceEnabled)
    if(url==='/'||url==='/game.js')assert.doesNotMatch(String(content),/开房口令|roomPassword|createPassword/)
  }
  async function player(i){
    const c=new WebSocket('ws://'+base+'/socket',{origin:'https://'+base,createConnection})
    clients.add(c)
    await once(c,'open')
    const uid=String(i).padStart(32,'0')
    return {c,send(action,data={}){
      return new Promise((resolve,reject)=>{
        const listen=raw=>{
          const message=JSON.parse(raw)
          if(message.event)return
          c.off('message',listen)
          if(message.error)reject(Error(message.error))
          else resolve(message.room)
        }
        c.on('message',listen)
        c.send(JSON.stringify({id:1,action,uid,...data}))
      })
    }}
  }
  const players=await Promise.all([1,2,3,4,5,6].map(player))
  const host=players[0]
  await assert.rejects(host.send('create',{name:'   '}),/昵称/)
  const {code,ticket}=await host.send('create',{name:'牌友'})
  assert.match(ticket,/^[a-f0-9]{36}$/)
  const guest=await players[1].send('join',{code})
  assert.equal(guest.me,1)
  assert.equal(guest.ticket,ticket)
  await assert.rejects(players[1].send('sync',{code}),/重新输入/)
  assert.equal((await players[1].send('sync',{code,ticket:guest.ticket})).me,1)
  const access={code,ticket}
  for(const friend of players.slice(2))await friend.send('join',access)
  const stranger=await player(7)
  await assert.rejects(stranger.send('join',{code}),/已满/)
  const state=await host.send('sync',access)
  assert.equal(state.seated.filter(Boolean).length,6)
  await host.send('start',{...access,rev:state.rev})
  await assert.rejects(stranger.send('join',{code}),/已开始/)
  const hands=await Promise.all(players.map(async p=>(await p.send('sync',access)).game.hand))
  assert(hands.every(hand=>hand.length===27))
  assert.equal(new Set(hands.flat()).size,162)
  players[3].c.terminate()
  const back=await player(4)
  assert.deepEqual((await back.send('join',{code})).game.hand,hands[3])
  // Exercise the actual binary WebSocket message path with synthetic audio.
  back.c.send(JSON.stringify({action:'voice',code,listen:true}))
  await back.send('sync',access)
  host.c.send(JSON.stringify({action:'voice',code,mic:true}))
  const audio=[]
  back.c.on('message',(data,binary)=>{if(binary)audio.push(data)})
  const packet=require('./voice').encode(new Float32Array(256).fill(0.125),code)
  host.c.send(packet)
  const playing=await host.send('sync',access)
  await back.send('sync',access)
  assert.deepEqual(audio,voiceEnabled?[Buffer.from(packet)]:[])
  const lobby=await host.send('endRound',{...access,rev:playing.rev})
  assert.equal(lobby.state,'waiting')
  assert.equal((await back.send('sync',access)).game,null)
  const closed=once(back.c,'message')
  await host.send('dismiss',{...access,rev:lobby.rev})
  assert.equal(JSON.parse((await closed)[0]).room.closed,true)
  await assert.rejects(back.send('join',access),/找不到/)
})

test('六次开房后短暂限频，其他朋友可正常开桌，一分钟后自动恢复',()=>{
  const {hub}=makeServer(),now=Date.now()
  const create=(id,offset)=>hub.handle({},{action:'create',uid:id.repeat(32),name:'测试'},now+offset)
  for(let i=0;i<6;i++)assert(create('a',i).ticket)
  assert.throws(()=>create('a',6),/频繁/)
  assert(create('b',7).ticket)
  hub.tick(now+60006)
  assert(create('a',60007).ticket)
})
test('六人压缩同步可复原完整牌谱、最新倒计时，重连和重新发牌从完整快照开始',()=>{
  const R=require('./room'),{packer,unpacker}=require('./wire')
  const room=R.create('host','123456',0)
  room.users=['host','a','b','c','d','e']
  R.begin(room,0,()=>0.4321)
  const peers=room.users.map(uid=>({uid,pack:packer(),unpack:unpacker()}))
  for(let step=0;step<50;step++){
    if(step===33){peers[3].pack=packer();peers[3].unpack=unpacker()}
    for(const p of peers){
      const v=R.view(room,p.uid,step)
      const wire=p.pack(v)
      if(step===33 && p===peers[3])assert.equal(wire.game.history.length,33)
      else assert(wire.game.history.length<=1)
      assert.deepEqual(p.unpack(JSON.parse(JSON.stringify(wire))),JSON.parse(JSON.stringify(v)))
      const later=R.view(room,p.uid,step+1)
      const same=p.pack(later)
      assert(same.same && JSON.stringify(same).length<100)
      assert.deepEqual(p.unpack(same),JSON.parse(JSON.stringify(later)))
    }
    R.move(room,R.bot(room.game),step);room.rev++
  }
  R.begin(room,51,()=>0.35);room.rev++
  for(const p of peers)assert.equal(p.unpack(p.pack(R.view(room,p.uid,51))).game.history.length,0)
})
test('无邀请链接、无昵称、无缓存也能用房号加入，错误房号不建房，开局仅原人可回',()=>{
  const {hub}=makeServer()
  const owner={},friend={},other={},uid='1'.repeat(32),uid2='2'.repeat(32)
  const {code,ticket}=hub.handle(owner,{uid,action:'create',name:'房主'})
  const bad=code==='123456'?'123457':'123456'
  assert.throws(()=>hub.handle(friend,{uid:uid2,action:'join',code:bad}),/找不到/)
  const seat=hub.handle(friend,{uid:uid2,action:'join',code})
  assert.equal(seat.me,1)
  assert.equal(seat.seated.filter(Boolean).length,2)
  assert.equal(hub.handle(friend,{uid:uid2,action:'join',code}).rev,seat.rev)
  hub.handle(owner,{uid,code,ticket,rev:seat.rev,action:'start',fill:true})
  assert.throws(()=>hub.handle(other,{uid:'3'.repeat(32),action:'join',code}),/已开始/)
  assert.equal(hub.handle({},{uid:uid2,action:'join',code}).me,1)
})
