// Only the player's local display is changed. Card IDs always refer to physical cards.
const C = require('./cards')

function plain(hand, level) {
  return {order:C.sort(hand,level), groups:[]}
}

// A move has a cost for using one lead. Within similar plans prefer controls,
// fewer weak singles and fewer wild cards tied up in ordinary combinations.
function cost(m,level){
  if(m.bomb)return 100-32-Math.min(m.bomb,9)*2+m.uses*3
  if(m.kind==='单张')return 100+(m.high<9?13:m.high<12?7:2)
  let extra=m.uses*7
  if(m.kind==='对子' && m.uses)extra+=9
  if(m.kind==='三带二'){
    const side=m.ids.find(c=>!C.wild(c,level) && C.power(C.value(c),level)!==m.high)
    if(side!==undefined)extra+=C.power(C.value(side),level)
  }
  return 100+extra
}
const lengths={'顺子':5,'同花顺':5,'三连对':3,'钢板':2}
// Place each wild in its suggested slot. The physical id never changes.
function slots(move,level){
  const {ids,kind,high}=move
  const free=ids.filter(c=>C.wild(c,level))
  const pool=ids.filter(c=>!C.wild(c,level))
  const ranks=[],as=[]
  const length=lengths[kind]
  const main=high===13?level:high
  if(length){
    for(let j=0;j<length;j++)
      for(let k=0;k<ids.length/length;k++)ranks.push((high-j+13)%13)
  }else if(kind==='三带二'){
    const side=pool.find(c=>C.value(c)!==main)
    const pair=side===undefined?level:C.value(side)
    ranks.push(main,main,main,pair,pair)
  }else if(high<=13)ranks.push(...ids.map(()=>main))
  else return {ids,as}
  const order=ranks.map(r=>{
    const i=pool.findIndex(c=>C.value(c)===r)
    if(i!==-1)return pool.splice(i,1)[0]
    as.push(C.faces[r])
    return free.shift()
  })
  return order.includes(undefined)?{ids,as:[]}:{ids:order,as}
}
function label(ids,level){
  const m=C.identify(ids,level)
  if(!m)return '自定义'
  if(!m.uses)return m.kind
  const as=slots(m,level).as
  const kind=m.kind==='对子'?'对':m.kind
  return kind+'配'+(as.length?as.join('/'):'×'+m.uses)
}
// A hand has at most 27 cards. Cache partitions by the mask of physical cards
// left over, including the suit and deck of each copy. Always keep a complete
// fallback for the remaining cards when the search budget is exhausted.
function partition(pool,level,handSize,fewest=false){
  const bit=new Map(pool.map((id,i)=>[id,1<<i]))
  const memo=new Map([[0,{cost:0}]])
  let budget=850
  function solve(cards,key){
    if(memo.has(key))return memo.get(key)
    if(!budget)return null
    budget--
    const pivot=cards[0],seen=new Set()
    const options=C.moves(cards,level).filter(m=>m.ids.includes(pivot))
    options.sort((a,b)=>b.ids.length-a.ids.length || b.bomb-a.bomb || a.uses-b.uses)
    let best=null
    for(const m of options){
      // Keep pairs of jokers available to take the lead. Use as kickers only
      // when this combination can finish the entire hand immediately.
      if(handSize>5 && m.kind==='三带二' && m.ids.some(c=>C.value(c)>12))continue
      const take=m.ids.reduce((s,id)=>s|bit.get(id),0)
      if(seen.has(take))continue
      seen.add(take)
      const rest=solve(cards.filter(c=>!(bit.get(c)&take)),key^take)
      if(!rest)continue
      const value=(fewest?10000:0)+cost(m,level)+rest.cost
      if(!best || value<best.cost)best={cost:value,ids:m.ids,rest}
      if(take===key)break
    }
    if(best)memo.set(key,best)
    return best
  }
  const parts=[]
  for(let p=solve(pool,(1<<pool.length)-1);p && p.ids;p=p.rest)parts.push(p.ids)
  return parts
}
function priority(m){
  return m.bomb?100+m.bomb:({'钢板':6,'三连对':5,'顺子':4,'三带二':3,'三张':2,'对子':1})[m.kind]||0
}
const modes={balanced:'均衡',bombs:'炸弹优先',fewest:'最少手数',reserve:'保留逢人配'}
function automatic(hand,level,useWild=false,handSize=hand.length,mode='balanced'){
  if(mode==='reserve')useWild=false
  const sorted=C.sort(hand,level)
  const free=sorted.filter(c=>C.wild(c,level))
  let pool=sorted.filter(c=>!C.wild(c,level))
  const fixed=[]
  function take(ids){
    fixed.push(ids)
    pool=pool.filter(c=>!ids.includes(c))
  }
  const kings=pool.filter(c=>C.value(c)>12)
  if(kings.length===6)take(kings)
  for(let r=0;r<13;r++){
    const same=pool.filter(c=>C.value(c)===r)
    if(same.length>=4)take(same)
  }
  if(mode==='bombs' && useWild){
    // Complete triples before a suited run can consume one of their cards.
    for(let r=12;r>=0 && free.length;r--){
      const same=pool.filter(id=>C.value(id)===r)
      if(same.length===3)take(same.concat(free.shift()))
    }
  }
  // Take natural flushes before any rank-only matching can consume their suits.
  while(pool.length>=5){
    const counts=Array(15).fill(0)
    for(const c of pool)counts[C.value(c)]++
    // Prefer a flush made from isolated cards over one that breaks several sets.
    const score=m=>m.high-20*m.ids.filter(c=>counts[C.value(c)]>1).length
    const flush=C.moves(pool,level).filter(m=>m.kind==='同花顺').sort((a,b)=>score(b)-score(a))[0]
    if(!flush)break
    take(flush.ids)
  }
  // Plan controls before ordinary combinations. A spare wild is an option,
  // not a weak single to remove at any price.
  const finish=useWild && free.length && hand.length===handSize && hand.length>1 && C.identify(sorted,level)
  if(useWild && !finish){
    while(free.length){
      const counts=Array(15).fill(0)
      for(const c of pool)counts[C.value(c)]++
      // Prefer four isolated suited cards. Avoid breaking triples for a flush.
      const score=m=>m.kind==='同花顺'
        ? 70-13*m.ids.filter(id=>!C.wild(id,level)&&counts[C.value(id)]>1).length+m.high*.1
        : 55+m.high*.1
      const option=C.moves(pool.concat(free[0]),level)
        .filter(m=>m.uses===1 && (m.bomb===4 || m.kind==='同花顺' &&
          m.ids.every(c=>C.wild(c,level)||counts[C.value(c)]<3)))
        .sort((a,b)=>score(b)-score(a))[0]
      if(!option)break
      take(option.ids)
      free.shift()
    }
    // Only 5 -> 6 crosses the straight-flush threshold. No further padding.
    for(const ids of fixed.filter(ids=>ids.length===5 && C.identify(ids,level).bomb===5)
      .sort((a,b)=>C.power(C.value(b[0]),level)-C.power(C.value(a[0]),level))){
      if(!free.length)break
      ids.push(free.shift())
    }
  }
  let parts=fixed.concat(partition(pool,level,handSize),free.map(c=>[c]))
  if(mode==='fewest' && !finish && parts.length>1){
    // Compare a second bounded search without pre-committing to bombs/runs.
    const natural=sorted.filter(id=>!C.wild(id,level))
    const alt=partition(natural,level,handSize,true).concat(sorted.filter(id=>C.wild(id,level)).map(id=>[id]))
    if(alt.length<parts.length && alt.flat().length===hand.length)parts=alt
  }
  const plan=finish?[finish]:parts
    .map(ids=>C.identify(ids,level))
  const singles=plan.filter(m=>m.ids.length===1).map(m=>m.ids[0])
  const moves=plan.filter(m=>m.ids.length>1)
  moves.sort((a,b)=>priority(b)-priority(a)||b.high-a.high)
  const groups=moves.map(m=>slots(m,level).ids)
  const loose=C.sort(singles,level).sort((a,b)=>Number(C.wild(b,level))-Number(C.wild(a,level)))
  const result=fitRows(groups,loose)
  result.auto=true
  result.pairedWild=groups.some(ids=>ids.some(c=>C.wild(c,level)))
  return result
}
// Old saves only distinguished fully automatic layouts from hand edits.
function manualCards(layout){
  return new Set(layout.manualIds ?? (layout.auto?[]:layout.groups.flat()))
}

