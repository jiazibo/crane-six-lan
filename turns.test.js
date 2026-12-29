const test=require('node:test'),assert=require('node:assert/strict')
const R=require('./room'),T=require('./tribute')
const create=require('./controller'),paint=require('./paint')
function full(){
  const r=R.create('me','111222',0)
  r.users=['me','b','c','d','e','f']
  R.begin(r,100,()=>.01)
  return r
}
test('每人首次 120 秒，首轮过牌也计入，第二轮每人 60 秒，下一局重置',()=>{
  const r=full()
  for(let k=0;k<12;k++){
    const i=k%6,g=r.game
    assert.equal(g.turn,i)
    assert.equal(r.deadline-100,k<6?120000:60000)
    const move=i?[]:[g.hands[i][0]]
    R.move(r,move,100)
  }
  R.begin(r,100,()=>.3)
  assert.equal(r.deadline-100,120000)
  assert(r.game.acted.every(x=>!x))
})
test('首轮断线重连不重置，超时由服务端代出，电脑仍用 850 毫秒',()=>{
  const r=full()
  r.users[1]=null
  assert.equal(R.dispatch(r,'me',{action:'join'},119999),false)
  assert.equal(R.view(r,'me',119999).remaining,101)
  assert.equal(R.dispatch(r,'me',{action:'sync'},120100),true)
  assert.equal(r.game.step,1)
  assert.equal(r.deadline,120950)
  R.dispatch(r,'me',{action:'sync'},120950)
  assert.equal(r.game.step,2)
  assert.equal(r.deadline,240950)
})
test('选贡、还贡各 60 秒，不消耗任何座位首次出牌时间',()=>{
  const r=full(),g=r.game
  g.hands[4]=[52,2];g.hands[5]=[106,3]
  T.setup(g,[0,1,2,3,4,5])
  for(const phase of ['choose','return','return']){
    assert.equal(g.tribute.phase,phase)
    assert.equal(R.turnMs(r),60000)
    R.move(r,R.bot(g),50)
  }
  assert.equal(r.deadline,120050)
  assert(g.acted.every(x=>!x))
})
test('6 个视角各自的 6 个动画起点，落点在牌桌正中，过牌保留出牌人和相对阵营',()=>{
  for(let me=0;me<6;me++)for(let d=0;d<6;d++){
    const r=full(),seat=(me+d)%6
    r.game.turn=seat
    R.move(r,[r.game.hands[seat][0]],100)
    const v=R.view(r,r.users[me],100)
    const ui={mode:'cloud',v,seconds:120,chosen:[],motion:{seat,progress:0,pass:false}}
    const pos=[],labels=[]
    const ctx=new Proxy({translate:(...args)=>pos.push(args),fillText:s=>labels.push(s),createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
    paint(ui,ctx,645)
    assert.deepEqual(pos.pop(),[[195,506],[41,130],[116,94],[195,94],[274,94],[349,130]][d])
    ui.motion.progress=1
    paint(ui,ctx,645)
    assert.deepEqual(pos.pop(),[195,250.5])
    assert(labels.includes('120 秒'))
    const role=d===0?'自己':d%2?'对手':'队友'
    function checkOwner(){
      const slot=labels.findIndex((s,i)=>s===role && labels[i+1]?.startsWith((seat+1)+'号 '))
      assert(slot>=0 && labels[slot+2]==='单张')
    }
    checkOwner()
    assert(!labels.some(s=>/上手|当前/.test(s)))
    R.move(r,[],150)
    ui.v=R.view(r,r.users[me],150)
    ui.motion={seat:(seat+1)%6,progress:.4,pass:true}
    labels.length=0
    paint(ui,ctx,645)
    checkOwner()
    assert.deepEqual(pos.pop(),[195,250.5])
  }
})
test('新出牌只播一次，重复同步不延长倒计时，隐藏后不补播，切局清空',async()=>{
  const r=full()
  const game=create({online:true,read:()=>null,save(){},call:async()=>({room:R.view(r,'me',100)})})
  try{
    await game.join(r.code)
    assert(!game.u.motion)
    R.move(r,[r.game.hands[0][0]],100);r.rev++
    game.receive(R.view(r,'me',111100))
    const m=game.u.motion
    assert.equal(m.seat,0);assert(!m.pass)
    await game.join(r.code)
    assert.equal(game.u.motion,m);assert.equal(game.u.seconds,9)
    R.move(r,[],200);r.rev++
    game.receive(R.view(r,'me',200))
    assert.equal(game.u.motion.seat,1);assert(game.u.motion.pass)
    game.hide();game.show()
    assert(!game.u.motion)
    R.begin(r,300,()=>.01);r.rev++;r.round++
    game.receive(R.view(r,'me',300))
    assert(!game.u.motion);assert.equal(game.u.seconds,120)
  }finally{game.stop()}
})
test('单机时钟独立于网络，理牌不重置，切后台暂停，届时代出',async t=>{
  if(!t.mock.timers?.enable || +process.versions.node.split('.')[0]<22)return t.skip()
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000})
  const r=full()
  r.users.fill(null,1)
  const game=create({read:k=>k==='local'?r:null,save(){}})
  try{
    await game.action('practice')
    assert.equal(game.u.seconds,120)
    t.mock.timers.tick(115000)
    await game.action('edit')
    assert.equal(game.u.seconds,5)
    game.hide();t.mock.timers.tick(30000);game.show()
    assert.equal(game.u.seconds,5)
    t.mock.timers.tick(4999);assert.equal(r.game.step,0)
    t.mock.timers.tick(1);assert.equal(r.game.step,1)
    assert.equal(game.u.motion.seat,0)
    t.mock.timers.tick(600);assert(!game.u.motion)
  }finally{game.stop()}
})
test('横竖屏下按本人阵营提示压队友，自己、对手、无效选牌和首出不警告',()=>{
  const C=require('./cards')
  for(const [width,height] of [[390,645],[708,382]])for(let me=0;me<6;me++){
    const r=full()
    r.game.turn=me
    r.game.hands[me]=[1,2,3,4,5,6]
    const v=R.view(r,r.users[me],100)
    const ui={mode:'cloud',v,seconds:60,chosen:[3]}
    const texts=[]
    const ctx=new Proxy({fillText:(s,x,y)=>texts.push({s,x,y}),
      createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
    function check(top,ids,warn){
      v.game.top=top;ui.chosen=ids;texts.length=0
      paint(ui,ctx,height,null,width)
      const labels=texts.map(t=>t.s)
      assert(!labels.some(s=>/当前|上手/.test(s)))
      assert.equal(labels.some(s=>s.startsWith('压队友')),warn)
      if(warn)assert(labels.includes('压队友 · '+ids.length+' 张'))
      assert.equal(ui.hits.filter(h=>h.act==='play').length,ids.length?1:0)
      assert.equal(labels.filter(s=>s==='60 秒').length,1)
      assert(texts.find(t=>t.s==='60 秒').y>height*.55)
    }
    for(let d=1;d<=5;d++){
      const top={seat:(me+d)%6,...C.identify([2],0)}
      check(top,[3],d%2===0)
      check(top,[1],false)
      check(top,[],false)
      check(top,[3,4],false)
    }
    check(null,[3],false)
    check({seat:(me+2)%6,...C.identify([2,15],0)},[3,16],true)
    check({seat:(me+2)%6,...C.identify([2],0)},[3,16,29,42],true)
  }
})
test('六个视角横竖屏固定标出两个队友和三个对手，计时、过牌、名次均不遮盖阵营',()=>{
  const r=full()
  for(let me=0;me<6;me++)for(const [w,h] of [[390,645],[708,382],[1060,382]]){
    const entries=[]
    const ctx=new Proxy({fillText(s,x,y){entries.push({s,x,y,ink:this.fillStyle})},createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
    const v=R.view(r,r.users[me],100)
    v.names=Array(6).fill('春暖花开')
    const ui={mode:'cloud',v,seconds:4,chosen:[]}
    for(let turn=0;turn<6;turn++){
      v.game.turn=turn
      v.game.last=Array(6).fill('过')
      v.game.finish=[(turn+1)%6]
      entries.length=0
      paint(ui,ctx,h,null,w)
      const labels=entries.filter(e=>['队友','对手'].includes(e.s))
      assert.deepEqual(labels.map(e=>e.s),['对手','队友','对手','队友','对手'])
      assert.equal(new Set(labels.map(e=>e.ink)).size,2)
      assert(entries.some(e=>e.s==='4 秒'))
      for(const e of labels){
        assert(e.x>=14 && e.x<=w-14 && e.y>40)
        assert(!entries.some(q=>q.s==='4 秒' && Math.abs(e.y-q.y)<15 && Math.abs(e.x-q.x)<32))
      }
    }
  }
})
