// Classic two-corner poker faces. Keep suit outlines independent of device fonts.
const C=require('./cards')
function path(data){
  const steps=data.match(/[MLCQZ][^MLCQZ]*/g).map(s=>[s[0],s.slice(1).trim().split(/ +/).map(Number)])
  return (ctx,x,y,w,h,ink)=>{
    ctx.save()
    ctx.transform(w/100,0,0,h/100,x,y)
    ctx.beginPath()
    for(const [op,p] of steps){
      if(op==='M')ctx.moveTo(...p)
      else if(op==='L')ctx.lineTo(...p)
      else if(op==='C')ctx.bezierCurveTo(...p)
      else if(op==='Q')ctx.quadraticCurveTo(...p)
      else ctx.closePath()
    }
    ctx.fillStyle=ink
    ctx.fill('evenodd')
    ctx.restore()
  }
}
const suits=[
  'M50 0 C41 16 4 36 4 58 C4 81 31 89 45 70 Q44 87 30 99 L70 99 Q56 87 55 70 C69 89 96 81 96 58 C96 36 59 16 50 0 Z',
  'M50 99 C42 81 1 59 1 29 C1 -1 34 -9 50 16 C66 -9 99 -1 99 29 C99 59 58 81 50 99 Z',
  'M50 0 C74 0 82 24 63 43 C85 34 99 47 99 62 C99 85 70 92 55 71 Q57 89 71 99 L29 99 Q43 89 45 71 C30 92 1 85 1 62 C1 47 15 34 37 43 C18 24 26 0 50 0 Z',
  'M50 0 L93 50 L50 100 L7 50 Z'
].map(path)
const black='#101013',red='#d5091d'
// Coordinates are fractions of the card. Lower pips face the other player.
const L=-1,R=1,M=0
const pair=y=>[[L,y],[R,y]]
const four=[...pair(.21),...pair(.79)]
const six=[...four,...pair(.5)]
const eight=[...six,[M,.355],[M,.645]]
const sides=[...four,...pair(.403),...pair(.597)]
const layouts=[
  [[M,.21],[M,.79]],
  [[M,.21],[M,.5],[M,.79]],
  four,[...four,[M,.5]],six,[...six,[M,.355]],eight,
  [...sides,[M,.5]],[...sides,[M,.307],[M,.693]]
]
const rankMetrics=new Map()
const font='bold 100px "Times New Roman", "Liberation Serif", "Noto Serif", serif'
function rankText(ctx,label,cx,y,w,h,color){
  ctx.save()
  ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.font=font
  let box=rankMetrics.get(label)
  if(!box){
    const m=ctx.measureText(label)
    if(m && m.actualBoundingBoxAscent>0 && m.actualBoundingBoxRight>0 &&
      Number.isFinite(m.actualBoundingBoxLeft) && Number.isFinite(m.actualBoundingBoxDescent)){
      box={left:m.actualBoundingBoxLeft,top:m.actualBoundingBoxAscent,
        width:m.actualBoundingBoxRight+m.actualBoundingBoxLeft,height:m.actualBoundingBoxAscent+m.actualBoundingBoxDescent}
      rankMetrics.set(label,box)
    }else box={left:0,top:67,width:label==='10'?100:65,height:68}
  }
  ctx.transform(w/box.width,0,0,h/box.height,cx-w/2,y)
  ctx.fillStyle=color
  ctx.fillText(label,box.left,box.top)
  ctx.restore()
}
function makeDeck(ctx,rect,text,court){
  function pip(suit,cx,cy,size,color,flip=false){
    const d=flip?-size:size
    suits[suit](ctx,cx-d/2,cy-d/2,d,d,color)
  }
  function corner(rank,suit,color,w,h,mini,visible,reverse,grouped){
    const width=w*(rank===8 ? .221 : rank>=9 ? .181 : .157)
    const x=Math.min(w*.143,visible/2),y=mini?2.5:grouped && !reverse?8:4
    const height=mini?9.6:14.5
    const sw=Math.min(mini?6.5:9.6,visible-2)
    ctx.save()
    if(reverse)ctx.transform(-1,0,0,-1,w,h)
    rankText(ctx,C.faces[rank],x,y,Math.min(width,2*x-2),height,color)
    pip(suit,x,y+height+sw/2+1.5,sw,color)
    ctx.restore()
  }
  // Source rectangles in the 1536 x 1024 court sheet, in J/Q/K/A♠/small/big order.
  const sprites=[
    [133,16,310,476],[624,16,288,476],[1093,16,310,476],
    [94,544,388,456],[552,532,372,481],[1026,532,380,481]
  ]
  function illustration(i,x,y,w,h){
    if(!court)return false
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(court,...sprites[i],x,y,w,h)
    return true
  }
  function center(rank,suit,w,h,color){
    if(rank<9){
      const size=w*(rank<5 ? .178 : rank<7 ? .159 : .15)
      for(const [col,row] of layouts[rank])
        pip(suit,w*(.5+.13*col),row*h,size,color,row>.5)
    }else if(rank===12){
      if(suit!==0 || !illustration(3,.253*w,.303*h,.494*w,.394*h))
        pip(suit,w/2,h/2,w*.39,color)
    }else if(illustration(rank-9,.255*w,.169*h,.49*w,.662*h)){
      pip(suit,w*.319,h*.285,w*.094,color)
      pip(suit,w*.681,h*.715,w*.094,color,true)
    }else{
      rankText(ctx,C.faces[rank],w/2,h*.345,w*.34,h*.31,color)
    }
  }
  function joker(big,w,h,mini,visible,sel){
    const color=big?red:black
    const cx=Math.min(w*.168,visible/2),size=mini?9.4:14
    const top=mini?9:17
    text(big?'大':'小',cx,top,size,color,700)
    text('王',cx,top+size+1,size,color,700)
    if(!illustration(big?5:4,.295*w,.265*h,.648*w,.56*h))
      text('J',w*.61,h*.54,mini?18:30,color,700,'center',true)
    if(!mini && !sel)for(let i=0;i<5;i++)text('JOKER'[i],cx,42+i*7.2,7.5,color,700,'center',true)
  }
  function check(x,y){
    rect(x-6,y-6,12,12,6,'#795018')
    ctx.beginPath();ctx.moveTo(x-3,y);ctx.lineTo(x-1,y+2);ctx.lineTo(x+3.5,y-2.5)
    ctx.strokeStyle='#fffbe9';ctx.lineWidth=1.8;ctx.stroke()
  }
  function badge(cx,cy,mini,wild){
    const w=mini?10.5:15
    rect(cx-w/2,cy-w/2,w,w,mini?4:5,wild?'#bd1933':'#80501a',wild?'#f5a457':'#c79951',.7)
    text(wild?'配':'级',cx,cy+.4,mini?8:11,'#fffaf0',700)
  }
  return function card(id,x,y,w,h,sel,level,mini=false,visible=w,grouped=false){
    const rank=C.value(id),suit=C.suit(id)
    const color=suit===1 || suit===3?red:black
    const radius=mini?3:5
    rect(x-1,y+1,w+1,h+1,radius,'#00151166')
    const stock=!mini && typeof ctx.createLinearGradient==='function'?ctx.createLinearGradient(x,y,x+w*.58,y+h):null
    if(stock){
      stock.addColorStop(0,'#fffefa');stock.addColorStop(.52,'#ffffff');stock.addColorStop(1,'#edeae4')
      rect(x-.5,y+1.8,w,h,radius,'#bdb3a6')
    }
    rect(x,y,w,h,radius,stock||'#fff',sel?'#ffd34a':'#a7aaa9',sel?2.4:.8)
    ctx.save()
    ctx.transform(1,0,0,1,x,y)
    if(rank>12)joker(rank===14,w,h,mini,visible,sel)
    else{
      center(rank,suit,w,h,color)
      corner(rank,suit,color,w,h,mini,visible,false,grouped)
      // A raised neighbouring card can expose a stray upside-down rank at the bottom.
      if(visible>=w*.75)corner(rank,suit,color,w,h,mini,w,true)
      if(rank===level)badge(Math.min(w*.18,visible/2),mini?30:47,mini,C.wild(id,level))
    }
    if(sel && !mini){
      rect(1.6,1.6,w-3.2,h-3.2,radius-1,'#ffc22e22','#ffbd21',1.4)
      check(Math.min(w*.18,visible/2),h-10)
    }
    ctx.restore()
  }
}
module.exports=makeDeck