// Keep a manual group at its old index when whole blocks fit before it.
// Otherwise move it only as far left as needed to avoid splitting a block.
function fillGap(blocks,space){
  const fits=new Map([[0,[]]])
  for(const block of blocks){
    for(const [n,part] of [...fits]){
      const end=n+block.length
      if(end<=space && !fits.has(end))fits.set(end,part.concat([block]))
    }
    if(fits.has(space))break
  }
  return fits.get(Math.max(...fits.keys()))
}

function arrangeRemaining(layout,level,useWild,mode){
  const manual=manualCards(layout)
  const fixed=layout.groups.filter(g=>g.every(id=>manual.has(id)))
  if(!fixed.length)return automatic(layout.order,level,useWild,layout.order.length,mode)
  const locked=new Set(fixed.flat())
  const loose=layout.order.filter(id=>!locked.has(id))
  if(loose.length<2)return layout
  const plan=automatic(loose,level,useWild,layout.order.length,mode)
  const starts=new Map(plan.groups.map(g=>[g[0],g]))
  let blocks=[]
  for(let i=0;i<plan.order.length;){
    const block=starts.get(plan.order[i]) || [plan.order[i]]
    blocks.push(block)
    i+=block.length
  }
  const order=[],groups=[]
  function append(block){
    order.push(...block)
    if(block.length>1)groups.push(block)
  }
  for(const group of fixed){
    const before=fillGap(blocks,layout.order.indexOf(group[0])-order.length)
    before.forEach(append)
    blocks=blocks.filter(block=>!before.includes(block))
    append(group)
  }
  blocks.forEach(append)
  return keepRows({order,groups,auto:true,pairedWild:plan.pairedWild,manualIds:fixed.flat()})
}

