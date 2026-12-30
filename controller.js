const paint=require('./paint')
const F=require('./feel')
const Themes=require('./themes')
const C=require('./cards')
const A=require('./arrange')
const R=require('./room')
const T=require('./tribute')
const rules=[
  '六人交叉组队。三副牌，每局洗牌后随机切牌。',
  '首局打 2，先摸、先出独立随机。后由末游先摸。',
  '逆时针发 27 轮并出牌，余 10 张起报数。',
  '大王 ＞ 小王 ＞ 级牌 ＞ A 至 2（跳过级牌）。',
  '红心级牌可替代普通牌，不能替代大小王。',
  '可出单张、对子、三张、三带二、五张顺子、',
  '三连对、钢板（连续两组三张）。A 可接 2。',
  '四张起炸。同花顺压五张炸，低于六张炸。',
  '六王炸最大。其余同型比点，顺子按原点数。',
  '过牌后仍可跟新牌。无人压过已走完的玩家，',
  '由其下一个有牌的队友接风，无队友则顺延。',
  '每人首次 120 秒，之后 60 秒，超时代出。',
  '过牌算一次，选贡还贡各 60 秒，另计。',
  '点组内任一张选整组，长按单选，横滑多选。',
  '点成组自动锁定，拖标签或已选牌可换位。',
  '选好牌上滑越线松手出牌，拉回取消。',
  '拖至目标牌中央停留可合组。设置可调牌感。'
]
const scoring=[
  '第 1 至 6 名依次得 5、4、3、3、1、0 分。',
  '队内合计，高分队按分差升级，最高到 A。',
  '差 1～3 分升 1 级，差 4～6 分升 3 级，',
  '差 7 分以上升 5 级。平局不升级。',
  '过 A 须本队赢分、拿头游、无人垫底。',
  '未过保留 A。平局打头游队原级。',
  '仅剩同队时结算，余牌少者在前，同数按轮次。',
  '通常五、六游进贡，前三同队则四至六游进贡。',
  '各贡最大牌，红心级牌除外。按大小依次分给',
  '前两名或前三名。并列最大由头游选，其余',
  '同点按名次。进最大贡者先出。',
  '各还一张 10 及以下非级牌，否则还最小牌。',
  '进贡方共三张大王可抗贡，头游先出。'
]
function create(platform) {
  const u={theme:Themes.get(platform.read('theme')).id,rules,scoring,online:platform.online,code:platform.read('code')||'',saved:platform.read('local'),
    preview:null,latency:null,starting:false,layout:null,drop:null,undo:[],v:null,mode:'',hits:[],panel:'',logOffset:0,notice:'',chosen:[],fast:false,speed:false,seconds:0,motion:null,dealing:null}
  const prefs=platform.read('sortPrefs')||{}
  u.prefs={deal:prefs.deal!==false,badge:prefs.badge!==false,lock:prefs.lock!==false,
    mode:Object.hasOwn(A.modes,prefs.mode)?prefs.mode:'balanced'}
  let screen,appearance,timer,toastTimer,visible=true,remoteBusy=false,epoch=0,hintIndex=0,gesture=null
  let requestId=0,failures=0,recovering=false,unconfirmed=null
  let busyAction='',waitingStart=null,waitingExit=null
  let clockTimer,frame=null,deadline=0,pausedAt=0
  let lastPrompt='',pulseStart=null
  u.feel=F.preferences(platform.read('feel'))
  const fx=F.feedback(()=>u.feel)
  let lastDeal=-1,throwFrom=null
  function reduced(){return !!platform.reducedMotion?.()}
  // Hand transitions take a snapshot of screen coordinates, never game state.
  function glide(ms,from=u.positions){
    u.glide=null
    if(!from || !visible || !screen || reduced() || u.feel.mode==='fast' || typeof requestAnimationFrame!=='function')return
    u.glide={start:Date.now(),duration:ms,from,progress:0}
  }
  function animate(ms){
    glide(ms)
    if(u.glide){stopDrawing();refresh()}
  }
  function flight(m,seat,from){
    const duration=F.duration(u.feel.mode,m)
    const meta=m.ids.length?C.identify(m.ids,u.v.game.level):null
    const fly={seat,pass:!m.ids.length,start:Date.now(),duration,progress:0,from,
      ids:m.ids,bomb:meta?.bomb||0,kind:meta?.kind,mine:seat===u.v.me}
    if(fly.pass)fx.cue('pass')
    else if(reduced())fx.cue('land',fly)
    if(reduced())return null
    if(u.mode==='local' && (u.speed||u.fast))fly.duration=Math.min(duration,u.speed?105:210)
    return fly
  }
  function playedFrom(ids){
    if(throwFrom)return throwFrom
    const points=ids.map(id=>u.positions?.[id]).filter(Boolean)
    if(!points.length)return null
    return {x:points.reduce((n,p)=>n+p.x+28,0)/points.length,y:Math.min(...points.map(p=>p.y))+42}
  }
  function feedbackFrame(){
    if(u.dealing){
      const n=Math.floor(u.dealing.progress*18)
      if(n!==lastDeal){
        if(lastDeal<0 && n<3)fx.cue('shuffle')
        if(n>=3)fx.cue('deal',n)
        lastDeal=n
      }
    }else lastDeal=-1
    const m=u.motion
    if(m && !m.pass && !m.landed && m.progress>=.76){
      m.landed=true
      fx.cue('land',m)
    }
  }
  function feelAction(act,arg){
    if(!u.layout || u.preview || u.fast || u.dealing || u.v?.spectator)return
    if(act==='feel'){
      u.panel='feel';u.notice='';endGesture();return render()
    }
    if(u.panel!=='feel')return
    if(act==='feelMode' && Object.hasOwn(F.presets,arg)){
      u.feel=F.preferences({mode:arg,swipe:u.feel.swipe,combine:u.feel.combine})
    }else if(act==='feelOption' && ['sound','speech','haptic','swipe','combine'].includes(arg)){
      u.feel[arg]=!u.feel[arg]
    }else return
    platform.save('feel',u.feel)
    fx.stop();fx.unlock()
    if(arg==='sound' || act==='feelMode')fx.cue('snapTest')
    if(arg==='haptic')fx.cue('ready')
    u.voiceMissing=u.feel.speech && !fx.chooseVoice()
    if(u.feel.speech && (arg==='speech'||act==='feelMode'))fx.say({ids:[5,18]},0)
    render()
  }
  function updatePrompt(now){
    const prompt=paint.turnPrompt(u)
    if(lastPrompt!==prompt){
      if(prompt && visible && !u.preview)fx.cue('turn')
      lastPrompt=prompt
      pulseStart=prompt && visible && !platform.reducedMotion?.()?now:null
      if(platform.turnTitle)platform.turnTitle(prompt)
    }
    const elapsed=now-pulseStart
    if(pulseStart!==null && elapsed>=1400)pulseStart=null
    u.turnPulse=pulseStart===null?0:Math.sin(Math.PI*elapsed/700)**2
  }
  function stopDrawing(){
    clearTimeout(clockTimer)
    if(frame!==null)cancelAnimationFrame(frame)
    frame=null
  }
  // Visual refreshes never submit a move, poll the room or touch saved cards.
  function refresh(){
    frame=null
    if(!u.v)return
    const now=Date.now(),left=Math.max(0,deadline-now)
    // The first deadline includes the deal. A resync only advances the same animation.
    const extra=left-u.v.turnMs
    u.dealing=u.v.state==='playing' && extra>0 && Number.isInteger(u.v.game.drawFirst)
      ?{progress:Math.max(0,1-extra/R.DEAL_MS)}:null
    u.seconds=Math.ceil(Math.min(left,u.v.turnMs??left)/1000)
    updatePrompt(now)
    if(!visible)return
    if(u.glide){
      u.glide.progress=Math.min(1,Math.max(0,(now-u.glide.start)/u.glide.duration))
      if(u.glide.progress>=1)u.glide=null
    }
    if(u.motion){
      u.motion.progress=Math.min(1,Math.max(0,(now-u.motion.start)/u.motion.duration))
    }
    feedbackFrame()
    if(u.motion?.progress>=1)u.motion=null
    render()
    const moving=u.glide || u.motion || u.dealing || pulseStart!==null
    if(moving && typeof requestAnimationFrame==='function')frame=requestAnimationFrame(refresh)
    else if(moving)clockTimer=setTimeout(refresh,u.dealing?Math.min(32,extra):32)
    else if(left && u.v.state==='playing')clockTimer=setTimeout(refresh,(left-1)%1000+1)
  }
  // Temporary visual state only. Never change the snapshot, stored layout,
  // history, turn or deadline until the server has ruled on this operation.
  function previewMove(request,move){
    const {game:g,me}=u.v,ids=request.ids
    const tribute=T.pending(g),pass=!ids.length
    const hand=move?g.hand.filter(id=>!ids.includes(id)):g.hand
    const layout=move && u.layout?A.reconcile(u.layout,hand,g.level):u.layout
    const label=tribute?(g.tribute.phase==='choose'?'选贡':'还贡'):pass?'已过牌':'出牌 '+ids.length+' 张'
    endGesture()
    u.notice=''
    u.preview={op:request.op,ids,label,layout,tribute,
      game:move?{...g,hand,top:{...move,seat:me},last:Array(6).fill('')}:g}
    if(!tribute && pass)fx.cue('pass')
    if(move)glide(180)
    u.motion=move?flight(move,me,playedFrom(ids)):null
    stopDrawing();refresh()
  }
  function rejectPreview(op){
    if(!u.preview || u.preview.op!==op)return
    const from={...u.positions}
    for(const id of u.preview.ids)from[id]={x:screen?.W/2-28,y:(screen?.H||640)*.39}
    u.preview=null;u.motion=null;glide(185,from);fx.cue('error')
    stopDrawing();refresh()
  }
  function present(v,old,settled){
    stopDrawing()
    const now=Date.now()
    const sameRound=old && old.code===v.code && old.round===v.round && old.me===v.me && old.dealId===v.dealId
    const same=sameRound && old.rev===v.rev
    const end=now+(v.remaining||0)
    deadline=same?Math.min(deadline,end):end
    const seen=u.preview
    if(seen && (!same || seen.op===settled)){
      u.preview=null
      if(same)u.motion=null
    }
    if(!same){
      const animation=u.motion
      u.motion=null
      if(!v.spectator && visible && u.panel!=='log' && sameRound && old.state==='playing' && v.game && v.game.step===old.game.step+1){
        const move=v.game.history[0]
        const matches=seen && !seen.tribute && move.seat===v.me &&
          seen.ids.length===move.ids.length && move.ids.every(id=>seen.ids.includes(id))
        // Continue a fast acknowledgement mid-flight without replaying a slow one.
        if(matches)u.motion=animation || (move.ids.length || reduced()?null:{seat:v.me,pass:true,start:now,duration:150,progress:0})
        else{
          const mine=move.seat===v.me && move.ids.length
          if(mine)glide(180)
          u.motion=flight(move,move.seat,mine?playedFrom(move.ids):null)
        }
        if(!v.game.top && old.game.top && u.motion)u.motion.collect=F.onTable(old.game)
        if(!u.speed)fx.say(move,v.game.level)
        if(move.ids.length && !v.game.counts[move.seat])fx.cue('finish')
      }
    }
    refresh()
  }
  function render(){
    if(!screen || !visible)return
    appearance?.(u)
    paint(u,screen.ctx,screen.H,u.art,screen.W)
    if(platform.drawStart)platform.drawStart(u)
  }
  function toast(msg) {
    u.notice=msg;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{u.notice='';render()},1850);render()
  }
  function endGesture(){
    if(gesture)clearTimeout(gesture.hold)
    if(gesture)clearTimeout(gesture.dwell)
    gesture=null;u.drop=null;u.dragging=null;u.brush=null
  }
  function clear(){u.chosen=[];hintIndex=0;endGesture()}
  function toggleGroup(ids){
    const all=ids.every(id=>u.chosen.includes(id))
    u.chosen=all?u.chosen.filter(id=>!ids.includes(id)):Array.from(new Set(u.chosen.concat(ids)))
    hintIndex=0
  }
  function layoutKey(v) {
    return [u.mode,v.code,v.round,v.me,v.game.level,v.dealId||0].join('/')
  }
  function saveLayout(v=u.v){
    platform.save('arrange_'+u.mode,{key:layoutKey(v),layout:u.layout,undo:u.undo})
  }
  function closeTools(){
    if(['sorting','flowers','feel'].includes(u.panel))u.panel=''
    endGesture()
  }
  function updateLayout(v,old){
    const g=v.game
    if(!g || v.spectator || v.state!=='playing' || !g.hand.length || T.pending(g)){
      closeTools();u.layout=null;u.undo=[]
      return
    }
    const same=old && old.game && old.state==='playing' && u.layout && layoutKey(old)===layoutKey(v)
    if(same && g.hand.length===u.layout.order.length && g.hand.every(id=>u.layout.order.includes(id)))return
    closeTools();clear()
    if(!same){u.positions=null;u.glide=null}
    const prior=same?u:platform.read('arrange_'+u.mode)
    const cached=(same || prior?.key===layoutKey(v)) && prior.layout
    const valid=cached && Array.isArray(cached.order) && g.hand.every(c=>cached.order.includes(c))
    u.layout=valid?A.reconcile(cached,g.hand,g.level):A.plain(g.hand,g.level)
    const history=valid?(Array.isArray(prior.undo)?prior.undo:prior.beforeArrange?[prior.beforeArrange]:[]):[]
    u.undo=[]
    let last=JSON.stringify(u.layout)
    for(const entry of history.slice(-20).reverse()){
      const snapshot=A.reconcile(entry,g.hand,g.level)
      const key=JSON.stringify(snapshot)
      if(key!==last)u.undo.unshift(snapshot)
      last=key
    }
    if(!valid && u.prefs.deal && g.hand.length===27){
      u.undo.push(u.layout)
      u.layout=A.arrangeRemaining(u.layout,g.level,true,u.prefs.mode)
    }
    saveLayout(v)
  }
  function changeLayout(layout){
    const changed=JSON.stringify(layout)!==JSON.stringify(u.layout)
    if(changed){
      u.undo=u.undo.slice(-19).concat([u.layout])
      u.layout=layout;saveLayout()
    }
    clear()
    if(changed)animate(u.feel.mode==='full'?380:280)
  }
  function arrange(){
    const level=u.v.game.level
    const next=A.arrangeRemaining(u.layout,level,true,u.prefs.mode)
    if(next===u.layout)return toast('已保留锁定组，剩余不足两张')
    changeLayout(next);fx.cue('sort')
    const {turns,singles,bombs}=A.summary(next,level)
    const flowers=next.groups.filter(ids=>C.identify(ids,level)?.kind==='同花顺').length
    toast(turns+'手 · '+(bombs-flowers)+'炸 · '+flowers+'同花顺 · '+singles+'单 · 锁定'+A.lockedGroups(next).length+'组')
  }
  function flowerAction(act,arg){
    const g=u.v.game
    const plan=A.flushPlan(u.layout,g.level)
    const main=u.safeRuns?plan.safe:plan.main,other=plan.other
    if(act==='flush'){
      if(!plan.main.length)return toast('未锁定的牌里没有同花顺')
      u.panel='flowers';u.safeRuns=false;u.alt=false;u.page=0;u.notice=''
      return render()
    }
    if(u.panel!=='flowers')return
    const list=u.alt?other:main
    if(act==='safeRuns'){
      u.safeRuns=!u.safeRuns;u.page=0;u.alt=false
    }else if(act==='alternatives'){
      u.alt=!u.alt;u.page=0
    }else if(act==='flowerPage'){
      u.page=Math.min(Math.max(0,u.page+arg),Math.ceil(list.length/3)-1)
    }else if(act==='chooseRun'){
      const m=list[arg]
      if(!m)return
      closeTools();clear();u.chosen=m.ids.slice()
      const blocked=g.turn===u.v.me && g.top && !C.identify(m.ids,g.level,g.top)
      return toast(m.label+(m.bomb?' · 会拆炸弹':m.split?' · 会拆组':'')+(blocked?' · 压不住':''))
    }else if(act==='groupRuns' && main.length){
      let next=u.layout
      for(const m of main){
        const slot=next.order.findIndex(id=>m.ids.includes(id))
        next=A.move(next,m.ids,slot,true,true,g.level)
        // Display the chosen run in sequence, including the wild's actual slot.
        const group=next.groups.find(ids=>ids.includes(m.ids[0]))
        const order=next.order.slice()
        order.splice(order.indexOf(group[0]),5,...m.ids)
        next=A.reconcile({...next,order},order,g.level)
      }
      closeTools();changeLayout(A.keepRows(next));fx.cue('group')
      return toast('已锁定 '+main.length+' 套同花顺 · 可撤销')
    }
    render()
  }
  function editAction(act,arg){
    if(!u.layout || u.fast || u.dealing || u.preview || u.v.game.partner)return
    if(u.panel==='flowers' && !['safeRuns','alternatives','flowerPage','chooseRun','groupRuns'].includes(act))return
    if(u.panel && !['sorting','flowers','feel'].includes(u.panel))return
    const g=u.v.game
    switch(act){
      case 'sorting':
        u.panel='sorting';u.notice='';break
      case 'preference':
        if(u.panel!=='sorting' || !['deal','badge','lock'].includes(arg))return
        u.prefs[arg]=!u.prefs[arg]
        platform.save('sortPrefs',u.prefs);break
      case 'mode':
        if(u.panel!=='sorting' || !Object.hasOwn(A.modes,arg))return
        u.prefs.mode=arg;platform.save('sortPrefs',u.prefs);break
      case 'arrange':
        closeTools();return arrange()
      case 'byRank':
        closeTools();changeLayout(A.plain(g.hand,g.level));return toast('已按点数重排 · 可撤销')
      case 'undo':
        if(u.undo.length){
          u.layout=u.undo.pop();saveLayout();clear();animate(240);fx.cue('insert')
          return toast('已撤销上一步 · 还可撤销 '+u.undo.length+' 步')
        }
        break
      case 'lock':{
        const group=u.layout.groups.find(ids=>ids.length===u.chosen.length && ids.every(id=>u.chosen.includes(id)))
        if(!group)return
        const lock=!A.lockedGroups(u.layout).includes(group)
        changeLayout(A.setLock(u.layout,group,lock))
        return toast(lock?'已锁定，智能理牌会保留这组':'已解锁，下次理牌可重新组合')
      }
      case 'group':
        if(u.chosen.length>=2){
          const first=u.layout.order.findIndex(id=>u.chosen.includes(id))
          changeLayout(A.move(u.layout,u.chosen,first,true,u.prefs.lock,g.level))
          fx.cue('group');return toast(u.prefs.lock?'已成组并锁定':'已成组')
        }
        break
      case 'ungroup':
        changeLayout(A.ungroup(u.layout,u.chosen));break
      case 'pickGroup':{
        const ids=u.layout.groups[arg]
        if(ids)toggleGroup(ids)
        break
      }
      default:return flowerAction(act,arg)
    }
    render()
  }
  function schedule(ms) {
    clearTimeout(timer)
    if(!visible || !u.v) return
    timer=setTimeout(tick,ms)
  }
  function accept(v,settled) {
    const old=u.v
    if(v.left)return leaveHome(v)
    const ended=old && old.state==='playing' && v.state==='waiting'
    if(old && (old.host!==v.host || old.dealId!==v.dealId || old.state!==v.state ||
       (u.intent==='leave' && old.seated.filter(Boolean).length!==v.seated.filter(Boolean).length))){
      if(u.panel==='exit'||u.panel==='confirmExit')u.panel=''
      u.intent=null;waitingExit=null
    }
    if(!old || old.rev!==v.rev) {
      if(!old || old.round!==v.round || v.state!=='playing' || !old.game ||
        old.dealId!==v.dealId || T.pending(old.game) || T.pending(v.game) ||
        (old.game.turn===old.me && (old.game.step!==v.game.step || v.game.turn!==v.me))) clear()
      const reading=u.panel==='log' && old && old.code===v.code && old.round===v.round &&
        old.game && v.game && v.game.step>=old.game.step && !(old.state==='finished' && v.state==='playing')
      // Follow live play at the top. Otherwise keep the same hand in view.
      if(reading && u.logOffset>0)u.logOffset+=v.game.step-old.game.step
      if(!old || old.round!==v.round || old.state!==v.state) {
        if(!reading)u.panel=''
        u.fast=false
      }
      if(v.game && v.game.turn===v.me && T.pending(v.game) && !u.chosen.length && v.game.tribute.phase==='choose')
        u.chosen=T.auto(v.game)
      hintIndex=0
    }
    updateLayout(v,old)
    u.v=v;u.disconnected=false
    present(v,old,settled)
    if(ended && !v.spectator){
      platform.save('arrange_cloud',null)
      toast('本局已结束，不计分，可重新开局')
    }else if(old && old.host!==v.host && v.host===v.me)toast('原房主已离桌，你已成为房主')
    if(u.mode==='cloud'){
      failures=0;recovering=false
      // The server pushes every change. Poll only as a fallback or for autoplay.
      u.disconnected=false
      schedule(unconfirmed && !remoteBusy?150:v.state==='playing' && u.fast && v.game.turn===v.me?950:3000)
    }
    else if(v.state==='playing'){
      const timed=v.game.turn===v.me && !u.fast
      schedule(timed || v.remaining>v.turnMs?v.remaining:u.speed?120:u.fast?240:850)
    }
    else clearTimeout(timer)
  }
  function localUpdate() {
    const r=u.saved
    r.rev++
    platform.save('local',r)
    accept(R.view(r,'me',Date.now(),u.v?.dealId===r.dealId?u.v.game?.partner?.seat:undefined))
  }
  function startLocal(fresh) {
    if(remoteBusy)return toast('正在连接好友房')
    u.mode='local'
    if(fresh || !u.saved || (u.saved.result && u.saved.result.cleared)) {
      platform.save('arrange_local',null)
      u.saved=R.create('me','',Date.now())
      R.begin(u.saved,Date.now(),Math.random,R.DEAL_MS)
    }else if(u.saved.state==='playing'){
      u.saved.deadline=Date.now()+R.turnMs(u.saved)
    }
    localUpdate()
  }
  function home(){
    fx.stop();u.glide=null;u.positions=null
    u.preview=null;u.latency=null;u.watchers=0;u.signals=null;u.disconnected=false;unconfirmed=null;recovering=false;failures=0
    stopDrawing();u.motion=null;u.dealing=null;pausedAt=0;waitingExit=null;u.intent=null
    epoch++;clearTimeout(timer);remoteBusy=false;busyAction='';waitingStart=null;u.starting=false;clear()
    u.undo=[];u.layout=null;u.mode='';u.v=null;u.panel='';u.fast=false;u.notice=''
    updatePrompt(Date.now());render()
  }
  function stopWatching(){
    platform.roomHome?.()
    u.code=platform.read('code')||''
    home()
  }
  function leaveHome(info){
    if(u.v?.spectator){
      stopWatching()
      return toast('观战已结束')
    }
    if(info.closed)platform.save('ticket_'+info.code,null)
    u.code='';platform.save('code','');platform.save('pausedRoom','')
    platform.save('arrange_cloud',null)
    if(platform.roomHome)platform.roomHome()
    home()
    toast(info.closed?'房间已解散':'已退出房间')
  }
  function exitAction(kind){
    const v=u.v
    if(!v)return
    if(kind==='pause'){
      if(u.mode==='cloud'){
        platform.save('pausedRoom',u.code)
        if(platform.roomHome)platform.roomHome()
      }
      home();return
    }
    if(kind==='finishLocal' && u.mode==='local'){
      u.saved=null;platform.save('local',null);platform.save('arrange_local',null)
      home();toast('练习已结束');return
    }
    if(u.mode!=='cloud'||!['leave','dismiss','endRound'].includes(kind))return
    if(kind!=='leave' && v.me!==v.host)return toast('仅房主可以操作')
    const request={dealId:v.dealId,host:v.host,players:v.seated.filter(Boolean).length,rev:v.rev}
    if(remoteBusy && busyAction!=='sync')return toast('牌桌更新中，请稍后再试')
    u.panel='';u.intent=null;render()
    if(remoteBusy){waitingExit={kind,request};return}
    return cloud(kind,request)
  }
  function rememberMove(code,id){
    unconfirmed=id
    platform.save('pendingMove_'+code,id)
  }
  function confirmMove(code,op,res,checking){
    if(!op || op!==unconfirmed)return
    const result=res.ack?.op===op?res.ack.result:null
    rememberMove(code,null)
    if(result==='timeout')toast('已超时，本次由电脑代出')
    else if(result==='missing')toast('上次出牌未生效，已更新牌桌')
    else if(checking)toast(result==='applied'?'上次出牌已生效':'已同步，请核对牌谱')
    else if(u.notice==='正在确认出牌结果'){u.notice='';render()}
  }
  async function cloud(action,extra={},manual=null) {
    // Supersede a read, never a changing command. The wire decoder still sees
    // every frame in order, but a late read cannot release a newer write's lock.
    if(action==='play' && unconfirmed)return toast('正在确认出牌结果')
    const preempt=busyAction==='sync' && ['play','seat','next','follow'].includes(action)
    if(remoteBusy && !preempt)return
    const start=epoch,id=++requestId
    remoteBusy=true;busyAction=action
    const request=Object.assign({action,code:u.code,rev:u.v?u.v.rev:0},extra)
    if(action==='sync' && u.v?.spectator)request.action='watch'
    if(action==='sync' && u.v?.game?.partner){
      request.follow=u.v.game.partner.seat;request.dealId=u.v.dealId
    }
    if(action==='join')unconfirmed=platform.read('pendingMove_'+request.code)||null
    if(action==='play'){
      request.op=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+id
      rememberMove(request.code,request.op)
    }else if(unconfirmed && (action==='sync'||action==='join'))request.check=unconfirmed
    try {
      const response=platform.call(request)
      if(manual)previewMove(request,manual.move)
      const res=await response
      if(start!==epoch || id!==requestId)return
      if(Number.isFinite(res.latency))u.latency=res.latency
      if(res.error)throw Error(res.error)
      if(res.room.left)return leaveHome(res.room)
      if(action==='create')unconfirmed=null
      if(action==='join'||action==='create')platform.save('pausedRoom','')
      u.mode='cloud';u.code=res.room.code
      if(!res.room.spectator)platform.save('code',u.code)
      if(!u.v || res.room.code!==u.v.code || res.room.rev>=u.v.rev)accept(res.room,request.op||request.check)
      if(res.resumed)toast('已回到牌桌，断线托管已结束')
      confirmMove(request.code,request.op||request.check,res,!!request.check)
    } catch(e) {
      if(start!==epoch || id!==requestId)return
      const msg=e.message||'网络异常，稍后重试'
      if(action!=='watch' && /房间已失效|找不到这个房间|未入座/.test(msg) && (!extra.code || u.code===extra.code)) {
        leaveHome({code:u.code,closed:/房间已失效|找不到这个房间/.test(msg)})
      }
      if(request.op && !e.transient){
        rememberMove(request.code,null)
        rejectPreview(request.op)
      }else if(request.op && u.preview?.op===request.op){
        u.preview.checking=true;render()
      }
      if(!u.v || !e.transient || !['sync','play'].includes(action))
        toast(msg.length>23?'连接失败，请检查网络或重新打开邀请链接':msg)
      if(u.v){
        recovering=true
        const delay=Math.min(6000,450*2**Math.min(failures++,4))
        schedule(request.op?150:delay)
      }
    } finally {
      if(start===epoch && id===requestId){
        remoteBusy=false;busyAction=''
        if(action==='start'){u.starting=false;render()}
        if(waitingExit){
          const {kind,request}=waitingExit
          waitingExit=null
          if(u.v)return cloud(kind,request)
        }
        if(waitingStart){
          const request=waitingStart
          waitingStart=null
          if(u.v && u.v.state==='waiting' && u.v.me===u.v.host && u.v.code===request.code && u.v.rev===request.rev){
            return cloud('start',request)
          }
          u.starting=false
          if(u.v && u.v.state==='waiting')toast('座位已变化，请重新点开局')
          else render()
        }
      }
    }
  }
  function tick() {
    if(!visible || !u.v) return
    const v=u.v,g=v.game
    if(u.mode==='cloud') {
      if(!unconfirmed && !recovering && v.state==='playing' && u.fast && g.turn===v.me) {
        const hands=g.counts.map(n=>({length:n}))
        hands[v.me]=g.hand
        cloud('play',{ids:R.bot(Object.assign({},g,{hands}))})
      } else cloud('sync')
    } else if(v.state==='playing') {
      const timed=g.turn===v.me && !u.fast
      if(timed && Date.now()<deadline){schedule(deadline-Date.now());return}
      if(!timed && ((u.panel && !['flowers','sorting','feel'].includes(u.panel)) || gesture)){schedule(350);return}
      R.move(u.saved,R.bot(u.saved.game),Date.now());localUpdate()
    }
  }
  function submit(ids) {
    if(u.mode==='cloud') {
      const {game:g,me,state}=u.v
      if(state!=='playing' || g.turn!==me || u.preview)return
      const tribute=T.pending(g)
      if(!ids.length && !tribute && !g.top){fx.cue('error');return toast('首出不能过牌')}
      const move=!tribute && ids.length?C.identify(ids,g.level,g.top):null
      if(ids.length && !tribute && (!move || !ids.every(id=>g.hand.includes(id))))
        {fx.cue('error');return toast('牌型不符或没有压过上家')}
      return cloud('play',{ids},{move})
    }
    try {
      if(u.saved.game.turn!==0) throw Error('还没轮到你')
      if(Date.now()>=deadline)return tick()
      R.move(u.saved,ids,Date.now());localUpdate()
    } catch(e) {fx.cue('error');toast(e.message)}
  }
  function hint(g) {
    if(T.pending(g)) {
      const t=g.tribute
      const options=t.phase==='choose'?T.choices(g).map(a=>a.card):T.returns(g.hand,g.level).reverse()
      u.chosen=[options[hintIndex++%options.length]]
    } else {
      const choices=A.hints(g.hand,g.level,g.top,u.layout)
      if(!choices.length) {u.chosen=[];toast('没有更大的牌，可以过牌');return}
      u.chosen=choices[hintIndex++%choices.length].ids
      if(A.lockedGroups(u.layout).some(group=>group.some(c=>u.chosen.includes(c)) && !group.every(c=>u.chosen.includes(c))))
        toast('此提示会拆开锁定组')
      else u.notice=''
    }
  }
  function join(code) {
    if(!u.online)return toast('当前为单机版')
    if(!/^[1-9]\d{5}$/.test(code))return toast('请输入六位房号')
    return cloud('join',{code})
  }
  async function action(act,arg) {
    const v=u.v,g=v&&v.game
    if(u.preview && !['back','exitMenu','exitPick','exitConfirm','close','rules','score','log','logPage','themes','chooseTheme'].includes(act))return
    if(['sorting','flowers','feel'].includes(u.panel) && ['auto','play','pass','hint'].includes(act))return
    if(u.panel==='themes'){
      if(act==='chooseTheme'){
        if(!Themes.all.some(t=>t.id===arg))return
        u.theme=arg
        platform.save('theme',arg)
      }else if(act!=='close' && act!=='back')return
      u.panel='';return render()
    }
    if(act==='themes'){
      endGesture();u.panel='themes';u.notice='';return render()
    }
    if(v?.spectator){
      if(act==='back'||act==='exitMenu')return stopWatching()
      if(!['rules','score','log','logPage','close'].includes(act))return
    }
    if(u.dealing && !['back','exitMenu','exitPick','exitConfirm','close','rules','score','log','logPage'].includes(act))return
    if(['feel','feelMode','feelOption'].includes(act))return feelAction(act,arg)
    if(['arrange','sorting','mode','preference','lock','byRank','undo','group','ungroup','pickGroup',
        'flush','safeRuns','alternatives','flowerPage','chooseRun','groupRuns'].includes(act))return editAction(act,arg)
    switch(act) {
      case 'create':if(await platform.create())return cloud('create');return
      case 'seat':return cloud('seat',{seat:arg})
      case 'watch':{
        const code=(await platform.ask(true))?.trim()
        if(!code)return
        if(!/^[1-9]\d{5}$/.test(code))return toast('请输入六位房号')
        return cloud('watch',{code})
      }
      case 'follow':{
        if(!g?.partner || arg===g.partner.seat)return
        if(u.mode==='cloud')return cloud('follow',{seat:arg,dealId:v.dealId})
        return accept(R.view(u.saved,'me',Date.now(),arg))
      }
      case 'join':{const code=await platform.ask();if(code)join(code.trim());return}
      case 'resume':return join(u.code)
      case 'copy':platform.copy(v.code);return
      case 'start': {
        if(!v || v.state!=='waiting' || v.me!==v.host || u.starting)return
        if(remoteBusy && busyAction!=='sync')return toast('座位更新中，请稍后再点')
        const request={code:v.code,rev:v.rev,fill:!v.seated.every(Boolean)}
        u.starting=true;u.notice='';render()
        if(remoteBusy){waitingStart=request;return}
        return cloud('start',request)
      }
      case 'back':
        if(u.mode==='local')return exitAction('pause')
        // Fall through for clients that still use the original back action.
      case 'exitMenu':
        if(!v||u.starting||waitingExit)return
        endGesture();u.panel='exit';u.intent=null;u.notice='';break
      case 'exitPick':
        if(u.panel!=='exit'||!v)return
        if(arg==='pause')return exitAction(arg)
        u.intent=arg;u.panel='confirmExit';break
      case 'exitConfirm':
        if(u.panel!=='confirmExit'||!u.intent)return
        return exitAction(u.intent)
      case 'practice':startLocal(false);return
      case 'reset':
        if(await platform.confirm('重新发牌会覆盖本机练习进度。'))startLocal(true)
        return
      case 'next':
        if(u.mode==='cloud') return cloud('next')
        R.begin(u.saved,Date.now(),Math.random,R.DEAL_MS);localUpdate();return
      case 'pass':return submit([])
      case 'play':if(u.chosen.length)return submit(u.chosen.slice());return
      case 'offer':u.chosen=[arg];break
      case 'hint':hint(g);break
      case 'clear':clear();u.notice='';break
      case 'speed':u.speed=!u.speed;schedule(100);break
      case 'auto':u.fast=!u.fast;clear();stopDrawing();refresh();schedule(200);return
      case 'rules':case 'score':u.panel=act;break
      case 'log':endGesture();u.panel='log';u.logOffset=0;u.notice='';break
      case 'logPage':
        if(arg==='latest')u.logOffset=0
        else if(arg==='first')u.logOffset=g.history.length
        else u.logOffset=Math.round(u.logOffset)+arg*u.logMetrics.rows
        break
      case 'dismissTools':case 'close':u.panel='';u.intent=null;break
    }
    render()
  }
  function at(x,y) {
    for(let i=u.hits.length-1;i>=0;i--){
      const a=u.hits[i]
      if(x>=a.x&&x<=a.x+a.w&&y>=a.y&&y<=a.y+a.h)return a
    }
  }
  function select(id) {
    const g=u.v.game
    if(T.pending(g)) {
      if(g.turn!==u.v.me || g.tribute.phase==='choose') return
      if(!T.returns(g.hand,g.level).includes(id)) {toast('请选择 10 及以下非级牌，无牌则还最小');return}
      u.chosen=[id]
    } else {
      const order=u.layout?u.layout.order:g.hand
      const a=order.indexOf(gesture.start),b=order.indexOf(id)
      const range=order.slice(Math.min(a,b),Math.max(a,b)+1)
      u.chosen=gesture.remove?gesture.prev.filter(c=>!range.includes(c)):Array.from(new Set(gesture.prev.concat(range)))
    }
    hintIndex=0;render()
  }
  function scrollLog(pixels){
    if(u.panel!=='log' || !u.logMetrics)return
    u.logOffset+=pixels/u.logMetrics.step
    render()
  }
  function down(x,y) {
    fx.unlock()
    const a=at(x,y)
    if(!a || u.preview && a.act==='card')return
    if(a.act==='logList'){gesture={log:true,y};return}
    if(a.act==='arrange' && !u.panel){
      const t=gesture={sort:true,x,y}
      t.hold=setTimeout(()=>{
        if(gesture===t){endGesture();action('sorting')}
      },480)
      return
    }
    if(a.act!=='card' && a.act!=='pickGroup')return action(a.act,a.arg)
    if(u.fast || u.panel || u.preview)return
    u.glide=null
    const label=a.act==='pickGroup',group=label?u.layout.groups[a.arg]:u.layout?.groups.find(ids=>ids.includes(a.arg))
    u.notice=''
    const t=gesture={start:label?group[0]:a.arg,prev:u.chosen.slice(),remove:u.chosen.includes(a.arg),x,y,label,
      turn:u.v.game.turn,step:u.v.game.step,hits:u.hits.filter(h=>h.act==='card')}
    if(label)t.moveIds=group
    else if(t.remove && u.layout)t.moveIds=t.prev
    if(!T.pending(u.v.game))fx.cue(t.remove?'release':'select')
    if(!group || T.pending(u.v.game))return select(a.arg)
    toggleGroup(group)
    t.groupTap=true
    if(!label)t.hold=setTimeout(()=>{
      if(gesture===t && !t.moving){select(t.start);t.moveIds=null}
    },450)
    render()
  }
  function canThrow(t){
    const v=u.v,g=v?.game
    return u.feel.swipe && t.remove && !t.label && t.prev.length && v.state==='playing' &&
      !v.spectator && !g.partner && !T.pending(g) && !u.preview && !u.fast && !u.panel &&
      !u.disconnected && !u.dealing && t.turn===v.me && g.turn===v.me && g.step===t.step &&
      (!deadline || Date.now()<deadline) && t.prev.every(id=>g.hand.includes(id))
  }
  function insertion(t,x,y){
    const drop=A.dropSlot(t.hits,x,y)
    if(!drop || x<0 || x>screen.W || y>screen.H)return null
    const order=u.layout.order
    const group=u.layout.groups.find(ids=>ids.includes(order[drop.slot]) && ids.includes(order[drop.slot-1]))
    if(group){
      const start=order.indexOf(group[0]),right=drop.slot-start>=group.length/2
      drop.slot=right?start+group.length:start
      const h=t.hits.find(h=>h.arg===(right?group.at(-1):group[0]))
      drop.x=h.x+(right?h.visible:0);drop.y=h.row
    }
    return drop
  }
  function hoverGroup(t,x,y){
    if(!u.feel.combine || t.label || !u.drop)return null
    const h=t.hits.find(h=>x>=h.x && x<h.x+h.visible && y>h.y+13 && y<h.y+h.h-10)
    if(!h || t.moveIds.includes(h.arg))return null
    const target=u.layout.groups.find(g=>g.includes(h.arg))||[h.arg]
    if(target.some(id=>t.moveIds.includes(id)))return null
    const region=t.hits.filter(c=>target.includes(c.arg) && c.row===h.row)
    const left=region[0].x,right=region.at(-1).x+region.at(-1).visible
    if(Math.abs(x-(left+right)/2)>(right-left)*.31)return null
    const ids=t.moveIds.concat(target),type=C.identify(ids,u.v.game.level)
    if(!type)return null
    return {ids,target,slot:u.layout.order.indexOf(target[0]),kind:type.kind,key:target.join(',')}
  }
  function drag(x,y) {
    const t=gesture
    if(!t)return
    if(t.log){
      const delta=t.y-y;t.y=y
      return scrollLog(delta)
    }
    const dx=x-t.x,dy=y-t.y
    if(!t.moving && Math.hypot(dx,dy)<7)return
    if(t.sort){endGesture();return}
    if(t.moveIds){
      clearTimeout(t.hold)
      if(!t.moving){
        // A label is always a handle for insertion. Never promote a horizontal
        // rearrangement or a fresh selection into a play later in the gesture.
        t.vertical=dy<0 && -dy>Math.abs(dx)*1.3 && canThrow(t)
        t.moving=true
        u.chosen=t.moveIds.slice()
      }
      const boundary=Math.min(...t.hits.map(h=>h.row))-63
      const tossing=t.vertical && (t.toss || y<boundary+26 && -dy>44)
      const d=u.dragging={x,y,dx,dy,ids:t.moveIds,boundary}
      if(tossing){
        t.toss=true;d.toss=true;u.drop=null;clearTimeout(t.dwell)
        const legal=C.identify(t.prev,u.v.game.level,u.v.game.top)
        const inside=y>=0 && x>10 && x<screen.W-10 && y<boundary && -dy>=72
        d.armed=!!(inside && legal && canThrow(t))
        d.reason=!legal?'牌型不符或压不住':!canThrow(t)?'当前不能出牌':!inside?'拉回取消':null
        d.ally=!!u.v.game.top && u.v.game.top.seat%2===u.v.me%2
        if(d.armed && !t.armed)fx.cue('ready')
        t.armed=d.armed
      }else{
        u.drop=insertion(t,x,y)
        const candidate=hoverGroup(t,x,y)
        if(t.candidate?.key!==candidate?.key){
          clearTimeout(t.dwell);t.candidate=candidate;t.merge=null
          if(candidate)t.dwell=setTimeout(()=>{
            if(gesture!==t || t.toss || !u.dragging)return
            t.merge=candidate;u.dragging.merge=candidate;fx.cue('ready');render()
          },320)
        }
        d.merge=t.merge
        if(u.drop && t.slot!==u.drop.slot){t.slot=u.drop.slot;fx.cue('slide');animate(92)}
      }
      return render()
    }
    const a=at(x,y)
    if(!a || a.act!=='card')return
    if(t.groupTap && !t.moving && a.arg===t.start)return
    clearTimeout(t.hold);t.moving=true
    if(t.over!==a.arg){
      t.over=a.arg;u.brush=a.arg;fx.cue('slide');select(a.arg)
    }
  }
  function up(cancel=false,x,y){
    const t=gesture
    if(!t)return
    if(t.sort){endGesture();if(!cancel)return action('arrange');return}
    if(t.log){endGesture();return}
    if(!cancel && t.moving && t.moveIds && Number.isFinite(x) && Number.isFinite(y))drag(x,y)
    const d=u.dragging
    if(cancel)u.chosen=t.prev
    else if(t.toss){
      u.chosen=t.prev
      if(d?.armed && canThrow(t)){
        throwFrom={x:d.x,y:d.y-34}
        endGesture()
        try{return submit(t.prev.slice())}finally{throwFrom=null}
      }
      if(d?.reason && d.reason!=='拉回取消'){fx.cue('error');toast(d.reason)}
    }else if(d && t.merge){
      const {ids,slot,kind}=t.merge
      changeLayout(A.move(u.layout,ids,slot,true,true,u.v.game.level))
      fx.cue('group');toast('已合并锁定 · '+kind)
    }else if(d && u.drop){
      changeLayout(A.move(u.layout,t.moveIds,u.drop.slot,false,false,u.v.game.level))
      fx.cue('insert')
    }else if(d)u.chosen=t.prev
    endGesture()
    if(d)animate(165)
    render()
  }
  return {u,render,down,drag,scrollLog,receive(v){
      if(v.code!==u.code)return
      if(v.left && u.mode!=='cloud'){
        u.code='';platform.save('code','');platform.save('pausedRoom','')
        if(v.closed)platform.save('ticket_'+v.code,null)
        render();return
      }
      if(u.mode==='cloud' && u.v && v.rev>u.v.rev)accept(v)
    },up:(x,y)=>up(false,x,y),cancel:()=>up(true),action,join,
    setScreen(ctx,H,W=390){
      if(screen && (screen.W!==W || screen.H!==H)){
        u.glide=null;u.positions=null
        if(u.motion)u.motion.from=null
      }
      if(gesture && (screen.W!==W || screen.H!==H)){
        if(gesture.prev)u.chosen=gesture.prev
        endGesture()
      }
      screen={ctx,H,W};u.width=W;render()
    },appearance(fn){appearance=fn;render()},
    court(img){u.court=img;render()},
    hide(){
      if(!visible)return
      pausedAt=Date.now();visible=false;up(true);clearTimeout(timer);stopDrawing();u.motion=null;u.glide=null;fx.stop()
    },
    notify:toast,
    checking(){
      if(u.preview){u.preview.checking=true;render()}
      else if(unconfirmed)toast('正在确认出牌结果')
    },
    latency(ms){
      if(u.mode!=='cloud' || !Number.isFinite(ms))return
      u.latency=ms;render()
    },
    signal(code,levels,watchers=0){
      if(u.mode!=='cloud' || code!==u.code || !Array.isArray(levels) || levels.length!==6)return
      u.signals=levels;u.watchers=watchers;render()
    },
    disconnected(){
      if(u.mode!=='cloud' || !u.v)return
      u.disconnected=true;u.latency=null;recovering=true
      if(gesture?.moveIds)up(true)
      updatePrompt(Date.now());render()
      if(!remoteBusy)schedule(180)
    },
    reconnect(){
      if(u.mode!=='cloud' || !u.v)return
      recovering=true
      if(!remoteBusy)schedule(180)
    },
    show(){
      if(u.mode==='cloud')recovering=true
      if(!visible && u.mode==='local' && u.v && u.v.state==='playing'){
        deadline+=Date.now()-pausedAt
        u.saved.deadline=deadline
      }
      visible=true;stopDrawing()
      if(u.v)refresh()
      else render()
      schedule(u.mode==='local' && u.dealing?Math.max(0,deadline-Date.now()):150)
    },
    stop(){fx.close();epoch++;visible=false;endGesture();stopDrawing();clearTimeout(timer);clearTimeout(toastTimer)}}
}
module.exports=create
