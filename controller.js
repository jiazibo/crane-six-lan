const paint=require('./paint')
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
  '再点取消，点出牌确认。提示优先不拆组。',
  '手动理牌可拖动，选多张点成组，点完成退出。'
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
    preview:null,latency:null,starting:false,beforeArrange:null,layout:null,editing:false,drop:null,undo:[],v:null,mode:'',hits:[],panel:'',logOffset:0,notice:'',chosen:[],fast:false,speed:false,seconds:0,motion:null,dealing:null}
  let screen,appearance,timer,toastTimer,visible=true,remoteBusy=false,epoch=0,hintIndex=0,gesture=null
  let requestId=0,failures=0,recovering=false,unconfirmed=null
  let busyAction='',waitingStart=null,waitingExit=null
  let clockTimer,frame=null,deadline=0,pausedAt=0
  let lastPrompt='',pulseStart=null
  function updatePrompt(now){
    const prompt=paint.turnPrompt(u)
    if(lastPrompt!==prompt){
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
    if(u.motion){
      u.motion.progress=Math.min(1,Math.max(0,(now-u.motion.start)/u.motion.duration))
      if(u.motion.progress>=1)u.motion=null
    }
    render()
    const moving=u.motion || u.dealing || pulseStart!==null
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
    u.motion=!tribute && !pass && !platform.reducedMotion?.()
      ?{seat:me,pass:false,start:Date.now(),duration:250,progress:0}:null
    stopDrawing();refresh()
  }
  function rejectPreview(op){
    if(!u.preview || u.preview.op!==op)return
    u.preview=null;u.motion=null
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
        if(matches)u.motion=animation
        else if(!platform.reducedMotion?.()){
          const quick=u.mode==='local' && (u.speed || u.fast)
          const duration=quick?(u.speed?105:210):250
          u.motion={seat:move.seat,pass:!move.ids.length,start:now,duration,progress:0}
        }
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
    gesture=null;u.drop=null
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
  function saveLayout(){
    platform.save('arrange_'+u.mode,{key:layoutKey(u.v),layout:u.layout,beforeArrange:u.beforeArrange})
  }
  function updateLayout(v,old){
    const g=v.game
    if(!g || v.state!=='playing' || !g.hand.length || T.pending(g)){
      u.editing=false;u.drop=null;u.layout=null;u.beforeArrange=null;u.undo=[]
      return
    }
    const same=old && old.game && old.state==='playing' && u.layout && layoutKey(old)===layoutKey(v)
    if(!same){
      const prior=platform.read('arrange_'+u.mode)
      const cached=prior && prior.key===layoutKey(v) && prior.layout
      const valid=cached && Array.isArray(cached.order) && g.hand.every(c=>cached.order.includes(c))
      u.layout=valid?A.reconcile(cached,g.hand,g.level):A.plain(g.hand,g.level)
      u.beforeArrange=valid && prior.beforeArrange?A.reconcile(prior.beforeArrange,g.hand,g.level):null
      u.undo=[];u.editing=false;u.drop=null
    }else if(g.hand.length!==u.layout.order.length || g.hand.some(id=>!u.layout.order.includes(id))){
      u.layout=A.reconcile(u.layout,g.hand,g.level)
      if(u.beforeArrange)u.beforeArrange=A.reconcile(u.beforeArrange,g.hand,g.level)
      u.undo=[];clear();u.editing=false
    }
  }
  function changeLayout(layout){
    if(JSON.stringify(layout)!==JSON.stringify(u.layout)){
      u.undo=u.undo.slice(-19).concat([u.layout])
      u.layout=layout;saveLayout()
    }
    clear()
  }
  function editAction(act,arg){
    if(!u.layout || u.fast)return
    const g=u.v.game
    switch(act){
      case 'restore':
        if(u.beforeArrange){
          const snapshot=u.beforeArrange
          u.beforeArrange=null
          changeLayout(A.reconcile(snapshot,g.hand,g.level))
          saveLayout()
          toast('已恢复理牌前的顺序和分组')
        }
        return
      case 'arrange':{
        if(!u.beforeArrange || !u.layout.auto)u.beforeArrange=u.layout
        const reserve=u.layout.pairedWild
        changeLayout(A.automatic(g.hand,g.level,!reserve))
        const {turns,singles,bombs}=A.summary(u.layout,g.level)
        toast('共 '+turns+' 手 · '+bombs+' 炸 · '+singles+' 单 · '+(reserve?'已留逢人配':'点牌选组，长按单选'))
        return
      }
      case 'edit':
        u.editing=true;endGesture();break
      case 'done':
        u.editing=false;clear();break
      case 'byRank':
        changeLayout(A.plain(g.hand,g.level));break
      case 'undo':
        if(u.undo.length){u.layout=u.undo.pop();saveLayout();clear()}
        break
      case 'group':
        if(u.chosen.length>=2){
          const first=u.layout.order.findIndex(id=>u.chosen.includes(id))
          changeLayout(A.move(u.layout,u.chosen,first,true))
        }
        break
      case 'ungroup':
        changeLayout(A.ungroup(u.layout,u.chosen));break
      case 'pickGroup':{
        const ids=u.layout.groups[arg]
        if(!ids)return
        toggleGroup(ids)
        break
      }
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
    u.preview=null;u.latency=null;u.watchers=0;u.signals=null;u.disconnected=false;unconfirmed=null;recovering=false;failures=0
    stopDrawing();u.motion=null;u.dealing=null;pausedAt=0;waitingExit=null;u.intent=null
    epoch++;clearTimeout(timer);remoteBusy=false;busyAction='';waitingStart=null;u.starting=false;clear()
    u.editing=false;u.undo=[];u.layout=null;u.beforeArrange=null;u.mode='';u.v=null;u.panel='';u.fast=false;u.notice=''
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
      if(!timed && (u.panel || gesture)){schedule(350);return}
      R.move(u.saved,R.bot(u.saved.game),Date.now());localUpdate()
    }
  }
  function submit(ids) {
    if(u.mode==='cloud') {
      const {game:g,me,state}=u.v
      if(state!=='playing' || g.turn!==me || u.preview)return
      const tribute=T.pending(g)
      if(!ids.length && !tribute && !g.top)return toast('首出不能过牌')
      const move=!tribute && ids.length?C.identify(ids,g.level,g.top):null
      if(ids.length && !tribute && (!move || !ids.every(id=>g.hand.includes(id))))
        return toast('牌型不符或没有压过上家')
      return cloud('play',{ids},{move})
    }
    try {
      if(u.saved.game.turn!==0) throw Error('还没轮到你')
      if(Date.now()>=deadline)return tick()
      R.move(u.saved,ids,Date.now());localUpdate()
    } catch(e) {toast(e.message)}
  }
  function findFlush(g){
    if(!g || u.v.state!=='playing' || !u.layout || u.fast || u.editing || u.panel ||
       u.preview || u.dealing || g.done || g.partner || T.pending(g))return
    const list=A.flushes(g.hand,g.level,u.layout)
    if(!list.length)return toast('当前没有同花顺')
    const current=list.findIndex(m=>u.chosen.length===5 && m.ids.every(id=>u.chosen.includes(id)))
    if(current===0 && list.length===1){clear();u.notice='';render();return}
    const i=(current+1)%list.length,m=list[i]
    clear()
    u.chosen=m.ids.slice()
    const warning=m.split?' · 出牌会拆组':''
    const blocked=g.turn===u.v.me && g.top && !C.identify(m.ids,g.level,g.top)
    toast((i+1)+'/'+list.length+'  '+m.label+warning+(blocked?' · 压不住':''))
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
    if(['arrange','restore','edit','done','byRank','undo','group','ungroup','pickGroup'].includes(act))return editAction(act,arg)
    if(u.editing && ['play','pass','hint','auto'].includes(act))return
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
      case 'flush':return findFlush(g)
      case 'hint':hint(g);break
      case 'clear':clear();break
      case 'speed':u.speed=!u.speed;schedule(100);break
      case 'auto':u.fast=!u.fast;clear();stopDrawing();refresh();schedule(200);return
      case 'rules':case 'score':u.panel=act;break
      case 'log':endGesture();u.panel='log';u.logOffset=0;u.notice='';break
      case 'logPage':
        if(arg==='latest')u.logOffset=0
        else if(arg==='first')u.logOffset=g.history.length
        else u.logOffset=Math.round(u.logOffset)+arg*u.logMetrics.rows
        break
      case 'close':u.panel='';u.intent=null;break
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
    const a=at(x,y)
    if(!a || (u.preview && a.act==='card'))return
    if(a.act==='logList'){gesture={log:true,y};return}
    if(a.act!=='card')return action(a.act,a.arg)
    const t=gesture={start:a.arg,prev:u.chosen.slice(),remove:u.chosen.includes(a.arg),x,y,editing:u.editing}
    if(t.editing)return
    const group=u.layout && u.layout.groups.find(ids=>ids.includes(a.arg))
    if(!group || T.pending(u.v.game))return select(a.arg)
    // Preview a whole group immediately. A hold or swipe instead starts from
    // the selection as it was before touching the group.
    toggleGroup(group)
    t.groupTap=true
    t.hold=setTimeout(()=>{
      if(gesture===t && !t.moving)select(t.start)
    },450)
    render()
  }
  function drag(x,y) {
    if(!gesture)return
    if(gesture.log){
      const delta=gesture.y-y
      gesture.y=y
      return scrollLog(delta)
    }
    if(gesture.editing){
      if(!u.editing || (!gesture.moving && Math.hypot(x-gesture.x,y-gesture.y)<7))return
      gesture.moving=true
      u.chosen=gesture.remove?gesture.prev.slice():[gesture.start]
      u.drop=A.dropSlot(u.hits,x,y)
      render()
    }else{
      const a=at(x,y)
      if(!a || a.act!=='card')return
      if(gesture.groupTap && !gesture.moving){
        if(a.arg===gesture.start || Math.hypot(x-gesture.x,y-gesture.y)<7)return
        clearTimeout(gesture.hold)
        gesture.moving=true
      }
      select(a.arg)
    }
  }
  function up(cancel=false){
    const t=gesture
    if(!t)return
    if(t.log){endGesture();return}
    if(cancel)u.chosen=t.prev
    else if(t.editing && u.editing){
      if(t.moving && !u.drop)u.chosen=t.prev
      else if(t.moving)changeLayout(A.move(u.layout,u.chosen,u.drop.slot))
      else select(t.start)
    }
    endGesture();render()
  }
  return {u,render,down,drag,scrollLog,receive(v){
      if(v.code!==u.code)return
      if(v.left && u.mode!=='cloud'){
        u.code='';platform.save('code','');platform.save('pausedRoom','')
        if(v.closed)platform.save('ticket_'+v.code,null)
        render();return
      }
      if(u.mode==='cloud' && u.v && v.rev>u.v.rev)accept(v)
    },up:()=>up(),cancel:()=>up(true),action,join,
    setScreen(ctx,H,W=390){
      if(gesture && (screen.W!==W || screen.H!==H)){
        if(gesture.editing)u.chosen=gesture.prev
        endGesture()
      }
      screen={ctx,H,W};u.width=W;render()
    },appearance(fn){appearance=fn;render()},
    court(img){u.court=img;render()},
    hide(){
      if(!visible)return
      pausedAt=Date.now();visible=false;up(true);clearTimeout(timer);stopDrawing();u.motion=null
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
    stop(){epoch++;visible=false;endGesture();stopDrawing();clearTimeout(timer);clearTimeout(toastTimer)}}
}
module.exports=create
