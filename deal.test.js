const test=require('node:test'),assert=require('node:assert/strict')
const G=require('./game'),R=require('./room'),T=require('./tribute')
const create=require('./controller')
function six(){
  const r=R.create('0','123456',0)
  r.users=['0','1','2','3','4','5']
  return r
}
test('161 种切点和六个起点逐一核对，绕回牌顶，按逆时针每人每轮仅一张',()=>{
  for(let cut=1;cut<162;cut++)for(let first=0;first<6;first++){
    let calls=0
    // The first 161 samples leave every card in place. The last one cuts the deck.
    const g=G.deal(0,5,()=>++calls<=161 ? .999999:(cut-.5)/161,first)
    assert.equal(calls,162)
    assert.equal(new Set(g.hands.flat()).size,162)
    for(let offset=0;offset<6;offset++){
      const cards=g.hands[(first+offset)%6]
      assert.equal(cards.length,27)
      for(let round=0;round<27;round++)assert(cards.includes((cut+round*6+offset)%162))
    }
  }
})
test('首摸和首出分别取随机数，覆盖 36 种组合，六端只收到自己的牌',()=>{
  for(let lead=0;lead<6;lead++)for(let first=0;first<6;first++){
    const r=six(),samples=[(lead+.5)/6,(first+.5)/6]
    R.begin(r,0,()=>samples.shift()??.123)
    assert.equal(r.game.turn,lead)
    assert.equal(r.game.drawFirst,first)
    for(const id of r.users){
      const g=R.view(r,id,0).game
      assert.equal(g.drawFirst,first)
      assert.equal(g.turn,lead)
      assert.deepEqual(g.hand,r.game.hands[+id])
      assert(!g.hands && !g.deck)
    }
  }
})
test('末游先摸，选贡还贡后仍由大贡先出，抗贡时头游先出，重发和过 A 正确',()=>{
  let immune=false,normal=false
  for(let last=0;last<6;last++){
    const r=six(),order=Array.from({length:6},(_,j)=>(last+1+j)%6)
    R.begin(r,0,()=>.2)
    r.game.finish=order;r.result={next:4};r.state='finished'
    // An unshuffled deck has all big jokers six seats apart. Put them with the last player.
    R.begin(r,100,()=>last%2 ? .999999:.24)
    for(let retry=0;retry<2;retry++){
      assert.equal(r.game.drawFirst,last)
      assert.equal(r.game.level,4)
      const t=r.game.tribute
      while(T.pending(r.game))R.move(r,R.bot(r.game),3000)
      if(t.phase==='immune'){immune=true;assert.equal(r.game.turn,order[0])}
      else {normal=true;assert.equal(r.game.turn,t.offers[0].from)}
      if(!retry){
        R.dispatch(r,'0',{action:'endRound',rev:r.rev},4000)
        R.dispatch(r,'0',{action:'start',rev:r.rev},4100,()=>.51)
      }
    }
    r.result={cleared:true};r.state='finished'
    R.begin(r,7000,()=>.01)
    assert.equal(r.round,1);assert.equal(r.game.drawFirst,0);assert.equal(r.game.turn,0)
    assert(!r.game.tribute)
  }
  assert(immune && normal)
})
test('发牌不占用 120 秒，电脑不会抢出，发牌时离桌由电脑等发完后接手',()=>{
  const r=six()
  R.dispatch(r,'0',{action:'start',rev:r.rev},10,()=>.01)
  const end=10+R.DEAL_MS
  assert.equal(R.view(r,'0',end).remaining,120000)
  assert.throws(()=>R.dispatch(r,'0',{action:'play',rev:r.rev,ids:[r.game.hands[0][0]]},end-1),/发牌中/)
  R.dispatch(r,'0',{action:'leave',rev:r.rev},500)
  assert.equal(r.deadline,end+850)
  assert(!R.dispatch(r,'1',{action:'sync'},end+849))
  assert(R.dispatch(r,'1',{action:'sync'},end+850))
  assert.equal(r.game.step,1)
})
test('发牌中横竖屏切换与同步不重播，不出现手牌或出牌按钮，结束时恢复完整计时',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:100})
  const r=six()
  R.dispatch(r,'0',{action:'start',rev:r.rev},100,()=>.01)
  const game=create({online:true,read(){},save(){},call:async()=>({room:R.view(r,'0')})})
  t.after(()=>game.stop())
  const labels=[]
  const ctx=new Proxy({fillText:s=>labels.push(s),createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
  game.setScreen(ctx,645)
  await game.join(r.code)
  assert(labels.includes('随机切牌'))
  assert.equal(game.u.seconds,120)
  t.mock.timers.tick(800)
  const progress=game.u.dealing.progress
  game.setScreen(ctx,382,708)
  assert.equal(progress,game.u.dealing.progress)
  assert(labels.includes('我先摸  ·  我先出'))
  assert(!game.u.hits.some(h=>['card','play','arrange'].includes(h.act)))
  await game.join(r.code)
  assert(game.u.dealing.progress>=progress)
  game.hide();t.mock.timers.tick(1200);game.show()
  assert(!game.u.dealing)
  assert.equal(game.u.hits.filter(h=>h.act==='card').length,27)
  assert.equal(game.u.seconds,120)
  assert.equal(r.game.step,0)
})
test('单机暂时切到后台会暂停发牌，回到前台继续，电脑要等发完才行动',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:100})
  t.mock.method(Math,'random',()=>.4)
  const game=create({read(){},save(){}})
  t.after(()=>game.stop())
  await game.action('practice')
  assert.equal(game.u.v.game.turn,2)
  t.mock.timers.tick(480)
  game.hide();t.mock.timers.tick(9000);game.show()
  assert(Math.abs(game.u.dealing.progress-.24)<.01)
  t.mock.timers.tick(R.DEAL_MS-480)
  assert(!game.u.dealing)
  assert.equal(game.u.v.game.step,0)
  t.mock.timers.tick(850)
  assert.equal(game.u.v.game.step,1)
})