// Collapse equivalent deck copies by suit and high card. Inspect alternative
// physical copies so a loose duplicate can spare a saved group.
const flushCache=new WeakMap()
function flushes(hand,level,layout){
  if(hand.length<5)return []
  const groups=layout?.groups||[]
  const key=level+'|'+hand.join(',')+'|'+groups.join('/')
  const cached=flushCache.get(layout)
  if(cached?.key===key)return cached.list
  const byRun=new Map(),seen=new Set()
  for(const candidate of C.moves(hand,level)){
    if(candidate.kind!=='同花顺'||candidate.uses>1)continue
    const cards=candidate.ids.slice().sort((a,b)=>a-b).join(',')
    if(seen.has(cards))continue
    seen.add(cards)
    // With a wild, both ends can represent the same five cards. Match the
    // actual play validator, which always awards the highest legal run.
    const m=C.identify(candidate.ids,level)
    if(m?.kind!=='同花顺'||m.uses>1)continue
    const suit=C.suit(m.ids.find(c=>!C.wild(c,level)))
    const run=suit+'/'+m.high
    const {ids,as}=slots(m,level)
    // A heart level card in its printed position needs no substitution.
    const uses=suit===1 && as[0]===C.faces[level]?0:m.uses
    const prior=byRun.get(run)
    if(prior && prior.uses<=uses)continue
    const copies=ids.map(id=>hand.filter(c=>c%54===id%54))
    let pick,split=Infinity,exact=false
    function visit(chosen){
      if(exact)return
      if(chosen.length<5){
        for(const card of copies[chosen.length])visit(chosen.concat(card))
        return
      }
      let breaks=0,whole=false
      for(const group of groups){
        const n=group.filter(id=>chosen.includes(id)).length
        if(n && n<group.length)breaks++
        if(n===5 && n===group.length)whole=true
      }
      if(breaks<split || whole){pick=chosen;split=breaks;exact=whole}
    }
    visit([])
    const span=C.faces[(m.high-4+13)%13]+'–'+C.faces[m.high]
    byRun.set(run,{ids:pick,high:m.high,suit,uses,split,
      label:C.suits[suit]+span+(uses?' · 配'+as[0]:'')})
  }
  const list=[...byRun.values()].sort((a,b)=>a.uses-b.uses || a.split-b.split ||
    a.high-b.high || a.suit-b.suit)
  if(layout)flushCache.set(layout,{key,list})
  return list
}

