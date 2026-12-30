const test=require('node:test')
const assert=require('node:assert/strict')
const A=require('./arrange'),C=require('./cards'),R=require('./room')
const create=require('./controller')
function fixture(){
  const saved=R.create('me','',0)
  let seed=35235
  R.begin(saved,0,()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296))
  saved.game.turn=0
  const store={local:saved,sortPrefs:{deal:false}}
  const platform={online:false,read:k=>store[k],save:(k,v)=>{store[k]=JSON.parse(JSON.stringify(v))}}
  const ctx=new Proxy({createLinearGradient(){return {addColorStop(){}}}},{get:(o,k)=>o[k]||(()=>{})})
  const game=create(platform)
  game.setScreen(ctx,645)
  return {game,platform,saved,ctx}
}
function tap(game,act){
  const target=game.u.hits.find(h=>h.act===act)
  assert(target,'missing '+act)
  game.down(target.x+target.w/2,target.y+target.h/2);game.up()
}
function hand(game){return game.u.hits.filter(h=>h.act==='card')}
function clickCard(game,pos){
  const card=hand(game)[pos];game.down(card.x+7,card.y+24);game.up()
}
test('保留六王、同点炸和红心级牌，正确分出同花顺、钢板、三连对、三带二和普通顺子',()=>{
  for(const [cards,kind] of [
    [[52,53,106,107,160,161],'六王炸'],[[1,14,27,40],'4张炸弹'],
    [[1,2,3,4,5],'同花顺'],[[1,14,27,2,15,28],'钢板'],[[1,14,2,15,3,16],'三连对'],
    [[1,14,27,2,15],'三带二'],[[12,0,14,2,3],'顺子']
  ]) {
    const layout=A.automatic(cards.concat([13,67,121]),0)
    assert.equal(C.identify(layout.groups[0],0).kind,kind)
    assert(layout.order.slice(-3).every(c=>C.wild(c,0)))
  }
})
test('13 个级别、六个座位、随机余牌，理牌不重不漏，自动分组均合法且结果可重复',()=>{
  let seed=101
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  for(let level=0;level<13;level++){
    const {hands}=require('./game').deal(level,0,random)
    for(const h of hands)for(let i=1;i<=27;i++){
      const cards=Object.freeze(h.slice(0,i))
      const layout=A.automatic(cards,level)
      assert.deepEqual(C.sort(layout.order,level),cards)
      assert.deepEqual(A.automatic(layout.order,level),layout)
      for(const group of layout.groups){
        assert(C.identify(group,level));assert(!group.some(c=>C.wild(c,level)))
        const k=layout.order.indexOf(group[0])
        assert.deepEqual(layout.order.slice(k,k+group.length),group)
      }
    }
  }
})
test('手动选组、拆组、撤销、按点数还原和单机恢复都不改变牌局',async()=>{
  const {game:g,platform,saved}=fixture()
  try {
    await g.action('practice')
    const initial=JSON.stringify(saved)
    assert(g.u.hits.some(h=>h.act==='hint'))
    const cards=[0,7,22].map(i=>hand(g)[i].arg)
    for(const i of [0,7,22])clickCard(g,i)
    tap(g,'group')
    assert.deepEqual(g.u.layout.groups,[cards])
    tap(g,'pickGroup')
    assert.deepEqual(g.u.chosen,cards)
    tap(g,'ungroup')
    assert.deepEqual(g.u.layout.groups,[])
    tap(g,'undo');tap(g,'sorting');tap(g,'byRank')
    assert.deepEqual(g.u.layout.order,saved.game.hands[0])
    tap(g,'undo')
    assert(!g.u.hits.some(h=>h.act==='edit'))
    assert.equal(JSON.stringify(saved),initial)
    const resumed=create(platform)
    try {await resumed.action('practice');assert.deepEqual(resumed.u.layout,g.u.layout)}
    finally {resumed.stop()}
  }finally{g.stop()}
})
test('单张拖到最后、跨行多张拖动、取消拖动及按新顺序滑选',async()=>{
  const {game:g}=fixture()
  try {
    await g.action('practice')
    const order=g.u.layout.order.slice()
    const drag=(cancel=false)=>{
      const cards=hand(g),first=cards[0],last=cards[26]
      g.down(first.x+8,first.y+25);g.drag(last.x+last.w-3,last.y+23)
      if(cancel)g.cancel();else g.up()
    }
    clickCard(g,0);drag(true);assert.deepEqual(g.u.layout.order,order)
    drag();assert.equal(g.u.layout.order[26],order[0])
    clickCard(g,0);clickCard(g,3);drag()
    assert.deepEqual(g.u.layout.order.slice(-2),[order[1],order[4]])

    const cards=hand(g)
    g.down(cards[0].x+4,cards[0].y+22);g.drag(cards[3].x+4,cards[3].y+22);g.up()
    assert.deepEqual(g.u.chosen,g.u.layout.order.slice(0,4))
  }finally{g.stop()}
})
test('色条选组真实出牌，余牌保留顺序，撤销记录不复活打掉的牌',async()=>{
  const {game:g}=fixture()
  try {
    await g.action('practice');tap(g,'arrange')
    const {groups,order}=g.u.layout
    const cards=hand(g)
    for(const group of groups)assert.equal(new Set(cards.filter(h=>group.includes(h.arg)).map(h=>h.row)).size,1)
    tap(g,'pickGroup');assert.deepEqual(g.u.chosen,groups[0])
    tap(g,'play')
    assert.deepEqual(g.u.layout.order,order.filter(c=>!groups[0].includes(c)))
    assert(g.u.undo.every(a=>!a.order.some(c=>groups[0].includes(c))))
    assert.equal(g.u.chosen.length,0)
  }finally{g.stop()}
})
test('联网理牌不发请求，其他玩家出牌和重复同步不打乱本人的牌序；下一局重置',async()=>{
  const {saved}=fixture()
  saved.code='123456';saved.game.turn=1
  let calls=0
  const local={}
  const g=create({online:true,read:k=>local[k],save:(k,v)=>local[k]=v,call:async()=>{calls++;return {room:R.view(saved,'me')}}})
  try {
    await g.join(saved.code)
    await g.action('arrange')
    const layout=g.u.layout
    await g.action('sorting')
    g.receive({...R.view(saved,'me'),rev:2})
    assert.deepEqual(g.u.layout,layout);assert.equal(g.u.panel,'sorting');assert.equal(calls,1)
    g.receive({...R.view(saved,'me'),round:2,rev:3})
    assert.equal(g.u.panel,'');assert.equal(A.lockedGroups(g.u.layout).length,0);assert(g.u.layout.auto)
  } finally {g.stop()}
})
test('比较整手分法，避免先凑三带二再留三张散牌',()=>{
  const a=A.automatic([72,4,57,70,123,1,109,148],0,true)
  assert.deepEqual(A.summary(a,0),{turns:3,singles:1,bombs:0})
  assert.deepEqual(a.groups.map(ids=>A.label(ids,0)),['顺子','对子'])
})
test('逢人配填入正确位置，成同花顺、钢板、炸弹；预留模式不占用配牌',()=>{
  for(const [h,title] of [
    [[1,2,4,5,13],'同花顺配5'],[[1,14,27,13,2,15],'钢板配4'],
    [[1,14,27,40,55,13],'6张炸弹配3'],[[1,2,5,13,67],'同花顺配6/5']
  ]){
    const a=A.automatic(h,0,true)
    assert.equal(A.summary(a,0).turns,1)
    assert(a.pairedWild)
    assert.equal(A.label(a.groups[0],0),title)
    const b=A.automatic(h,0,false)
    assert(!b.pairedWild)
    assert(!b.groups.flat().some(c=>C.wild(c,0)))
  }
  assert.deepEqual(A.automatic([1,2,4,5,13],0,true).order,[5,4,13,2,1])
})
test('三带二优先使用小对子，保留王对；只剩五张可直接走完',()=>{
  const a=A.automatic([1,14,27,53,107,2,15,4],0,true)
  assert(a.groups.some(g=>g.length===2 && g.includes(53) && g.includes(107)))
  assert.equal(A.summary(A.automatic([1,14,27,53,107],0,true),0).turns,1)
  const b=A.automatic([1,14,27,4,17,7,20],0,true)
  assert(b.groups.find(g=>g.length===5).includes(4))
})
test('智能分组 13 个级别，每组都能直接出，不拆同点炸或六王炸',()=>{
  let seed=307690
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  for(let level=0;level<13;level++)for(let k=0;k<3;k++){
    for(const h of require('./game').deal(level,0,rand).hands){
      const a=A.automatic(Object.freeze(h),level,true)
      assert.deepEqual(C.sort(a.order,level),h)
      assert.deepEqual(a,A.automatic(h.slice().reverse(),level,true))
      for(const g of a.groups){
        assert(C.identify(g,level))
        const i=a.order.indexOf(g[0])
        assert.deepEqual(a.order.slice(i,i+g.length),g)
      }
      for(let r=0;r<13;r++){
        const ids=h.filter(c=>!C.wild(c,level)&&C.value(c)===r)
        if(ids.length>=4)assert(a.groups.some(g=>ids.every(id=>g.includes(id))))
      }
    }
  }
  const kings=[52,53,106,107,160,161]
  assert(A.automatic(kings.concat([13,67,1,14]),0,true).groups.some(g=>C.identify(g,0).kind==='六王炸'))
})
test('单机点击自动配牌、留逢人配、恢复自动配牌、点标签整组出牌',async()=>{
  const {game:g,saved}=fixture()
  saved.game.hands[0]=[1,2,4,5,13,11]
  try{
    await g.action('practice')
    tap(g,'arrange')
    assert(g.u.layout.pairedWild)
    assert.match(g.u.notice,/2手 · 0炸 · 1同花顺 · 1单/)
    tap(g,'sorting');await g.action('mode','reserve')
    tap(g,'arrange')
    assert(!g.u.layout.pairedWild)
    assert(!g.u.layout.groups.flat().includes(13))
    tap(g,'sorting');await g.action('mode','balanced');tap(g,'arrange')
    tap(g,'pickGroup')
    assert.equal(g.u.chosen.length,5)
    tap(g,'play')
    assert.deepEqual(g.u.v.game.hand,[11])
    assert.equal(g.u.v.game.top.kind,'同花顺')
  }finally{g.stop()}
})
test('只出掉一部分时清除失效的自动分组，保留手动自定义分组',()=>{
  const h=[1,2,4,5,13]
  const a=A.automatic(h,0,true)
  assert.deepEqual(A.reconcile(a,[1,2,4,5],0).groups,[])
  assert.deepEqual(A.reconcile({order:h,groups:[h]},[1,2,4,5],0).groups,[[1,2,4,5]])
})
test('点任意组员整组选中或取消，散牌独立，选完仍需确认出牌',async()=>{
  const {game:g,saved}=fixture()
  saved.game.hands[0]=[1,2,4,5,13,11]
  try{
    await g.action('practice');tap(g,'arrange')
    const {groups:[group],order}=g.u.layout
    assert.equal(group.length,5)
    for(const id of group){
      clickCard(g,order.indexOf(id))
      assert.deepEqual(g.u.chosen,group)
      clickCard(g,order.indexOf(group[0]))
      assert.deepEqual(g.u.chosen,[])
    }
    clickCard(g,order.indexOf(11));clickCard(g,order.indexOf(13))
    assert.equal(g.u.chosen.length,6)
    tap(g,'pickGroup');assert.deepEqual(g.u.chosen,[11])
    clickCard(g,order.indexOf(11));clickCard(g,order.indexOf(13))
    assert.equal(saved.game.step,0)
    tap(g,'play')
    assert.equal(saved.game.step,1)
    assert.equal(saved.game.top.kind,'同花顺')
    assert.deepEqual(saved.game.hands[0],[11])
  }finally{g.stop()}
})
test('牌桌直接成组，点击牌面叠加选中两组，出牌按钮保持可用',async()=>{
  const {game:g,saved}=fixture()
  saved.game.hands[0]=[8,21,34,2,15,1]
  try{
    await g.action('practice')
    for(const indices of [[0,1,2],[3,4]]){
      for(const i of indices)clickCard(g,i)
      tap(g,'group')
    }
    assert.equal(A.lockedGroups(g.u.layout).length,2)

    clickCard(g,1);assert.deepEqual(g.u.chosen,[8,21,34])
    clickCard(g,4);assert.deepEqual(g.u.chosen,[8,21,34,2,15])
    tap(g,'play');assert.equal(saved.game.top.kind,'三带二')
  }finally{g.stop()}
})
test('轻微抖动保留整组，长按只切换一张，横滑按范围选，取消恢复原选择',async()=>{
  const {game:g,saved}=fixture()
  saved.game.hands[0]=[1,2,3,4,5,11]
  try{
    await g.action('practice');tap(g,'arrange')
    const start=i=>{const c=hand(g)[i];g.down(c.x+8,c.y+25);return c}
    const first=start(1)
    g.drag(first.x+10,first.y+28);g.up()
    assert.equal(g.u.chosen.length,5)
    clickCard(g,2)
    const held=start(2)
    await new Promise(r=>setTimeout(r,500))
    g.up()
    assert.deepEqual(g.u.chosen,[held.arg])
    clickCard(g,2);assert.equal(g.u.chosen.length,5)
    clickCard(g,1)
    const end=hand(g)[3]
    start(1);g.drag(end.x+8,end.y+25);g.up()
    assert.deepEqual(g.u.chosen,g.u.layout.order.slice(1,4))
    const prev=g.u.chosen.slice()
    start(0);g.cancel()
    assert.deepEqual(g.u.chosen,prev)
  }finally{g.stop()}
})
test('本地与好友房手动留对不凑四炸，重复理牌、重连、恢复、拆组分别生效',async t=>{
  for(const online of [false,true]){
    const {saved,ctx}=fixture()
    saved.code=online?'123456':''
    saved.game.hands[0]=[5,18,31,44,9,22,35,13,11]
    const cache={local:saved}
    let calls=0
    const open=async()=>{
      const app=create({online,read:k=>cache[k],save:(k,v)=>cache[k]=structuredClone(v),
        call:async()=>{calls++;return {room:R.view(saved,'me')}}})
      t.after(()=>app.stop())
      app.setScreen(ctx,645,390)
      if(online)await app.join(saved.code)
      else await app.action('practice')
      return app
    }
    const g=await open()

    for(const id of [5,31])clickCard(g,g.u.layout.order.indexOf(id))
    tap(g,'group')
    const before=structuredClone(g.u.layout)
    tap(g,'arrange')
    const arranged=structuredClone(g.u.layout)
    assert.deepEqual(arranged.groups,[[9,22,35,13],[5,31],[18,44]])
    assert.equal(arranged.order.indexOf(5),before.order.indexOf(5))
    assert.equal(arranged.pairedWild,true)
    assert.match(g.u.notice,/锁定1组/)
    g.stop()
    const again=await open()
    assert.deepEqual(again.u.layout,arranged)
    tap(again,'sorting');await again.action('mode','reserve');tap(again,'arrange')
    assert.deepEqual(again.u.layout.manualIds,[5,31])
    assert(!again.u.layout.groups.flat().includes(13))
    tap(again,'undo')
    assert.deepEqual(again.u.layout,arranged)
    tap(again,'undo')
    assert.deepEqual(again.u.layout,before)
    clickCard(again,again.u.layout.order.indexOf(31));tap(again,'ungroup')
    tap(again,'arrange')
    assert(again.u.layout.groups.some(ids=>ids.length===4 && ids.includes(31) && ids.includes(18)))
    assert.equal(calls,online?2:0)
  }
})
test('手动组的逢人配不借出，余牌不能冒充整手收尾',()=>{
  const layout={order:[13,8,5,67],groups:[[13,8]]}
  const a=A.arrangeRemaining(layout,0,true)
  assert.deepEqual(a.groups,[[13,8]])
  assert.equal(a.pairedWild,false)
  assert.deepEqual(A.arrangeRemaining(a,0,true),a)
  const five=A.arrangeRemaining({order:[7,20,1,14,27,53,107],groups:[[7,20]]},0,true)
  assert(five.groups.some(g=>g.length===2 && g.includes(53) && g.includes(107)))
})
test('先自动再手动，其他自动组仍能重排，出牌后只保留尚存的手动组员',()=>{
  const first=A.automatic([5,18,31,44,9,22,35,13,11],0,true)
  const manual=A.move(first,[5,31,11],0,true)
  const plan=A.arrangeRemaining(manual,0,false)
  assert.deepEqual(plan.manualIds,[5,31,11])
  assert(!plan.groups.flat().includes(13))
  const after=A.reconcile(plan,plan.order.filter(c=>c!==31),0)
  assert.deepEqual(after.manualIds,[5,11])
  assert.deepEqual(A.arrangeRemaining(after,0,true).groups[0],[5,11])
  const single=A.reconcile(after,after.order.filter(c=>c!==11),0)
  assert.deepEqual(single.manualIds,[])
  assert(A.arrangeRemaining(single,0,true).groups.some(ids=>ids.includes(5) && ids.includes(18)))
})
test('不足两张散牌不改顺序或建立空快照，按点数可解除全部手动组',async t=>{
  const {game:g,saved}=fixture()
  t.after(()=>g.stop())
  saved.game.hands[0]=[1,2,3,4,5]
  await g.action('practice')
  for(const i of [0,2]){clickCard(g,i);clickCard(g,i+1);tap(g,'group')}

  const manual=structuredClone(g.u.layout)
  tap(g,'arrange')
  assert.deepEqual(g.u.layout,manual)
  assert.equal(g.u.undo.length,2)
  assert.match(g.u.notice,/不足两张/)
  tap(g,'sorting');tap(g,'byRank');tap(g,'arrange')
  assert.equal(A.label(g.u.layout.groups[0],0),'同花顺')
})
test('各级别随机手牌保留多组的实体牌和先后顺序，不重复、不遗漏、不拆自动组',()=>{
  let seed=9473
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  for(let level=0;level<13;level++){
    for(const hand of require('./game').deal(level,0,rand).hands){
      const fixed=[hand.slice(2,5),hand.slice(8,10),hand.slice(16,21)]
      let layout={order:hand,groups:fixed}
      for(const wild of [true,false,true]){
        layout=A.arrangeRemaining(layout,level,wild)
        assert.deepEqual(C.sort(layout.order,level),hand)
        assert.deepEqual(layout.groups.filter(g=>layout.manualIds.includes(g[0])),fixed)
        assert.deepEqual(A.reconcile(layout,hand,level),layout)
        for(const group of layout.groups){
          const i=layout.order.indexOf(group[0])
          assert.deepEqual(layout.order.slice(i,i+group.length),group)
          if(!layout.manualIds.includes(group[0]))assert(C.identify(group,level))
        }
      }
    }
  }
})
