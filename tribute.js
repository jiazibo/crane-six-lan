const C=require('./cards')
const Bot=require('./bot')
function give(hand,l) {
  return C.sort(hand,l).find(c=>!C.wild(c,l))
}
function returns(hand,l) {
  const low=hand.filter(c=>C.value(c)<=8 && C.value(c)!==l)
  if(low.length) return low
  const min=Math.min(...hand.map(c=>C.power(C.value(c),l)))
  return hand.filter(c=>C.power(C.value(c),l)===min)
}
function take(g,from,to,id) {
  const index=g.hands[from].indexOf(id)
  if(index===-1) throw Error('找不到贡牌')
  g.hands[from].splice(index,1)
  g.hands[to]=C.sort(g.hands[to].concat(id),g.level)
}
function assign(g,from) {
  const t=g.tribute
  t.offers.sort((a,b)=>Number(b.from===from)-Number(a.from===from))
  for(let i=0;i<t.offers.length;i++){
    const a=t.offers[i]
    a.to=t.receivers[i]
    take(g,a.from,a.to,a.card)
  }
  t.phase='return';t.index=0
  g.turn=t.receivers[0]
}
function setup(g,order) {
  const count=order.slice(0,3).every(i=>i%2===order[0]%2)?3:2
  const senders=order.slice(-count),receivers=order.slice(0,count)
  if(senders.reduce((n,i)=>n+g.hands[i].filter(c=>C.value(c)===14).length,0)===3) {
    g.turn=order[0];g.tribute={phase:'immune',senders}
    return
  }
  const offers=senders.map(from=>({from,card:give(g.hands[from],g.level)}))
  const strength=a=>C.power(C.value(a.card),g.level)
  offers.sort((a,b)=>strength(b)-strength(a) || (a.from+order[0])%2-(b.from+order[0])%2)
  g.tribute={phase:'choose',receivers,offers}
  g.turn=order[0]
  if(strength(offers[0])!==strength(offers[1])) assign(g,offers[0].from)
}
// Only equal highest offers can be chosen. Lower ties keep the prior finish order.
function choices(g) {
  const offers=g.tribute.offers
  const high=C.power(C.value(offers[0].card),g.level)
  return offers.filter(a=>C.power(C.value(a.card),g.level)===high)
}
function pending(g) {return !!g.tribute && ['choose','return'].includes(g.tribute.phase)}
function act(g,ids) {
  const t=g.tribute
  if(!Array.isArray(ids)||ids.length!==1) throw Error('请选择一张牌')
  if(t.phase==='choose') {
    const pick=choices(g).find(a=>a.card===ids[0])
    if(!pick) throw Error('请选择贡牌')
    assign(g,pick.from)
  } else if(t.phase==='return') {
    if(!returns(g.hands[g.turn],g.level).includes(ids[0])) throw Error('这张牌不能还贡')
    const a=t.offers[t.index]
    take(g,g.turn,a.from,ids[0])
    a.returnCard=ids[0]
    t.index++
    if(t.index===t.offers.length) {t.phase='done';g.turn=t.offers[0].from}
    else g.turn=t.receivers[t.index]
  } else throw Error('进贡已结束')
}
function auto(g) {
  const t=g.tribute
  if(t.phase==='choose') return [t.offers[0].card]
  const options=returns(g.hands[g.turn],g.level)
  const ally=t.offers[t.index].from%2===g.turn%2
  return [Bot.giveBack(g.hands[g.turn],g.level,options,ally)]
}
module.exports={give,returns,setup,act,auto,pending,choices}
