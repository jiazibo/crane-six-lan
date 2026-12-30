const T=require('./tribute')
const G=require('./game')
const S=require('./score')
const TURN_MS=60000,FIRST_MS=120000,DEAL_MS=2000
function create(uid,code,now) {
  return {code,users:[uid,null,null,null,null,null],host:0,rev:1,state:'waiting',levels:[0,0],round:0,
    expires:now+4*3600000,game:null,result:null,deadline:0}
}
function begin(r,now,rng,delay=0) {
  r.dealId=(r.dealId||0)+1
  const again=r.result && !r.result.cleared
  const last=r.retry?r.retry.last:again?r.game.finish:null
  const level=r.retry?r.retry.level:again?r.result.next:0
  if(!r.retry){
    if(!again)r.levels=[0,0]
    r.round=again?r.round+1:1
  }
  r.retry=null
  r.previousOrder=last?last.slice():null
  // The first deal uses independent draws. Tribute determines the actual lead later.
  const lead=last?last[0]:Math.floor(rng()*6)
  const drawFirst=last?last[5]:Math.floor(rng()*6)
  r.game=G.deal(level,lead,rng,drawFirst)
  if(last)T.setup(r.game,last)
  r.result=null;r.state='playing'
  r.dealUntil=now+delay
  clock(r,r.dealUntil)
}
function turnMs(r){
  if(r.state!=='playing')return 0
  const g=r.game
  if(r.users[g.turn]===null)return 850
  return T.pending(g) || G.acted(g,g.turn)?TURN_MS:FIRST_MS
}
function clock(r,now) {
  r.deadline=now+turnMs(r)
}
function bot(g) {return T.pending(g)?T.auto(g):G.auto(g)}
function move(r,ids,now) {
  const g=r.game
  if(T.pending(g)) T.act(g,ids)
  else G.play(g,g.turn,ids)
  if(g.done) {
    r.result=S.settle(g.finish,r.levels,g.level)
    r.levels=r.result.after;r.state='finished';r.deadline=0
  } else clock(r,now)
}
function dispatch(r,uid,e,now=Date.now(),rng=Math.random) {
  if(!uid || r.expires<now || r.state==='closed') throw Error('房间已失效')
  let i=r.users.indexOf(uid)
  if(i<0) {
    if(e.action!=='join' || r.state!=='waiting') throw Error('牌局已开始或未入座')
    i=r.users.indexOf(null)
    if(i===-1) throw Error('房间已满')
    r.users[i]=uid
  } else if(e.action==='sync'||e.action==='join') {
    if(r.state!=='playing' || now<r.deadline) return false
    move(r,bot(r.game),now)
  } else {
    // A bot can move while a confirmation is open. Never apply it to a later deal.
    const sameDeal=r.state==='playing' && r.dealId && e.dealId===r.dealId &&
      ['endRound','dismiss','leave'].includes(e.action) && e.host===r.host &&
      (e.action!=='leave'||e.players===r.users.filter(Boolean).length)
    if(e.rev!==r.rev && !sameDeal)throw Error('牌桌已更新，请重试')
    switch(e.action) {
      case 'start':
        if(r.host!==i || r.state!=='waiting') throw Error('请等房主开局')
        if(r.users.includes(null) && !e.fill) throw Error('还没坐满六人')
        begin(r,now,rng,DEAL_MS)
        break
      case 'next':
        if(r.host!==i || r.state!=='finished') throw Error('请等房主继续')
        begin(r,now,rng,DEAL_MS)
        break
      case 'endRound':
        if(i!==r.host)throw Error('仅房主可结束本局')
        if(r.state!=='playing')throw Error('当前没有进行中的牌局')
        r.retry={level:r.game.level,last:r.previousOrder||null}
        r.state='waiting';r.deadline=0;r.game=null;r.result=null
        break
      case 'dismiss':
        if(i!==r.host)throw Error('仅房主可解散房间')
        r.state='closed';r.game=null;r.deadline=0
        break
      case 'leave':
        if(r.state==='playing' && r.game.turn===i)r.deadline=Math.min(r.deadline,Math.max(now,r.dealUntil||0)+850)
        r.users[i]=null
        if(i===r.host) r.host=r.users.findIndex(Boolean)
        if(r.host===-1) r.state='closed'
        break
      case 'play':
        if(r.state!=='playing' || r.game.turn!==i) throw Error('还没轮到你')
        if(now<r.dealUntil)throw Error('发牌中，请稍候')
        if(now>=r.deadline) move(r,bot(r.game),now)
        else move(r,e.ids,now)
        break
      default: throw Error('无效操作')
    }
  }
  r.rev++;r.expires=now+4*3600000
  return true
}
function partners(r,me){
  const g=r.game
  if(me<0 || r.state!=='playing' || !g || g.hands[me].length || !g.finish.includes(me))return []
  return [(me+2)%6,(me+4)%6].filter(i=>g.hands[i].length)
}
function snapshot(r,me,game,now){
  return {me,host:r.host,code:r.code,rev:r.rev,state:r.state,round:r.round,dealId:r.dealId||0,
    levels:r.levels,seated:r.users.map(Boolean),result:r.result,game,
    turnMs:turnMs(r),remaining:Math.max(0,r.deadline-now)}
}
function view(r,uid,now=Date.now(),follow){
  const me=r.users.indexOf(uid)
  if(!uid || me<0)throw Error('尚未入座')
  const game=r.game?G.view(r.game,me):null
  const choices=partners(r,me)
  if(choices.length){
    const seat=choices.includes(follow)?follow:choices[0]
    game.partner={seat,hand:r.game.hands[seat].slice()}
  }
  return snapshot(r,me,game,now)
}
function watch(r,now=Date.now()){
  const game=r.game?{...G.view(r.game,0),hand:[],watchHands:r.game.hands.map(h=>h.slice())}:null
  return {...snapshot(r,-1,game,now),spectator:true}
}
module.exports={DEAL_MS,create,dispatch,view,watch,partners,begin,move,bot,turnMs}
