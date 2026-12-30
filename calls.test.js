const test=require('node:test'),assert=require('node:assert/strict')
const F=require('./feel'),create=require('./controller'),R=require('./room')
const banks={female:require('./calls-female-v1.json'),male:require('./calls-male-v1.json')}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function mock(t,request){
  const play=[],urls=[]
  class AudioMock{
    constructor(){this.currentTime=0;this.state='running'}
    createBuffer(n,size,hz){return {pcm:new Float32Array(size),hz,duration:size/hz,getChannelData(){return this.pcm}}}
    createBufferSource(){return {connect(){},playbackRate:{},start(){if(this.buffer.hz===16000)play.push(this)},stop(){this.ended=true}}}
    createGain(){return {gain:{},connect(){}}}
    close(){return Promise.resolve()}
  }
  const prior={AudioContext:globalThis.AudioContext,fetch:globalThis.fetch}
  globalThis.AudioContext=AudioMock
  globalThis.fetch=async(url,opts)=>{
    urls.push(url)
    if(request)return request(url,opts)
    return {ok:true,json:async()=>banks[url.split('-')[1]]}
  }
  t.after(()=>Object.assign(globalThis,prior))
  return {play,urls}
}
test('两套报牌覆盖全部牌型，含级牌、大小王、逢人配、过牌和不同长度炸弹',()=>{
  const terms=new Set()
  for(let level=0;level<13;level++)for(let i=0;i<15;i++){
    for(const copies of [1,2,3]){
      const id=i>12?i+39:i
      const ids=Array.from({length:copies},(_,n)=>id+n*54)
      terms.add(F.words({ids},level))
    }
  }
  for(const [ids,name] of [[[],'不要'],[[4,17],'对六'],[[6,19,32],'三个八'],[[1,2,3,4,5],'同花顺'],
    [[1,2,3,4,13],'同花顺'],[[1,2,3,4,18],'顺子'],[[6,19,32,5,18],'三带二'],
    [[1,2,3,14,15,16],'三连对'],[[1,14,27,2,15,28],'钢板'],[[1,14,27,40],'炸弹'],
    [[1,14,27,40,55,68],'炸弹'],[[52,53,106,107,160,161],'六王炸']]){
    assert.equal(F.words({ids},0),name);terms.add(name)
  }
  assert.equal(terms.size,53)
  for(const bank of Object.values(banks)){
    assert.deepEqual(new Set(Object.keys(bank)),terms)
    for(const term of terms){
      const raw=Buffer.from(bank[term],'base64')
      assert(raw.length>2600 && raw.length<21000 && raw.some(n=>(n&127)<60),term)
      assert.notEqual(banks.female[term],banks.male[term])
    }
  }
})
test('默认报牌与音效独立，同一音色只下载一次，切换停止旧声，关闭后不播放',async t=>{
  const {play,urls}=mock(t)
  const settings=F.preferences({sound:false})
  assert(settings.speech);assert.equal(settings.speaker,'female')
  const fx=F.feedback(()=>settings)
  fx.unlock();fx.unlock()
  await fx.say({ids:[4,17]},0)
  await fx.say({ids:[4,17]},0)
  assert.equal(play[0].buffer,play[1].buffer);assert(play[0].ended)
  assert(play[0].buffer.pcm.some(x=>Math.abs(x)>.3))
  settings.speaker='male';fx.unlock();await fx.say({ids:[4,17]},0)
  assert(play[1].ended);assert.notEqual(play[1].buffer,play[2].buffer)
  settings.speaker='female';await fx.say({ids:[]},0)
  assert.deepEqual(urls,['/calls-female-v1.json','/calls-male-v1.json'])
  settings.speech=false;fx.stop();await fx.say({ids:[4,17]},0)
  assert.equal(play.length,4);assert(play[3].ended);fx.close()
})
test('断网不阻断操作，手动重试后只播当前一手，页面隐藏取消迟到的报牌',async t=>{
  let attempt=0,respond
  const {play}=mock(t,()=>++attempt===1?Promise.reject(Error('offline')):new Promise(resolve=>respond=resolve))
  const prefs=F.preferences(),states=[]
  const fx=F.feedback(()=>prefs,x=>states.push(x))
  fx.unlock();await tick();assert.equal(states.at(-1),'error')
  const first=fx.say({ids:[1]},0,true)
  await tick();fx.stop();respond({ok:true,json:()=>banks.female});await first
  assert(!play.length);await fx.say({ids:[]},0)
  assert.equal(play.length,1);assert.equal(attempt,2);fx.close()
})
test('切换音色后本机保存，重连不复读，修改牌感模式不会重新开启已关闭的报牌',async t=>{
  const {play,urls}=mock(t)
  const r=R.create('me','123456',Date.now());R.begin(r,Date.now(),()=>.01)
  r.game.turn=0;r.game.hands[0]=[4,17,6,19,32,7,20]
  const store={sortPrefs:{deal:false}}
  const app=create({online:true,read:k=>store[k],save:(k,v)=>store[k]=structuredClone(v),call:async()=>({room:R.view(r,'me')})})
  t.after(()=>app.stop())
  const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]||(()=>{})})
  app.setScreen(ctx,645,390);await app.join(r.code)
  function tap(act,arg){
    const hit=app.u.hits.find(h=>h.act===act && (arg===undefined || h.arg===arg))
    assert(hit,act);app.down(hit.x+hit.w/2,hit.y+hit.h/2);app.up()
  }
  tap('sorting');tap('feel');tap('speaker','male');await tick()
  assert.equal(store.feel.speaker,'male');assert.equal(play.length,1)
  tap('close')
  R.move(r,[4,17],Date.now());r.rev++
  app.receive(R.view(r,'me'));await tick();assert.equal(play.length,2)
  assert.equal(play[1].buffer,play[0].buffer)
  app.disconnected();r.rev++;app.receive(R.view(r,'me'));await tick();assert.equal(play.length,2)
  R.move(r,[],Date.now());r.rev++;app.receive(R.view(r,'me'));await tick()
  assert.equal(play.length,3)
  tap('sorting');tap('feel');tap('feelOption','speech');tap('feelMode','full')
  assert(!store.feel.speech);assert.equal(store.feel.speaker,'male')
  assert.deepEqual(F.preferences(store.feel),store.feel);assert.equal(urls.length,2)
})
test('独立音色资源支持浏览器长期缓存，主脚本不含音频包或系统语音依赖',()=>{
  const {makeServer}=require('./server')
  const {server}=makeServer({voiceEnabled:false})
  for(const url of ['/calls-female-v1.json','/calls-male-v1.json','/game.js']){
    const headers={}
    server.emit('request',{url,method:'GET',headers:{host:'127.0.0.1:8765'}},{setHeader(k,v){headers[k]=v},
      writeHead(n){assert.equal(n,200)},end(buffer){
        if(url==='/game.js'){
          assert.doesNotMatch(String(buffer),/speechSynthesis|SpeechSynthesisUtterance/)
          assert(!String(buffer).includes(banks.female['对六']))
        }else{
          assert.match(headers['Cache-Control'],/max-age=31536000, immutable/)
          assert.equal(JSON.parse(buffer)['对六'],banks[url.split('-')[1]]['对六'])
        }
      }})
  }
})
