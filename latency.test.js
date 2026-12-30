const test=require('node:test'),assert=require('node:assert/strict')
const R=require('./room'),create=require('./controller')

async function table(t,{pass=false,reduced=false}={}){
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000})
  const r=R.create('me','261345',Date.now())
  R.begin(r,Date.now(),()=>.01)
  if(pass){
    r.game.turn=5
    R.move(r,[r.game.hands[5][0]],Date.now())
  }
  const view=()=>structuredClone(R.view(r,'me'))
  const labels=[],sent=[]
  const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),fillText:s=>labels.push(s)},
    {get:(o,k)=>o[k]||(()=>{})})
  const game=create({online:true,read:()=>null,save(){},reducedMotion:()=>reduced,
    call:req=>req.action==='play'?new Promise(resolve=>sent.push({req,resolve})):
      Promise.resolve({room:view(),latency:287})})
  t.after(()=>game.stop())
  game.setScreen(ctx,382,708)
  await game.join(r.code)
  assert(labels.includes('287 ms'))
  labels.length=0
  const {u}=game
  if(!pass)u.chosen=[u.v.game.hand[0]]
  const apply=()=>{
    const {req,resolve}=sent[0]
    R.dispatch(r,'me',req)
    resolve({room:view(),ack:{op:req.op,result:'applied'},latency:Date.now()-10000})
  }
  return {game,u,r,view,sent,apply,labels}
}

for(const delay of [80,650])test('出牌即时预览只飞一次，确认耗时 '+delay+' ms',async t=>{
  const {game,u,sent,apply,labels}=await table(t)
  const snapshot=structuredClone(u.v)
  const done=game.action('play')
  assert.equal(sent.length,1)
  assert.deepEqual(u.v,snapshot)
  assert.equal(u.preview.game.hand.length,26)
  assert.equal(u.preview.layout.order.length,26)
  assert(labels.some(s=>/出牌 1 张.*确认中/.test(s)))
  assert(!u.hits.some(h=>['play','pass','card','pickGroup'].includes(h.act)))
  const flight=u.motion
  assert.equal(flight.duration,130)
  await game.action('play')
  await game.action('pass')
  assert.equal(sent.length,1)
  t.mock.timers.tick(delay)
  apply();await done
  assert.equal(u.preview,null)
  assert.equal(u.motion,delay<flight.duration?flight:null)
  assert.equal(u.v.game.step,1)
  assert.equal(u.v.game.hand.length,26)
  assert.equal(u.latency,delay)
  assert.deepEqual(u.chosen,[])
})
test('过牌先反馈，等待时仍能查看上家的牌和真实牌谱',async t=>{
  const {game,u,apply,labels}=await table(t,{pass:true})
  const old=structuredClone(u.v)
  const done=game.action('pass')
  assert(labels.some(s=>/已过牌.*确认中/.test(s)))
  assert.deepEqual(u.preview.game.top,old.game.top)
  assert.equal(u.motion,null)
  await game.action('log')
  assert.equal(u.panel,'log')
  assert.deepEqual(u.v,old)
  await game.action('close')
  apply();await done
  assert.equal(u.preview,null)
  assert.equal(u.v.game.last[0],'过')
  assert.equal(u.v.game.step,2)
})
test('服务器拒绝时原选牌、分组和理牌前快照不变',async t=>{
  const {game,u,sent}=await table(t)
  await game.action('arrange')
  u.chosen=[u.layout.order[0]]
  const original=()=>structuredClone([u.chosen,u.layout,u.undo,u.v])
  const before=original()
  const done=game.action('play')
  assert(u.preview)
  sent[0].resolve({error:'牌桌已更新，请重试'})
  await done
  assert.equal(u.preview,null)
  assert.equal(u.motion,null)
  assert.deepEqual(original(),before)
  assert.match(u.notice,/牌桌已更新/)
})
test('超时托管先推送另一手，延迟回执不能覆盖新状态',async t=>{
  const {game,u,r,view,sent}=await table(t)
  const done=game.action('play')
  const stale=view()
  const other=u.v.game.hand[1]
  R.move(r,[other],Date.now());r.rev++
  game.receive(view())
  sent[0].resolve({room:stale,ack:{op:sent[0].req.op,result:'timeout'}})
  await done
  assert.equal(u.preview,null)
  assert.deepEqual(u.v.game.top.ids,[other])
  assert.match(u.notice,/超时/)
})
test('无效牌型和首出过牌不发送，减少动态效果时仍有预览',async t=>{
  const {game,u,sent,apply}=await table(t,{reduced:true})
  const card=u.chosen[0]
  u.chosen=[card,card]
  await game.action('play');await game.action('pass')
  assert.equal(u.preview,null)
  assert.equal(sent.length,0)
  u.chosen=[card]
  const done=game.action('play')
  assert(u.preview)
  assert.equal(u.motion,null)
  apply();await done
  assert.equal(u.motion,null)
})