// Each run consumes five physical cards. Search face counts rather than
// permutations of the three identical deck copies, then assign real IDs.
const planCache=new WeakMap()
function flushPlan(layout,level){
  const key=level+'|'+layout.order+'|'+layout.groups.join('/')+'|'+layout.manualIds
  const saved=planCache.get(layout)
  if(saved?.key===key)return saved.plan
  const locked=manualCards(layout)
  const hand=layout.order.filter(id=>!locked.has(id))
  const groups=layout.groups.filter(g=>!locked.has(g[0]))
  const bombs=groups.filter(g=>C.identify(g,level)?.bomb && C.identify(g,level).kind!=='同花顺')
  const counts=Array(54).fill(0),wild=13+level
  for(const id of hand)counts[id%54]++
  const patterns=[],seen=new Set()
  function add(faces){
    const k=faces.slice().sort((a,b)=>a-b).join(',')
    if(seen.has(k))return
    seen.add(k)
    const m=C.identify(faces,level)
    if(m?.kind!=='同花顺' || m.uses>1)return
    const {ids,as}=slots(m,level)
    const suit=C.suit(ids.find(c=>!C.wild(c,level)))
    const uses=suit===1 && as[0]===C.faces[level]?0:m.uses
    const label=C.suits[suit]+C.faces[(m.high+9)%13]+'–'+C.faces[m.high]+(uses?' · 配'+as[0]:'')
    patterns.push({faces:ids,suit,high:m.high,uses,label})
  }
  for(let suit=0;suit<4;suit++)for(let start=-1;start<=8;start++){
    const run=Array.from({length:5},(_,i)=>suit*13+(start+i+13)%13)
    const have=run.filter(f=>counts[f] && f!==wild)
    if(have.length===5)add(have)
    if(counts[wild] && have.length===4)add(have.concat(wild))
    // A wild can free a shared card for a second run, even when a natural
    // version of this run exists.
    if(counts[wild] && have.length===5)for(const f of have)add(have.filter(x=>x!==f).concat(wild))
  }
  patterns.sort((a,b)=>a.uses-b.uses || a.high-b.high || a.suit-b.suit)
  const ranks=Array(13).fill(0)
  for(const id of hand)if(C.value(id)<13 && !C.wild(id,level))ranks[C.value(id)]++
  const held=Array(54).fill(0)
  for(const card of bombs.flat())held[card%54]++
  const choice=[]
  let best=[],score=-Infinity,safe=[],safeScore=-Infinity
  function search(from,used){
    if(choice.length>=safe.length || choice.length>=best.length){
      let penalty=used*100,breaksBomb=bombs.length && counts.some((n,i)=>n<held[i])
      for(let r=0;r<13;r++){
        let left=0
        for(let f=r;f<52;f+=13)if(f!==wild)left+=counts[f]
        if(ranks[r]>=4 && left<4){penalty+=5;breaksBomb=true}
        if(left===1)penalty++
      }
      const value=choice.length*1000-penalty-(breaksBomb?30:0)
      if(!breaksBomb && value>safeScore){safeScore=value;safe=choice.slice()}
      if(value>score){score=value;best=choice.slice()}
    }
    for(let i=from;i<patterns.length;i++){
      const p=patterns[i]
      if(!p.faces.every(f=>counts[f]))continue
      p.faces.forEach(f=>counts[f]--)
      choice.push(p);search(i,used+p.uses);choice.pop()
      p.faces.forEach(f=>counts[f]++)
    }
  }
  search(0,0)
  const grouped=new Set(groups.flat()),inBomb=new Set(bombs.flat())
  function assign(p,pool){
    const exact=groups.find(g=>g.length===5 && g.every(c=>pool.includes(c)) && p.faces.every(f=>g.some(c=>c%54===f)))
    const cost=c=>inBomb.has(c)?2:grouped.has(c)?1:0
    const ids=p.faces.map(f=>(exact||pool).filter(c=>c%54===f).sort((a,b)=>cost(a)-cost(b))[0])
    const splits=g=>g.some(c=>ids.includes(c)) && !g.every(c=>ids.includes(c))
    const bomb=bombs.some(splits) || ids.some(id=>!C.wild(id,level) && ranks[C.value(id)]===4)
    return {...p,ids,split:groups.filter(splits).length,bomb}
  }
  function materialize(patterns){
    let pool=hand
    return patterns.map(p=>{
      const m=assign(p,pool)
      pool=pool.filter(c=>!m.ids.includes(c))
      return m
    })
  }
  const main=materialize(best)
  for(const run of main){
    if(run.ids.some(id=>!C.wild(id,level) && ranks[C.value(id)]>=4 &&
        hand.filter(c=>!C.wild(c,level) && C.value(c)===C.value(id) && !main.some(m=>m.ids.includes(c))).length<4))
      run.bomb=true
  }
  const runKey=m=>m.suit+'/'+m.high
  const runs=new Set(main.map(runKey))
  // Keep the alternatives consistent with the five cards the server will
  // validate. Do not list optional wild substitutions as additional runs.
  const singles=flushes(hand,level,{groups})
    .map(m=>assign({...m,faces:m.ids.map(c=>c%54)},hand))
  const protectedRuns=materialize(safe).filter(m=>!m.bomb)
  const other=singles.filter(m=>!runs.has(runKey(m)))
  // A plan may spend a wild to release a card for a second run. Still let
  // a single tap find the natural version, and keep distinct deck copies.
  const seenIds=new Set()
  const choices=[...main,...singles,...protectedRuns].filter(m=>{
    const key=m.ids.slice().sort((a,b)=>a-b).join(',')
    if(seenIds.has(key))return false
    seenIds.add(key)
    return true
  }).sort((a,b)=>a.uses-b.uses || Number(a.bomb)-Number(b.bomb) || a.split-b.split)
  const plan={main,other,safe:protectedRuns,choices}
  planCache.set(layout,{key,plan})
  return plan
}

