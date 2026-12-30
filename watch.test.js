const test=require('node:test'),assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const R=require('./room'),paint=require('./paint'),controller=require('./controller')
const {makeHub}=require('./server')
function open(hub,num){
  const c=new EventEmitter()
  c.readyState=1
  c.send=raw=>{
    const m=JSON.parse(raw)
    if(m.room)c.v=m.room
    if(m.id)c.msg=m
    if(m.event==='signal')c.count=m.watchers
  }
  hub.attach(c)
  c.ask=(action,code,extra={})=>{
    c.emit('message',JSON.stringify({action,code,rev:c.v?.rev,uid:num.toString().padStart(32,'0'),name:'试牌',id:1,net:1,...extra}))
    return c.msg
  }
  return c
}
test('房号观战不占座，满桌开局后仍能观战，观战人数与房间关闭同步',()=>{
  const hub=makeHub(()=>{},true),host=open(hub,1),a=open(hub,7),b=open(hub,8)
  const {code,ticket}=host.ask('create').room
  const waiting=a.ask('watch',code).room
  assert.equal(waiting.me,-1)
  assert.equal(waiting.seated.filter(Boolean).length,1)
  assert.equal(waiting.ticket,undefined)
  assert.equal(waiting.game,null)
  assert.match(open(hub,1).ask('watch',code).error,/入座/)
  assert.match(open(hub,7).ask('join',code).error,/观战/)
  for(let i=2;i<=6;i++)assert.equal(open(hub,i).ask('join',code).room.me,i-1)
  host.ask('start',code,{ticket})
  const watching=b.ask('watch',code).room
  assert.equal(watching.spectator,true)
  assert.deepEqual(watching.game.hand,[])
  assert.equal(new Set(watching.game.watchHands.flat()).size,162)
  assert.deepEqual(a.v.game.watchHands,watching.game.watchHands)
  assert.deepEqual(host.v.game.hand,watching.game.watchHands[0])
  assert.equal(host.v.game.watchHands,undefined)
  assert.equal(watching.users,undefined)
  assert.equal(watching.ticket,undefined)
  assert.equal(host.v.rev,watching.rev)
  hub.tick()
  assert.equal(host.count,2)
  b.emit('close',1000);hub.tick()
  assert.equal(host.count,1)
  host.ask('dismiss',code,{ticket})
  assert(a.v.closed && a.v.left)
  assert.match(open(hub,9).ask('watch',code).error,/找不到/)
})
test('观战只能读牌，不能改动座位、牌局或托管，未完牌不能切换队友',()=>{
  const hub=makeHub(()=>{},true),host=open(hub,1),c=open(hub,7)
  const {code,ticket}=host.ask('create').room
  const v=host.ask('start',code,{ticket,fill:true}).room
  c.ask('watch',code)
  for(const command of ['create','seat','join','start','play','follow','leave','dismiss','endRound','next'])
    assert.match(c.ask(command,code,{ticket,seat:2,dealId:v.dealId}).error,/观战/)
  assert.match(host.ask('follow',code,{ticket,seat:2,dealId:v.dealId}).error,/无法查看/)
  assert.equal(host.ask('sync',code,{ticket}).room.rev,v.rev)
})
function fixture(){
  const r=R.create('me','123456',Date.now())
  R.begin(r,Date.now(),()=>.23)
  r.game.hands[0]=[];r.game.finish=[0]
  return r
}
test('自己出完才看队友，只选一家，自动换人，禁止看对手及跨局查看',()=>{
  const r=fixture(),g=r.game
  for(const seat of [1,3,5,7,-1,0,'4',undefined]){
    const v=R.view(r,'me',Date.now(),seat)
    assert.deepEqual(v.game.partner,{seat:2,hand:g.hands[2]})
    assert(!v.game.hands && !v.game.watchHands)
  }
  assert.deepEqual(R.view(r,'me',Date.now(),4).game.partner,{seat:4,hand:g.hands[4]})
  g.hands[4]=[];g.finish.push(4)
  assert.equal(R.view(r,'me',Date.now(),4).game.partner.seat,2)
  r.state='finished'
  assert(!R.view(r,'me').game.partner)
  R.begin(r,Date.now(),Math.random)
  assert(!R.view(r,'me',Date.now(),2).game.partner)
})
test('横竖屏观战和完牌后手牌都只读，座位和昵称均能切换队友',()=>{
  const r=fixture()
  for(const [w,h] of [[390,645],[708,382],[1060,382]]){
    const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
    for(const v of [R.watch(r),R.view(r,'me')]){
      const u={v,mode:'cloud',chosen:[],seconds:10}
      paint(u,ctx,h,null,w)
      assert.equal(paint.turnPrompt(u),'')
      assert(!u.hits.some(h=>['play','pass','auto','card','seat','start'].includes(h.act)))
      assert.deepEqual(u.hits.filter(h=>h.act==='follow').map(h=>h.arg).sort(),v.spectator?[]:[2,2,4,4])
    }
  }
})
test('观战断线只重连观战，退出保留原来暂离的房间',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const r=fixture(),events=[],writes=[]
  const app=controller({online:true,read:k=>k==='code'?'654321':null,save:k=>writes.push(k),
    ask:async()=>r.code,call:async m=>{events.push(m.action);return {room:R.watch(r)}},roomHome:()=>events.push('exit')})
  await app.action('watch')
  await app.action('play')
  app.disconnected();t.mock.timers.tick(200)
  await app.action('exitMenu')
  assert.deepEqual(events,['watch','watch','exit'])
  assert.equal(app.u.code,'654321')
  assert(!writes.length)
  app.stop()
})
