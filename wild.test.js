const test=require('node:test'),assert=require('node:assert/strict')
const C=require('./cards'),A=require('./arrange'),B=require('./bot'),G=require('./game')
const plan=h=>A.automatic(h,0,true).groups.map(g=>C.identify(g,0))
const top=ids=>C.identify(ids,0)
test('三张 7 加配成炸，保留对 9；两张配分别补两炸',()=>{
  assert.deepEqual(plan([5,18,31,7,20,13]).map(m=>m.kind),['4张炸弹','对子'])
  assert.deepEqual(plan([1,14,27,5,18,31,13,67,11,8]).map(m=>m.uses),[1,1])
})
test('四张同花缺一补同花顺，天然同花顺不再占用配牌',()=>{
  assert.equal(plan([1,2,4,5,13,11])[0].kind,'同花顺')
  assert(!plan([1,2,3,4,5,13,11]).some(m=>m.uses))
})
test('四炸不补五，五炸可补六，六炸不补七，能一手出完例外',()=>{
  const h=[1,14,27,40,55,68]
  for(const n of [4,5,6])assert.equal(plan(h.slice(0,n).concat(13,7,11))[0].bomb,n===5?6:n)
  assert.equal(plan(h.concat(13))[0].bomb,7)
})
test('不为普通对子、三带二、杂色顺子消耗散配，保留手动和收尾',()=>{
  for(const h of [[1,14,5,13,11],[1,2,17,5,13,11],[3,7,11,13,67]])assert(!plan(h).some(m=>m.uses))
  assert.equal(plan([1,2,17,5,13])[0].kind,'顺子')
  assert.equal(top([5,13]).kind,'对子')
})
test('有自然对子就不提示散配拼对，只有配牌能接时仍可提示，整手出完优先',()=>{
  const pair=top([1,14])
  for(const layout of [null,{groups:[[3,16]]}]){
    const list=A.hints([3,16,8,13,11],0,pair,layout)
    assert(list.length>0 && list.every(m=>!m.uses))
  }
  assert(A.hints([5,13,11],0,pair,null).some(m=>m.kind==='对子'))
  assert.equal(A.hints([5,18,31,8,13],0,null,null)[0].ids.length,5)
})
test('电脑能用天然对子接就不浪费配牌，能收尾可配',()=>{
  const bot=hand=>B.choose({turn:0,counts:[hand.length,9,9,9,9,9],hand,level:0,top:{...top([1,14]),seat:5}})
  assert.deepEqual(bot([3,16,8,13,11,5,10,6,53]),[3,16])
  assert.deepEqual(bot([8,13]),[8,13])
})
test('13个级别自动理牌，每张配最多补一个缺口，保留每一张实体牌',()=>{
  let seed=7452
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  for(let l=0;l<13;l++)for(const hand of G.deal(l,0,rand).hands){
    const a=A.automatic(hand,l,true)
    assert.deepEqual(C.sort(a.order,l),hand)
    for(const ids of a.groups){
      const m=C.identify(ids,l)
      if(m.uses)assert(m.bomb && m.uses===1)
    }
  }
})
