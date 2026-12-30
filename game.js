const C=require('./cards')
const Bot=require('./bot')
function deal(level=0,first=0,random=Math.random,drawFirst=Math.floor(random()*6)) {
  const deck=Array.from({length:162},(_,i)=>i)
  for(let i=161;i>0;i--) {
    const k=Math.floor(random()*(i+1))
    const tmp=deck[i];deck[i]=deck[k];deck[k]=tmp
  }
  // Cut between two cards, then deal in increasing seat order, counterclockwise on screen.
  const cut=1+Math.floor(random()*(deck.length-1))
  const piles=Array.from({length:6},()=>[])
  for(let n=0;n<deck.length;n++){
    piles[(drawFirst+n)%6].push(deck[(cut+n)%deck.length])
  }
  return {drawFirst,hands:piles.map(cards=>C.sort(cards,level)),
    level,turn:first,finish:[],top:null,passed:[],last:Array(6).fill(''),step:0,history:[],played:Array(15).fill(0),acted:Array(6).fill(false),done:false}
}
// Earlier practice saves have only a short history. The first six turns visit every seat.
function acted(g,i) {
  return g.acted?g.acted[i]:g.step>=6 || g.history.some(m=>m.seat===i)
}
function next(g,i,team=false) {
  for(let k=1;k<=6;k++) {
    const j=(i+k)%6
    if(g.hands[j].length && (!team || j%2===i%2)) return j
  }
  return team?next(g,i): -1
}
function play(g,i,ids) {
  if(g.done || i!==g.turn) throw Error('还没轮到你')
  if(!Array.isArray(ids) || ids.length>27 || ids.some(c=>!g.hands[i].includes(c))) throw Error('手牌无效')
  if(ids.length) {
    const m=C.identify(ids,g.level,g.top)
    if(!m) throw Error('牌型不符或没有压过上家')
    if(!g.played)g.played=Array(15).fill(0)
    for(const c of ids)g.played[C.value(c)]++
    g.top=Object.assign({seat:i},m)
    g.passed=[]
    g.last.fill('')
    g.last[i]=m.kind
    g.hands[i]=g.hands[i].filter(c=>!ids.includes(c))
    if(!g.hands[i].length) g.finish.push(i)
  } else {
    if(!g.top) throw Error('首出不能过牌')
    g.passed.push(i)
    g.last[i]='过'
  }
  if(!g.acted)g.acted=g.hands.map((_,seat)=>acted(g,seat))
  g.acted[i]=true
  g.step++
  // Keep earlier views stable when local practice advances to the next turn.
  g.history=[{seat:i,ids:ids.slice(),kind:g.last[i]},...g.history]
  // Once one side is out, playing on cannot change either team's score.
  const rest=g.finish.length>=3 && !g.hands[i].length
    ? Array.from({length:5},(_,k)=>(i+k+1)%6).filter(j=>g.hands[j].length) : []
  if(rest.length && rest.every(j=>j%2===rest[0]%2)) {
    // Stable ties follow turn order. Keep unplayed cards out of the play log.
    g.finish.push(...rest.sort((a,b)=>g.hands[a].length-g.hands[b].length))
    g.done=true
    g.turn=-1
    return
  }
  g.turn=next(g,i)
  const owner=g.top.seat
  if(g.hands.every((h,j)=>!h.length || j===owner || g.passed.includes(j))) {
    g.turn=g.hands[owner].length?owner:next(g,owner,true)
    g.top=null;g.passed=[];g.last.fill('')
  }
}
function auto(g) {
  return Bot.choose(view(g,g.turn))
}
function view(g,i) {
  return {drawFirst:g.drawFirst,tribute:g.tribute||null,hand:g.hands[i].slice(),counts:g.hands.map(h=>h.length),level:g.level,
    turn:g.turn,finish:g.finish,top:g.top,last:g.last,step:g.step,history:g.history,played:g.played?.slice(),done:g.done}
}
module.exports={deal,play,auto,view,acted}
