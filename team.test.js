const test=require('node:test'),assert=require('node:assert/strict')
const C=require('./cards'),B=require('./bot'),G=require('./game'),T=require('./team')
const action=(seat,ids=[])=>({seat,ids,kind:ids.length?C.identify(ids,0).kind:'过'})
function view(hand,others,history=[],top=null){
  return {hand,turn:0,level:0,counts:[hand.length,...others],history,
    top:top?{seat:top.seat,...C.identify(top.ids,0)}:null}
}
test('同样的两张余牌，能送小对；连续放过小对改送小单，另一位队友的记录不串用',()=>{
  const h=[1,5,18,7,53],v=view(h,[0,2,7,7,8])
  assert.deepEqual(B.choose(v),[5,18])
  v.history=[action(2),action(1,[2,15]),action(2),action(1,[3,16])]
  const seats=T.remember(v)
  assert(seats[2].miss['对子']>2)
  assert.equal(seats[4].miss['对子'],undefined)
  assert.deepEqual(B.choose(v),[1])
  assert.deepEqual(B.choose({...v,history:[]}),[5,18])
})
test('队友正常让牌不当成缺牌，主动领出的牌型比跟牌权重高，记住王、配、炸',()=>{
  const h=[action(4),action(2,[1,14]),action(1,[53]),action(2,[13,3,16,29])]
  const p=T.remember(view([7],[6,6,6,6,6],h))
  assert.equal(p[4].miss['对子'],undefined)
  assert.equal(p[1].kings,1);assert.equal(p[2].wild,1);assert.equal(p[2].bombs,1)
  const solo=T.remember(view([7],[6,6,6,6,6],[action(2,[1,14])]))
  assert(solo[2].interest['对子']>p[2].interest['对子'])
})
test('两位队友不能只看谁牌少，先经过报单对手就优先送另一队友对子',()=>{
  const v=view([1,5,18,7,53],[1,1,9,2,7])
  assert.deepEqual(B.choose(v),[5,18])
  const ctx=T.context(v,{order:[1,2,3,4,5],danger:1})
  const single=T.route(v,ctx,C.identify([1],0)),pair=T.route(v,ctx,C.identify([5,18],0))
  assert(single.threat>pair.threat)
  assert.equal(pair.who,4)
})
test('队友刚压到剩单时主动抢权，夺回牌权后把小单送出去',()=>{
  const top=action(5,[52]),h=[1,14,27,40,3,5,8,10,12,25]
  const v=view(h,[0,1,7,7,8],[top,action(2,[2,15])],top)
  assert.deepEqual(B.choose(v),[1,14,27,40])
  assert.deepEqual(B.choose(view(h.slice(4),[0,1,7,7,8])),[3])
})
test('收到队友主动送的小对，能留一手才接，不抢收尾牌、接风和反压牌',()=>{
  const top=action(2,[1,14]),v=view([6,19,12,25],[0,8,7,7,8],[top],top)
  assert.deepEqual(B.choose(v),[6,19])
  for(const n of [0,1,2,3,4])assert.deepEqual(B.choose({...v,counts:[4,0,n,7,7,8]}),[])
  const higher=action(2,[3,16])
  assert.deepEqual(B.choose(view(v.hand,[0,8,7,7,8],[higher,action(1,[2,15])],higher)),[])
  assert.deepEqual(B.choose(view([6,19,32,45,12,25],[0,9,7,7,8],[top],top)),[12,25])
})
test('3～10 张按牌型与历史动态评估，六个方向统一，超过十张不进入送牌名单',()=>{
  for(let n=3;n<=11;n++)for(let i=0;i<6;i++){
    const order=[1,2,3,4,5].map(k=>(k+i)%6),seat=order[1]
    const v=view([1,5,18,7,53],[15,15,15,15,15])
    v.turn=i;v.counts.fill(15);v.counts[i]=5;v.counts[seat]=n
    const route=()=>T.route(v,T.context(v,{order,danger:15}),C.identify([5,18],0))
    const before=route()
    if(n===11){assert.equal(before.best,0);continue}
    assert.equal(before.who,seat)
    v.history=[action(seat),action(order[0],[2,15])]
    assert(route().best<before.best)
  }
})
test('公开视图与托管一致，每位玩家只读自己牌面，暗牌替换不改变决策',()=>{
  const g=G.deal(0,0,()=>.31)
  g.hands=g.hands.map((h,i)=>h.slice(0,i+4))
  for(let j=0;j<12&&!g.done;j++){
    const seat=g.turn,ids=G.auto(g),v=G.view(g,seat)
    const blocked=g.hands.map((h,i)=>i===seat?h:new Proxy({length:h.length},{get(o,k){
      assert.equal(k,'length');return o.length
    }}))
    assert.deepEqual(G.auto({...g,hands:blocked}),ids)
    assert.deepEqual(B.choose(JSON.parse(JSON.stringify(v))),ids)
    G.play(g,seat,ids)
  }
})
