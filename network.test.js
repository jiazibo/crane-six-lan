const test=require('node:test'),assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {makeHub,bundle}=require('./server')
const vm=require('node:vm')
const R=require('./room'),T=require('./tribute')
function table(t){
  t.mock.timers.enable({apis:['Date'],now:1000})
  const logs=[],hub=makeHub(line=>logs.push(line))
  const peers=[]
  let id=0
  function open(i,action='join',extra={}){
    const p=peers[i]=new EventEmitter()
    p.readyState=1;p.net=true
    p.send=raw=>{
      const msg=JSON.parse(raw)
      if(msg.room)p.v=msg.room
      if(msg.event==='signal')p.levels=msg.levels
      if(msg.id)p.last=msg
    }
    p.request=(action,data={})=>{
      p.emit('message',JSON.stringify({action,code:hub.primary,uid:(i+1).toString().padStart(32,'0'),id:++id,rev:p.v?.rev,net:1,...data}))
      assert.equal(p.last.id,id)
      return p.last
    }
    p.drop=()=>{p.readyState=3;p.emit('close',1006)}
    hub.attach(p)
    assert(!p.request(action,extra).error)
    return p
  }
  for(let i=0;i<6;i++)open(i)
  assert(!peers[0].request('start').error)
  function advance(ms){t.mock.timers.tick(ms);hub.tick()}
  advance(R.DEAL_MS)
  const turn=peers[0].v.game.turn
  return {hub,peers,open,advance,turn,observer:peers[(turn+1)%6],logs}
}
test('断线 10 秒内重连仍由本人操作，倒计时不重置，未改变牌局版本',t=>{
  const {peers,turn,advance,observer,open}=table(t)
  const old=peers[turn].v
  peers[turn].drop();advance(9999)
  assert.equal(observer.levels[turn],0)
  assert.equal(observer.v.game.step,0)
  const p=open(turn,'sync')
  assert.equal(p.v.rev,old.rev)
  assert.equal(p.v.remaining,120000-9999)
  assert.deepEqual(p.v.game.hand,old.game.hand)
  advance(3000)
  assert.equal(observer.levels[turn],1)
  assert.equal(observer.v.game.step,0)
})
test('超过宽限期电脑接手，保留真人座位，整圈回到本人前已解除托管',t=>{
  const {peers,turn,advance,observer,open,logs}=table(t)
  peers[turn].drop();advance(10000)
  assert.equal(observer.levels[turn],4)
  assert.equal(observer.v.game.step,1)
  assert.equal(observer.v.game.history[0].seat,turn)
  assert(observer.v.seated[turn])
  const p=open(turn,'sync')
  assert(p.last.resumed)
  assert.equal(p.v.game.hand.length+observer.v.game.history[0].ids.length,27)
  for(let k=1;k<=5;k++)assert(!peers[(turn+k)%6].request('play',{ids:[]}).error)
  advance(2000)
  assert.equal(p.v.game.turn,turn)
  assert.equal(p.v.game.step,6)
  assert.equal(observer.levels[turn],1)
  assert(logs.some(l=>l.includes('断线托管')))
  assert(logs.some(l=>l.includes('耗时 10000ms')))
  assert(!logs.some(l=>l.includes('000000000000')))
})
test('同一座位的新连接已回桌，旧连接关闭不触发托管',t=>{
  const {peers,turn,advance,open,observer}=table(t)
  const old=peers[turn]
  open(turn,'sync');old.drop();advance(14000)
  assert.equal(observer.levels[turn],1)
  assert.equal(observer.v.game.step,0)
})
test('断线时原回合只剩一秒，按原截止时间代出，不额外续时',t=>{
  const {peers,turn,advance,observer}=table(t)
  advance(119000);peers[turn].drop();advance(1000)
  assert.equal(observer.v.game.step,1)
})
test('出牌结果跨连接核对，重复操作只生效一次，其他玩家收不到回执',t=>{
  const {peers,turn,observer,open}=table(t)
  const p=peers[turn],op='operation-a1',rev=p.v.rev,ids=[p.v.game.hand[0]]
  const first=p.request('play',{rev,ids,op})
  assert.equal(first.ack.result,'applied')
  assert(!observer.v.ack)
  p.drop()
  const again=open(turn,'sync',{check:op})
  assert.deepEqual(again.last.ack,first.ack)
  assert.deepEqual(again.request('play',{rev,ids,op}).ack,first.ack)
  assert.equal(again.v.game.step,1)
  assert.equal(again.v.game.hand.length,26)
})
test('核对未到达的操作后，旧连接上的迟到指令不能再改变牌局',t=>{
  const {peers,turn,open}=table(t)
  const p=peers[turn],op='operation-b2',ids=[p.v.game.hand[0]]
  const fresh=open(turn,'sync',{check:op})
  assert.equal(fresh.last.ack.result,'missing')
  assert.equal(p.request('play',{op,ids}).ack.result,'missing')
  assert.equal(p.v.game.step,0)
  assert.equal(fresh.request('play',{op:'operation-b3',ids}).ack.result,'applied')
})
test('超过服务器截止时间的出牌，回执明确提示由电脑代出',t=>{
  const {peers,turn}=table(t)
  const p=peers[turn]
  t.mock.timers.tick(120100)
  const reply=p.request('play',{op:'lastsecond',ids:[p.v.game.hand[0]]})
  assert.equal(reply.ack.result,'timeout')
  assert.equal(reply.room.game.step,1)
})
test('心跳延迟只更新信号，过期回复不会改变座位或牌局版本',t=>{
  const {peers,advance,turn,observer}=table(t)
  const p=peers[turn],rev=p.v.rev
  p.pingAt=Date.now();t.mock.timers.tick(300);p.emit('pong');advance(10)
  assert.equal(observer.levels[turn],2)
  p.pingAt=Date.now();t.mock.timers.tick(1200);p.emit('pong');advance(10)
  assert.equal(observer.levels[turn],3)
  assert.equal(observer.v.rev,rev)
})
test('断线托管通过现有电脑规则处理选贡、还贡，完成后每人仍有 27 张',()=>{
  const r=R.create('me','123456',0)
  r.users=['me','a','b','c','d','e'];R.begin(r,0,()=>.01)
  const g=r.game
  const deck=Array.from({length:162},(_,id)=>id).filter(id=>id!==53 && id!==107 && id!==161)
  g.hands=[[161],[53],[],[107],[],[]]
  for(let i=0;i<6;i++)g.hands[i].push(...deck.splice(0,27-g.hands[i].length))
  T.setup(g,[0,2,4,1,3,5])
  assert.equal(g.tribute.phase,'choose')
  let n=0
  while(T.pending(g)){R.move(r,R.bot(g),0);assert(++n<=4)}
  assert.equal(n,4)
  assert(g.hands.every(h=>h.length===27))
  assert.equal(new Set(g.hands.flat()).size,162)
})
test('时钟先代出时，迟到的指令同样能区分迟到与成功，不能代打两遍',t=>{
  const {peers,turn,advance}=table(t)
  const p=peers[turn],rev=p.v.rev,ids=[p.v.game.hand[0]]
  advance(120100)
  const reply=p.request('play',{rev,ids,op:'late-after-tick'})
  assert.equal(reply.ack.result,'timeout')
  assert.equal(reply.room.game.step,1)
})
const flush=()=>new Promise(resolve=>setImmediate(resolve))
function browser(t,mode){
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000})
  const ops=[],sockets=[],elements={},events={},cache={}
  const h=makeHub()
  const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
  const get=id=>elements[id] ||= {style:{},hidden:true,getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width:390})}
  class Socket {
    constructor(){
      this.n=sockets.push(this)
      this.peer=new EventEmitter()
      this.peer.readyState=1
      this.peer.send=data=>{
        if(this.block || this.closed)return
        queueMicrotask(()=>this.onmessage({data}))
      }
      h.attach(this.peer)
      queueMicrotask(()=>{this.readyState=1;this.onopen()})
    }
    send(raw){
      const m=JSON.parse(raw)
      if(m.action==='voice')return
      ops.push([m.action,Date.now()-1000,m.op,m.check])
      if(this.n===1 && (mode==='join' || (mode==='dead' && m.action!=='join')))return
      this.block=mode==='ack' && m.action==='play'
      if(mode!=='lost' || m.action!=='play')this.peer.emit('message',raw)
      this.block=false
    }
    close(code){this.closed=true;this.readyState=3;this.peer.readyState=3;this.peer.emit('close',code);this.onclose()}
  }
  const sim=vm.createContext({WebSocket:Socket,localStorage:{getItem:k=>cache[k],setItem:(k,v)=>cache[k]=v},URLSearchParams,crypto:require('node:crypto').webcrypto,
    document:{getElementById:get,querySelector:get,addEventListener:(k,v)=>events[k]=v},location:{search:'',host:'localhost'},
    getComputedStyle:()=>({paddingTop:'0px',paddingBottom:'0px'}),innerWidth:390,innerHeight:820,devicePixelRatio:2,
    window:{addEventListener:(k,v)=>events[k]=v},Image:class{},setTimeout,clearTimeout,Date})
  vm.runInContext(bundle(),sim)
  const game=vm.runInContext('game',sim)
  t.after(()=>game.stop())
  const step=async ms=>{t.mock.timers.tick(ms);await flush()}
  return {ops,game,sockets,step,events,cache,code:h.primary}
}
for(const foreground of [true,false])test('连接假死后重新建连 '+(foreground?'切回前台':'前台空闲'),async t=>{
  const {game,events,step,ops,code,sockets}=browser(t,'dead')
  await game.join(code)
  if(foreground){
    game.hide();events.visibilitychange()
    await step(180);await step(1620);await step(450)
  }else{
    for(const ms of [3000,2300,450,1100,900])await step(ms)
  }
  assert.equal(sockets.length,2)
  assert.equal(ops.at(-1)[1],foreground?2250:7750)
  assert.equal(game.u.disconnected,false)
  assert.equal(game.u.v.code,code)
})
test('首次加入无响应可换连接重试，切网后保留原位',async t=>{
  const {game,events,step,ops,code,sockets}=browser(t,'join')
  const joining=game.join(code);await flush()
  await step(6000);await step(600);await joining
  assert.equal(game.u.v.me,0)
  events.offline();events.online();await step(180)
  assert.equal(sockets.length,3)
  assert.deepEqual(ops.map(a=>a[0]),['join','join','sync'])
  assert.equal(game.u.v.me,0)
})
for(const mode of ['lost','ack'])test('浏览器端代码仅核对不重发，丢失'+(mode==='lost'?'出牌请求':'出牌回执'),async t=>{
  const {game,step,ops,code,cache}=browser(t,mode)
  await game.join(code)
  const r=game.u.v
  // Let the server play through to the human without changing the deck.
  await game.action('start')
  await step(R.DEAL_MS)
  const g=game.u.v.game
  if(g.turn!==r.me){
    // In this fixture, clock advances only through sync requests.
    for(let i=0;i<6 && game.u.v.game.turn!==r.me;i++){
      await step(1100)
      game.show();await step(150)
    }
  }
  assert.equal(game.u.v.game.turn,r.me)
  const hand=game.u.v.game.hand
  if(!game.u.v.game.top)game.u.chosen=[hand[0]]
  const action=game.u.v.game.top?'pass':'play'
  const before=game.u.v.game.step
  const sending=game.action(action);await flush()
  assert(game.u.preview)
  assert.equal(game.u.v.game.step,before)
  const selected=game.u.chosen.slice()
  await step(700)
  assert(game.u.preview?.checking)
  await game.action(action)
  await step(1650);await sending
  assert(game.u.preview?.checking)
  await step(150)
  assert.equal(game.u.preview,null)
  if(mode==='lost')assert.deepEqual(game.u.chosen,selected)
  const plays=ops.filter(a=>a[0]==='play')
  assert.equal(plays.length,1)
  assert.equal(ops.at(-1)[3],plays[0][2])
  assert.equal(cache['craneLan_pendingMove_'+code],'null')
  assert.equal(game.u.v.game.history.slice(0,game.u.v.game.step-before).filter(move=>move.seat===r.me).length,mode==='ack'?1:0)
  assert.match(game.u.notice,mode==='ack'?/已生效/:/未生效/)
})
