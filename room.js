const T=require('./tribute')
const G=require('./game')
const S=require('./score')
const TURN_MS=60000,FIRST_MS=120000
function create(uid,code,now) {
  return {code,users:[uid,null,null,null,null,null],host:0,rev:1,state:'waiting',levels:[0,0],round:0,
    expires:now+4*3600000,game:null,result:null,deadline:0}
}
function begin(r,now,rng) {
  const again=r.result && !r.result.cleared
  const first=again?r.game.finish[0]:Math.floor(rng()*6)
  if(!again) r.levels=[0,0]
  r.round=again?r.round+1:1
  const last=again?r.game.finish:null
  r.game=G.deal(again?r.result.next:0, first, rng)
  if(last) T.setup(r.game,last)
  r.result=null;r.state='playing'
  clock(r,now)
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
    if(e.rev!==r.rev) throw Error('牌桌已更新，请重试')
    switch(e.action) {
      case 'start':
        if(r.host!==i || r.state!=='waiting') throw Error('请等房主开局')
        if(r.users.includes(null) && !e.fill) throw Error('还没坐满六人')
        begin(r,now,rng)
        break
      case 'next':
        if(r.host!==i || r.state!=='finished') throw Error('请等房主继续')
        begin(r,now,rng)
        break
      case 'leave':
        if(r.state==='playing') throw Error('对局中请使用暂离')
        r.users[i]=null
        if(i===r.host) r.host=r.users.findIndex(Boolean)
        if(r.host===-1) r.state='closed'
        break
      case 'play':
        if(r.state!=='playing' || r.game.turn!==i) throw Error('还没轮到你')
        if(now>=r.deadline) move(r,bot(r.game),now)
        else move(r,e.ids,now)
        break
      default: throw Error('无效操作')
    }
  }
  r.rev++;r.expires=now+4*3600000
  return true
}
function view(r,uid,now=Date.now()) {
  const me=r.users.indexOf(uid)
  if(!uid || me<0) throw Error('尚未入座')
  return {me,host:r.host,code:r.code,rev:r.rev,state:r.state,round:r.round,
    levels:r.levels,seated:r.users.map(Boolean),result:r.result,game:r.game?G.view(r.game,me):null,
    turnMs:turnMs(r),remaining:Math.max(0,r.deadline-now)}
}
module.exports={create,dispatch,view,begin,move,bot,turnMs}
