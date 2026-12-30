const test=require('node:test'), assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const vm=require('node:vm')
const {makeHub,bundle}=require('./server')
const create=require('./controller')
const R=require('./room')
const wait=()=>new Promise(r=>setImmediate(r))
test('扫码入座，禁用系统弹窗，按钮只发一次开局，1 人补 5 台电脑，拿到 27 张',async()=>{
  const logs=[],h=makeHub(line=>logs.push(line)),el={},ops=[]
  const ctx=new Proxy({createLinearGradient(){return {addColorStop(){}}}},{get:(o,k)=>o[k]||(()=>{})})
  const get=k=>el[k] ||= {hidden:true,style:{},value:'',getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width:390}),setPointerCapture(){throw Error('unsupported')}}
  class Socket {
    constructor(){
      this.c=new EventEmitter()
      this.c.readyState=1
      this.c.send=data=>queueMicrotask(()=>this.onmessage({data}))
      h.attach(this.c)
      queueMicrotask(()=>{this.readyState=1;this.onopen()})
    }
    send(data){ops.push(JSON.parse(data).action);this.c.emit('message',data)}
    close(){this.c.emit('close');this.onclose()}
  }
  const sim=vm.createContext({WebSocket:Socket,localStorage:{getItem:()=>null,setItem(){}},URLSearchParams,crypto:require('node:crypto').webcrypto,
    document:{getElementById:get,querySelector:get,addEventListener(){}},location:{search:'?room='+h.primary,host:'localhost'},
    getComputedStyle:()=>({paddingTop:'0px',paddingBottom:'0px'}),innerWidth:390,innerHeight:820,devicePixelRatio:2,
    window:{addEventListener(){}},Image:class{},setTimeout,clearTimeout,confirm:()=>{throw Error('禁止弹窗')}})
  vm.runInContext(bundle(),sim)
  const game=vm.runInContext('game',sim)
  try{
    el.form.onsubmit({preventDefault(){}});await wait()
    assert(!el.startGame.hidden)
    assert.equal(el.startGame.textContent,'补 5 位电脑 · 开始对局')
    assert.equal(el.startGame.style.top,'721px')
    const first=el.startGame.onclick()
    assert(el.startGame.disabled)
    assert.equal(el.startGame.textContent,'正在发牌…')
    await Promise.all([first,el.startGame.onclick()])
    assert.deepEqual(ops,['join','start'])
    assert.equal(game.u.v.game.hand.length,27)
    assert.equal(game.u.v.state,'playing')
    assert.equal(el.startGame.hidden,true)
    assert.deepEqual(logs,['开局成功，真人 1 位，电脑 5 位'])
    assert(game.u.dealing)
    assert(!game.u.hits.some(x=>x.act==='sorting'))
    await new Promise(resolve=>setTimeout(resolve,R.DEAL_MS+80))
    assert(!game.u.dealing)
    const hint=game.u.hits.find(x=>x.act==='sorting')
    el.canvas.onpointerdown({clientX:hint.x+5,clientY:hint.y+10})
    assert.equal(game.u.panel,'sorting');assert(game.u.layout.auto)
  }finally{game.stop()}
})
test('同步期间点击补位不会被吞掉，也不会重复开局',async()=>{
  const r=R.create('host','123456',Date.now()),ops=[]
  let resume
  const game=create({online:true,read:()=>null,save(){},call:async m=>{
    ops.push(m.action)
    if(m.action==='sync')await new Promise(resolve=>{resume=resolve})
    R.dispatch(r,'host',m)
    return {room:R.view(r,'host')}
  }})
  try{
    await game.join(r.code)
    game.show()
    await new Promise(resolve=>setTimeout(resolve,200))
    assert.deepEqual(ops,['join','sync'])
    await game.action('start');await game.action('start')
    assert.equal(game.u.starting,true)
    resume();await wait()
    assert.deepEqual(ops,['join','sync','start'])
    assert.equal(game.u.starting,false)
    assert.equal(game.u.v.game.hand.length,27)
  }finally{game.stop()}
})
test('开局超时后恢复按钮并允许重试',async()=>{
  const r=R.create('host','123456',Date.now())
  let failed=false
  const game=create({online:true,read:()=>null,save(){},call:async m=>{
    if(m.action==='start'&&!failed){failed=true;throw Error('连接超时')}
    R.dispatch(r,'host',m)
    return {room:R.view(r,'host')}
  }})
  try {
    await game.join(r.code)
    await game.action('start')
    assert.equal(game.u.notice,'连接超时');assert(!game.u.starting)
    await game.action('start')
    assert.equal(game.u.v.state,'playing')
  }finally{game.stop()}
})
