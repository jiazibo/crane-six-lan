const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const C=require('./cards')
const G=require('./game')
const S=require('./score')
const R=require('./room')
const T=require('./tribute')
let seed=1337
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
test('计分、所有 720 种排名、过 A 与平分',()=>{
  let count=0
  const gaps=new Set()
  function check(order){
    if(order.length<6) {
      for(let i=0;i<6;i++) if(!order.includes(i))check(order.concat(i))
      return
    }
    count++
    const blue=order.reduce((v,i,j)=>v+(i%2===0?[5,4,3,3,1,0][j]:0),0)
    const gap=Math.abs(blue*2-16)
    gaps.add(gap)
    const a=S.settle(order,[6,3],6)
    assert.deepEqual(a.scores,[blue,16-blue])
    const expected={0:0,2:1,4:3,6:3,8:5}[gap]
    assert.equal(a.up,expected)
    assert.equal(a.winner,blue===8?-1:blue>8?0:1)
    const after=[6+(blue>8?expected:0),3+(blue<8?expected:0)]
    assert.deepEqual(a.after,after)
    assert.equal(a.next,after[blue===8?order[0]%2:blue>8?0:1])
    const b=S.settle(order,[12,12],12)
    assert.equal(b.cleared,(blue>8 && order[0]%2===0 && order[5]%2===1)||
      (blue<8 && order[0]%2===1 && order[5]%2===0))
    assert.deepEqual(b.after,[12,12])
    assert.equal(S.settle(order,[10,10],10).cleared,false)
  }
  check([])
  assert.equal(count,720)
  assert.deepEqual([...gaps].sort(),[0,2,4,6,8])
  // 青队8，朱队5。本局8，朱队头游，与青队平分。
  assert.equal(C.faces[S.settle([1,0,3,2,4,5],[6,3],6).next],'5')
  assert.deepEqual([0,1,2,3,4,5,6,7,8].map(S.amount),[0,1,1,1,3,3,3,5,5])
})
test('牌型、级牌、逢人配、炸弹次序、首尾顺',()=>{
  const p=(a,l=0)=>C.identify(a,l)
  assert.equal(p([1,14]).kind,'对子')
  assert.equal(p([1,14,27]).kind,'三张')
  assert.equal(p([1,14,27,2,15]).kind,'三带二')
  assert.equal(p([1,14,2,15,3,16]).kind,'三连对')
  assert.equal(p([1,14,27,2,15,28]).kind,'钢板')
  assert.equal(p([12,0,14,2,3]).kind,'顺子')
  assert.equal(p([11,12,0,1,2]),null)
  assert.equal(p([12,0,1,2,3]).kind,'同花顺')
  assert.equal(p([1,14,27,13]).kind,'4张炸弹')
  assert.equal(p([13,53]),null)
  assert.equal(p([1,1]),null)
  const chain=[[12],[13],[52],[53],[1,14,27,40],[1,14,27,40,55],[1,2,3,4,5],[1,14,27,40,55,68],[52,53,106,107,160,161]]
  for(let j=1;j<chain.length;j++) assert(C.beats(p(chain[j]),p(chain[j-1])))
  assert.equal(p(chain[7]).kind,'6张炸弹')
  assert.equal(p(chain[8]).kind,'六王炸')
  assert.equal(p([1,2,3,4,13]).kind,'同花顺')
  assert(!C.beats(p([1,14]),p([2])))
})
test('贡牌排除红心级牌、还贡降级、合并抗贡和同点选择',()=>{
  assert.equal(T.give([13,12,10],0),12)
  assert.deepEqual(T.returns([13,12,11,10],0),[10])
  assert.deepEqual(T.returns([13,12,8,1],0),[8,1])
  const order=[0,1,2,3,5,4]
  function mock(a,b){
    const g=G.deal()
    g.hands=[[2,3],[4,5],[6],[7],a,b]
    T.setup(g,order);return g
  }
  let g=mock([53,107],[161,11])
  assert.equal(g.tribute.phase,'immune');assert.equal(g.turn,0)
  g=mock([13,10],[12,1])
  assert.equal(g.tribute.phase,'return')
  assert(g.hands[0].includes(12));assert(g.hands[1].includes(10))
  assert.throws(()=>T.act(g,[12]))
  T.act(g,[2]);T.act(g,[4]);assert.equal(g.turn,5)
  assert(g.hands[5].includes(2));assert(g.hands[4].includes(4))
  g=mock([12,8],[25,1])
  assert.equal(g.tribute.phase,'choose')
  assert.equal(T.auto(g)[0],12)
  T.act(g,[25]);T.act(g,[2]);T.act(g,[4])
  assert.equal(g.turn,5);assert(g.hands[0].includes(25))
})
test('接风、首出不可过、非本人手牌与轮次无效',()=>{
  const g=G.deal()
  g.hands=[[5],[6],[7],[8],[9],[10]]
  assert.throws(()=>G.play(g,1,[6]))
  assert.throws(()=>G.play(g,0,[6]))
  assert.throws(()=>G.play(g,0,[]))
  G.play(g,0,[5])
  for(let i=1;i<6;i++)G.play(g,i,[])
  assert.equal(g.turn,2);assert.equal(g.top,null)
})
test('100 局连打，检查进贡前后 162 张唯一、出完结算与接续',()=>{
  const r=R.create('me','123456',0)
  let plays=0
  for(let round=0;round<100;round++) {
    const next=r.result && !r.result.cleared?r.result.next:0
    R.begin(r,0,random)
    const g=r.game
    assert.equal(g.level,next)
    while(T.pending(g))R.move(r,R.bot(g),0)
    assert(g.hands.every(h=>h.length===27))
    assert.equal(new Set(g.hands.flat()).size,162)
    const played=new Set()
    while(!g.done) {
      assert(g.step<900)
      const ids=R.bot(g)
      R.move(r,ids,0)
      for(const c of ids){assert(!played.has(c));played.add(c)}
    }
    assert.equal(g.hands.flat().length+played.size,162)
    assert.equal(new Set(g.finish).size,6)
    plays+=g.step
  }
  console.log('总操作数',plays)
})
test('单机触控，滑选、取消、提示、出牌、进度保存与恢复',async()=>{
  const create=require('./controller')
  const saved=R.create('me','',0)
  R.begin(saved,0,random);saved.game.turn=0
  const storage={local:saved}
  const platform={online:false,read:k=>storage[k],save:(k,v)=>{storage[k]=JSON.parse(JSON.stringify(v))}}
  const ctx=new Proxy({createLinearGradient(){return {addColorStop(){}}}},{get:(o,k)=>o[k]||(()=>{})})
  const game=create(platform)
  try {
    game.setScreen(ctx,645)
    await game.action('practice')
    const cards=game.u.hits.filter(h=>h.act==='card')
    assert.equal(cards.length,27)
    game.down(cards[0].x+3,cards[0].y+20);game.drag(cards[3].x+3,cards[3].y+20);game.up()
    assert.equal(game.u.chosen.length,4)
    await game.action('clear')
    await game.action('hint')
    const n=game.u.chosen.length
    assert(n>0)
    await game.action('play')
    assert.equal(game.u.v.game.hand.length,27-n)
    await game.action('back')
    assert.equal(game.u.v,null)
    const resumed=create(platform)
    try {
      await resumed.action('practice')
      assert.equal(resumed.u.v.game.hand.length,27-n)
    } finally {resumed.stop()}
  } finally {game.stop()}
})
test('平局后下一局重新发牌使用头游方原级',()=>{
  const r=R.create('me','',0)
  r.game=G.deal(6,0,random);r.levels=[6,3]
  r.game.finish=[1,0,3,2,4,5]
  r.result=S.settle(r.game.finish,r.levels,r.game.level)
  R.begin(r,0,random)
  assert.equal(r.game.level,3)
  assert.deepEqual(r.levels,[6,3])
})
