const test=require('node:test'),assert=require('node:assert/strict')
const B=require('./bot'),C=require('./cards'),G=require('./game'),T=require('./tribute')
function play(hand,others=[],lead=null,seat=5,played=null){
  const counts=[hand.length,...[0,1,2,3,4].map(i=>others[i]??10)]
  const top=lead?{...C.identify(lead,0),seat}:null
  const ids=B.choose({turn:0,hand,level:0,counts,top,played})
  if(!ids.length){assert(top);return null}
  assert(ids.every(id=>hand.includes(id)))
  const move=C.identify(ids,0,top)
  assert(move)
  return move
}
test('同一手牌，敌家报单避开小单，友家在下家时报单送小单、报双送小对',()=>{
  const h=[1,5,18,7,53]
  assert.equal(play(h,[1]).kind,'对子')
  assert.deepEqual(play(h,[0,1]).ids,[1])
  assert.deepEqual(play(h,[0,2]).ids,[5,18])
  assert.deepEqual(play(h,[1],[2]).ids,[53])
})
test('队友领牌不抢，即使下家报单或报双也让牌，自己能一手走完才接',()=>{
  const h=[1,5,18,7,53]
  assert.equal(play(h,[],[2],4),null)
  assert.equal(play(h,[1],[2],4),null)
  assert.equal(play([53,107,8,21],[2],[1,14],2),null)
  assert.equal(play([1,14,27,40,53],[1,0],[3],2),null)
  assert.equal(play([1,14,27,40,53],[],[2,15,28],4),null)
  assert.deepEqual(play([5,18],[],[2,15],2).ids,[5,18])
  assert.equal(play(h,[0,1],[2]),null)
})
test('开局不为普通大单拆炸，敌方剩一张时主动夺回出牌权',()=>{
  const h=[1,14,27,40,10,23,11,24,12,25,4]
  assert.equal(play(h,[],[53]),null)
  assert.equal(play(h,[9,10,10,10,1],[53]).bomb,4)
  assert.equal(play([12,25,51,38,2,4,6,8,10],[],[9]).high,10)
  assert.equal(play([52,53,106,107,160,161,1,4,17,30,11],[],[51]),null)
})
test('常规残局先走小牌留炸收尾，只有炸弹时仍然正常出牌',()=>{
  assert.deepEqual(play([3,16,29,42,1]).ids,[1])
  assert.deepEqual(play([3,16,29,42,1,14]).ids,[1,14])
  assert.deepEqual(play([1,2,3,4,5,8]).ids,[8])
  assert.deepEqual(play([3,16,29,42,4],[],[2]).ids,[4])
  assert.equal(play([3,16,29,42,1],[],[52]),null)
  assert.equal(play([3,16,29,42,1],[1]).bomb,4)
  assert.equal(play([3,16,29,42,1],[9,10,10,10,1],[52]).bomb,4)
  assert.equal(play([1,14,27,40,3,16,29,42,4,17,30,43],[],[53]).bomb,4)
  assert.equal(play([52,53,106,107,160,161],[],[1,14,27,40]).kind,'六王炸')
})
test('普通顺子优先走，同花顺留住；能用红心级牌接顺时保留四张炸',()=>{
  assert.equal(play([1,2,16,4,5,11,53]).kind,'顺子')
  assert.deepEqual(play([1,2,3,4,5,10,23,6,53]).ids,[6])
  const hand=[4,17,30,43,2,16,5,19,13]
  const m=play(hand,[],[12,0,1,15,3])
  assert.equal(m.kind,'顺子')
  assert(m.ids.includes(13))
  assert(m.ids.every(id=>C.value(id)!==4))
})
test('还贡保住天然炸弹和同花顺，仍严格遵守可还范围',()=>{
  const hand=[1,14,27,40,5,6,7,8,9,2]
  const tribute={phase:'return',offers:[{from:1}],index:0}
  assert.deepEqual(T.auto({turn:0,hands:[hand],level:0,tribute}),[2])
})
test('计算仅依赖自己的手牌和公开牌面，换掉所有其他人的暗牌不影响选择',()=>{
  const g=G.deal(0,0,()=>.31)
  const actual=G.auto(g)
  for(let i=1;i<6;i++)g.hands[i]=new Proxy({length:27},{
    get(obj,key){assert.equal(key,'length');return obj.length}
  })
  assert.deepEqual(G.auto(g),actual)
  const v=G.view(g,0)
  assert(!v.hands)
  assert.deepEqual(B.choose(v),actual)
})
test('已出牌按点数累计，过牌不增加，与完整牌谱一致，下一局清零',()=>{
  const g=G.deal(0,0,()=>.4)
  const n=Array(15).fill(0)
  for(let i=0;i<30;i++){
    const ids=G.auto(g)
    for(const id of ids)n[C.value(id)]++
    G.play(g,g.turn,ids)
    assert.deepEqual(G.view(g,g.turn).played,n)
  }
  assert.equal(g.history.length,30)
  assert(G.deal().played.every(x=>x===0))
})
test('六个座位的两位队友都让过，隔家报单或过牌不改变队伍归属',()=>{
  for(let turn=0;turn<6;turn++)for(const offset of [2,4]){
    const counts=[9,9,9,9,9,9]
    const seat=(turn+offset)%6
    counts[(turn+1)%6]=1
    const top={...C.identify([1],0),seat}
    const hand=[3,16,29,42,53]
    counts[turn]=hand.length
    assert.deepEqual(B.choose({turn,counts,hand,top,level:0}),[])
    counts[turn]=1
    assert.deepEqual(B.choose({turn,counts,hand:[53],top,level:0}),[53])
  }
})
test('队友走完时电脑让牌，其他人都过后按接风规则交给有牌的队友',()=>{
  const g=G.deal(0,0)
  g.hands=[[1],[5,6],[53,12,14],[8],[107,2],[9]]
  G.play(g,0,[1])
  for(const seat of [1,2,3,4,5]){
    if(seat%2===0)assert.deepEqual(G.auto(g),[])
    G.play(g,seat,[])
  }
  assert.equal(g.turn,2)
  assert.equal(g.top,null)
})
test('常规首出一炸一散先出散牌，跟单有多个散单先用最小能压住的',()=>{
  for(let a=1;a<=12;a++)for(let b=1;b<=12;b++){
    if(a===b)continue
    assert.deepEqual(play([a,a+13,a+26,a+39,b]).ids,[b])
    assert.deepEqual(play([a,b]).ids,[Math.min(a,b)])
  }
  assert.deepEqual(play([2,4],[],[1]).ids,[2])
  assert.deepEqual(play([4,17,7],[],[3]).ids,[7])
  assert.deepEqual(play([1,53]).ids,[1])
  assert.deepEqual(play([4,17,53]).ids,[4,17])
})
