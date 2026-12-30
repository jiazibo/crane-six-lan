const test=require('node:test'),assert=require('node:assert/strict')
const R=require('./room'),A=require('./arrange'),C=require('./cards'),T=require('./tribute')
const create=require('./controller')
const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
async function table(t,hand,cache={},init){
  const r=R.create('me','123456',Date.now())
  R.begin(r,Date.now(),()=>.01)
  r.game.turn=0
  if(hand)r.game.hands[0]=hand.slice()
  init?.(r)
  const calls=[]
  const game=create({online:true,read:k=>cache[k],save:(k,v)=>cache[k]=structuredClone(v),
    call:async m=>{calls.push(m.action);return {room:R.view(r,'me')}}})
  t.after(()=>game.stop())
  game.setScreen(ctx,645,390)
  await game.join(r.code)
  const u=game.u
  const get=(act,arg)=>u.hits.find(h=>h.act===act && (arg===undefined || h.arg===arg))
  const tap=(act,arg)=>{
    const a=get(act,arg)
    assert(a,'missing '+act+' '+arg)
    game.down(a.x+(a.visible||a.w)/2,a.y+a.h/2);game.up()
  }
  return {r,game,u,get,tap,calls}
}
test('自动分组点击锁定、合并、拆组、解锁，理牌不改出牌区域也不向房间发请求',async t=>{
  const {u,tap,get,calls}=await table(t,[5,18,31,44,8,21,12])
  const controls=()=>['pass','hint','play'].map(act=>get(act)?.x)
  const before=controls()
  tap('card',5);tap('card',18);tap('group')
  assert.deepEqual(A.lockedGroups(u.layout),[[5,18]])
  tap('arrange')
  assert.deepEqual(A.lockedGroups(u.layout),[[5,18]])
  tap('card',31);tap('lock')
  assert.equal(A.lockedGroups(u.layout).length,2)
  tap('card',31);tap('card',5)
  assert.equal(get('play').x,209)
  tap('group')
  assert.equal(A.lockedGroups(u.layout)[0].length,4)
  tap('card',5);tap('lock')
  assert.deepEqual(A.lockedGroups(u.layout),[])
  tap('card',31);tap('ungroup')
  assert(!u.layout.groups.flat().includes(31))
  assert.deepEqual(controls(),before)
  assert.deepEqual(calls,['join'])
})
test('拖分组标签整体移动并保护相邻锁定组，撤销恢复原位置',async t=>{
  const {u,game,tap,get}=await table(t,[1,14,6,19,11,24])
  tap('arrange');tap('pickGroup',0);tap('lock')
  const old=structuredClone(u.layout),src=get('pickGroup',0)
  const last=u.hits.filter(h=>h.act==='card').at(-1)
  game.down(src.x+4,src.y+6);game.drag(last.x+last.w-1,last.y+24)
  assert(u.drop);game.up()
  assert.deepEqual(u.layout.groups.at(-1),old.groups[0])
  assert.deepEqual(A.lockedGroups(u.layout),[old.groups[0]])
  tap('undo');assert.deepEqual(u.layout,old)
})
test('20 步撤销跨重连，超过上限淘汰最早记录',async t=>{
  const cache={},hand=[3,16,7,20,10]
  const {game,tap,u}=await table(t,hand,cache)
  tap('arrange')
  const states=[]
  for(let i=0;i<24;i++){
    states.push(structuredClone(u.layout));tap('pickGroup',0);tap('lock')
  }
  assert.equal(u.undo.length,20)
  game.stop()
  const next=await table(t,hand,cache)
  for(const prior of states.slice(-20).reverse()){
    next.tap('undo');assert.deepEqual(next.u.layout,prior)
  }
  assert(!next.get('undo'))
})
test('长按智能理牌打开设置且松手不触发理牌，开关及偏好重开后仍有效',async t=>{
  const cache={},a=await table(t,null,cache)
  assert(a.u.layout.auto);assert(a.u.undo.length===1)
  const btn=a.get('arrange')
  a.game.down(btn.x+5,btn.y+5)
  await new Promise(resolve=>setTimeout(resolve,540))
  a.game.up()
  assert.equal(a.u.panel,'sorting')
  a.tap('mode','reserve')
  for(const k of ['deal','lock','badge'])a.tap('preference',k)
  a.tap('close');assert.equal(a.u.undo.length,1)
  a.game.stop();delete cache.arrange_cloud
  const b=await table(t,null,cache)
  assert.deepEqual(b.u.prefs,{deal:false,badge:false,lock:false,mode:'reserve'})
  assert.equal(b.u.layout.groups.length,0)
  for(const c of b.u.layout.order.slice(0,2))b.tap('card',c)
  b.tap('group')
  assert.deepEqual(A.lockedGroups(b.u.layout),[])
  b.tap('arrange')
  assert(!b.u.layout.groups.flat().some(c=>C.wild(c,0)))
})
test('选贡还贡期间不理牌，交换完成后只自动整理一次',async t=>{
  const {r,game,u,get}=await table(t,null,{},r=>T.setup(r.game,[0,2,4,1,3,5]))
  assert(T.pending(r.game));assert(!u.layout);assert(!get('arrange'))
  while(T.pending(r.game)){
    R.move(r,R.bot(r.game),Date.now());r.rev++;game.receive(R.view(r,'me'))
  }
  assert(u.layout.auto);assert.equal(u.undo.length,1)
  assert.deepEqual(C.sort(u.layout.order,0),C.sort(r.game.hands[0],0))
  await game.action('undo');r.rev++;game.receive(R.view(r,'me'))
  assert.equal(u.layout.groups.length,0)
})
test('四种偏好可区分，最少手数改善分法，炸弹优先可保三张补炸',()=>{
  const hand=[53,161,121,0,38,146,65,24,77,103,48,75,74,128]
  const run=(h,mode)=>A.arrangeRemaining(A.plain(h,0),0,true,mode)
  assert(A.summary(run(hand,'fewest'),0).turns<A.summary(run(hand,'balanced'),0).turns)
  const clash=[1,2,3,4,5,18,31,13,11]
  assert(run(clash,'balanced').groups.some(g=>A.label(g,0)==='同花顺'))
  assert(run(clash,'bombs').groups.some(g=>g.includes(13) && C.identify(g,0).bomb===4))
  assert(!run(clash,'reserve').groups.flat().includes(13))
})
test('十连同花显示两套和四种备选，全部成组仅记一步，可撤销且不直接出牌',async t=>{
  const {tap,u,calls,get}=await table(t,[1,2,3,4,5,6,7,8,9,10])
  const before=structuredClone(u.layout),plan=A.flushPlan(u.layout,0)
  assert.equal(plan.main.length,2);assert.equal(plan.other.length,4)
  const seen=new Set()
  for(let i=0;i<6;i++){
    tap('flush');assert(!u.panel && get('play') && get('flush'))
    assert.equal(u.chosen.length,5)
    seen.add(C.identify(u.chosen,0).high)
    assert.deepEqual(u.layout,before)
  }
  assert.equal(seen.size,6)
  tap('flush');tap('groupRuns')
  assert.equal(A.lockedGroups(u.layout).length,2)
  assert.equal(A.flushPlan(u.layout,0).main.length,0)
  assert.equal(u.undo.length,1);tap('undo');assert.deepEqual(u.layout,before)
  assert.deepEqual(calls,['join'])
})
test('同花顺最大套数可用重复牌及一张配牌释放共享点数，同一张实体牌不能复用',()=>{
  for(const hand of [[1,2,3,4,5,55,56,57,58,59],[1,2,3,4,5,6,7,8,9,13]]){
    const {main}=A.flushPlan(A.plain(hand,0),0)
    assert.equal(main.length,2)
    assert.equal(new Set(main.flatMap(m=>m.ids)).size,10)
    assert(main.every(m=>C.identify(m.ids,0).kind==='同花顺'))
  }
})
test('点花优先选不拆炸的天然同花顺，未锁定残组失效后回到散牌，玩家自定义组保留',async t=>{
  const {tap,u}=await table(t,[1,2,3,4,5,18,31,44,34,35,36,37,38])
  tap('arrange');tap('flush');assert.deepEqual([...u.chosen].sort(),[34,35,36,37,38]);tap('lock')
  assert.equal(A.lockedGroups(u.layout).length,1)
  assert(u.layout.groups.some(g=>C.identify(g,0).bomb===4))
  const layout={order:[1,2,3,4,5,7,9],groups:[[1,2,3,4,5],[7,9]],manualIds:[7,9]}
  assert.deepEqual(A.move(layout,[1,2],0,true).groups,[[1,2],[7,9]])
})
test('必须拆组时先拆普通组再拆锁定组，提示不会修改分组',async t=>{
  const {u,tap}=await table(t,[5,18,9,22],{},r=>{r.game.top={...C.identify([3],0),seat:1}})
  tap('arrange');tap('card',5);tap('lock')
  const before=structuredClone(u.layout)
  tap('hint');assert.equal(C.value(u.chosen[0]),9)
  tap('hint');assert.equal(C.value(u.chosen[0]),5);assert.match(u.notice,/锁定组/)
  assert.deepEqual(u.layout,before)
})
test('竖屏三套同花顺批量锁定后用散牌补行，三组不跨行也不重排锁定牌',async t=>{
  const hand=[53,52,13,12,25,11,10,22,8,6,5,18,31,44,4,3,2,1,16,29,42,9,17,20,21,46,49]
  const {tap,u}=await table(t,hand)
  tap('flush');assert(!u.notice);tap('flush');assert.match(u.notice,/拆炸/);tap('groupRuns')
  assert.equal(A.lockedGroups(u.layout).length,3)
  for(const g of u.layout.groups){
    assert.equal(new Set(u.hits.filter(h=>h.act==='card' && g.includes(h.arg)).map(h=>h.row)).size,1)
    assert(C.identify(g,0))
  }
  assert.deepEqual(C.sort(u.layout.order,0),C.sort(hand,0))
})

