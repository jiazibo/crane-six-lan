const test=require('node:test'),assert=require('node:assert/strict')
const R=require('./room'),C=require('./cards'),A=require('./arrange'),create=require('./controller')
const find=(hand,groups=[],level=0)=>A.flushes(hand,level,{groups})
test('六连同花分两种方案，A 可接两端，跨 K A 2 和杂色不识别',()=>{
  assert.deepEqual(find([1,2,3,4,5,6]).map(m=>m.label),['♠3–7','♠4–8'])
  assert.deepEqual(find([12,0,1,2,3,8,9,10,11]).map(m=>m.label),['♠A–5','♠10–A'])
  assert.deepEqual(find([10,11,12,0,1]),[])
  assert.deepEqual(find([1,2,3,4,18,52,53]),[])
  assert.deepEqual(find([1,2,3,13,67]),[])
})
test('天然优先，只补一张。相同实体牌只保留实际判定的最大同花顺',()=>{
  const list=find([1,2,3,4,5,6,13,67])
  assert.deepEqual(list.map(m=>m.label),['♠3–7','♠4–8','♠5–9 · 配9'])
  assert.deepEqual(find([1,2,3,4,13]).map(m=>m.label),['♠3–7 · 配7'])
  assert.deepEqual(find([1,2,4,5,13]).map(m=>m.label),['♠3–7 · 配5'])
  assert.deepEqual(find([1,2,4,5,13,34,35,36,37,38]).map(m=>m.uses),[0,1])
})
test('同花色同点数去重，优先完整组或散牌，确实无法保组时提示',()=>{
  const bomb=[5,18,31,44],h=[1,2,3,4,...bomb]
  assert.equal(find(h,[bomb])[0].split,1)
  const extra=find(h.concat(59),[bomb])
  assert.equal(extra.length,1)
  assert.deepEqual(extra[0].ids,[59,4,3,2,1])
  assert.equal(extra[0].split,0)
  const saved=[55,56,57,58,59]
  assert.deepEqual(find(h.concat(saved),[bomb,saved])[0].ids,saved.slice().reverse())
})
test('所有花色、级别和顺子范围均使用出牌判定，最多一张逢人配',()=>{
  for(let l=0;l<13;l++)for(let suit=0;suit<4;suit++)for(let start=-1;start<=8;start++){
    const hand=Array.from({length:5},(_,i)=>suit*13+(start+i+13)%13)
    const [m]=find(hand,[],l)
    assert(m)
    assert.equal(m.suit,suit)
    assert.equal(m.high,C.identify(hand,l).high)
    assert.equal(new Set(m.ids).size,5)
    assert(m.uses<=1)
  }
})
for(const online of [true,false])test((online?'联机':'单机')+'横竖屏找同花顺只改变选牌，备选、拆组提示和压不住时仍不自动打出',async t=>{
  const room=R.create('me','123456',Date.now())
  R.begin(room,Date.now(),()=>.01)
  const g=room.game
  g.hands[0]=[1,2,3,4,5,6,18,31,44,13]
  g.top={...C.identify([7,20,33,46,61,74],0),seat:5}
  const calls=[],labels=[]
  const ctx=new Proxy({fillText:s=>labels.push(s),createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
  const game=create({online,read:k=>!online && k==='local'?room:null,save(){},
    call:m=>{calls.push(m.action);return Promise.resolve({room:R.view(room,'me')})}})
  t.after(()=>game.stop())
  if(online)await game.join(room.code)
  else await game.action('practice')
  const u=game.u
  u.layout={order:g.hands[0].slice(),groups:[[5,18,31,44]],auto:true}
  const original=structuredClone([u.v,u.layout,u.undo])
  for(const [w,h] of [[390,645],[708,382],[940,390]]){
    labels.length=0
    game.setScreen(ctx,h,w)
    const btn=u.hits.find(a=>a.act==='flush')
    assert(btn && labels.includes('花') && labels.includes('1'))
    const arrange=u.hits.find(a=>a.act==='arrange')
    assert.equal(btn.y,arrange.y)
    assert.equal(arrange.x-btn.x-btn.w,6)
    assert.equal(u.hits.find(a=>a.act==='hint').w,w===390?80:79)
    for(const a of u.hits.filter(x=>x!==btn))
      assert(a.x+a.w<=btn.x || btn.x+btn.w<=a.x || a.y+a.h<=btn.y || btn.y+btn.h<=a.y,a.act)
    for(const [high,wild] of [[5,false],[6,false],[5,true],[7,true],[5,false]]){
      game.down(btn.x+7,btn.y+7);game.up()
      assert(!u.panel && !u.hits.some(a=>a.act==='dismissTools'))
      assert(u.hits.some(a=>a.act==='play'))
      assert.equal(u.hits.find(a=>a.act==='flush').x,btn.x)
      assert.equal(u.chosen.length,5)
      assert.equal(C.identify(u.chosen,0).high,high)
      assert.equal(u.chosen.includes(13),wild)
      assert.equal(u.notice.includes('拆炸'),!wild || high!==5)
      assert.match(u.notice,/压不住/)
      assert.deepEqual([u.v,u.layout,u.undo],original)
    }
    await game.action('clear')
  }
  await game.action('sorting')
  assert(!u.hits.some(a=>a.act==='flush'))
  await game.action('flush')
  assert.deepEqual(u.chosen,[])
  assert.deepEqual(calls,online?['join']:[])
})
test('红心级牌在原花色原位置按天然牌显示，手牌或分组变动后重算',()=>{
  const hearts=[14,15,16,17,18],layout={groups:[]}
  assert.equal(A.flushes(hearts,3,layout)[0].label,'♥3–7')
  assert.equal(A.flushes(hearts,3,layout)[0].uses,0)
  const hand=[1,2,3,4,5,18,31,44]
  assert.equal(A.flushes(hand,0,layout)[0].split,0)
  layout.groups.push([5,18,31,44])
  assert.equal(A.flushes(hand,0,layout)[0].split,1)
  assert.deepEqual(A.flushes(hand.slice(1),0,layout),[])
})
test('等候期间可以预选，单个方案选中后可取消，托管时不可替电脑选牌',async t=>{
  const room=R.create('me','123456',Date.now())
  R.begin(room,Date.now(),()=>.2)
  room.game.hands[0]=[1,2,3,4,5,49]
  assert.equal(room.game.turn,1)
  const game=create({online:true,read:()=>null,save(){},call:async m=>{
    assert.equal(m.action,'join')
    return {room:R.view(room,'me')}
  }})
  t.after(()=>game.stop())
  await game.join(room.code)
  await game.action('flush')
  assert.equal(game.u.chosen.length,5)
  assert(!game.u.panel)
  await game.action('flush')
  assert.deepEqual(game.u.chosen,[])
  await game.action('auto')
  await game.action('flush')
  assert.deepEqual(game.u.chosen,[])
})
test('花按钮紧邻智能理牌，撤销前后位置稳定，独立套数角标与各操作互不遮挡',async t=>{
  const room=R.create('me','123456',Date.now())
  R.begin(room,Date.now(),()=>.01)
  room.game.hands[0]=Array.from({length:13},(_,i)=>i)
  room.game.top={...C.identify([21],0),seat:5}
  const labels=[]
  const ctx=new Proxy({fillText:(s,x,y)=>labels.push({s,x,y}),createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
  const game=create({online:true,read:()=>null,save(){},call:async()=>({room:R.view(room,'me')})})
  t.after(()=>game.stop())
  await game.join(room.code)
  const u=game.u
  for(const [w,h] of [[390,645],[708,382],[920,390]]){
    game.setScreen(ctx,h,w)
    const get=a=>u.hits.find(b=>b.act===a)
    const first=get('flush')
    for(const act of ['arrange','undo']){
      labels.length=0
      await game.action(act)
      assert.equal(!!get('undo'),act==='arrange')
      const flower=get('flush')
      assert.deepEqual(flower,first)
      assert(labels.some(a=>a.s==='2' && Math.abs(a.x-flower.x-flower.w+7)<1 && a.y<flower.y+10))
      const row=['flush','arrange','sorting','undo','auto'].map(get).filter(Boolean)
      if(w>390)row.push(get('pass'),get('hint'))
      for(let i=1;i<row.length;i++)assert(row[i-1].x+row[i-1].w<=row[i].x)
      assert(row.at(-1).x+row.at(-1).w<=w)
      const before=structuredClone(u.layout)
      game.down(flower.x+10,flower.y+15);game.up()
      assert(!u.panel)
      assert.equal(u.chosen.length,5)
      assert.equal(C.identify(u.chosen,0).kind,'同花顺')
      await game.action('clear')
      assert.deepEqual(u.layout,before)
      assert.equal(u.v.game.step,0)
    }
  }
})
