// node compare-team.cjs ./prior.js 10000 4 72941  (prior.js: bot.js at 79a7da6)
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads')
const G=require('./game'),S=require('./score'),now=require('./bot'),old=require(require('node:path').resolve(process.argv[2]||'prior.js'))
const n=Number(process.argv[3]||10000),workers=Number(process.argv[4]||4),seed=Number(process.argv[5]||72941)
function summary(){
 return {win:0,draw:0,points:0,up:0,first:0,last:0,clear:0,lead:0,receive:0,out:0,intercept:0,gift:0,near:0,nearOut:0,calls:0,ms:0,slow:0}
}
const result=[summary(),summary()]
if(isMainThread){
 let done=0,diff=0,sq=0
 for(let w=0;w<workers;w++){
  new Worker(__filename,{workerData:w,argv:process.argv.slice(2)}).on('message',x=>{
   if(x.progress){console.log(x.progress,'/',n);return}
   for(let i=0;i<2;i++)for(const key of Object.keys(result[i]))result[i][key]+=x.result[i][key]
   diff+=x.diff;sq+=x.sq
   if(++done===workers)console.log(JSON.stringify({n,seed,new:result[0],prior:result[1],pairedPoints:diff/n,margin95:1.96*Math.sqrt((sq-diff*diff/n)/(n*(n-1)))}))
  })
 }
}else{
 let diff=0,sq=0
 for(let k=workerData;k<n;k+=workers){
  let z=(seed+Math.imul(k,0x9e3779b1))>>>0
  const random=()=>((z=Math.imul(1664525,z)+1013904223>>>0)/4294967296)
  const level=k%13,initial=G.deal(level,Math.floor(random()*6),random)
  let delta=0
  for(let team=0;team<2;team++){
   const g=structuredClone(initial)
   let chance=null
   while(!g.done){
    const seat=g.turn,idx=(seat%2)^team,v=G.view(g,seat),s=result[idx]
    const start=performance.now()
    const ids=(idx?old:now).choose(v)
    const ms=performance.now()-start
    s.calls++;s.ms+=ms;if(ms>5)s.slow++
    const opening=!g.top
    G.play(g,seat,ids)
    if(g.step>900)throw Error('Loop')
    // Identical observable opportunities for both strategies. Only the first response counts.
    if(opening){
     chance=null
     const short=[(seat+2)%6,(seat+4)%6].filter(i=>v.counts[i]>0&&v.counts[i]<=10)
     if(short.length&&ids.length<v.hand.length&&g.top&&!g.top.bomb){
      const near=short.some(i=>v.counts[i]===ids.length&&ids.length<=2)
      s.lead++;if(near)s.near++
      chance={idx,short,near}
     }
    }else if(chance&&ids.length){
     const a=result[chance.idx],out=v.hand.length===ids.length
     if(chance.short.includes(seat)){
      a.receive++
      if(out){a.out++;if(chance.near)a.nearOut++}
     }else if(idx!==chance.idx){a.intercept++;if(out)a.gift++}
     chance=null
    }
   }
   const res=S.settle(g.finish,[level,level],level)
   for(let j=0;j<2;j++){
    const s=result[j],t=j^team
    if(res.winner===t){s.win++;s.up+=res.change;if(res.cleared)s.clear++}
    if(res.winner<0)s.draw++
    s.points+=res.scores[t];s.first+=Number(g.finish[0]%2===t);s.last+=Number(g.finish[5]%2===t)
   }
   delta+=res.scores[team]-8
  }
  diff+=delta;sq+=delta*delta
  if(!workerData&&k&&k%1000===0)parentPort.postMessage({progress:k})
 }
 parentPort.postMessage({result,diff,sq})
}
