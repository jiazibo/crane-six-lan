const test=require('node:test'),assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {makeHub}=require('./server')
const R=require('./room'),create=require('./controller')
const id=n=>String(n).padStart(32,'0')
function table(n=2){
  const h=makeHub(()=>{},'friends-only-demo')
  let code,ticket
  function join(i){
    const c=new EventEmitter()
    c.readyState=1;c.events=[]
    h.attach(c)
    c.send=raw=>{
      const m=JSON.parse(raw)
      c.events.push(m)
      if(c.game)c.game.receive(m.room)
    }
    c.call=(action,opts={})=>h.handle(c,{uid:id(i),code,ticket,action,...opts})
    if(!i)({code,ticket}=c.call('create',{password:'friends-only-demo'}))
    else c.call('join')
    return c
  }
  const ps=Array.from({length:n},(_,i)=>join(i)),host=ps[0]
  const start=()=>host.call('start',{rev:host.call('sync').rev,fill:true})
  return {ps,h,join,start,code,ticket,host}
}
test('房主可结束本局，保留座位与原邀请，重开时拒绝旧操作',()=>{
  const {ps,join,start,host}=table()
  const v=start()
  const info={rev:v.rev,dealId:v.dealId,host:v.host}
  for(const op of ['endRound','dismiss'])assert.throws(()=>ps[1].call(op,info),/仅房主/)
  const back=host.call('endRound',info)
  assert.equal(back.state,'waiting')
  assert.equal(back.remaining,0);assert.equal(back.game,null);assert.equal(back.result,null)
  assert.deepEqual(back.seated,v.seated)
  assert.deepEqual(ps[1].events.at(-1).room.state,'waiting')
  assert.throws(()=>host.call('endRound',info))
  join(3)
  const again=start()
  assert.equal(again.game.hand.length,27)
  assert.equal(again.round,v.round)
  assert.equal(again.seated.filter(Boolean).length,3)
  for(const op of ['endRound','dismiss','leave'])assert.throws(()=>host.call(op,info),/更新/)
})
test('第二局进还贡时中止，重开沿用级别、晋级进度和上一局贡牌资格',()=>{
  const r=R.create('a','123456',0)
  R.begin(r,0,()=>0.4)
  const last=[4,1,0,2,5,3]
  r.state='finished';r.game.finish=last;r.levels=[5,2];r.result={next:5}
  R.dispatch(r,'a',{action:'next',rev:r.rev},1,()=>0.3)
  assert(r.game.tribute)
  for(let j=0;j<2;j++){
    R.dispatch(r,'a',{action:'endRound',rev:r.rev},3)
    assert.deepEqual(r.levels,[5,2])
    R.dispatch(r,'a',{action:'start',fill:true,rev:r.rev},4,()=>0.5)
    assert.equal(r.game.level,5);assert.equal(r.round,2);assert.equal(r.game.step,0)
    assert.deepEqual(r.previousOrder,last)
    assert(r.game.tribute)
  }
})
test('个人离桌时电脑接手当轮，不影响其他人；转交房主，最后一人退出清房',()=>{
  const r=R.create('a','123456',0)
  r.users[1]='b';R.begin(r,100,()=>0)
  assert.equal(r.game.turn,0)
  R.dispatch(r,'a',{action:'leave',rev:r.rev},120)
  assert.equal(r.host,1);assert.equal(r.users[0],null);assert.equal(r.deadline,970)
  R.dispatch(r,'b',{action:'sync'},971)
  assert.equal(r.game.step,1)
  assert.throws(()=>R.dispatch(r,'a',{action:'join'},974),/已开始/)
  R.dispatch(r,'b',{action:'leave',rev:r.rev},980)
  assert.equal(r.state,'closed')
})
test('解散同步全部设备，旧邀请失效，其他牌桌不受影响',()=>{
  for(const live of [false,true]){
    const {h,host,ps,join,start}=table(6)
    const mirror=join(0+1)
    const another={}
    const other=h.handle(another,{uid:id(20),action:'create',password:'friends-only-demo'})
    const v=live?start():host.call('sync')
    assert(host.call('dismiss',{rev:v.rev}).closed)
    for(const p of ps.slice(1).concat(mirror)){
      assert(p.events.at(-1).room.closed);assert.equal(p.code,null)
      assert.throws(()=>p.call('join'),/找不到/)
    }
    assert.equal(h.handle(another,{action:'sync',code:other.code,ticket:other.ticket,uid:id(20)}).code,other.code)
  }
})
function ui(t,c){
  const saved={}
  const game=create({online:true,read:k=>saved[k],save:(k,v)=>saved[k]=v,call:async m=>({room:c.call(m.action,m)})})
  const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
  c.game=game
  t.after(()=>game.stop())
  function tap(action,arg){
    const hit=game.u.hits.find(h=>h.act===action&&(arg===undefined||h.arg===arg))
    assert(hit,action+' '+arg)
    return game.down(hit.x+hit.w/2,hit.y+hit.h/2)
  }
  game.setScreen(ctx,720)
  return {game,saved,tap,ctx}
}
test('横竖屏菜单覆盖底部按钮，取消不改变牌局，暂离可回房，解散后所有人回大厅',async t=>{
  const {host,ps,code,start}=table()
  start()
  const a=ui(t,host),b=ui(t,ps[1])
  await a.game.join(code);await b.game.join(code)
  for(const [h,w] of [[645,390],[382,708]]){
    a.game.setScreen(a.ctx,h,w)
    await a.tap('exitMenu')
    assert.deepEqual(a.game.u.hits.map(h=>h.arg).filter(Boolean),['pause','endRound','leave','dismiss'])
    await a.tap('exitPick','endRound')
    assert.deepEqual(a.game.u.hits.map(h=>h.act),['close','exitConfirm'])
    await a.tap('close')
    assert.equal(a.game.u.v.state,'playing')
    await b.tap('exitMenu')
    assert.deepEqual(b.game.u.hits.map(h=>h.arg).filter(Boolean),['pause','leave'])
    await b.tap('exitPick','pause')
    assert.equal(b.saved.pausedRoom,code);assert.equal(b.game.u.v,null)
    await b.game.action('resume');assert.equal(b.game.u.v.me,1)
  }
  await a.tap('exitMenu');await a.tap('exitPick','endRound');await a.tap('exitConfirm')
  for(const p of [a,b])assert.equal(p.game.u.v.state,'waiting')
  await a.tap('exitMenu');assert(!a.game.u.hits.some(h=>h.act==='start'))
  await a.tap('exitPick','dismiss');await a.tap('exitConfirm')
  for(const p of [a,b]){
    assert.equal(p.game.u.v,null);assert.equal(p.saved.code,'');assert.match(p.game.u.notice,/解散/)
  }
})
test('单机可保存暂离，也可二次确认后清空当前练习',async t=>{
  const a=ui(t,{})
  await a.game.action('practice')
  await a.tap('exitMenu');await a.tap('exitPick','pause')
  assert(a.saved.local)
  await a.game.action('practice')
  await a.tap('exitMenu');await a.tap('exitPick','finishLocal');await a.tap('exitConfirm')
  assert.equal(a.game.u.saved,null);assert.equal(a.saved.local,null);assert.equal(a.game.u.v,null)
})
test('同局电脑已出牌时仍能结束，不能跨新局重放旧确认',()=>{
  const r=R.create('a','123456',0)
  R.begin(r,0,()=>0.42)
  const req={action:'endRound',rev:r.rev,dealId:r.dealId,host:0}
  R.dispatch(r,'a',{action:'sync'},200000)
  assert(r.rev>req.rev)
  R.dispatch(r,'a',req,200001);assert.equal(r.state,'waiting')
  R.dispatch(r,'a',{action:'start',rev:r.rev,fill:true},200002)
  assert.throws(()=>R.dispatch(r,'a',req,200003),/更新/)
})
test('房主点击结束时正好在同步，等同步完成后只提交一次',async t=>{
  const {start,host,code}=table()
  start()
  let release,ended=0
  const game=create({online:true,read(){},save(){},call:async m=>{
    if(m.action==='sync')await new Promise(resolve=>{release=resolve})
    if(m.action==='endRound')ended++
    return {room:host.call(m.action,m)}
  }})
  t.after(()=>game.stop())
  await game.join(code)
  game.show()
  await new Promise(resolve=>setTimeout(resolve,220))
  assert.equal(typeof release,'function')
  await game.action('exitMenu');await game.action('exitPick','endRound')
  await game.action('exitConfirm');await game.action('exitConfirm')
  release();await new Promise(resolve=>setImmediate(resolve))
  assert.equal(ended,1);assert.equal(game.u.v.state,'waiting')
})
test('房主主动退出后新房主可继续管理，退出者不能中途重入',async t=>{
  const {ps,host,start,code}=table()
  start()
  const a=ui(t,host),b=ui(t,ps[1])
  await a.game.join(code);await b.game.join(code)
  await a.tap('exitMenu');await a.tap('exitPick','leave');await a.tap('exitConfirm')
  assert.equal(a.saved.code,'')
  assert.equal(b.game.u.v.host,1)
  assert.equal(b.game.u.v.state,'playing')
  assert(!b.game.u.v.seated[0])
  assert.throws(()=>host.call('join'),/未入座/)
  await b.tap('exitMenu')
  assert(b.game.u.hits.some(h=>h.arg==='dismiss'))
})
