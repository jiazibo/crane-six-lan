'use strict'
// Server-only connection state. Never put socket identity, receipts or timing
// samples into the game view, revision counter or card history.
const GRACE=10000
const valid=id=>typeof id==='string' && /^[a-z0-9-]{8,64}$/i.test(id)
function tableLink(rooms,clients,send,report){
  let serial=0,table=0
  const states=new WeakMap()
  function state(r){
    if(!states.has(r))states.set(r,{id:++table,away:new Map(),receipts:new Map(),autoRevs:new Map(),returns:0})
    return states.get(r)
  }
  function label(r,c){
    const seat=r?.users.indexOf(c.uid)??-1
    return '桌'+(r?state(r).id:'-')+' 座'+(seat+1)+' 连接'+c.seq
  }
  function watch(c){
    c.seq=++serial;c.misses=0
    c.on('pong',()=>{
      c.misses=0
      if(c.pingAt==null)return
      const ms=Math.max(0,Date.now()-c.pingAt)
      c.rtt=c.rtt==null?ms:Math.round(.65*c.rtt+.35*ms)
      c.pingAt=null
    })
    c.on('close',code=>{
      clients.delete(c)
      const r=rooms.get(c.code)
      if(r && r.users.includes(c.uid) && ![...clients].some(p=>p.code===c.code && p.uid===c.uid && p.readyState===1)){
        const away=state(r).away
        if(!away.has(c.uid))away.set(c.uid,{since:Date.now(),auto:false})
      }
      if(c.code && code && code!==1000 && code!==1001){
        const reason=c.misses>=2?'心跳超时':code===4001?'连续请求超时':code===4002?'牌桌解码失败':
          code===4003?'切网探测超时':code===4004?'网络离线':'连接异常'
        report('牌桌断线 '+label(r,c)+' '+reason+' 状态码 '+code+' RTT '+(c.rtt??'-')+'ms')
      }
    })
  }
  function ping(){
    for(const c of clients){
      if(c.readyState!==1 && c.readyState!=null)continue
      if(c.misses>=2){c.terminate();continue}
      c.pingAt=Date.now();c.misses++;c.ping()
    }
  }
  function connected(c,m,now){
    const r=rooms.get(c.code)
    if(!r || !r.users.includes(c.uid))return
    const s=state(r),away=s.away.get(c.uid)
    if(away){
      s.away.delete(c.uid);s.returns++
      report('牌桌恢复 '+label(r,c)+' 耗时 '+Math.max(0,now-away.since)+'ms 累计 '+s.returns+' 次 托管 '+away.auto)
    }
    if(m.net===1)c.net=true
    return away?.auto
  }
  function signals(r,peers,now,watchers){
    const s=state(r)
    const levels=r.users.map(uid=>{
      if(!uid)return null
      const live=peers.filter(c=>c.uid===uid)
      if(live.length){
        const rtt=Math.min(...live.map(c=>c.rtt??0))
        return rtt<200?1:rtt<=500?2:3
      }
      const away=s.away.get(uid)
      if(!away)return 0
      if(r.state==='playing' && now-away.since>=GRACE && !away.auto){
        away.auto=true
        report('断线托管 桌'+s.id+' 座'+(r.users.indexOf(uid)+1))
      }
      return away.auto && r.state==='playing'?4:0
    })
    const key=r.code+'/'+watchers+'/'+levels.join(',')
    for(const c of peers){
      if(!c.net || c.signalKey===key)continue
      c.signalKey=key
      send(c,{event:'signal',code:r.code,levels,watchers})
    }
    return levels
  }
  // Do not shorten the real deadline. Rejoining before a bot tick cancels
  // the pending move and leaves the original clock intact.
  function due(r,now){
    const online=[...clients].filter(c=>c.code===r.code && c.readyState===1)
    const peers=online.filter(c=>!c.watching && r.users.includes(c.uid))
    const watchers=online.filter(c=>c.watching).length
    const levels=signals(r,peers,now,watchers),s=state(r)
    if(r.state!=='playing')return false
    const i=r.game.turn
    if(r.rev!==s.turnRev){
      s.turnRev=r.rev
      s.earliest=Math.max(r.dealUntil||0,now)+850
    }
    const expired=r.deadline<=now && (peers.length>0 || s.away.size>0)
    if(!expired && !(levels[i]===4 && now>=s.earliest))return false
    if(r.users[i])s.autoRevs.set(r.users[i],r.rev)
    return true
  }
  function leave(r,uid){
    state(r).away.delete(uid)
    state(r).autoRevs.delete(uid)
  }
  // Each op belongs to one user in one room. Only that user's direct reply
  // includes the result. A check fences off late arrivals on an old socket.
  function remember(r,uid,op,result){
    const records=state(r).receipts
    const key=uid+'/'+op
    if(!records.has(key))records.set(key,result)
    if(records.size>512)records.delete(records.keys().next().value)
    return {op,result:records.get(key)}
  }
  function dispatch(r,c,m,now,run){
    c.ack=null
    if(m.action==='play' && valid(m.op) && r.users.includes(c.uid)){
      const old=state(r).receipts.get(c.uid+'/'+m.op)
      if(old){c.ack={op:m.op,result:old};return false}
      // The 200 ms room clock may have already taken this turn.
      if(Number.isInteger(m.rev) && state(r).autoRevs.get(c.uid)===m.rev){
        c.ack=remember(r,c.uid,m.op,'timeout')
        return false
      }
      const late=now>=r.deadline
      const changed=run()
      c.ack=remember(r,c.uid,m.op,late?'timeout':'applied')
      return changed
    }
    const sync=m.action==='sync'||m.action==='join'
    const timed=sync && r.users.includes(c.uid) && r.state==='playing' && now>=r.deadline?r.users[r.game.turn]:null
    const rev=r.rev,changed=run()
    if(timed && changed)
      state(r).autoRevs.set(timed,rev)
    if(sync && valid(m.check)){
      c.ack=remember(r,c.uid,m.check,'missing')
      report('核对出牌 '+label(r,c)+' 结果 '+c.ack.result)
    }
    return changed
  }
  return {watch,ping,connected,due,leave,dispatch}
}
module.exports=tableLink
