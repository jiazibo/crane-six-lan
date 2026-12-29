const points=[5,4,3,3,1,0]
function amount(diff) { return diff===0?0:diff<=3?1:diff<=6?3:5 }
function settle(order,levels,level) {
  if(order.length!==6 || new Set(order).size!==6 || order.some(i=>!Number.isInteger(i)||i<0||i>5)) throw Error('名次不完整')
  const scores=[0,0]
  order.forEach((seat,i)=>{scores[seat%2]+=points[i]})
  const gap=Math.abs(scores[0]-scores[1])
  const winner=gap===0?-1:scores[0]>scores[1]?0:1
  const up=amount(gap),after=levels.slice()
  const cleared=winner!==-1 && levels[winner]===12 && level===12 && order[0]%2===winner && order[5]%2!==winner
  if(winner!==-1) after[winner]=Math.min(12,levels[winner]+up)
  const change=winner===-1?0:after[winner]-levels[winner]
  return {scores,change,gap,winner,up,after,cleared,next:winner===-1?levels[order[0]%2]:after[winner]}
}
module.exports={points,amount,settle}
