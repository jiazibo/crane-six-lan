// Card IDs are unique across all three decks. 0..12 are 2..A, 13 and 14 are jokers.
const faces = ['2','3','4','5','6','7','8','9','10','J','Q','K','A','小','大']
const suits = ['♠','♥','♣','♦']
function value(c) { const a=c%54; return a<52 ? a%13 : a-39 }
function suit(c) { return Math.floor((c%54)/13) }
function wild(c,l) { return suit(c)===1 && value(c)===l }
function power(r,l) { return r>12 ? r+1 : r===l ? 13 : r }
function sort(cards,l) {
  return cards.slice().sort((a,b)=>power(value(b),l)-power(value(a),l) ||
    Number(wild(b,l))-Number(wild(a,l)) || suit(a)-suit(b) || a-b)
}
function beats(a,b) {
  if (!b) return true
  if (a.bomb!==b.bomb) return a.bomb>b.bomb
  return a.kind===b.kind && a.high>b.high
}
const seqs=[]
for (const [kind,len,n] of [['顺子',5,1],['三连对',3,2],['钢板',2,3]]) {
  for(let first=-1;first+len<=13;first++) {
    const spec=Array.from({length:len},(_,i)=>[(first+i+13)%13,n])
    seqs.push({kind,spec,high:first+len-1,size:len*n})
  }
}
// Both hints and human plays use the same matcher. Exact mode consumes the entire selection.
function moves(cards,l,top=null,exact=false) {
  const bins=Array.from({length:15},()=>[]),free=[],result=[]
  for(const c of cards) {
    if(wild(c,l)) free.push(c)
    else bins[value(c)].push(c)
  }
  function ok(n) {return exact ? cards.length===n : cards.length>=n}
  function add(kind,high,bomb,ids,uses=0) {
    const p={kind,high,bomb,ids,uses}
    if(beats(p,top)) result.push(p)
  }
  function match(spec,s=-1) {
    const ids=[]
    let need=0
    for(const [r,n] of spec) {
      const bin=s===-1 ? bins[r] : bins[r].filter(c=>suit(c)===s)
      const miss=Math.max(0,n-bin.length)
      if((miss && r>12) || (need+=miss)>free.length) return null
      ids.push(...bin.slice(0,n))
    }
    return {ids:ids.concat(free.slice(0,need)),uses:need}
  }
  if(ok(1)) {
    for(let r=0;r<15;r++) if(bins[r].length) add('单张',power(r,l),0,[bins[r][0]])
    if(free.length) add('单张',13,0,[free[0]],1)
  }
  for(let r=0;r<15;r++) {
    const max=bins[r].length+(r<13?free.length:0)
    for(let n=2;n<=max;n++) {
      if(!ok(n)) continue
      if(!bins[r].length && r!==l) continue
      const m=match([[r,n]])
      if(m) add(n===2?'对子':n===3?'三张':n+'张炸弹',power(r,l),n>=4?n:0,m.ids,m.uses)
    }
    if(ok(5) && max>=3 && r<13 && (bins[r].length || r===l)) {
      for(let j=0;j<15;j++) if(j!==r && (bins[j].length || j===l)) {
        const m=match([[r,3],[j,2]])
        if(m) add('三带二',power(r,l),0,m.ids,m.uses)
      }
    }
  }
  for(const t of seqs) {
    if(!ok(t.size)) continue
    const m=match(t.spec)
    if(!m) continue
    if(t.kind==='顺子') {
      const seen=new Set(m.ids.filter(c=>!wild(c,l)).map(suit))
      if(seen.size>1) add(t.kind,t.high,0,m.ids,m.uses)
      for(let s=0;s<4;s++) {
        const f=match(t.spec,s)
        if(f) add('同花顺',t.high,5.5,f.ids,f.uses)
      }
    } else add(t.kind,t.high,0,m.ids,m.uses)
  }
  if(ok(6) && bins[13].length===3 && bins[14].length===3)
    add('六王炸',99,99,bins[14].concat(bins[13]))
  return result
}
function identify(ids,l,top=null) {
  if(!ids.length || new Set(ids).size!==ids.length) return null
  const possible=moves(ids,l,null,true)
  // Prefer an actual bomb or straight flush over disguising it as a regular hand.
  possible.sort((a,b)=>b.bomb-a.bomb || b.high-a.high || a.uses-b.uses)
  if(!possible.length) return null
  return possible.find(p=>p.bomb===possible[0].bomb && beats(p,top)) || null
}
function hints(hand,l,top,candidates=moves(hand,l,top),loose=hand) {
  const counts=faces.map((_,r)=>hand.filter(c=>value(c)===r).length)
  // A copy outside a saved group is a free single, even if that rank also
  // occurs in a saved pair, run or bomb. Count only ungrouped copies here.
  const singles=loose===hand?counts:faces.map((_,r)=>loose.filter(c=>value(c)===r).length)
  const seen=new Set(),results=[]
  for(const c of candidates) {
    const key=c.ids.slice().sort((a,b)=>a-b).join(',')
    if(seen.has(key)) continue
    seen.add(key)
    const m=identify(c.ids,l,top)
    if(!m) continue
    let cost=m.bomb*100 + m.high + m.uses*5 - (top?0:m.ids.length*4)
    if(m.ids.length===hand.length) cost=-1000
    else if(!m.bomb) for(const id of m.ids) {
      const n=(m.ids.length===1?singles:counts)[value(id)]
      if(n>=4 && !wild(id,l))cost+=12
      if(m.ids.length===1 && n>1)cost+=20
    }
    results.push({m,cost})
  }
  return results.sort((a,b)=>a.cost-b.cost).map(x=>x.m)
}
module.exports={faces,suits,value,suit,wild,power,sort,beats,moves,identify,hints}
