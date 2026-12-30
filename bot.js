// A player sees their own cards, seat counts and public actions only.
const C=require('./cards'),Team=require('./team')
const RUNS=new Set(['钢板','三连对','顺子','同花顺'])
const rank=C.value
function count(cards){
  const n=Array(15).fill(0)
  for(const id of cards)n[rank(id)]++
  return n
}
// Keep the physical cards of a natural straight flush at the back of each rank.
function prepare(hand,l){
  const n=count(hand),reserve=new Set()
  const ordinary=hand.filter(c=>!C.wild(c,l) && n[rank(c)]<4)
  for(const m of C.moves(ordinary,l)){
    if(m.kind==='同花顺' && !m.ids.some(c=>reserve.has(c)))
      for(const id of m.ids)reserve.add(id)
  }
  const cards=hand.slice().sort((a,b)=>Number(reserve.has(a))-Number(reserve.has(b)))
  return {cards,n,reserve,kings:n[13]+n[14]===6}
}
// Lower is better. A low isolated card needs a lead, while a bomb often buys one.
function price(size,high,bomb){
  if(bomb)return bomb>=6?0:1
  const control=Math.max(0,high-8)
  return Math.max(2,(size===1?14:size===2?12:size===3?11:10)-control*(size===1?1.6:1.2))
}
function shape(cards,l){
  const n=count(cards)
  let total=0,pairs=0,triples=0
  if(n[13]+n[14]===6)n[13]=n[14]=0
  for(let r=0;r<15;r++){
    const k=n[r]
    if(!k)continue
    total+=price(k,C.power(r,l),k>=4?k:0)
    if(k===2 && r<13)pairs++
    if(k===3 && r<13)triples++
  }
  return total-9*Math.min(pairs,triples)
}
// Estimate large hands with natural runs. Search small hands by their physical
// card masks, with a shared work budget for all alternatives on this turn.
function planner(cards,l){
  const bits=new Map(cards.map((c,i)=>[c,1<<i]))
  const mask=ids=>ids.reduce((m,id)=>m|bits.get(id),0)
  const all=(1<<cards.length)-1,memo=new Map([[0,0]])
  const runs=C.moves(cards,l).filter(m=>RUNS.has(m.kind) && !m.uses)
    .sort((a,b)=>b.bomb-a.bomb || b.ids.length-a.ids.length)
  const patterns=runs.map(m=>({...m,mask:mask(m.ids)}))
  let budget=180
  function estimate(left,key){
    let best=shape(left,l)
    for(const m of patterns){
      if((m.mask&key)!==m.mask)continue
      const rest=left.filter(id=>!(m.mask&bits.get(id)))
      best=Math.min(best,price(m.ids.length,m.high,m.bomb)+shape(rest,l))
    }
    return best
  }
  function solve(key){
    if(memo.has(key))return memo.get(key)
    const left=cards.filter(c=>bits.get(c)&key)
    let best=estimate(left,key)
    if(left.length<=10 && budget>0){
      budget--
      // Choose a fixed pivot so permuting the same groups is not another plan.
      const pivot=left.find(c=>!C.wild(c,l))??left[0]
      const seen=new Set()
      for(const m of C.moves(left,l)){
        if(!m.ids.includes(pivot))continue
        const take=mask(m.ids)
        if(seen.has(take))continue
        seen.add(take)
        const cost=price(m.ids.length,m.high,m.bomb)
        if(cost<best)best=Math.min(best,cost+solve(key^take))
      }
    }
    memo.set(key,best)
    return best
  }
  return ids=>solve(all^mask(ids))
}
function damage(m,base,l){
  let penalty=0
  const used=count(m.ids)
  for(const c of m.ids){
    const r=rank(c)
    if(base.kings && r>=13 && m.kind!=='六王炸')penalty+=38
    if(base.reserve.has(c) && m.kind!=='同花顺')penalty+=24
    if(base.n[r]>=4 && used[r]<base.n[r] && !C.wild(c,l))penalty+=m.bomb?3:15
    if(C.wild(c,l))penalty+=m.bomb?2:7
    if(m.kind==='三带二' && used[r]===2 && C.power(r,l)>=12)penalty+=5
  }
  return penalty
}
function table(v){
  const {counts,turn,top,hand,level}=v
  const order=[]
  for(let i=1;i<6;i++){
    const s=(turn+i)%6
    if(counts[s])order.push(s)
  }
  const enemy=s=>s%2!==turn%2
  const foes=order.filter(enemy),next=order[0]
  const danger=Math.min(...foes.map(s=>counts[s]))
  const target=top && enemy(top.seat)
  const nextEnemy=enemy(next)
  const unseen=Array.from({length:15},(_,r)=>(r<13?12:3)-(v.played?.[r]||0))
  for(const c of hand)unseen[rank(c)]--
  let highest=-1
  for(let r=0;r<15;r++)if(unseen[r]>0)highest=Math.max(highest,C.power(r,level))
  // Nobody can have a higher natural pair if those cards are accounted for.
  // Count every unseen level card as a potential wild, conservatively.
  let pair=-1
  for(let r=0;r<15;r++){
    const extra=r<13 && r!==level?Math.min(3,unseen[level]):0
    if(unseen[r]>0 && unseen[r]+extra>=2)pair=Math.max(pair,C.power(r,level))
  }
  const urgent=target && (counts[top.seat] ? counts[top.seat]<=2 : danger<=3)
  return {order,danger,highest,pair,next,nextEnemy,urgent,
    block:nextEnemy && counts[next]<=2}
}
function tactic(m,v,t,last){
  const {counts,top}=v,k=m.ids.length
  const firm=m.bomb || (k===1 && m.high>=t.highest) || (k===2 && m.high>=t.pair)
  let cost=m.high*.38
  if(m.bomb)cost+=11+Math.min(m.bomb,10)*1.5
  if(!top){
    cost-=Math.min(k,6)*1.35
    if(k===1 && t.danger===1 && !firm)cost+=24-m.high
    if(k===2 && t.danger===2 && !firm)cost+=16-m.high*.6
  }
  if(t.block && counts[t.next]===k && !firm){
    cost+=k===1?(16-m.high)*4:(16-m.high)*1.5
  }
  if(t.urgent && !m.bomb)cost-=m.high*.35
  // Avoid giving a close opponent an uncontested lead after a partner passes.
  if(top && !m.bomb && !last && counts[top.seat]<=5 && counts[top.seat]>0)cost-=m.high*.5
  if(last){
    // Keep a strong finish; use high cards early only to cover a real threat.
    cost-=16
    if(last.bomb)cost-=top && !m.bomb?48:12
    else if(m.bomb)cost-=52
    else if(t.urgent || t.block || t.danger===1){
      cost-=firm?26:m.high*.95
      if(last.ids.length===1 && last.high<10 && !firm)cost+=6
    }else cost+=m.high*.7
  }
  return cost
}
function options(base,l,top){
  const choices=C.hints(base.cards,l,top)
  if(!base.cards.some(c=>C.wild(c,l)))return choices
  // A wild can fill a gap in a run instead of breaking a natural bomb.
  const loose=base.cards.filter(c=>C.wild(c,l) || (base.n[rank(c)]<4 && !base.reserve.has(c)))
  if(loose.length===base.cards.length || loose.length<5)return choices
  const keys=new Set(choices.map(m=>m.ids.join(',')))
  for(const m of C.hints(loose,l,top)){
    if(m.uses && RUNS.has(m.kind) && !keys.has(m.ids.join(',')))choices.push(m)
  }
  return choices
}
function choose(v){
  const {hand,level:l,top,counts}=v
  const finish=C.identify(hand,l,top)
  if(finish)return finish.ids
  // Prefer a partner's lead; allow a safe two-play handoff on a low offer.
  if(top && top.seat%2===v.turn%2)return Team.receive(v)||[]
  const t=table(v)
  if(top && t.danger===Infinity)return []
  const team=Team.context(v,t)
  if(Team.yieldToPartner(v,t,team))return []
  const base=prepare(hand,l)
  const choices=options(base,l,top)
  if(!choices.length)return []
  const plans=Team.rescue(v,team,base)
  const ordinary=choices.filter(m=>!m.uses && !m.bomb && damage(m,base,l)<15)
  const safeNatural=ordinary.length>0
  // A bomb is a last resort. Keep the option to intercept a short opponent
  // if an ordinary play would let them unload their whole hand.
  const threatened=k=>k<=2 && t.order.some(s=>s%2!==v.turn%2 && counts[s]===k)
  const blockBomb=t.urgent || (top ? threatened(top.ids.length) :
    safeNatural && ordinary.every(m=>threatened(m.ids.length)))
  const remaining=planner(base.cards,l)
  const hold=remaining([])
  // Converting control cards into the lead is valuable if the rest can follow.
  const chain=hold<=5
  let best=null,lowest=Infinity
  for(const m of choices){
    const rest=hand.filter(c=>!m.ids.includes(c))
    const last=rest.length<=15 && C.identify(rest,l)
    // Keep wilds flexible outside a finish, a control play or a real threat.
    if(m.uses && !last && !t.urgent && !t.block){
      if(!m.bomb && (safeNatural || top && t.danger>3))continue
      if(m.bomb && choices.some(n=>n.bomb && n.uses<m.uses &&
          n.ids.every(c=>m.ids.includes(c))))continue
    }
    const broken=damage(m,base,l)
    const support=Team.support(v,t,team,m,broken,plans)*(last ? .25 : 1)
    if(m.bomb && !blockBomb && support>=0){
      if(safeNatural || (top && last && !last.bomb))continue
    }
    const cost=remaining(m.ids)+broken+tactic(m,v,t,last)+support
    if(top && !last && !t.urgent){
      if(m.bomb && support>=0 && !chain && hand.length>12 && t.danger>4 && counts[top.seat]>5)continue
      if(broken>=15 && !t.block && t.danger>2)continue
      if(!chain && cost>hold+6 && !t.block && t.danger>4 && counts[top.seat]>5)continue
    }
    if(cost<lowest){lowest=cost;best=m}
  }
  // Once the tactic is a single, use the cheapest loose card. Avoid
  // spoiling a planned finish or spending the card reserved for a teammate.
  if(best?.kind==='单张' && !t.urgent && !threatened(1) && !plans.length){
    const loose=ordinary.filter(m=>m.kind==='单张' && base.n[rank(m.ids[0])]===1)
    const small=loose.reduce((a,b)=>!a || b.high<a.high?b:a,null)
    if(small && small!==best){
      const after=m=>C.identify(hand.filter(id=>id!==m.ids[0]),l)
      const last=after(best),other=after(small)
      if((!last || (other && other.bomb>=last.bomb)) &&
          remaining(small.ids)<=remaining(best.ids)+2)return small.ids
    }
  }
  return best?best.ids:[]
}
function giveBack(hand,l,options,ally){
  if(options.length===1)return options[0]
  const base=prepare(hand,l),remaining=planner(base.cards,l)
  let best,lowest=Infinity
  for(const id of options){
    const cost=remaining([id])+damage({ids:[id]},base,l)+(ally?-.75:.85)*C.power(rank(id),l)
    if(cost<lowest){lowest=cost;best=id}
  }
  return best
}
module.exports={choose,giveBack}
