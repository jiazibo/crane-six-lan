// No timers or input decisions here affect the room or its turn clock.
const C=require('./cards')
const samples=require('./paper')
const presets={fast:'极速',classic:'经典',full:'沉浸'}
function preferences(saved={}){
  const mode=Object.hasOwn(presets,saved?.mode)?saved.mode:'classic'
  return {mode,sound:saved?.sound??mode!=='fast',speech:saved?.speech??mode==='full',
    haptic:saved?.haptic??mode==='full',swipe:saved?.swipe!==false,combine:saved?.combine!==false}
}
function duration(mode,m){
  if(mode==='fast')return 80
  const base=!m?.ids?.length?170:m.bomb===99?500:m.bomb>=6?350:m.kind==='同花顺'?300:
    m.bomb?250:m.kind==='顺子'||m.ids.length===6?220:m.ids.length>2?190:m.ids.length===2?160:130
  return mode==='full'?Math.round(base*1.18):base
}
function words(m,level){
  if(!m.ids.length)return '过'
  const type=C.identify(m.ids,level)
  if(!type)return ''
  const label=['二','三','四','五','六','七','八','九','十','钩','圈','凯','尖','小王','大王']
  const rank=label[type.high===13?level:type.high>13?type.high-1:type.high]
  if(type.kind==='单张')return rank
  if(type.kind==='对子')return '对'+rank
  if(type.kind==='三张')return '三个'+rank
  if(type.kind==='三带二')return '三个'+rank+'带一对'
  return type.kind.replace(/^4张炸弹$/,'炸弹')
}
// Reconstruct only this trick from the public play log, including after a
// reconnect. A player who went out does not owe a pass on the next play.
const tricks=new WeakMap()
function onTable(g){
  if(!g.top || !g.history?.length)return []
  if(tricks.has(g.history))return tricks.get(g.history)
  const latest=Array(6).fill(null),remaining=g.counts.slice()
  let owed=0
  for(const move of g.history)remaining[move.seat]+=move.ids.length
  for(let i=g.history.length-1;i>=0;i--){
    const m=g.history[i]
    latest[m.seat]=m
    if(m.ids.length){
      remaining[m.seat]-=m.ids.length
      owed=remaining.filter((n,j)=>n>0 && j!==m.seat).length
    }else owed--
    if(owed<=0)latest.fill(null)
  }
  tricks.set(g.history,latest)
  return latest
}
function feedback(get){
  let ctx,voice,spoken,last=0
  const buffers={},playing=new Set()
  const synth=globalThis.speechSynthesis
  function chooseVoice(){
    try{voice=synth?.getVoices?.()?.find(v=>v.localService && /^(zh[-_]CN|zh[-_]Hans|cmn)/i.test(v.lang))}catch{voice=null}
    return voice
  }
  function unlock(){
    try{
      if(get().speech && !voice)chooseVoice()
      if(!get().sound)return
      const Audio=globalThis.AudioContext || globalThis.webkitAudioContext
      if(!Audio)return
      if(!ctx)ctx=new Audio({latencyHint:'interactive'})
      if(ctx.state!=='running')ctx.resume()?.catch(()=>{})
    }catch{}
  }
  function buffer(name){
    if(buffers[name])return buffers[name]
    const raw=atob(samples[name])
    const buf=ctx.createBuffer(1,raw.length,24000),out=buf.getChannelData(0)
    for(let i=0;i<out.length;i++){
      const a=raw.charCodeAt(i)-128
      out[i]=Math.sign(a)*(256**(Math.abs(a)/127)-1)/255
    }
    return buffers[name]=buf
  }
  function play(name,volume,rate=1,delay=0,pan=0){
    if(!ctx || !get().sound || ctx.state==='closed')return
    const sound=ctx.createBufferSource(),gain=ctx.createGain()
    sound.buffer=buffer(name)
    sound.playbackRate.value=rate*(.955+Math.random()*.09)
    gain.gain.value=volume*(get().mode==='full'?1:.75)
    sound.connect(gain)
    if(pan && ctx.createStereoPanner){
      const p=ctx.createStereoPanner();p.pan.value=pan;gain.connect(p);p.connect(ctx.destination)
    }else gain.connect(ctx.destination)
    playing.add(sound)
    sound.onended=()=>playing.delete(sound)
    sound.start(ctx.currentTime+delay)
  }
  function vibrate(ms){
    if(get().haptic)try{globalThis.navigator?.vibrate?.(ms)}catch{}
  }
  function cue(action,move){
    try{
      const now=Date.now()
      if(['select','slide','release'].includes(action)){
        if(last && now-last<42)return
        last=now
      }
      switch(action){
        case 'shuffle':play('shuffle',.46);break
        case 'deal':play('pull',.13,2.1,0,move%2?.45:-.45);break
        case 'snapTest':play('snap',.38);break
        case 'select':play('pull',.27,1.66);vibrate(6);break
        case 'release':play('slide',.19,1.8);break
        case 'slide':play('brush',.15,2);vibrate(4);break
        case 'insert':play('slide',.29,1.4);vibrate(9);break
        case 'sort':play('shuffle',.28,1.5);break
        case 'group':play('snap',.24,1.36);vibrate(12);break
        case 'pass':play('pull',.21,1.18);break
        case 'ready':vibrate(10);break
        case 'error':play('brush',.28,1.06);vibrate([15,45,15]);break
        case 'turn':play('snap',.24,1.55);play('snap',.21,1.85,.085);vibrate([12,58,12]);break
        case 'finish':play('shuffle',.28,1.85,.16);break
        case 'land':
          if(move.bomb){
            play('slap',.58,move.bomb>=6?.69:.84)
            play('snap',.24,move.kind==='同花顺'?1.55:1.08,.035)
            vibrate(move.bomb>=6?[23,40,25]:19)
          }else{
            play('snap',.36,move.ids.length>2?.92:1.12)
            if(move.ids.length>1)play('slide',.18,1.6,.014)
            if(move.mine)vibrate(9)
          }
      }
    }catch{} // Unsupported audio must never block a play.
  }
  function say(m,level){
    if(!get().speech)return
    try{
      if(!voice && !chooseVoice())return
      if(spoken)synth.cancel()
      spoken=new SpeechSynthesisUtterance(words(m,level))
      spoken.voice=voice;spoken.lang=voice.lang;spoken.rate=1.26;spoken.volume=.8
      synth.speak(spoken)
    }catch{}
  }
  function stop(){
    for(const sound of playing)try{sound.stop()}catch{}
    playing.clear()
    if(spoken)try{synth.cancel();spoken=null}catch{}
  }
  function close(){stop();try{ctx?.close()?.catch(()=>{})}catch{}}
  return {unlock,cue,say,stop,close,chooseVoice}
}
module.exports={presets,preferences,duration,feedback,words,onTable}
