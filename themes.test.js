const test=require('node:test'),assert=require('node:assert/strict')
const T=require('./themes'),create=require('./controller'),R=require('./room')
const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
function app(store={},online=true){
  const calls=[],r=R.create('me','261345',Date.now())
  R.begin(r,Date.now(),()=>0)
  const game=create({online,read:k=>store[k],save:(k,v)=>store[k]=v,call:async m=>{
    calls.push(m.action)
    return {room:R.view(r,'me')}
  }})
  game.setScreen(ctx,645)
  return {game,calls,u:game.u}
}
test('默认茶室，八套主题逐一切换、独立记忆，无效配置回退',async()=>{
  const store={theme:'not-a-theme'}
  const {game,u,calls}=app(store)
  assert.equal(u.theme,'tea')
  assert.equal(new Set(T.all.map(t=>t.id)).size,8)
  for(const [w,h] of [[708,382],[1060,382],[708,640],[390,645],[390,944]]){
    for(const t of T.all){
      game.setScreen(ctx,h,w)
      assert(u.hits.some(a=>a.act==='themes'))
      await game.action('themes')
      assert.equal(u.hits.length,9)
      for(const a of u.hits)assert(a.x>=0 && a.x+a.w<=w+.01 && a.y>=0 && a.y+a.h<=h+.01)
      const a=u.hits.find(a=>a.arg===t.id)
      game.down(a.x+15,a.y+8);game.up()
      assert.equal(u.theme,t.id)
      assert.equal(store.theme,t.id)
      assert.equal(u.panel,'')
    }
  }
  assert.deepEqual(calls,[])
  assert.equal(app(store).u.theme,'spring')
  assert.equal(app().u.theme,'tea')
  game.stop()
})
test('换肤不发请求、不改牌局、分组、倒计时或已选牌，菜单不穿透',async t=>{
  const {game,calls,u}=app()
  t.after(()=>game.stop())
  await game.join('261345')
  await game.action('arrange')
  const a=u.hits.find(a=>a.act==='card')
  game.down(a.x+2,a.y+35);game.up()
  assert(u.chosen.length)
  const state=()=>JSON.stringify([u.v,u.layout,u.beforeArrange,u.seconds,u.chosen])
  const initial=state()
  for(const skin of T.all){
    await game.action('exitMenu')
    assert(u.hits.some(a=>a.act==='themes'))
    await game.action('themes')
    await game.action('play')
    assert(!u.hits.some(a=>a.act==='card'))
    await game.action('chooseTheme',skin.id)
    assert.equal(state(),initial)
    assert.equal(u.hits.filter(a=>a.act==='card').length,27)
  }
  assert.deepEqual(calls,['join'])
})
test('按需加载、快速切换不串图，资源失效仍可切回，离线练习可选主题',async()=>{
  const {game,u}=app({},false),images=[]
  game.appearance(T.assets(game,p=>p,()=>{const im={width:288};images.push(im);return im}))
  assert.deepEqual(images.map(i=>i.src),['skin-1.webp'])
  await game.action('themes')
  assert.deepEqual(images.slice(1).map(i=>i.src),['looks-0.webp','looks-4.webp'])
  await game.action('chooseTheme','panda')
  images[3].onload();images[0].onload()
  assert.equal(u.art.src,'skin-3.webp')
  await game.action('themes');await game.action('chooseTheme','sea')
  images[4].onerror()
  assert(!u.art && u.hits.some(a=>a.act==='practice'))
  await game.action('themes');await game.action('close')
  assert.equal(u.theme,'sea')
  assert.equal(images.length,5)
  game.stop()
})
