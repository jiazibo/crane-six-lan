const test=require('node:test')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {randomBytes}=require('node:crypto')
const WebSocket=require('./vendor/ws')
const {makeServer}=require('./server')
test('公网页面、开房、邀请六人、发牌和断线回桌', {timeout:10000}, async t=>{
  const password=randomBytes(16).toString('hex')
  const {server}=makeServer(password)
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
    server.emit('request',{url,method:'GET'},{setHeader(){},writeHead(n){assert.equal(n,200)},end(v){content=v}})
    assert(!Buffer.from(content).includes(password))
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
  await assert.rejects(host.send('create'),/开房口令/)
  const {code,ticket}=await host.send('create',{password})
  assert.match(ticket,/^[a-f0-9]{36}$/)
  await assert.rejects(players[1].send('join',{code}),/邀请链接/)
  const access={code,ticket}
  for(const guest of players.slice(1))await guest.send('join',access)
  const state=await host.send('sync',access)
  assert.equal(state.seated.filter(Boolean).length,6)
  await host.send('start',{...access,rev:state.rev})
  const hands=await Promise.all(players.map(async p=>(await p.send('sync',access)).game.hand))
  assert(hands.every(hand=>hand.length===27))
  assert.equal(new Set(hands.flat()).size,162)
  players[3].c.terminate()
  const back=await player(4)
  assert.deepEqual((await back.send('join',access)).game.hand,hands[3])
  // Exercise the actual binary WebSocket message path with synthetic audio.
  back.c.send(JSON.stringify({action:'voice',code,listen:true}))
  await back.send('sync',access)
  host.c.send(JSON.stringify({action:'voice',code,mic:true}))
  const received=once(back.c,'message')
  const packet=require('./voice').encode(new Float32Array(512).fill(0.125),code)
  host.c.send(packet)
  const [audio,binary]=await received
  assert(binary)
  assert.deepEqual(audio,Buffer.from(packet))
  const playing=await host.send('sync',access)
  const lobby=await host.send('endRound',{...access,rev:playing.rev})
  assert.equal(lobby.state,'waiting')
  assert.equal((await back.send('sync',access)).game,null)
  const closed=once(back.c,'message')
  await host.send('dismiss',{...access,rev:lobby.rev})
  assert.equal(JSON.parse((await closed)[0]).room.closed,true)
  await assert.rejects(back.send('join',access),/找不到/)
})
