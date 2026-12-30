const test=require('node:test'),assert=require('node:assert/strict')
const R=require('./room'),create=require('./controller')
function room(){
  const r=R.create('me','123456',Date.now())
  R.begin(r,Date.now(),()=>.034)
  return r
}
function advance(r,n=1){
  for(let i=0;i<n && !r.game.done;i++){
    R.move(r,R.bot(r.game),Date.now())
    r.rev++
  }
}
function display(game){
  const labels=[]
  const ctx=new Proxy({fillText:s=>labels.push(s),createLinearGradient:()=>({addColorStop(){}})},
    {get:(o,k)=>o[k]||(()=>{})})
  const resize=(w,h)=>{labels.length=0;game.setScreen(ctx,h,w)}
  resize(390,645)
  const tap=(act,arg)=>{
    const hit=game.u.hits.find(h=>h.act===act && h.arg===arg)
    assert(hit,act+' '+arg)
    labels.length=0
    game.down(hit.x+hit.w/2,hit.y+hit.h/2);game.up()
  }
  const numbers=()=>labels.filter(s=>/^#\d+$/.test(s)).map(s=>+s.slice(1))
  return {resize,tap,numbers,labels}
}
test('所有座位重连后可见同一局完整出牌与过牌，未出牌、无效操作和新局不留记录',()=>{
  const r=room(),expected=[]
  r.users=['me','b','c','d','e','f']
  const before=R.view(r,'me')
  assert.throws(()=>R.move(r,[],Date.now()),/首出/)
  while(!r.game.done){
    // Force a long record independently of the current bot's winning strategy.
    const seat=r.game.turn
    const ids=r.game.step<108?(r.game.top?[]:r.game.hands[seat].slice(-1)):R.bot(r.game)
    R.move(r,ids,Date.now())
    expected.unshift({seat,ids:ids.slice(),kind:ids.length?r.game.top.kind:'过'})
    assert.equal(r.game.step,expected.length)
    assert(expected.length<1000)
  }
  assert(expected.length>100 && expected.some(m=>!m.ids.length))
  assert.deepEqual(before.game.history,[])
  for(const uid of r.users){
    const v=JSON.parse(JSON.stringify(R.view(r,uid)))
    assert.equal(v.state,'finished')
    assert.deepEqual(v.game.history,expected)
    assert(!v.game.hands)
  }
  R.begin(r,Date.now(),()=>.4)
  assert.deepEqual(r.game.history,[])
  assert.equal(r.game.step,0)
})
test('结算页逐页能看到本局每条记录，开局与最新可直达，旋转屏幕保留首手',async t=>{
  const r=room()
  advance(r,1000)
  const game=create({online:false,read:k=>k==='local'?r:null,save(){}})
  t.after(()=>game.stop())
  const {tap,numbers,resize,labels}=display(game)
  await game.action('practice')
  tap('log')
  const all=new Set(numbers())
  while(game.u.hits.some(h=>h.act==='logPage' && h.arg===1)){
    const old=game.u.logOffset
    tap('logPage',1)
    assert(game.u.logOffset>old)
    numbers().forEach(n=>all.add(n))
  }
  assert.deepEqual([...all],Array.from({length:r.game.step},(_,i)=>r.game.step-i))
  tap('logPage','latest')
  assert.equal(numbers()[0],r.game.step)
  tap('logPage','first')
  resize(780,382)
  assert.equal(numbers().at(-1),1)
  tap('close');tap('next');tap('log')
  assert(labels.includes('还没有人出牌'))
})
test('好友房滑动不改选牌，顶部跟随出牌，回看位置保持至结算，开新局退出牌谱',async t=>{
  const r=room()
  advance(r,35)
  const game=create({online:true,read:()=>null,save(){},call:async()=>({room:R.view(r,'me')})})
  t.after(()=>game.stop())
  const {tap,labels,numbers}=display(game)
  await game.join(r.code)
  const chosen=[game.u.v.game.hand[0]]
  game.u.chosen=chosen.slice()
  tap('log')
  const {y}=game.u.hits.find(h=>h.act==='logList')
  game.down(130,y+200);game.drag(130,y+200-game.u.logMetrics.step*3);game.cancel()
  assert.equal(game.u.logOffset,3)
  assert.deepEqual(game.u.chosen,chosen)
  const update=()=>{labels.length=0;game.receive(R.view(r,'me'))}
  advance(r,3);update()
  assert.equal(numbers()[0],32)
  tap('logPage','latest')
  advance(r);update()
  assert.equal(numbers()[0],39)
  tap('logPage','first')
  advance(r,1000);update()
  assert.equal(numbers().at(-1),1)
  assert(labels.includes('已结算'))
  R.begin(r,Date.now(),()=>.4);r.rev++;update()
  assert.equal(game.u.panel,'')
  tap('log')
  assert(labels.includes('还没有人出牌'))
})