test('花直接选中五张，不动锁定组；无可用方案时不清空手选牌',async t=>{
  const {tap,u,calls,game}=await table(t,[1,2,3,4,5,55,56,57,58,59,52])
  tap('flush')
  const a=u.chosen.slice()
  assert.equal(a.length,5)
  tap('flush')
  const b=u.chosen.slice()
  assert.equal(new Set([...a,...b]).size,10)
  tap('group')
  assert.equal(A.lockedGroups(u.layout).length,1)
  tap('flush');assert.deepEqual(new Set(u.chosen),new Set(a))
  tap('group');assert.equal(A.lockedGroups(u.layout).length,2)
  tap('card',52)
  await game.action('flush')
  assert.match(u.notice,/没有同花顺/);assert.deepEqual(u.chosen,[52])
  assert(!u.panel);assert.deepEqual(calls,['join'])
})
test('花选好后可直接出牌，取消重选从第一套开始',async t=>{
  const {tap,u,calls,get}=await table(t,[1,2,3,4,5,6,7,8,9,10,52])
  tap('flush');const first=u.chosen.slice()
  tap('flush');tap('clear');assert(!u.chosen.length)
  tap('flush');assert.deepEqual(u.chosen,first)
  assert(get('play') && !u.panel);assert.deepEqual(calls,['join'])
  tap('play');assert.deepEqual(calls,['join','play'])
})
