const test=require('node:test'),assert=require('node:assert/strict')
const vm=require('node:vm')
const {bundle}=require('./server')
const R=require('./room'),S=require('./score')
function browser(){
  const room=R.create('me','',Date.now())
  R.begin(room,Date.now(),()=>.034)
  const elements={},events={},style={paddingTop:0,paddingBottom:0,paddingLeft:0,paddingRight:0}
  const traces=[]
  const viewport={addEventListener:(k,cb)=>{events['visual'+k]=cb}}
  const ctx=new Proxy({translate:(...v)=>traces.push(v),createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
  const element=k=>elements[k] ||= {style:{},getContext:()=>ctx,hidden:true,
    getBoundingClientRect(){return {left:40,top:6,width:parseFloat(this.style.width),height:parseFloat(this.style.height)}}}
  const sim=vm.createContext({
    window:{visualViewport:viewport,PointerEvent:class{},addEventListener:(k,cb)=>{events[k]=cb}},innerWidth:390,innerHeight:844,devicePixelRatio:2,
    document:{getElementById:element,querySelector:element,addEventListener(){}},getComputedStyle:()=>style,
    localStorage:{getItem:k=>k==='craneLan_local'?JSON.stringify(room):null,setItem(){}},
    URLSearchParams,Image:class{},location:{search:''},crypto:require('node:crypto').webcrypto,setTimeout,clearTimeout})
  vm.runInContext(bundle(),sim)
  const game=vm.runInContext('game',sim),canvas=element('canvas')
  function resize(w,h,side=0,bottom=0){
    sim.innerWidth=w;sim.innerHeight=h;style.paddingLeft=style.paddingRight=side;style.paddingBottom=bottom
    events.resize()
    const b=canvas.getBoundingClientRect()
    assert(b.width<=w-2*side+.001 && b.height<=h-bottom+.001)
    assert.equal(game.u.width>390,w>h)
    for(const hit of game.u.hits){
      assert(hit.x>=0 && hit.y>=0 && hit.x+hit.w<=game.u.width+.01,hit.act)
      assert(hit.y+hit.h<=b.height*game.u.width/b.width+.01,hit.act)
    }
  }
  function find(act){const h=game.u.hits.find(h=>h.act===act);assert(h,act);return h}
  function point(hit,act='down',offset){
    const b=canvas.getBoundingClientRect(),scale=b.width/game.u.width
    canvas['onpointer'+act]({clientX:b.left+(hit.x+(offset??(hit.visible||hit.w)/2))*scale,clientY:b.top+(hit.y+hit.h/2)*scale})
  }
  function tap(hit){point(typeof hit==='string'?find(hit):hit);canvas.onpointerup()}
  const cards=()=>game.u.hits.filter(h=>h.act==='card')
  return {game,canvas,viewport,events,style,start:element('startGame'),resize,cards,find,tap,point,traces}
}
test('竖屏转横屏再转回，手牌、选中组、手动拖动和倒计时保持正确',async()=>{
  const {game,cards,resize,tap,point,canvas}=browser()
  try{
    await game.action('practice')
    assert.equal(new Set(cards().map(h=>h.row)).size,2)
    tap('arrange');tap('pickGroup')
    const u=game.u,layout=JSON.stringify(u.layout),selected=u.chosen.slice(),before=u.seconds
    assert(selected.length>1)
    for(const size of [[844,390,47,21],[667,375],[932,330,45,21],[1024,768],[390,844],[360,640],[844,390]]){
      resize(...size)
      assert.equal(cards().length,27)
      assert.equal(new Set(cards().map(h=>h.row)).size,size[0]>size[1]?1:2)
      assert.deepEqual(u.chosen,selected);assert.equal(JSON.stringify(u.layout),layout)
      assert.equal(u.seconds,before)
    }
    tap('pickGroup');assert.equal(u.chosen.length,0)
    const final=cards()[26]
    const group=u.layout.groups.find(ids=>ids.includes(final.arg))
    tap(final);assert.deepEqual([...u.chosen],group?[...group]:[final.arg])
    tap(final);tap('sorting');tap('byRank')
    const plain=JSON.stringify(u.layout);tap(cards()[0])
    const first=cards()[0]
    point(first);point(cards()[26],'move',43)
    assert(u.drop)
    resize(390,844)
    assert(!u.drop);assert.equal(JSON.stringify(u.layout),plain)
    canvas.onpointerup()
    resize(844,390,47,21)
    point(cards()[0]);point(cards()[26],'move',43);canvas.onpointerup()
    assert.equal(u.layout.order[26],first.arg)
    resize(390,844)
    assert.equal(u.layout.order[26],first.arg)
    assert.equal(u.v.game.step,0)
  }finally{game.stop()}
})
test('横屏大厅、开局原生按钮、规则、选贡和结算的点击区域随画布缩放',async()=>{
  const {game,resize,tap,find,start,canvas}=browser()
  try{
    resize(812,375,44,21)
    tap('rules');tap('score');tap('close')
    const room=R.create('me','123456',Date.now())
    game.u.mode='cloud';game.u.v=R.view(room,'me')
    for(const size of [[390,844],[812,375,44,21],[1024,768]]){
      resize(...size)
      const hit=find('start'),b=canvas.getBoundingClientRect(),scale=b.width/game.u.width
      assert.equal(start.hidden,false)
      assert(Math.abs(parseFloat(start.style.left)-b.left-hit.x*scale)<.001)
      assert(Math.abs(parseFloat(start.style.top)-b.top-hit.y*scale)<.001)
      assert(Math.abs(parseFloat(start.style.width)-hit.w*scale)<.001)
    }
    R.begin(room,Date.now(),()=>.01)
    const g=room.game
    g.tribute={phase:'choose',offers:[{from:2,card:53},{from:3,card:107}]}
    game.u.v=R.view(room,'me')
    resize(708,382)
    assert(start.hidden);tap('offer');assert.equal(game.u.chosen[0],53)
    find('play');tap('log');tap('close')
    room.state='finished';g.finish=[0,1,4,3,2,5];room.result=S.settle(g.finish,[0,0],0)
    game.u.v=R.view(room,'me')
    resize(708,382);find('next');resize(390,844);find('next')
  }finally{game.stop()}
})
test('出牌动画中转屏，桌面牌按新画布居中，不重新出牌',async()=>{
  const {game,resize,traces}=browser()
  try{
    await game.action('practice')
    await game.action('hint');await game.action('play')
    const m=game.u.motion
    assert(m && !m.pass)
    m.progress=1
    resize(708,382)
    assert.deepEqual(traces.at(-1),[354,154.5])
    resize(390,645)
    assert.deepEqual(traces.at(-1),[195,250.5])
    assert.equal(game.u.motion,m);assert.equal(game.u.v.game.step,1)
  }finally{game.stop()}
})
test('横竖屏都能点组内任意牌，标签和牌面共用选中状态',async()=>{
  const {game,resize,tap,cards}=browser()
  try{
    await game.action('practice');tap('arrange')
    const ids=game.u.layout.groups[0]
    for(const size of [[390,844],[844,390,47,21],[360,640],[667,375]]){
      resize(...size)
      tap(cards().find(c=>c.arg===ids.at(-1)))
      assert.deepEqual(game.u.chosen,ids)
      tap('pickGroup')
      assert.equal(game.u.chosen.length,0)
      tap('pickGroup')
      tap(cards().find(c=>c.arg===ids[0]))
      assert.equal(game.u.chosen.length,0)
    }
  }finally{game.stop()}
})
test('牌谱可用鼠标滚轮与触摸拖动，旧存档按原手序显示，关闭后滚轮无影响',async()=>{
  const {game,canvas,resize,tap,find,point}=browser()
  try{
    const r=game.u.saved
    for(let i=0;i<40;i++)R.move(r,R.bot(r.game),Date.now())
    r.game.history=r.game.history.slice(0,12)
    await game.action('practice')
    resize(812,375,44,21)
    tap('log')
    let handled=0
    const wheel={deltaMode:1,deltaY:2,preventDefault:()=>handled++}
    canvas.onwheel(wheel)
    assert.equal(game.u.logOffset,2)
    const h=find('logList')
    point(h);point({...h,y:h.y-game.u.logMetrics.step},'move');canvas.onpointerup()
    assert(Math.abs(game.u.logOffset-3)<.001)
    resize(390,844)
    assert.equal(game.u.logOffset,0)
    tap('close');canvas.onwheel(wheel)
    assert.equal(handled,1)
    assert.equal(game.u.v.game.step,40)
  }finally{game.stop()}
})
test('iPhone 竖屏安全区铺满背景，工具栏变化后手牌和开局按钮仍可准确点击',async t=>{
  const {game,canvas,viewport,events,style,cards,find,start,resize}=browser()
  t.after(()=>game.stop())
  await game.action('practice')
  const {u}=game
  const room=R.create('me','456789',Date.now())
  const table=u.v
  for(const [width,height,top,bottom] of [[390,844,47,34],[393,659,0,34],[375,592,0,0],[430,932,59,34],[390,712,0,0]]){
    Object.assign(viewport,{width,height,scale:1})
    Object.assign(style,{paddingTop:top,paddingBottom:bottom})
    events.visualresize()
    assert.equal(canvas.style.position,'fixed')
    assert.equal(canvas.style.top,'0px')
    assert.equal(parseFloat(canvas.style.width),width)
    assert.equal(parseFloat(canvas.style.height),height)
    assert.equal(canvas.height,height*2)
    assert.equal(u.insetTop,top)
    assert(Math.abs(u.bleedBottom*u.yScale-bottom)<.001)
    const hit=cards().at(-1),b=canvas.getBoundingClientRect()
    const lower=top+(hit.y+hit.h)*u.yScale
    assert(lower<=height-bottom && lower>height-bottom-14)
    const touch={clientX:b.left+(hit.x+25)*width/390,clientY:b.top+lower-4}
    canvas.onpointerdown(touch);canvas.onpointerup()
    assert.deepEqual([...u.chosen],[...(u.layout.groups.find(ids=>ids.includes(hit.arg))||[hit.arg])])
    await game.action('clear')
    u.v=R.view(room,'me');events.visualresize()
    const btn=find('start')
    assert(Math.abs(parseFloat(start.style.top)-b.top-top-btn.y*u.yScale)<.001)
    assert(Math.abs(parseFloat(start.style.height)-btn.h*u.yScale)<.001)
    u.v=table
  }
  u.v.game.hand=u.v.game.hand.slice(0,12)
  u.layout.order=u.v.game.hand
  events.visualresize()
  assert.equal(cards().length,12)
  assert.equal(cards().at(-1).y+84,712-11)
  Object.assign(viewport,{width:844,height:390})
  resize(844,390,47,21)
  assert.equal(canvas.style.position,'')
  assert.equal(u.bleedBottom,0)
})
