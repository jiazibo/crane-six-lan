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
    const nicknames=['山川','白露','云舟','明月','清风','夜雨']
    r.game.turn=seat
    R.move(r,[r.game.hands[seat][0]],100)
    const v=R.view(r,r.users[me],100)
    v.names=nicknames
    const ui={mode:'cloud',v,seconds:120,chosen:[],motion:{seat,progress:0,pass:false}}
    const pos=[],labels=[]
    const ctx=new Proxy({translate:(...args)=>pos.push(args),fillText:s=>labels.push(s),createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
    paint(ui,ctx,645)
    assert.deepEqual(pos.pop(),[[195,506],[349,130],[274,94],[195,94],[116,94],[41,130]][d])
    ui.motion.progress=1
    paint(ui,ctx,645)
    assert.deepEqual(pos.pop(),[195,250.5])
    assert(labels.includes('120 秒'))
    const role=d===0?'自己':d%2?'对手':'队友'
    function checkOwner(){
      const nick=seat===me?'我':nicknames[seat]
      assert(labels.some((s,i)=>s===role && labels[i+1]===nick && labels[i+2]==='单张'))
    }
    checkOwner()
    assert(!labels.some(s=>/上手|当前/.test(s)))
    R.move(r,[],150)
    ui.v=R.view(r,r.users[me],150);ui.v.names=nicknames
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
    await game.action('sorting')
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
      const clock=texts.find(t=>t.s==='60 秒')
      const prompt=texts.find(t=>t.s==='轮到你出牌')
      const actions=ui.hits.find(h=>h.act==='hint')
      assert.equal(prompt.y,clock.y)
      assert(clock.y<actions.y-15 && clock.y>actions.y-40)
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

function tableLabels(ui,w,h){
  const labels=[]
  const ctx=new Proxy({fillText:(s,x,y)=>labels.push({s,x,y}),createLinearGradient:()=>({addColorStop(){}})},
    {get:(o,k)=>o[k]||(()=>{})})
  paint(ui,ctx,h,null,w)
  return labels
}
test('六个座位横竖屏从本人起向右逆时针轮转，五家过牌后回到本人',()=>{
  for(const [w,h] of [[390,645],[708,382],[1060,382]])for(let me=0;me<6;me++){
    const r=full()
    r.game.turn=me
    const names=['甲','乙','丙','丁','戊','己']
    for(let step=0;step<6;step++){
      const seat=(me+step)%6
      assert.equal(r.game.turn,seat)
      const v=R.view(r,r.users[me],100)
      v.names=names
      const labels=tableLabels({v,mode:'cloud',chosen:[],seconds:120},w,h)
      const clock=labels.find(t=>t.s==='120 秒')
      assert(clock)
      if(step>0){
        const name=labels.find(t=>t.s===names[seat])
        const center=w===390?name.x:name.x+3
        const expected=w===390?[0,349,274,195,116,41]:[0,w-86,w*.768,w/2,w*.232,86]
        assert(Math.abs(center-expected[step])<0.01)
        assert(Math.abs(clock.x-center-(w===390?0:49))<0.01)
      }
      R.move(r,step?[]:[r.game.hands[seat][0]],100)
    }
    assert.equal(r.game.turn,me)
    assert.equal(r.game.top,null)
  }
})
test('余牌仅 1 至 10 张显示，超过 10 张隐藏，出完报排名，单机和好友房一致',()=>{
  for(const [w,h] of [[390,645],[708,382],[1060,382]])for(const mode of ['cloud','local']){
    const r=full()
    const v=R.view(r,'me',100)
    v.seated=[true,false,true,false,true,false]
    const hand=v.game.hand
    for(const n of [27,11,10,9,1,0]){
      v.game.hand=hand.slice(0,n)
      v.game.counts=[n,11,10,1,0,27]
      v.game.finish=n?[4]:[4,0]
      for(const arranged of [false,true]){
        const ui={v,mode,chosen:[],seconds:60}
        if(arranged)ui.layout={order:v.game.hand,groups:[]}
        const labels=tableLabels(ui,w,h).map(t=>t.s)
        const counts=labels.filter(s=>/^\d+\s*张$/.test(s)).map(s=>parseInt(s))
        assert.deepEqual(counts.sort((a,b)=>a-b),[1,10])
        assert(labels.includes('头游'))
        const mine=labels.find(s=>/^(我 · )?青队( · \d+\s*张)?$/.test(s))
        assert(mine)
        assert.equal(mine.match(/(\d+)\s*张/)?.[1],n>0 && n<=10?String(n):undefined)
        assert(!labels.some(s=>/(11|27)\s*张/.test(s)))
      }
    }
  }
})

test('横竖屏昵称按长度缩放，过牌保留整框高亮，压牌转移高亮，收墩清除',()=>{
  for(const [w,h] of [[390,645],[708,382],[1060,382]]){
    const r=full()
    r.game.turn=1
    const v=R.view(r,'me',100),g=v.game
    v.names=['我','清风','小白兔','春暖花开','松山','']
    v.seated[5]=false
    const ui={mode:'cloud',v,chosen:[],seconds:120}
    function draw(expected){
      const frames=[],labels=[]
      const ctx=new Proxy({
        createLinearGradient:()=>({stops:[],addColorStop(i,color){this.stops[i]=color}}),
        fill(){if(this.fillStyle.stops && ['#ff636b','#4de2bb'].includes(this.fillStyle.stops[0]))frames.push(this.fillStyle.stops)},
        fillText(s,x,y,width){labels.push({s,width,size:parseFloat(this.font.split(' ')[1]),color:this.fillStyle})}
      },{get:(o,k)=>o[k]||(()=>{})})
      paint(ui,ctx,h,null,w)
      assert.deepEqual(frames,expected?[expected]:[])
      assert(!labels.some(t=>/^\d+号|电脑/.test(t.s)))
      assert.equal(labels.filter(t=>t.s==='已出牌'||t.s==='我已出牌').length,expected?1:0)
      const seat=s=>labels.find(t=>t.s===s && t.width===58)
      assert.equal(seat('明月').size,w>h?29:26)
      assert(seat('清风').size>seat('小白兔').size && seat('小白兔').size>seat('春暖花开').size)
      return seat
    }
    const red=['#ff636b','#ffbd83'],green=['#4de2bb','#b3ffe1']
    draw(null)
    g.top={seat:1,kind:'单张',ids:[3]};g.counts[1]=10;g.turn=2
    assert.equal(draw(red)('清风').color,'#430516')
    g.last[2]='过';g.turn=3;ui.motion={seat:2,pass:true,progress:.4}
    assert.equal(draw(red)('清风').color,'#430516')
    ui.motion=null;g.top={seat:4,kind:'单张',ids:[4]};g.turn=5
    const moved=draw(green)
    assert.equal(moved('清风').color,'#fff3d4')
    assert.equal(moved('松山').color,'#003932')
    g.top={seat:0,kind:'单张',ids:[5]};g.turn=1
    draw(green)
    g.top=null;g.turn=0
    draw(null)
  }
})
test('本人回合在按钮上方显示唯一倒计时，最后十秒转红，托管、发牌、旁家与结算不提示',()=>{
  const r=full(),v=R.view(r,'me',100)
  const ui={mode:'cloud',v,seconds:11,chosen:[]}
  v.game.turn=v.me
  const draw=(w,h)=>{
    const texts=[]
    const ctx=new Proxy({fillText(s,x,y){texts.push({s,x,y,color:this.fillStyle})},
      createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
    paint(ui,ctx,h,null,w)
    return texts
  }
  for(const [w,h] of [[390,645],[390,844],[708,382],[1060,382]]){
    ui.seconds=11
    const banner=()=>draw(w,h).filter(t=>t.s==='轮到你出牌')
    const [normal]=banner()
    assert(normal)
    assert.equal(normal.color,'#39220e')
    ui.seconds=10
    assert.equal(banner()[0].color,'#fffaf2')
    assert(!ui.hits.some(a=>normal.x>=a.x && normal.x<a.x+a.w && normal.y>=a.y && normal.y<a.y+a.h))
    ui.fast=true;assert.equal(banner().length,0);ui.fast=false
    ui.dealing={progress:.1};assert.equal(banner().length,0);ui.dealing=null
    v.game.turn=1;assert.equal(banner().length,0);v.game.turn=v.me
    v.game.tribute={phase:'choose'}
    assert.equal(paint.turnPrompt(ui),'轮到你选贡')
    v.game.tribute.phase='return'
    assert.equal(paint.turnPrompt(ui),'轮到你还贡')
    v.game.tribute=null
    v.state='finished';assert.equal(paint.turnPrompt(ui),'');v.state='playing'
  }
})
test('回合高亮只在切换时播放，重复同步不重播，后台收到牌桌更新时改变标签提醒',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:100})
  const r=full(),labels=[]
  const game=create({online:true,read(){},save(){},call:async()=>({room:R.view(r,'me')}),
    turnTitle:label=>labels.push(label)})
  t.after(()=>game.stop())
  await game.join(r.code)
  assert.deepEqual(labels,['轮到你出牌'])
  t.mock.timers.tick(350)
  assert(game.u.turnPulse>.9)
  t.mock.timers.tick(1100)
  assert.equal(game.u.turnPulse,0)
  await game.join(r.code);t.mock.timers.tick(350)
  assert.equal(game.u.turnPulse,0)
  assert.equal(labels.length,1)
  R.move(r,[r.game.hands[0][0]],Date.now());r.rev++
  game.receive(R.view(r,'me'));assert.equal(labels.at(-1),'')
  game.hide()
  for(let i=1;i<6;i++){R.move(r,[],Date.now());r.rev++;game.receive(R.view(r,'me'))}
  assert.equal(labels.at(-1),'轮到你出牌')
  game.show()
  await game.action('auto');assert.equal(labels.at(-1),'')
  await game.action('auto');assert.equal(labels.at(-1),'轮到你出牌')
})
