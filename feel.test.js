const test=require('node:test'),assert=require('node:assert/strict')
const create=require('./controller'),F=require('./feel'),A=require('./arrange'),C=require('./cards')
const R=require('./room'),G=require('./game')
async function fixture(t,{online=true,hand=[1,14,27,40,6,19,10],top=null,mode='classic',reduced=false,w=390,h=645}={}){
  const room=R.create('me','123456',Date.now())
  R.begin(room,Date.now(),()=>.01)
  const g=room.game
  g.turn=0;g.hands[0]=hand.slice();g.top=top
  const store={local:room,sortPrefs:{deal:false},feel:{mode}},ops=[],labels=[]
  const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),fillText:s=>labels.push(s)},
    {get:(obj,k)=>obj[k]||(()=>{})})
  const game=create({online,read:k=>store[k],save:(k,v)=>store[k]=structuredClone(v),reducedMotion:()=>reduced,
    call:req=>req.action==='play'?new Promise(resolve=>ops.push({req,resolve})):Promise.resolve({room:structuredClone(R.view(room,'me'))})})
  game.setScreen(ctx,h,w)
  t.after(()=>game.stop())
  if(online)await game.join(room.code)
  else await game.action('practice')
  const u=game.u
  function point(act,arg){
    const a=u.hits.find(h=>h.act===act && (arg===undefined || h.arg===arg))
    assert(a,'missing '+act+' '+arg)
    return [a.x+(a.visible||a.w)/2,a.y+a.h/2]
  }
  function tap(act,arg){const p=point(act,arg);game.down(...p);game.up(...p)}
  const boundary=()=>Math.min(...u.hits.filter(h=>h.act==='card').map(h=>h.row))-63
  function pull(id){
    const [x,y]=point('card',id)
    game.down(x,y);game.drag(x,boundary()-46)
    return [x,y]
  }
  return {u,g,room,ctx,point,tap,pull,game,labels,ops,store,boundary}
}
for(const [w,h] of [[390,645],[708,382]])test('已选牌越线甩出只提交一次，拒绝后恢复牌序和选牌 '+w,async t=>{
  const {game,tap,pull,u,ops,labels}=await fixture(t,{w,h})
  tap('card',6);tap('card',19)
  const before=structuredClone([u.chosen,u.layout,u.undo,u.v])
  pull(6);assert(u.dragging.armed);assert(labels.includes('松手出牌 · 2 张'))
  const done=game.up()
  assert.equal(ops.length,1);assert.deepEqual(ops[0].req.ids,[6,19])
  assert.equal(u.motion.duration,160)
  assert(u.motion.from);assert.equal(u.preview.game.hand.length,5)
  game.up();await game.action('play');assert.equal(ops.length,1)
  ops[0].resolve({error:'牌桌已更新，请重试'});await done
  assert.deepEqual([u.chosen,u.layout,u.undo,u.v],before)
  assert(!u.dragging && !u.drop && !u.preview)
})
test('滑回、抬指坐标回到手区、切后台、取消、转屏和断网均不发送',async t=>{
  for(const how of ['back','release','cancel','hide','resize','offline']){
    const {game,tap,pull,u,ops,ctx}=await fixture(t)
    tap('card',10);const p=pull(10);assert(u.dragging.armed)
    if(how==='back')game.drag(...p)
    if(how==='cancel')game.cancel()
    if(how==='hide')game.hide()
    if(how==='resize')game.setScreen(ctx,382,708)
    if(how==='offline'){game.disconnected();assert(!u.dragging);u.disconnected=false}
    await game.up(...(how==='release'?p:[]))
    assert.deepEqual(u.chosen,[10],how);assert.equal(ops.length,0,how)
    assert(!u.dragging)
  }
})
test('不是本人回合、非法组合、上家更大、已关闭手势和未选牌不允许甩出',async t=>{
  for(const how of ['turn','illegal','blocked','disabled','fresh']){
    const {game,u,pull,tap,ops}=await fixture(t,{top:how==='blocked'?{seat:5,...C.identify([11],0)}:null})
    if(how==='turn')u.v.game.turn=1
    if(how==='illegal')tap('card',1)
    if(how==='disabled')u.feel.swipe=false
    if(how!=='fresh')tap('card',10)
    pull(10);assert(!u.dragging?.armed);game.up()
    assert.equal(ops.length,0,how)
  }
})
test('竖屏从第二排插入第一排不会打牌，横向先换位再上移也不甩出',async t=>{
  const hand=Array.from({length:27},(_,i)=>i)
  const {game,tap,u,point,ops}=await fixture(t,{hand})
  let cards=u.hits.filter(h=>h.act==='card')
  const id=cards.at(-1).arg
  tap('card',id)
  let [x,y]=point('card',id)
  game.down(x,y);game.drag(x,cards[0].row+35)
  assert(!u.dragging.toss);assert(u.drop)
  game.up();assert(!ops.length)
  cards=u.hits.filter(h=>h.act==='card')
  const other=cards[0].arg
  tap('card',other);[x,y]=point('card',other)
  game.down(x,y);game.drag(x+35,y);game.drag(x+35,100);game.up()
  assert(!ops.length)
})
test('横滑回退取消多选，拖到目标中央停留可合炸，撤销后分组恢复',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000})
  const {game,tap,point,u,ops}=await fixture(t)
  const ids=u.layout.order.filter(c=>C.value(c)===1)
  game.down(...point('card',ids[0]));game.drag(...point('card',ids[3]))
  assert.equal(u.chosen.length,4)
  game.drag(...point('card',ids[2]));game.up();assert.equal(u.chosen.length,3)
  const p=point('card',ids[3])
  game.down(...point('card',ids[0]));game.drag(...p)
  t.mock.timers.tick(300);assert(!u.dragging.merge)
  t.mock.timers.tick(25);assert.equal(u.dragging.merge.kind,'4张炸弹')
  game.up(...p)
  assert.equal(A.lockedGroups(u.layout)[0].length,4)
  assert.equal(u.undo.length,1);tap('undo');assert.deepEqual(u.layout.groups,[]);assert(!ops.length)
})
test('首次接触目标后离开、拖动标签、关闭合组均不意外合并',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000})
  const {game,tap,u,point,ops}=await fixture(t)
  tap('card',1);tap('card',14);tap('group');tap('pickGroup')
  game.down(...point('pickGroup'));game.drag(...point('card',27));t.mock.timers.tick(400)
  assert(!u.dragging.merge);game.cancel()
  for(const disabled of [false,true]){
    u.feel.combine=!disabled
    game.down(...point('card',1));game.drag(...point('card',27))
    if(!disabled)game.drag(...point('card',10))
    t.mock.timers.tick(450)
    assert(!u.dragging.merge);game.cancel()
  }
  assert.equal(u.layout.groups[0].length,2);assert.equal(ops.length,0)
})
test('单机甩牌、减少动态效果、断线期间手势、沉浸与极速偏好独立',async t=>{
  const {game,tap,u,g,pull,store}=await fixture(t,{online:false,reduced:true})
  tap('sorting');tap('feel');tap('feelMode','full');tap('feelOption','haptic');tap('close')
  assert.deepEqual(store.feel,{mode:'full',speech:true,speaker:'female',sound:true,haptic:false,swipe:true,combine:true})
  tap('card',10);pull(10);game.up()
  assert.equal(g.step,1);assert.deepEqual(g.top.ids,[10]);assert(!u.motion && !u.glide)
  assert.equal(F.duration('fast',{ids:[5]}),80)
  assert(F.duration('full',{ids:[5]})>130)
})
test('全桌历史只保留本轮各家最新动作，收牌及接风后清空',()=>{
  const g=G.deal()
  g.hands=[[1],[2,12],[3,15],[4],[5],[6]];g.turn=0
  const view=()=>F.onTable(G.view(g,1))
  G.play(g,0,[1]);G.play(g,1,[2]);G.play(g,2,[])
  assert.deepEqual(view()[0].ids,[1]);assert.deepEqual(view()[1].ids,[2]);assert.deepEqual(view()[2].ids,[])
  for(const seat of [3,4,5])G.play(g,seat,[])
  assert.deepEqual(view(),[]);assert.equal(g.turn,1)
  G.play(g,1,[12])
  assert.equal(view().filter(Boolean).length,1)
  for(const seat of [2,3,4,5])G.play(g,seat,[])
  assert.deepEqual(view(),[])
})
test('点数和报牌使用本局级牌，落牌时长随牌型变化',()=>{
  const moves=[[5],[5,18],[5,18,31],[1,2,3,4,5],[5,18,31,44],[52,53,106,107,160,161]]
  assert.deepEqual(moves.map(ids=>F.duration('classic',C.identify(ids,0))),[130,160,190,300,250,500])
  assert.equal(F.words({ids:[5,18]},5),'对七')
  assert.equal(F.words({ids:[53]},0),'大王')
  assert.equal(F.words({ids:[]},0),'不要')
})
test('真实纸牌音频可解码、开关生效，不支持声音或震动时不阻断游戏',()=>{
  const play=[],old=globalThis.AudioContext
  class AudioMock{
    constructor(){this.currentTime=0;this.state='running'}
    createBuffer(n,size,hz){return {pcm:new Float32Array(size),hz,getChannelData(){return this.pcm}}}
    createBufferSource(){return {connect(){},playbackRate:{},start(){play.push(this.buffer)},stop(){}}}
    createGain(){return {gain:{},connect(){}}}
    close(){return Promise.resolve()}
  }
  try{
    globalThis.AudioContext=AudioMock
    const prefs=F.preferences({})
    const audio=F.feedback(()=>prefs);audio.unlock()
    for(const effect of ['shuffle','deal','select','insert','group','error','land','turn','finish'])audio.cue(effect,{ids:[1],bomb:4})
    assert.equal(new Set(play).size,6)
    for(const buffer of play){
      assert.equal(buffer.hz,24000)
      assert(buffer.pcm.length>=3000 && buffer.pcm.some(n=>Math.abs(n)>.75))
      assert(buffer.pcm.every(n=>Math.abs(n)<=1))
    }
    const count=play.length;prefs.sound=false
    audio.cue('turn');assert.equal(play.length,count);audio.close()
  }finally{if(old)globalThis.AudioContext=old;else delete globalThis.AudioContext}
})
test('手牌移动动画保留起点，出牌被拒绝后从桌面回弹，最终归位',async t=>{
  let id=0
  const frames=new Map()
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000})
  globalThis.requestAnimationFrame=cb=>{frames.set(++id,cb);return id}
  globalThis.cancelAnimationFrame=k=>frames.delete(k)
  t.after(()=>{delete globalThis.requestAnimationFrame;delete globalThis.cancelAnimationFrame})
  const advance=ms=>{
    t.mock.timers.tick(ms)
    const f=[...frames.values()];frames.clear();for(const cb of f)cb()
  }
  const {game,u,ops,tap,pull}=await fixture(t)
  const start=structuredClone(u.positions)
  tap('arrange');assert(u.glide);assert.deepEqual(u.glide.from,start)
  advance(125);assert(u.glide.progress>0 && u.glide.progress<1)
  assert.equal(frames.size,1)
  advance(280);assert(!u.glide)
  tap('card',10);const old=structuredClone(u.positions)
  pull(10);const sent=game.up();assert(u.motion && u.glide)
  advance(165);assert(!u.motion);assert(u.preview)
  ops[0].resolve({error:'请求被拒绝'});await sent
  assert(u.glide);assert(u.positions[10].y<old[10].y)
  advance(205);assert.deepEqual(u.positions,old)
  game.stop();assert.equal(frames.size,0)
})
