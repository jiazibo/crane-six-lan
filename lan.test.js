const test=require('node:test'),assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {makeHub,makeServer,bundle,qr}=require('./server')
const vm=require('node:vm')
const R=require('./room')
function client(h,i){
  const c=new EventEmitter()
  c.readyState=1
  c.send=raw=>{const msg=JSON.parse(raw);if(msg.room)c.view=msg.room;c.latest=msg}
  c.call=(action,params={})=>{
    c.emit('message',JSON.stringify({action,code:h.primary,uid:i.toString(16).padStart(32,'0'),name:'玩家'+i,rev:c.view?.rev,...params}))
    if(c.latest.error)throw Error(c.latest.error)
    return c.view
  }
  h.attach(c);return c
}
for(let n=1;n<=6;n++)test(n+' 真人 + '+(6-n)+' 电脑，连续两局含进还贡、重连和结算',t=>{
  t.mock.timers.enable({apis:['Date'],now:100000})
  const h=makeHub(),ps=Array.from({length:n},(_,i)=>client(h,i+1))
  ps.forEach(c=>c.call('join'))
  const host=ps[0]
  assert.equal(h.status().count,n)
  if(n<6)assert.throws(()=>host.call('start'),/坐满/)
  if(n>1)assert.throws(()=>ps[1].call('start',{fill:true}),/房主/)
  host.call('start',{fill:true})
  for(let k=1;k<=2;k++){
    if(k===2)host.call('next')
    assert.equal(host.view.round,k)
    t.mock.timers.tick(R.DEAL_MS)
    assert.throws(()=>client(h,20).call('join'),/已开始/)
    assert.equal(new Set(ps.flatMap(p=>p.view.game.hand)).size,ps.reduce((s,p)=>s+p.view.game.hand.length,0))
    assert(!JSON.stringify(host.view).includes('users'))
    assert(!host.view.game.hands)
    if(n>1){
      const snapshot=ps[1].view.game.hand;ps[1].emit('close')
      ps[1]=client(h,2);ps[1].call('join')
      assert.deepEqual(ps[1].view.game.hand,snapshot)
    }
    let plays=0,botMoves=0
    while(host.view.state==='playing'){
      assert(plays++<950)
      const turn=host.view.game.turn,rev=host.view.rev
      if(turn>=n){h.tick(Date.now()+900*plays);botMoves++}
      else {
        const g=ps[turn].view.game
        const hands=g.counts.map(length=>({length}));hands[turn]=g.hand
        ps[turn].call('play',{ids:R.bot({...g,hands})})
      }
      for(const p of ps)assert.equal(p.view.rev,rev+1)
    }
    if(n<6)assert(botMoves>0)
    assert.equal(host.view.game.finish.length,6)
    assert.equal(host.view.result.scores.reduce((a,b)=>a+b),16)
    assert(ps.every(p=>p.view.state==='finished'))
  }
})
test('换座、房主转交、独立开房与房间隔离',()=>{
  const h=makeHub(),a=client(h,1),b=client(h,2),d=client(h,3)
  a.call('join');b.call('join');b.call('seat',{seat:4})
  assert.equal(a.view.names[4],'玩家2')
  assert.equal(b.view.me,4)
  assert.throws(()=>a.call('seat',{seat:4}))
  const other=d.call('create');assert.notEqual(other.code,h.primary)
  a.call('leave');assert.equal(b.view.host,4)
  assert.equal(d.view.rev,1)
})
test('手机网页打开扫码邀请，输入名字，5 真人加 1 电脑，点击开局收到手牌',async()=>{
  const h=makeHub(),texts=[]
  const ctx=new Proxy({fillText:t=>texts.push(t),createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
  const els={}
  function get(k){return els[k] ||= {style:{},hidden:true,value:'',getContext:()=>ctx,setPointerCapture(){},getBoundingClientRect:()=>({left:0,top:0,width:390})}}
  class MockSocket{
    constructor(url){
      assert.equal(url,'wss://localhost/socket')
      this.c=new EventEmitter();this.c.readyState=1;this.c.send=data=>this.onmessage({data});h.attach(this.c)
      queueMicrotask(()=>{this.readyState=1;this.onopen()})
    }
    send(s){this.c.emit('message',s)}
    close(){this.c.emit('close');this.onclose()}
  }
  const sim=vm.createContext({WebSocket:MockSocket,localStorage:{getItem:()=>null,setItem(){}},URLSearchParams,crypto:require('node:crypto').webcrypto,
    document:{getElementById:get,querySelector:get,addEventListener(){}},location:{search:'?room='+h.primary,hash:'#invite='+'a'.repeat(36),protocol:'https:',origin:'https://localhost',host:'localhost'},
    getComputedStyle:()=>({paddingTop:0,paddingBottom:0}),innerWidth:390,innerHeight:820,devicePixelRatio:1,window:{addEventListener(){}},
    Image:class{},confirm:()=>true,setTimeout,clearTimeout})
  vm.runInContext(bundle(),sim)
  const game=vm.runInContext('game',sim)
  try{
    assert.equal(els.code.value,h.primary)
    els.nick.value='房主';els.form.onsubmit({preventDefault(){}})
    await new Promise(r=>setImmediate(r))
    for(let i=1;i<=4;i++)client(h,i).call('join')
    assert(texts.includes('补 1 位电脑 · 开始对局'))
    await game.action('copy')
    assert.equal(els.url.href,'https://localhost/?room='+h.primary+'#invite='+'a'.repeat(36))
    els.form.onsubmit({preventDefault(){}})
    await game.action('start')
    await new Promise(r=>setImmediate(r))
    assert.equal(game.u.v.game.hand.length,27)
    assert(texts.includes('明月'))
    assert(!texts.includes('电脑'))
  }finally{game.stop()}
})
