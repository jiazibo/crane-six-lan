// All inputs come from the same public view used by human autoplay.
// Scores express preferences, never certainty about a hidden hand.
const C=require('./cards')
const size={'单张':1,'对子':2,'三张':3,'三带二':5,'顺子':5,'三连对':6,'钢板':6}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const allied=(a,b)=>a%2===b%2
function highOf(m,l){
  if(m.kind==='单张'||m.kind==='对子'||m.kind==='三张'){
    const c=m.ids.find(id=>!C.wild(id,l))??m.ids[0]
    return C.power(C.value(c),l)
  }
  return C.identify(m.ids,l)?.high??13
}
function profile(){
  return {interest:{},miss:{},limit:{},bombs:0,wild:0,kings:0,last:null}
}
function remember(v){
  const seats=Array.from({length:6},profile),h=v.history||[]
  // Reconstruct trick boundaries including passes after a player finished.
  const left=v.counts.slice()
  for(const a of h)left[a.seat]+=a.ids.length
  let owner=null,passed=0,waiting=0
  for(let j=h.length-1;j>=0;j--){
    const a=h[j],p=seats[a.seat],weight=1/(1+j/16)
    if(!a.ids.length){
      if(!owner)continue
      if(j<60 && size[owner.kind] && (!allied(a.seat,owner.seat)||left[a.seat]===size[owner.kind])){
        const kind=owner.kind
        if(owner.high===undefined)owner.high=highOf(owner,v.level)
        const ease=clamp((13-owner.high)/9,.08,1)
        const close=left[a.seat]===size[kind]
        p.miss[kind]=(p.miss[kind]||0)+weight*ease*(close?2.5:1)
        // Passing up a legal one-hand finish is stronger evidence than a tactical pass.
        if(close)p.limit[kind]=Math.min(p.limit[kind]??99,owner.high)
      }
      if(++passed>=waiting)owner=null
      continue
    }
    left[a.seat]-=a.ids.length
    for(const id of a.ids){
      if(C.wild(id,v.level))p.wild++
      if(C.value(id)>=13)p.kings++
    }
    if(!size[a.kind])p.bombs++
    else if(j<60){
      p.interest[a.kind]=(p.interest[a.kind]||0)+weight*(owner ? .55 : 1)
      p.miss[a.kind]=(p.miss[a.kind]||0)*.3
      delete p.limit[a.kind]
    }
    p.last={kind:a.kind,lead:!owner,age:j}
    owner={seat:a.seat,kind:a.kind,ids:a.ids}
    passed=0;waiting=0
    for(let i=0;i<6;i++)if(i!==a.seat && left[i]>0)waiting++
  }
  return seats
}
// Relative usefulness of a low lead. Two cards may be two singles. A five-card
// finish is more often a full house than a straight in simulated play.
const ends={'单张':1,'对子':.55,'三张':.28,'三带二':.34,'顺子':.10,'三连对':.07,'钢板':.03}
const partial={
  3:[0,.42,.46],4:[0,.21,.34,.11],5:[0,.38,.20,.12]
}
const flexible={'单张':.38,'对子':.49,'三张':.24,'三带二':.56,'顺子':.24}
function fit(p,n,m){
  const kind=m.kind,k=size[kind]
  if(!k||n<k)return 0
  if(m.high>=(p.limit[kind]??99))return .015
  const bias=clamp(1+.23*(p.interest[kind]||0)-.5*(p.miss[kind]||0),.12,1.55)
  let chance=ends[kind]
  if(n!==k){
    if(n===2)chance=.28+Math.min(.52,(p.miss['对子']||0)*.35)
    else chance=partial[n]?.[k]??flexible[kind]??.12
  }
  if(k===1 && n>2)chance*=1+Math.min(.24,p.bombs*.08)
  if(k>1)chance*=1-.08*p.wild
  return clamp(chance*bias,0,1)
}
function context(v,t){
  const order=t.order
  const allies=order.filter(s=>allied(s,v.turn)&&v.counts[s]<=10)
  if(!allies.length && t.danger>5)return null
  const seats=remember(v)
  const finished=v.finish||[],ours=finished.filter(s=>allied(s,v.turn)).length
  const need=v.level===12 && (!finished.length||allied(finished[0],v.turn))
  const stake=need?1.21:finished.length>=3 && ours<2?1.12:1
  return {order,allies,seats,stake}
}
function route(v,c,m,following=false){
  let best=0,who,threat=0,reach=1
  if(!c || m.bomb || !size[m.kind])return {best,who,threat}
  const k=m.ids.length
  for(const s of c.order){
    if(following && s===v.top.seat)break
    const n=v.counts[s],p=c.seats[s]
    if(n<k)continue
    const ability=fit(p,n,m)
    const ease=clamp((15-m.high)/12,.05,1)
    if(!allied(s,v.turn)){
      if(n===k){
        const risk=ability*ease
        threat=Math.max(threat,risk*(k<=2?37:21)*reach)
        reach*=1-risk
      }else{
        const risk=clamp((.2+ability*.54)*ease*(n>10?1.1:1)-.035*p.kings,.06,.8)
        reach*=1-risk
      }
      continue
    }
    if(n>10)continue
    const value=n===k?45:n<=3?16:n<=5?12:7
    const score=value*ability*ease*reach*c.stake
    if(score>best){best=score;who=s}
  }
  return {best,who,threat}
}
function yieldToPartner(v,t,c){
  const m=v.top
  if(!c||!m||m.bomb||t.urgent||v.hand.length<=4||!c.allies.length||!v.counts[m.seat])return false
  const r=route(v,c,m,true)
  if(r.who===undefined||r.threat>=8)return false
  const n=v.counts[r.who]
  if(n===m.ids.length)return r.best>=(n<=2?13:8)
  return r.who===t.next && n<=5 && r.best>=7 && t.danger>5
}
// Look one lead ahead after taking control. Never offer a card that the
// proposed cover consumes, a saved flush, part of a bomb, or a wild.
function rescue(v,c,base){
  if(!c||!v.top||!c.allies.some(i=>v.counts[i]<=5))return []
  const cards=base.cards.filter(id=>!C.wild(id,v.level) && !base.reserve.has(id) &&
    base.n[C.value(id)]<4 && !(base.kings&&C.value(id)>=13))
  const plans=[]
  for(const lead of C.moves(cards,v.level)){
    if(lead.bomb||lead.high>9)continue
    if(lead.ids.length<=3&&base.n[C.value(lead.ids[0])]!==lead.ids.length)continue
    const r=route(v,c,lead)
    if(r.who===undefined||v.counts[r.who]!==lead.ids.length)continue
    const value=r.best-r.threat
    if(value>6)plans.push({lead,value,seat:r.who})
  }
  return plans.sort((a,b)=>b.value-a.value)
}
function support(v,t,c,m,broken,plans){
  if(!c)return 0
  if(!v.top){
    const r=route(v,c,m)
    return Math.min(13,r.threat*.4)-(broken||m.uses?0:Math.min(26,r.best*(v.hand.length<=5 ? .5 : .85)))
  }
  if(broken||m.uses)return 0
  const plan=plans.find(p=>!p.lead.ids.some(id=>m.ids.includes(id)))
  if(!plan)return 0
  const last=c.seats[plan.seat].last
  const protect=last && last.age<6 && v.counts[plan.seat]<=2
  if(m.bomb){
    if(plan.value<20 || (!protect && t.danger>3) || m.bomb>5.5)return 0
    return -Math.min(36,plan.value+10)
  }
  if(m.high<9)return 0
  return -Math.min(protect?8:4,plan.value*.45)*(m.high-7)/8
}