function summary(layout,level){
  const singles=layout.order.length-layout.groups.flat().length
  const bombs=layout.groups.filter(ids=>C.identify(ids,level)?.bomb).length
  return {turns:singles+layout.groups.length,singles,bombs}
}

// Find a whole-group break when 27 cards occupy two rows of at most 14.
// Keep the high-priority sets first. Use spare singles to fill the row if needed.
function fitRows(groups,singles) {
  const order=groups.flat().concat(singles)
  if(order.length<=14)return {order,groups}
  const low=order.length-14,ideal=Math.ceil(order.length/2)
  const choices=new Map([[0,[]]])
  for(const group of groups){
    for(const [n,part] of [...choices]){
      const next=n+group.length
      if(next<=14 && !choices.has(next))choices.set(next,part.concat([group]))
    }
  }
  let best=null
  for(const [n,part] of choices){
    if(n+singles.length<low)continue
    const fill=Math.max(0,low-n)
    const penalty=(part.includes(groups[0])?0:100)+fill*4+Math.abs(n+fill-ideal)
    if(!best || best.penalty>penalty)best={penalty,fill,part}
  }
  if(!best)return {order,groups}
  const {part,fill}=best,rest=groups.filter(g=>!part.includes(g))
  return {order:part.flat().concat(singles.slice(0,fill),rest.flat(),singles.slice(fill)),groups:part.concat(rest)}
}

// Only fill a row when no clean break exists. Move loose blocks across the
// boundary without changing the relative order of any locked groups.
function keepRows(layout){
  const {order,groups}=layout,low=order.length-14
  if(low<=0)return layout
  const crossing=groups.find(g=>order.indexOf(g[0])<low && order.indexOf(g.at(-1))>=14)
  if(!crossing)return layout
  const locked=manualCards(layout)
  const starts=new Map(groups.map(g=>[g[0],g]))
  const index=order.indexOf(crossing[0]),after=index+crossing.length
  function available(from,to){
    const blocks=[]
    for(let i=from;i<to;){
      const block=starts.get(order[i])||[order[i]]
      if(!locked.has(block[0]))blocks.push(block)
      i+=block.length
    }
    return blocks
  }
  const insert=fillGap(available(after,order.length),14-index).flat()
  const remove=fillGap(available(0,index),after-low).flat()
  const prefix=order.slice(0,index),suffix=order.slice(after)
  let next
  if(index+insert.length>=low)
    next=prefix.concat(insert,crossing,suffix.filter(c=>!insert.includes(c)))
  else if(after-remove.length<=14)
    next=prefix.filter(c=>!remove.includes(c)).concat(crossing,remove,suffix)
  else return layout
  return {...layout,order:next,groups:groups.slice().sort((a,b)=>next.indexOf(a[0])-next.indexOf(b[0]))}
}

