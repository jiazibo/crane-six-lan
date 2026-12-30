const test=require('node:test'),assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const vm=require('node:vm')
const {makeHub,bundle}=require('./server')
const create=require('./controller')
const R=require('./room'),T=require('./tribute'),G=require('./game')
const order=[0,2,4,1,3,5]
function room(){
  const r=R.create('me','123456',Date.now())
  R.begin(r,Date.now(),()=>.01)
  return r
}
test('同队包揽前三立即结算，余牌同数按轮次补位，不伪造出牌，末游先摸',()=>{
  const r=room(),g=r.game
  g.finish=[0,2];g.turn=4;g.hands=[[],[8,9],[],[7], [10],[6]]
  R.move(r,[10],Date.now())
  assert.equal(r.state,'finished')
  assert.deepEqual(g.finish,[0,2,4,5,3,1])
  assert.deepEqual(r.result.scores,[12,4])
  assert.equal(g.step,1);assert.equal(g.history.length,1)
  assert.deepEqual(g.hands.flat(),[8,9,7,6])
  assert.throws(()=>G.play(g,1,[8]))
  R.begin(r,Date.now(),()=>.01)
  assert.equal(r.game.drawFirst,1)
  const t=r.game.tribute
  assert.equal((t.senders||t.offers).length,3)
  while(T.pending(r.game))R.move(r,R.bot(r.game),Date.now())
  assert(r.game.hands.every(h=>h.length===27))
  assert.equal(new Set(r.game.hands.flat()).size,162)
})
test('不同队仍出牌，第四人走完仅剩同队则结算，下局维持双贡',()=>{
  const g=G.deal()
  g.finish=[0,1];g.turn=2;g.hands=[[],[],[1],[2],[3],[4]]
  G.play(g,2,[1]);assert(!g.done)
  G.play(g,3,[]);G.play(g,4,[3]);assert(g.done)
  assert.deepEqual(g.finish,[0,1,2,4,5,3])
  const next=G.deal()
  T.setup(next,g.finish)
  assert.equal((next.tribute.senders||next.tribute.offers).length,2)
})
function offers(a,b,c){
  const g=G.deal()
  g.hands=[[1],[a,13],[2],[b],[3],[c]]
  T.setup(g,order)
  return g
}
test('三贡按牌力分配，排除逢人配，三人依次还贡后大贡先出',()=>{
  const g=offers(10,11,12)
  assert.deepEqual(g.tribute.offers.map(a=>[a.from,a.to]),[[5,0],[3,2],[1,4]])
  assert.throws(()=>T.act(g,[12]))
  for(const id of [1,2,3]){
    assert.equal(g.turn,(id-1)*2)
    T.act(g,[id])
  }
  assert.deepEqual(g.hands,[[12],[13,3],[11],[2],[10],[1]])
  assert.equal(g.turn,5);assert(!T.pending(g))
})
test('并列最大只准从最高贡牌选，三大王合并抗贡，两张不免',()=>{
  const g=offers(53,9,107)
  assert.deepEqual(T.choices(g).map(a=>a.card),[53,107])
  assert.throws(()=>T.act(g,[9]))
  T.act(g,[107]);assert.deepEqual(g.tribute.offers.map(a=>a.from),[5,1,3])
  const immune=offers(53,107,161)
  assert.equal(immune.tribute.phase,'immune')
  assert.equal(immune.turn,0)
  assert.deepEqual(immune.hands.flat(),[1,53,13,2,107,3,161])
})
const ctx=new Proxy({createLinearGradient(){return {addColorStop(){}}}},{get:(o,k)=>o[k]||(()=>{})})
test('三贡横竖屏只允许选择两个并列最大，提示跳过较小贡牌',async t=>{
  const r=room();r.game=offers(53,9,107);r.deadline=Date.now()+R.turnMs(r)
  const game=create({online:true,read(){},save(){},call:async()=>({room:R.view(r,'me')})})
  t.after(()=>game.stop());await game.join(r.code)
  for(const [w,h] of [[708,382],[390,844]]){
    game.setScreen(ctx,h,w)
    assert.deepEqual(game.u.hits.filter(x=>x.act==='offer').map(x=>x.arg),[53,107])
    for(let i=0;i<6;i++){await game.action('hint');assert([53,107].includes(game.u.chosen[0]))}
  }
})
test('恢复保留手动分组，可跨重连和出牌，不恢复打掉的牌，不跨局',async t=>{
  const r=room(),cache={}
  const open=async()=>{
    const game=create({online:true,read:k=>cache[k],save:(k,v)=>cache[k]=structuredClone(v),call:async()=>({room:R.view(r,'me')})})
    t.after(()=>game.stop());await game.join(r.code)
    return game
  }
  const game=await open()
  const ids=game.u.layout.order
  await game.action('edit');game.u.chosen=[ids[0],ids[4]]
  await game.action('group');await game.action('done')
  const before=structuredClone(game.u.layout)
  assert.equal(before.groups.length,1)
  await game.action('arrange');await game.action('arrange')
  for(const [w,h] of [[708,382],[390,844]]){
    game.setScreen(ctx,h,w)
    const hit=game.u.hits.find(a=>a.act==='restore')
    assert(hit)
    assert(!game.u.hits.some(a=>a!==hit && a.x<hit.x+hit.w && a.x+a.w>hit.x && a.y<hit.y+hit.h && a.y+a.h>hit.y))
  }
  game.stop()
  R.dispatch(r,'me',{action:'play',rev:r.rev,ids:[ids[2]]})
  const again=await open()
  await again.action('restore')
  assert.deepEqual(again.u.layout.groups,before.groups)
  assert.deepEqual(again.u.layout.order,before.order.filter(c=>c!==ids[2]))
  assert.equal(cache.arrange_cloud.beforeArrange,null)
  await again.action('arrange')
  R.begin(r,Date.now(),()=>.01);r.rev++
  again.receive(R.view(r,'me'));assert(!again.u.beforeArrange)
})
const flush=()=>new Promise(resolve=>setImmediate(resolve))
test('同步延迟不拦截出牌，旧回复不能解锁重复提交或回退牌局',async t=>{
  const r=room(),ops=[]
  let resume,ack
  const game=create({online:true,read(){},save(){},call:async m=>{
    ops.push(m.action);R.dispatch(r,'me',m)
    const snapshot=structuredClone(R.view(r,'me'))
    if(m.action==='sync')await new Promise(resolve=>{resume=resolve})
    if(m.action==='play')await new Promise(resolve=>{ack=resolve})
    return {room:snapshot}
  }})
  t.after(()=>game.stop());await game.join(r.code);game.show()
  await new Promise(resolve=>setTimeout(resolve,210))
  game.u.chosen=[game.u.v.game.hand[0]]
  const playing=game.action('play')
  assert.deepEqual(ops,['join','sync','play'])
  resume();await flush();await game.action('play');ack();await playing
  assert.deepEqual(ops,['join','sync','play'])
  assert.equal(game.u.v.game.hand.length,26)
  assert.equal(game.u.v.game.step,1)
})
test('服务端容忍一次心跳延迟，收到回复重置，持续无响应才断开并记录',()=>{
  const log=[],h=makeHub(msg=>log.push(msg)),s=new EventEmitter()
  s.ping=()=>{};s.terminate=()=>s.emit('close',1006)
  h.attach(s);s.code='123456'
  h.ping();h.ping();assert.equal(log.length,0)
  s.emit('pong');h.ping();h.ping();assert.equal(log.length,0)
  h.ping();assert.equal(log.length,1);assert.match(log[0],/心跳超时/)
  assert(!log[0].includes(s.code))
})
test('浏览器慢响应保留连接，断线后自动拉取已生效的出牌，绝不重发',async t=>{
  const r=room(),ops=[],sockets=[],elements={},timers=new Map()
  const get=id=>elements[id] ||= {style:{},hidden:true,getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width:390})}
  class Socket {
    constructor(){
      sockets.push(this)
      queueMicrotask(()=>{this.readyState=1;this.onopen()})
    }
    send(raw){
      const m=JSON.parse(raw)
      if(m.action==='voice')return
      ops.push(m.action);R.dispatch(r,'me',m)
      const data=JSON.stringify({id:m.id,room:R.view(r,'me')})
      this.reply=()=>this.onmessage({data})
      if(m.action==='join' || sockets.length>1)queueMicrotask(this.reply)
    }
    close(){this.readyState=3;this.onclose()}
  }
  const sim=vm.createContext({WebSocket:Socket,localStorage:{getItem:()=>null,setItem(){}},URLSearchParams,crypto:require('node:crypto').webcrypto,
    document:{getElementById:get,querySelector:get,addEventListener(){}},location:{search:'',host:'localhost'},
    getComputedStyle:()=>({paddingTop:'0px',paddingBottom:'0px'}),innerWidth:390,innerHeight:820,devicePixelRatio:2,
    window:{addEventListener(){}},Image:class{},setTimeout:(fn,ms)=>{timers.set(fn,ms);return fn},clearTimeout:fn=>timers.delete(fn)})
  vm.runInContext(bundle(),sim)
  const game=vm.runInContext('game',sim)
  t.after(()=>game.stop())
  const fire=async ms=>{
    const timer=[...timers].find(([,delay])=>delay===ms)
    assert(timer,'missing timer '+ms);timers.delete(timer[0]);timer[0]();await flush()
  }
  await game.join(r.code)
  game.show();await fire(150);await fire(2300)
  assert.equal(sockets[0].readyState,1)
  sockets[0].reply();await fire(450)
  sockets[0].reply();await flush()
  game.u.chosen=[game.u.v.game.hand[0]]
  const play=game.action('play');await flush()
  assert.equal(r.game.step,1)
  sockets[0].close();await play
  assert(game.u.disconnected)
  assert.equal(elements.message.hidden,true)
  await fire(150)
  assert.equal(sockets.length,2);assert.equal(elements.message.hidden,true)
  assert.deepEqual(ops,['join','sync','sync','play','sync'])
  assert.equal(game.u.v.game.hand.length,26)
  assert.equal(game.u.v.game.step,1)
})