// If a teammate offers a small ordinary lead, don't reflexively decline a
// two-play exit. Never take away a finished player's wind or a short ally's lead.
function receive(v){
  const {top,level,hand,counts}=v
  if(!top||top.bomb||top.high>9||hand.length>10||counts[top.seat]<Math.max(5,hand.length)||
    !v.history?.length||v.history[0].seat===v.turn)return null
  const k=top.ids.length
  const restSize=hand.length-k
  if(restSize<1||restSize>6)return null
  const back=v.history.findIndex(a=>a.ids.length)
  if(back<0||v.history[back].seat!==top.seat)return null
  // Only a fresh lead is an offer; a cover may be protecting another teammate.
  if(!remember(v)[top.seat].last?.lead)return null
  const reserved=new Set(C.moves(hand,level).filter(m=>m.bomb&&!m.uses).flatMap(m=>m.ids))
  let best,score=-Infinity
  for(const a of C.moves(hand,level,top)){
    if(a.bomb||a.uses||(a.high>13&&restSize>2))continue
    const left=hand.filter(id=>!a.ids.includes(id))
    const last=C.identify(left,level)
    if(!last)continue
    if(!last.bomb && a.high<10 && last.high<10 && k<3)continue
    if(a.ids.some(id=>reserved.has(id)||C.wild(id,level)))continue
    const value=last.bomb*10+last.high+a.high
    if(value>score){score=value;best=a.ids}
  }
  return best
}
module.exports={context,remember,fit,route,yieldToPartner,rescue,support,receive}