function reconcile(layout,hand,level) {
  if(!layout || !Array.isArray(layout.order) || !Array.isArray(layout.groups)) return plain(hand,level)
  const left=new Set(hand)
  const order=layout.order.filter(id=>left.delete(id))
  order.push(...C.sort([...left],level))
  const manual=manualCards(layout)
  const seen=new Set()
  const groups=[]
  for(const list of layout.groups) {
    if(!Array.isArray(list))continue
    const ids=order.filter(id=>list.includes(id) && !seen.has(id))
    if(!list.every(id=>manual.has(id)) && ids.length!==list.length && !C.identify(ids,level))continue
    if(ids.length>1 && order.indexOf(ids[ids.length-1])-order.indexOf(ids[0])===ids.length-1){
      groups.push(ids)
      ids.forEach(id=>seen.add(id))
    }
  }
  groups.sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0]))
  const result={order,groups}
  if(layout.auto){
    result.auto=true
    result.pairedWild=hand.length===layout.order.length && layout.pairedWild
  }
  if(layout.manualIds)result.manualIds=groups.flat().filter(id=>manual.has(id))
  return result
}

function move(layout,selected,slot,group=false,lock=true,level=0) {
  const ids=layout.order.filter(c=>selected.includes(c))
  if(!ids.length)return layout
  const left=layout.order.filter(c=>!ids.includes(c))
  const to=layout.order.slice(0,slot).filter(c=>!ids.includes(c)).length
  const order=left.slice(0,to).concat(ids,left.slice(to))
  if(!group && order.every((id,i)=>id===layout.order[i]))return layout
  const manual=manualCards(layout)
  const groups=[]
  for(const old of layout.groups) {
    const kept=old.filter(id=>!ids.includes(id))
    if(!group && !kept.length){
      groups.push(old)
    }else if(kept.length>=2) {
      // Inserting into a group separates it rather than grouping unrelated cards.
      for(const side of [left.slice(0,to),left.slice(to)]){
        const part=kept.filter(c=>side.includes(c))
        if(part.length>=2 && (part.length===old.length || manual.has(old[0]) || C.identify(part,level)))groups.push(part)
      }
    }
  }
  if(group && ids.length>1){
    groups.push(ids)
    ids.forEach(id=>lock?manual.add(id):manual.delete(id))
  }
  return reconcile({order,groups,manualIds:[...manual]},order,level)
}
function lockedGroups(layout){
  const locked=manualCards(layout)
  return layout.groups.filter(group=>group.every(id=>locked.has(id)))
}
function setLock(layout,group,lock){
  const ids=manualCards(layout)
  for(const id of group)lock?ids.add(id):ids.delete(id)
  return {order:layout.order,groups:layout.groups,manualIds:layout.order.filter(id=>ids.has(id))}
}
function ungroup(layout,ids) {
  const manual=manualCards(layout)
  const groups=layout.groups.filter(g=>!g.some(c=>ids.includes(c)))
  return {order:layout.order,groups,manualIds:groups.flat().filter(id=>manual.has(id))}
}
// C.moves chooses one physical copy per rank. Search with each set of whole
// groups first, so a loose duplicate or a second group cannot steal its cards.
function intactCandidates(groups,loose,level,top){
  const candidates=C.moves(loose,level,top)
  function extend(fixed){
    candidates.push({ids:fixed})
    if(!loose.length)return
    for(const {ids} of C.moves(fixed.concat(loose),level,top)){
      if(ids.length<=fixed.length)continue
      const missing=fixed.filter(id=>!ids.includes(id))
      // A wild in a group may have been displaced by a natural loose card.
      // Restore it, then let the regular exact matcher validate the result.
      if(missing.some(id=>!C.wild(id,level)))continue
      const use=ids.slice()
      for(let i=use.length-1;i>=0 && missing.length;i--){
        if(!fixed.includes(use[i]) && C.value(use[i])<13)use[i]=missing.pop()
      }
      if(!missing.length)candidates.push({ids:use})
    }
  }
  function visit(start,fixed){
    for(let i=start;i<groups.length;i++){
      const next=fixed.concat(groups[i])
      // More than six cards can only be a same-rank bomb, possibly with wilds.
      if(next.length>=6){
        const ranks=new Set(next.filter(c=>!C.wild(c,level)).map(C.value))
        if(ranks.size>1){
          if(next.length===6)candidates.push({ids:next})
          continue
        }
      }
      extend(next)
      visit(i+1,next)
    }
  }
  visit(0,[])
  return candidates
}
// Keep player-defined groups intact. Preserve a loose wild when a natural
// move covers the trick. Still offer a legal reply when it is the only way.
function preferNatural(list,hand,level,groups){
  if(!hand.some(c=>C.wild(c,level)))return list
  const fixed=new Set(groups.flat())
  const efficient=list.filter(m=>{
    if(!m.uses || m.ids.length===hand.length)return true
    if(m.ids.every(c=>!C.wild(c,level)||fixed.has(c)))return true
    if(!m.bomb || m.uses>1)return false
    if(m.kind==='同花顺'||m.bomb===4)return true
    return !list.some(n=>n.bomb && !n.uses && n.ids.every(c=>m.ids.includes(c)))
  })
  if(efficient.length)return efficient
  const few=Math.min(...list.map(m=>m.uses))
  return list.filter(m=>m.uses===few)
}
function hints(hand,level,top,layout){
  const groups=layout?.groups
  if(!groups?.length)return preferNatural(C.hints(hand,level,top),hand,level,[])
  const grouped=new Set(groups.flat())
  const loose=hand.filter(id=>!grouped.has(id))
  const intact=C.hints(hand,level,top,intactCandidates(groups,loose,level,top),loose)
  const finish=C.identify(hand,level,top)
  if(finish && !intact.some(m=>m.ids.length===hand.length))intact.unshift(finish)
  const single=top?.kind==='单张'
  if(intact.length && (!single || intact.some(m=>!m.bomb || m.ids.length===hand.length))){
    function tier(m){
      if(m.ids.length===hand.length)return 0
      const group=groups.some(g=>g.length===m.ids.length && g.every(id=>m.ids.includes(id)))
      return (m.bomb?2:0)+(group?1:2)
    }
    return preferNatural(intact.sort((a,b)=>tier(a)-tier(b)),hand,level,groups)
  }
  // No intact play remains. Spend loose copies first and prefer fewer broken groups.
  function splits(m){
    return groups.filter(g=>g.some(id=>m.ids.includes(id)) && !g.every(id=>m.ids.includes(id))).length
  }
  const looseFirst=loose.concat(groups.flat())
  const fallback=C.moves(looseFirst,level,top)
  if(single)for(const id of looseFirst)fallback.push({ids:[id]})
  // With three decks, the first two copies may belong to different groups
  // even though one group alone could supply both.
  if(groups.length>1){
    for(const group of groups)fallback.push(...C.moves(loose.concat(group),level,top))
  }
  const locked=manualCards(layout)
  const penalty=m=>(m.bomb?100:0)+splits(m)+
    (groups.some(g=>locked.has(g[0]) && g.some(id=>m.ids.includes(id)) && !g.every(id=>m.ids.includes(id)))?20:0)
  const sorted=C.hints(hand,level,top,fallback.concat(intact)).sort((a,b)=>penalty(a)-penalty(b))
  // Do not suggest breaking a bomb just to keep another bomb intact.
  const safe=sorted.filter(m=>m.bomb || !groups.some(g=>g.some(c=>m.ids.includes(c)) && C.identify(g,level)?.bomb))
  const unique=new Set()
  const choices=preferNatural(safe.length?safe:sorted,hand,level,[])
  return choices.filter(m=>{
    if(m.kind!=='单张')return true
    const rank=C.value(m.ids[0])
    if(unique.has(rank))return false
    unique.add(rank);return true
  })
}
function dropSlot(hits,x,y) {
  const cards=hits.filter(h=>h.act==='card')
  if(!cards.length)return null
  const rows=[...new Set(cards.map(h=>h.row))]
  const row=rows.sort((a,b)=>Math.abs(y-a-40)-Math.abs(y-b-40))[0]
  if(y<row-34 || y>row+115)return null
  const line=cards.filter(h=>h.row===row)
  for(const h of line) {
    if(x<h.x+h.visible/2)return {slot:cards.indexOf(h),x:h.x,y:row}
  }
  const end=line[line.length-1]
  return {slot:cards.indexOf(end)+1,x:end.x+end.w,y:row}
}
module.exports={keepRows,modes,lockedGroups,setLock,flushPlan,plain,automatic,arrangeRemaining,flushes,hints,label,summary,reconcile,move,ungroup,dropSlot}
