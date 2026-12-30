const test=require('node:test'),assert=require('node:assert/strict')
const A=require('./arrange'),C=require('./cards'),R=require('./room')
const create=require('./controller')
const key=ids=>ids.slice().sort((a,b)=>a-b).join(',')
const top=ids=>C.identify(ids,0)
const breaks=(groups,ids)=>groups.some(g=>g.some(id=>ids.includes(id)) && !g.every(id=>ids.includes(id)))
function choices(groups,loose,against){
  const hand=groups.flat().concat(loose),layout={order:hand,groups}
  const before=JSON.stringify(layout)
  const list=A.hints(hand,0,against,layout)
  assert.equal(JSON.stringify(layout),before)
  assert.equal(new Set(list.map(m=>key(m.ids))).size,list.length)
  for(const m of list){
    assert(m.ids.every(id=>hand.includes(id)))
    assert(C.identify(m.ids,0,against))
  }
  return list
}
test('完整对子优先于散牌凑对，同点同花色也按三副牌的实体分组取牌',()=>{
  const grouped=[[5,18],[59,72],[1,2,3,4,113]]
  const list=choices(grouped,[3+54,16],top([2,15]))
  assert.deepEqual(list.slice(0,2).map(m=>key(m.ids)),['5,18','59,72'])
  assert(list.some(m=>key(m.ids)==='16,57'))
  assert(!list.some(m=>breaks(grouped,m.ids)))
})
test('有散牌能管单张时，保留同点顺子和对子，不从已经理好的牌中抽牌',()=>{
  const groups=[[1,2,3,4,18],[6,19]]
  const list=choices(groups,[57],top([2]))
  assert.deepEqual(list.map(m=>m.ids),[[57]])
})
test('能合并整组、用散牌补齐，或一把出完时不拆现有分组',()=>{
  const triple=[6,19,32],pair=[7,20]
  for(const [groups,loose] of [[ [triple,pair],[] ],[[triple],pair],[[pair],triple]]){
    const list=choices(groups,loose,top([2,15,28,3,16]))
    assert.equal(list[0].kind,'三带二')
    assert.equal(key(list[0].ids),key(triple.concat(pair)))
    assert.equal(choices(groups,loose,null)[0].ids.length,5)
  }
  const groups=[[2,15],[3,16],[4,17]]
  assert.equal(choices(groups,[11],top([1,14,2,15,3,16]))[0].kind,'三连对')
})
test('逢人配跟随原组，未使用的同点散牌不能顶替组内的配牌',()=>{
  const groups=[[2,13],[8,21]]
  const list=choices(groups,[15,28,41],top([1,14,27,3,16]))
  assert(list.some(m=>m.kind==='三带二' && [2,13,8,21].every(id=>m.ids.includes(id))))
  assert(!list.some(m=>breaks(groups,m.ids)))
})
test('整组炸弹能接时不拆牌，普通整组能接时先留炸弹，不能压过六王炸时没有提示',()=>{
  const groups=[[1,14,27,40],[5,18],[7,20,33]]
  const bomb=choices(groups,[],top([4]))
  assert.equal(bomb.length,1)
  assert.equal(bomb[0].kind,'4张炸弹')
  assert.equal(choices(groups,[],top([4,17]))[0].kind,'对子')
  assert.deepEqual(choices(groups,[],top([52,53,106,107,160,161])),[])
})
test('没有保组出法才拆牌，无法整出的自定义组也适用，未分组沿用原提示',()=>{
  for(const groups of [[[5,18],[6,19,32]],[[1,8,12]]]){
    const list=choices(groups,[],top([4]))
    assert(list.length && list.every(m=>breaks(groups,m.ids)))
  }
  const hand=[1,14,27,2,15,8]
  assert.deepEqual(A.hints(hand,0,null,A.plain(hand,0)),C.hints(hand,0,null))
})
test('单机和好友房连续提示只循环不拆组方案，重新理牌、按点数还原后即时更新',async t=>{
  for(const online of [false,true]){
    const r=R.create('me',online?'123456':'',Date.now())
    R.begin(r,Date.now(),()=>.01)
    const hand=r.game.hands[0]=[1,14,5,18,9,22,11]
    r.game.top={...top([2,15]),seat:1}
    const game=create({online,read:k=>!online && k==='local'?r:null,save(){},call:async()=>({room:R.view(r,'me')})})
    t.after(()=>game.stop())
    if(online)await game.join(r.code)
    else await game.action('practice')
    await game.action('arrange')
    const layout=JSON.stringify(game.u.layout)
    for(let i=0;i<8;i++){
      await game.action('hint')
      assert.equal(key(game.u.chosen),i%2?'9,22':'5,18')
      assert.equal(JSON.stringify(game.u.layout),layout)
    }
    await game.action('edit')
    await game.action('byRank')
    game.u.chosen=[5,1]
    await game.action('group')
    await game.action('done')
    await game.action('hint')
    assert.equal(key(game.u.chosen),'9,22')
    await game.action('edit');await game.action('byRank');await game.action('done')
    await game.action('hint')
    assert.equal(key(game.u.chosen),'5,18')
    assert.equal(r.game.step,0)
    assert.deepEqual(hand,[1,14,5,18,9,22,11])
  }
})
test('必须拆牌时，能只拆一个三张就不同时拆开顺子',()=>{
  const groups=[[1,2,3,4,18],[5,31,44]]
  const list=choices(groups,[],top([3,16]))
  assert.equal(list[0].kind,'对子')
  assert(list[0].ids.every(c=>groups[1].includes(c)))
})
test('逐一组合整组和散牌，对照所有合法的不拆组出法',()=>{
  let seed=31
  const rand=n=>Math.floor(((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)*n)
  const tables=[null,[1],[2,15],[3,16,29],[1,14,27,2,15],[1,2,3,4,18],
    [1,14,2,15,3,16],[1,14,27,2,15,28],[1,14,27,40]]
  for(let i=0;i<78;i++){
    const level=i%13,deck=Array.from({length:162},(_,n)=>n)
    const hand=Array.from({length:8},()=>deck.splice(rand(deck.length),1)[0])
    if(!hand.includes(13+level))hand[0]=13+level
    const groups=[hand.slice(0,2),hand.slice(2,5)],blocks=groups.concat(hand.slice(5).map(id=>[id]))
    const combos=[]
    for(let mask=1;mask<1<<blocks.length;mask++)
      combos.push(blocks.filter((_,j)=>mask&(1<<j)).flat())
    for(const ids of tables){
      const table=ids && C.identify(ids,level)
      const safe=combos.some(cs=>C.identify(cs,level,table))
      const list=A.hints(hand,level,table,{groups,order:hand})
      if(safe)assert(list.length>0)
      for(const m of list){
        assert(C.identify(m.ids,level,table))
        assert.equal(breaks(groups,m.ids),!safe)
      }
    }
  }
})
test('跟单先用最小散牌，保留对子和理好的同点组合',()=>{
  assert.deepEqual(choices([], [4,17,7],top([3]))[0].ids,[7])
  assert.deepEqual(choices([], [2,15,53],top([1]))[0].ids,[53])
  assert.deepEqual(choices([[4,17,30,43]],[58,53],top([3]))[0].ids,[58])
  assert.deepEqual(choices([[4,17]],[30,9,7,8],top([3])).map(m=>m.ids),[[30],[7],[8],[9]])
  assert.deepEqual(choices([[4,17]],[1,2],top([3]))[0].ids,[4])
})
