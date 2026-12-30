const C=require('./cards')
const F=require('./feel')
const A=require('./arrange')
const tags=new WeakMap()
function groupLabel(ids,level){
  const entry=tags.get(ids)
  if(entry && entry.level===level)return entry.text
  const text=A.label(ids,level)
  tags.set(ids,{level,text})
  return text
}
const T=require('./tribute')
const S=require('./score')
const Themes=require('./themes')
const teams=['青队','朱队']
const names=['松风','白露','青岚','云舟','竹影','明月']
// Team identity is relative to the viewer, regardless of the seat's team colour.
const coral={start:'#ff636b',end:'#ffbd83',edge:'#ff686f',ink:'#430516',pill:'#810927'}
const jade={start:'#4de2bb',end:'#b3ffe1',edge:'#55efc5',ink:'#003932',pill:'#005141'}
const places=['头游','二游','三游','四游','五游','末游']
function turnPrompt(ui){
  const v=ui.v,g=v?.game
  if(!g || ui.preview || v.spectator || v.state!=='playing' || g.done || ui.dealing || ui.disconnected || ui.fast || g.turn!==v.me)return ''
  if(T.pending(g))return g.tribute.phase==='choose'?'轮到你选贡':'轮到你还贡'
  return '轮到你出牌'
}
function paint(ui,ctx,H,image,W=390) {
  const wide=W>H,mid=W/2
  const skin=Themes.get(ui.theme||'ink')
  const {fg:cream,accent:gold,muted,tones,ally,rival}=skin
  const self={label:'自己',fill:gold,ink:skin.surface,edge:gold,body:skin.panel}
  ui.hits=[]
  function hit(x,y,w,h,act,arg) {ui.hits.push({x,y,w,h,act,arg})}
  function rect(x,y,w,h,r,fill,border,width=1) {
    r=Math.min(r,w/2,h/2)
    ctx.beginPath();ctx.moveTo(x+r,y)
    ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r)
    ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath()
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    if(border){ctx.lineWidth=width;ctx.strokeStyle=border;ctx.stroke()}
  }
  function text(s,x,y,size=14,color=cream,weight=500,align='center',serif=false) {
    ctx.font=(weight>=600?'bold':'normal')+' '+size+'px '+(serif?'"Songti SC","STSong",serif':'-apple-system,"PingFang SC","Hiragino Sans GB","Heiti SC",sans-serif')
    ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillStyle=color
    ctx.fillText(String(s),x,y)
  }
  function gradient(y,h,a,b) {
    const g=ctx.createLinearGradient(0,y,0,y+h);g.addColorStop(0,a);g.addColorStop(1,b);return g
  }
  function line(y,x=20,x2=370,color=skin.trim+'66') {rect(x,y,x2-x,1,0,color)}
  function menuIcon(act,x,y) {
    ctx.save();ctx.translate(x,y)
    const green=skin.button,white='#fffaf2'
    if(act==='create'){
      for(const sign of [-1,1]){
        ctx.save();ctx.translate(5*sign,0);ctx.rotate(sign*.19)
        rect(-8,-11,16,23,3,white,'#a85c2b')
        text(sign<0?'♠':'♥',0,1,15,sign<0?green:'#c03a28',700)
        ctx.restore()
      }
    }else if(act==='join'){
      rect(-8,-12,18,25,3,'#b16b31','#61351c')
      rect(-5,-9,12,19,1,'#ffcf83')
      text('➜',-6,1,19,green,700)
    }else if(act==='practice'){
      rect(-15,-8,30,18,8,green)
      rect(-10,-.5,9,3,1,white);rect(-7,-3.5,3,9,1,white)
      rect(4,0,4,4,2,'#ffcb69');rect(8,-4,4,4,2,white)
    }else{
      rect(-8,-6,16,8,3,'#ba8139')
      for(const sign of [-1,1]){
        rect(sign*6-5,-10,10,14,3,green)
        rect(sign*7-7,-3,14,14,7,'#e6b26f',green,1.5)
        rect(sign*7-4,0,8,8,4,green)
        rect(sign*7-2,1,3,3,1.5,white)
      }
    }
    ctx.restore()
  }
  function button(x,y,w,h,label,act,type='plain',arg,sz=16) {
    const bright=type==='gold',red=type==='red',off=type==='off'
    const atHome=!ui.v && ['create','join','practice','watch'].includes(act)
    const soft=atHome && (skin.id==='tea'||skin.id==='spring'||skin.id==='sea') && !bright
    const color=bright?gradient(y,h,skin.primary,skin.end):red?'#b53025':off?skin.panel:soft?skin.surface:skin.button
    const border=bright?skin.end:red?'#f29965':off?skin.trim+'55':skin.trim+'c0'
    const r=Math.min(skin.radius,h/2)
    if(!off)rect(x,y+2.5,w,h,r,'#13142733')
    rect(x,y,w,h,r,color,border,atHome?1.4:1)
    if(skin.ornament && !off)rect(x+3,y+3,w-6,h-6,r-2,null,bright?'#fff5d58a':skin.trim+'75',.8)
    if(skin.angular && !off){
      rect(x+2,y+5,2,h-10,1,bright?'#ffffff':skin.trim)
      rect(x+w-4,y+5,2,h-10,1,bright?'#ffffff':skin.trim)
    }
    const fg=bright?skin.onPrimary:off?muted+'b8':soft?cream:'#ffffff'
    const icon=atHome && (skin.id==='tea'||skin.id==='sea'||skin.id==='spring')
    if(icon)menuIcon(act,x+w/2-label.length*sz/2-6,y+h/2)
    text(label,x+w/2+(icon?18:0),y+h/2+1,sz,fg,700,'center',atHome && skin.serif)
    if(!off)hit(x,y,w,h,act,arg)
  }
  function link(label,x,y,act,color=gold,width=75) {
    text(label,x,y,14,color,550);hit(x-width/2,y-18,width,36,act)
  }
  const card=require('./deck')(ctx,rect,text,ui.court)
  const v=ui.v,preview=ui.preview,me=v?v.me:0
  const g=preview && ui.panel!=='log'?preview.game:v?.game
  const prompt=turnPrompt(ui)
  const bleedTop=ui.bleedTop||0,bleedBottom=ui.bleedBottom||0
  const portraitBase=H-((g?.partner?.hand||g?.hand)?.length<=14?95:183)
  const chat=!!ui.talking && ui.mode==='cloud' && !v?.spectator
  const viewers=ui.watchers?' · 观战 '+ui.watchers:''
  const lobbyInfo=n=>'入座 '+n+'/6 · '+(ui.watchers?ui.watchers+' 人观战':'观战可见六家手牌')
  const speaking=i=>chat && ui.talking.has(i)
  function name(i) {return i===me?'我':(v&&v.seated[i]?(v.names?.[i]||names[i]):names[i])}
  function backdrop(home) {
    const height=H+bleedTop+bleedBottom
    rect(0,-bleedTop,W,height,0,gradient(-bleedTop,height,skin.surface,skin.base))
    if(!image)return
    ctx.save()
    if(!home){
      const s=Math.max(W,height)
      ctx.globalAlpha=skin.light ? .09 : .15
      ctx.drawImage(image,(W-s)/2,(height-s)/2-bleedTop,s,s)
    }else if(wide){
      const w=W*.56,x=skin.left?0:W-w,s=Math.max(w,H)
      ctx.drawImage(image,x+(w-s)/2,(H-s)*.42,s,s)
      const a=skin.left?W*.36:W*.64,b=skin.left?W*.55:W*.45
      const shade=ctx.createLinearGradient(a,0,b,0)
      shade.addColorStop(0,skin.base+'00');shade.addColorStop(1,skin.base)
      rect(skin.left?a:0,0,skin.left?W-a:a,H,0,shade)
    }else{
      const h=H*.62,s=Math.max(W,h+bleedTop)
      ctx.drawImage(image,(W-s)/2,(h+bleedTop-s)*.44-bleedTop,s,s)
      rect(0,h*.69,W,H+bleedBottom-h*.69,0,gradient(h*.69,h*.31,skin.base+'00',skin.base))
    }
    ctx.restore()
  }
  function themePicker(){
    ui.hits=[]
    const cols=wide?4:2,rows=8/cols
    const w=wide?Math.min(W-36,782):366,h=Math.min(H-14,wide?490:690)
    const x=mid-w/2,y=(H-h)/2,gap=wide?12:10
    const cw=(w-gap*(cols-1))/cols,ch=(h-82-gap*(rows-1))/rows
    rect(0,-bleedTop,W,H+bleedTop+bleedBottom,0,skin.base)
    text('切换主题',x+3,y+24,22,cream,750,'left',skin.serif)
    link('返回',x+w-32,y+24,'close',gold,62)
    Themes.all.forEach((item,i)=>{
      const xx=x+(i%cols)*(cw+gap),yy=y+51+Math.floor(i/cols)*(ch+gap)
      const current=item===skin,art=ui.previews?.[i>>2],ah=ch-35
      ctx.save()
      rect(xx,yy,cw,ch,13,item.surface)
      ctx.clip()
      rect(xx,yy,cw,ah,0,item.felt)
      if(art){
        const side=art.width/2,sh=Math.min(side-2,(side-2)*ah/cw)
        ctx.drawImage(art,(i%2)*side+1,((i>>1)%2)*side+(side-sh)*.42,side-2,sh,xx,yy,cw,ah)
      }
      if(current){
        rect(xx+7,yy+6,44,21,10,item.button)
        text('使用中',xx+29,yy+17,11,'#ffffff',700)
      }
      ctx.restore()
      rect(xx,yy,cw,ch,13,null,current?gold:skin.trim+'85',current?3:1)
      text(item.name,xx+12,yy+ch-17,16,item.fg,700,'left')
      ;[item.felt,item.button,item.primary].forEach((c,j)=>rect(xx+cw-53+j*14,yy+ch-23,12,12,6,c,item.surface,1))
      hit(xx,yy,cw,ch,'chooseTheme',item.id)
    })
    const live=v?.state==='playing'
    const tip=live?(prompt||'对局进行中')+' · '+ui.seconds+' 秒  ·  切换不暂停计时':'点选即可更换，仅本机生效'
    text(tip,mid,y+h-12,13,live?gold:muted,600)
  }
  function wordmark(x,y,size){
    const color=skin.title
    ctx.save()
    if(skin.angular)ctx.transform(1,0,-.15,1,.15*y,0)
    if(skin.id==='panda'){
      ctx.shadowColor='#b98b39';ctx.shadowBlur=2;ctx.shadowOffsetY=3
    }
    text('六人掼蛋',x,y,size,color,850,'center',skin.serif)
    ctx.restore()
    const by=y-size*.79
    text('云 鹤 牌 社',x,by,14,gold,700,'center',skin.serif)
    for(const sign of [-1,1]){
      const start=x+sign*58
      line(by,start+(sign<0?-39:0),start+(sign>0?39:0),skin.trim)
      ctx.save();ctx.translate(start,by);ctx.rotate(Math.PI/4)
      rect(-2.5,-2.5,5,5,.5,skin.trim);ctx.restore()
    }
  }
  function home(){
    const x=wide?W*(skin.left ? .743 : .257):mid
    const width=wide?Math.min(382,W*.461):346
    const left=x-width/2,gap=11,bw=(width-gap)/2
    const y=wide?H/2:Math.min(H-160,H*.74)
    const height=wide?Math.min(59,H*.128):51
    const resume=ui.saved && !ui.saved.result?.cleared
    const titleSize=wide?Math.min(62,W*.074,H*.135):46
    const top=wide?y-height*.37:y-14
    wordmark(x,top-titleSize*.94,titleSize)
    if(ui.online){
      button(left,top,bw,height,'创建房间','create','gold',null,19)
      button(x+gap/2,top,bw,height,'加入房间','join','plain',null,19)
      button(left,top+height+gap,bw,height,resume?'继续练习':'单机练习','practice','plain',null,18)
      button(x+gap/2,top+height+gap,bw,height,'观战','watch','plain',null,18)
    }else{
      button(left,top,width,height,resume?'继续练习':'开始练习','practice','gold',null,19)
      text('单机对局  ·  和五位电脑牌友一起玩',x,top+height+30,15,muted)
    }
    const links=[['玩法规则','rules'],['计分说明','score']]
    if(resume)links.push(['重新发牌','reset'])
    if(ui.code && ui.online)links.push(['返回好友房','resume'])
    const ly=top+height*2+gap+26,step=width/links.length
    links.forEach(([title,act],i)=>{
      if(i)rect(left+step*i,ly-6,1,12,0,skin.trim)
      link(title,left+step*(i+.5),ly,act,muted,Math.min(88,step-2))
    })
    const right=skin.left && wide?20:W-134
    rect(right,15,114,34,17,skin.surface,skin.trim,1.2)
    ;[skin.button,skin.felt,skin.end].forEach((c,j)=>rect(right+11+j*9,26,13,13,7,c,skin.surface))
    text('切换主题',right+77,32,14,cream,650)
    hit(right,12,114,40,'themes')
  }
  function wideLobby(){
    const n=v.seated.filter(Boolean).length,left=W*.224,right=W*.714
    const y=H/2+18
    text('房 间 号',left,y-112,15,muted)
    text(v.code.split('').join(' '),left,y-71,32,gold,700)
    button(left-99,y-35,198,41,'显示邀请二维码','copy','plain',null,15)
    text(lobbyInfo(n),left,y+37,14,muted)
    if(me===v.host)button(left-134,y+66,268,51,ui.starting?'正在发牌…':n===6?'六人到齐 · 开始对局':'补 '+(6-n)+' 位电脑 · 开始对局','start','gold')
    else text('等待房主开局',left,y+93,17,gold)
    for(let t=0;t<2;t++){
      const x=right+(t?94:-94)
      text(teams[t]+(me%2===t?' · 我方':' · 对手'),x,y-106,18,tones[t],700)
      for(let j=0;j<3;j++){
        const i=2*j+t,top=y-75+j*62
        rect(x-87,top,174,51,10,i===me?skin.felt:skin.panel,speaking(i)?'#59ffc3':i===me?gold:skin.trim+'79',speaking(i)?3:1)
        if(!v.seated[i])hit(x-87,top,174,51,'seat',i)
        text((i+1)+'号',x-65,top+26,13,tones[t],700)
        text(v.seated[i]?name(i)+(v.host===i?' · 房主':''):'空座 · 可选',x+18,top+26,14,v.seated[i]?cream:muted)
      }
    }
  }
  function wideResult(a){
    const x=W*.247,y=H/2+21,r=W*.741
    text(a.winner<0?'平局':teams[a.winner]+(a.cleared?'通关':'胜出'),x,y-95,30,gold,700,'center',true)
    text('青队  '+a.scores[0]+'   ∶   '+a.scores[1]+'  朱队',x,y-45,20,cream,650)
    const outcome=a.change===0?'未过关，保留 A':'升 '+a.up+' 级'
    text(a.winner<0?'双方不升级，打头游队原级 '+C.faces[a.next]:a.cleared?'打 A 获胜，比赛结束':'分差 '+a.gap+' · '+outcome,x,y-2,15,gold)
    if(!a.cleared && a.winner>=0)text('下局打 '+C.faces[a.next],x,y+27,15,cream)
    if(me===v.host)button(x-124,y+64,248,48,a.cleared?'再开一场':'下一局','next','gold')
    else text('等待房主开始下一局',x,y+87,17,gold)
    g.finish.forEach((i,j)=>{
      const b=y-139+j*47
      rect(r-165,b,330,41,10,i===me?skin.felt:skin.panel,i===me?gold:null)
      text(places[j],r-133,b+21,14,cream,600)
      text(name(i),r-46,b+21,14,tones[i%2],700)
      text(teams[i%2]+' · '+side(i).label,r+47,b+21,13,side(i).edge,650)
      text('+'+S.points[j]+' 分',r+115,b+21,16,gold,600)
    })
  }
  function widePanel(title,lines){
    const w=Math.min(764,W-30),x=mid-w/2
    const rows=Math.ceil(lines.length/2),h=Math.max(210,rows*28+121),y=(H-h)/2
    rect(x,y,w,h,20,skin.surface,skin.trim)
    text(title,mid,y+29,21,gold,700,'center',true)
    if(lines.length>1)rect(mid,y+52,1,h-126,0,'#9dcab641')
    lines.forEach((s,i)=>text(s,x+18+(i>=rows?w/2:0),y+65+i%rows*28,14,cream,500,'left'))
    const by=y+h-57
    button(mid-184,by,174,42,ui.panel==='rules'?'计分与进贡':'玩法规则',ui.panel==='rules'?'score':'rules')
    button(mid+10,by,174,42,'知道了','close','gold')
  }
  function header(title) {
    link('退出',chat&&!wide?30:42,26,'exitMenu',cream,chat&&!wide?56:75)
    text(title,chat&&!wide?212:mid,26,chat&&!wide?15:17,cream,650)
    if(v.state==='waiting')link('主题',W-98,26,'themes',gold,54)
    else if(v.spectator)link('主题',wide?W-157:95,26,'themes',gold,wide?54:42)
    if(v.state==='finished' || (v.spectator && g))link('牌谱',W-98,26,'log',gold,54)
    link('规则',W-39,26,'rules',gold,54)
    line(51,20,W-20)
  }
  function lobby() {
    header('好友房')
    if(wide)return wideLobby()
    text('房 间 号',195,H*.15,14,muted)
    text(v.code.split('').join(' '),195,H*.15+40,36,gold,700)
    link('显示邀请二维码',195,H*.15+82,'copy',gold,158)
    const n=v.seated.filter(Boolean).length
    for(let t=0;t<2;t++) {
      const x=24+t*178
      text(teams[t]+(me%2===t?' · 我方':' · 对手'),x+82,H*.37,18,tones[t],700)
      for(let j=0;j<3;j++){
        const i=j*2+t,y=H*.37+24+j*60
        rect(x,y,164,48,10,skin.panel,speaking(i)?'#59ffc3':skin.trim+'85',speaking(i)?3:1)
        if(!v.seated[i])hit(x,y,164,48,'seat',i)
        text((i+1)+'号',x+24,y+24,13,tones[t],600)
        text(v.seated[i]?name(i)+(v.host===i?' · 房主':'') : '空座 · 可选',x+98,y+24,13,v.seated[i]?cream:muted)
      }
    }
    text(lobbyInfo(n),195,H-125,14,muted)
    if(me===v.host)button(32,H-99,326,50,ui.starting?'正在发牌…':n===6?'六人到齐 · 开始对局':'补 '+(6-n)+' 位电脑 · 开始对局','start','gold')
    else text('等待房主开局',195,H-70,18,gold)
  }
  function paper(id,x,y,angle,scale,selected,level,visible,grouped,lift=false){
    ctx.save()
    // Pivot around the visible corner so overlapped ranks stay legible.
    const cs=Math.cos(angle)*scale,sn=Math.sin(angle)*scale
    ctx.transform(cs,sn,-sn,cs,x+9-9*cs+8*sn,y+8-9*sn-8*cs)
    if(lift){
      ctx.shadowBlur=11;ctx.shadowOffsetY=6;ctx.shadowColor='#07180ea6'
      rect(1,1,54,82,5,'#fdfaf3')
      ctx.shadowBlur=0;ctx.shadowOffsetY=0
    }
    card(id,0,0,56,84,selected,level,false,visible,grouped)
    ctx.restore()
  }
  function lifted(d,level){
    const n=d.ids.length,gap=Math.min(31,(W-86)/Math.max(1,n-1))
    const w=56+(n-1)*gap
    const x=Math.min(W-w-10,Math.max(10,d.x-w/2)),y=Math.max(16,Math.min(H-98,d.y-80))
    const ids=ui.layout.order.filter(c=>d.ids.includes(c))
    ids.forEach((id,i)=>{
      const f=n===1?0:(2*i/(n-1)-1)
      const a=x+i*gap,b=y+f*f*4
      paper(id,a,b,f*.072+Math.max(-.075,Math.min(.075,d.dx*.00048)),1.055,false,level,i===n-1?56:gap,false,true)
      ui.positions[id]={x:a,y:b}
    })
    if(d.toss){
      const color=d.armed?(d.ally?'#ff9773':'#8affc4'):'#ffe1a0'
      rect(18,d.boundary-3,W-36,3,1,color)
      const msg=d.armed?(d.ally?'松手压队友':'松手出牌')+' · '+n+' 张':d.reason
      const noteY=d.boundary+7
      rect(mid-111,noteY,222,32,16,'#102b28',color,1.6)
      text(msg,mid,noteY+17,16,color,700)
    }
    if(d.merge){
      const line='松手合组 · '+d.merge.kind
      rect(mid-107,y-35,214,30,15,'#10342d','#ffe099')
      text(line,mid,y-20,15,'#ffe099',700)
    }
  }
  function hand(own,base,level,readonly=false) {
    ui.positions={}
    const layout=preview?preview.layout:ui.layout
    const groups=layout?.groups||[]
    const locked=new Set(layout?A.lockedGroups(layout):[])
    const palette=['#145f56','#984335','#38567e','#644572','#78541f','#1c556e']
    const width=56
    const index=own.map(id=>groups.findIndex(ids=>ids.includes(id)))
    // Prefer a group boundary between the two rows without making the cards too narrow.
    let split=own.length
    if(!wide && own.length>14){
      split=Math.ceil(own.length/2)
      for(let j=own.length-14;j<=14;j++){
        if(index[j]===-1 || index[j]!==index[j-1]){
          if((index[split]>=0 && index[split]===index[split-1]) ||
            Math.abs(2*j-own.length)<Math.abs(2*split-own.length))split=j
        }
      }
    }
    const rows=wide || own.length<=14?[own]:[own.slice(0,split),own.slice(split)]
    rows.forEach((row,idx)=>{
      const keys=idx?index.slice(split):index.slice(0,split)
      const gaps=keys.map((k,i)=>i>0 && k!==keys[i-1]?(ui.feel?.mode==='fast'?4:7):0)
      const space=gaps.reduce((a,b)=>a+b,0)
      const gap=Math.min(width+3,(W-width-20-space)/Math.max(1,row.length-1))
      let x=(W-width-(row.length-1)*gap-space)/2
      const y=wide?base:base+idx*88
      const strips=[],d=readonly?null:ui.dragging
      const fan=ui.feel?.mode==='fast' || !layout?0:(ui.feel?.mode==='full'?1.3:1)
      const rise=fan*(rows.length>1?2.5:row.length>16?6:row.length>7?8:10)
      const removed=row.filter(c=>d?.ids.includes(c)).length
      const room=ui.drop?.y===y && !d?.merge?Math.min(34,Math.max(18,gap*.95)):0
      const shrink=Math.min(gap*.67,60/Math.max(1,removed))
      const delta=(removed*shrink-room)/Math.max(1,row.length)
      let shift=0
      const sweep=row.indexOf(ui.brush)
      row.forEach((c,j)=>{
        x+=gaps[j]
        const selected=(!preview || preview.tribute) && ui.chosen.includes(c),b=y-(selected?13:0)
        const visible=j===row.length-1?width:Math.min(width,gap)
        const k=keys[j],slot=own.indexOf(c)
        if(!readonly){
          hit(x,b,width,84,'card',c)
          Object.assign(ui.hits[ui.hits.length-1],{row:y,visible})
        }
        if(d?.ids.includes(c)){
          shift+=delta-shrink;x+=gap;return
        }
        const f=row.length<=1?0:j*2/(row.length-1)-1
        const peek=sweep<0?0:Math.sign(j-sweep)*Math.min(5,j*2,(row.length-j-1)*2)
        const spread=room && slot>=ui.drop.slot?room:0
        let left=Math.max(5,Math.min(W-width-5,x+shift+spread+peek))
        let top=b-rise*(1-f*f)-(ui.brush===c?5:0)
        let angle=fan*f*(rows.length>1?.022:row.length>16?.036:row.length>7?.055:.086)
        const prev=ui.glide?.from[c]
        if(prev){
          const t=ui.glide.progress,e=1-(1-t)**3
          left=prev.x+(left-prev.x)*e
          top=prev.y+(top-prev.y)*e-Math.sin(t*Math.PI)*Math.min(23,Math.abs(prev.x-x)*.05)
          angle+=(prev.x-x)*.00012*(1-e)
        }
        // Use the animated corner as a tap target. A drag freezes the original
        // row geometry instead so its own insertion gap cannot chase the finger.
        if(!readonly && !d && ui.glide)Object.assign(ui.hits.at(-1),{x:left,y:top})
        ui.positions[c]={x:left,y:top}
        paper(c,left,top,angle,1,selected,level,visible,k>=0)
        if(d?.merge?.target.includes(c))rect(left,top,visible,84,4,'#ffe2783d','#ffb11a',2)
        if(k>=0 && (!ui.glide || ui.glide.progress>.85) && !d){
          const last=strips.at(-1)
          if(last && last.k===k && last.raised===selected){
            last.w=left+visible-last.x;last.y=Math.min(last.y,top)
          }else strips.push({k,x:left,y:top,w:visible,raised:selected})
        }
        shift+=delta
        x+=gap
      })
      for(const s of strips){
        const pinned=locked.has(groups[s.k])
        const color=pinned?'#ffd778':palette[s.k%palette.length]
        const label=groupLabel(groups[s.k],level)
        const size=Math.min(11,Math.floor((s.w-(pinned?17:5))/label.length))
        if(size>=9 || pinned){
          rect(s.x+1,s.y-8,s.w-2,14,5,color,pinned?'#925719':'#fff4d9',.8)
          if(pinned){
            const px=size>=9?s.x+9:s.x+s.w/2
            rect(px-2.6,s.y-6,5.2,6,2.5,null,'#633300',1.3)
            rect(px-4.5,s.y-2,9,6,1.5,'#633300')
          }
          if(size>=9)text(label,s.x+s.w/2+(pinned?6:0),s.y-1,size,pinned?'#4f2a00':'#fffdf1',700)
        }else rect(s.x+1,s.y-3,s.w-2,7,3,color,'#fff4d9',.7)
        if(!readonly)hit(s.x,s.y-10,s.w,17,'pickGroup',s.k)
      }
    })
    if(ui.drop && !ui.dragging?.merge){
      const {x,y}=ui.drop
      rect(x-1,y-5,2,77,1,'#ffad36','#442906')
      rect(x-4,y-9,8,5,3,'#ffcf6b')
    }
    if(ui.dragging && !readonly)lifted(ui.dragging,level)
  }
  function side(i){
    if(v.spectator)return {...(i%2?rival:ally),label:teams[i%2]}
    return i===me?self:i%2===me%2?ally:rival
  }
  function nickname(i,x,y,width,maxSize,color){
    const label=name(i)
    const size=Math.min(maxSize,width/Array.from(label).length)
    ctx.font='800 '+size+'px -apple-system,"PingFang SC","Hiragino Sans GB","Heiti SC",sans-serif'
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color
    ctx.fillText(label,x,y,width)
  }
  function litFrame(x,y,w,h,palette){
    const fill=ctx.createLinearGradient(x,y,x+w,y+h)
    fill.addColorStop(0,palette.start);fill.addColorStop(1,palette.end)
    ctx.save()
    ctx.shadowBlur=10;ctx.shadowColor=palette.edge
    rect(x,y,w,h,12,fill,palette.edge,2)
    ctx.restore()
    rect(x+1.5,y+1.5,w-3,h-3,10,null,'#fff6e4',1)
  }
  // Shield with a check, or crossed swords. Canvas paths stay legible without emoji fonts.
  function insignia(role,x,y,size){
    if(role===self)return
    ctx.save()
    ctx.transform(size/20,0,0,size/20,x-size/2,y-size/2)
    ctx.fillStyle=role.ink
    ctx.beginPath()
    if(role===ally){
      ctx.moveTo(10,0);ctx.lineTo(19,3);ctx.lineTo(19,9)
      ctx.quadraticCurveTo(18,16,10,20);ctx.quadraticCurveTo(2,16,1,9)
      ctx.lineTo(1,3);ctx.closePath();ctx.fill()
      ctx.beginPath();ctx.moveTo(5.5,9);ctx.lineTo(9,12.5);ctx.lineTo(15,6)
      ctx.strokeStyle=role.fill;ctx.lineWidth=2.4;ctx.stroke()
    }else{
      for(const d of [1,-1]){
        ctx.beginPath()
        const point=(x,y)=>ctx.lineTo(d===1?x:20-x,y)
        ctx.moveTo(d===1?0:20,0)
        point(5,1);point(14,11);point(16,9);point(18,11);point(16,13)
        point(20,17);point(17,20);point(13,16);point(11,18);point(9,16)
        point(11,14);point(1,5);ctx.closePath();ctx.fill()
      }
    }
    ctx.restore()
  }
  function sideBadge(role,x,y,w,h,stack=false){
    const radius=role===rival?4:stack?10:h/2
    rect(x-w/2,y-h/2,w,h,radius,role.fill,role===rival?role.edge:null,1)
    if(role===self)return text(role.label,x,y,14,role.ink,700)
    insignia(role,stack?x:x-16,stack?y-7:y,stack?15:14)
    text(role.label,stack?x:x+8,stack?y+8:y+.5,stack?12:14,role.ink,750)
  }
  function playButton(x,y,w,h){
    const n=ui.chosen.length
    const warn=n && g.top && side(g.top.seat)===ally && C.identify(ui.chosen,g.level,g.top)
    const label=warn?'压队友 · '+n+' 张':'出牌'+(n?'  '+n:'')
    button(x,y,w,h,label,'play',!n?'off':warn?'red':'gold')
  }
  function turnBanner(){
    const urgent=ui.seconds<=10,flash=ui.turnPulse||0
    const y=wide?H-183:portraitBase-167
    const edge=urgent?'#ff7964':skin.light?skin.accent:skin.angular?skin.trim:'#ffdc73'
    const fg=urgent?'#fffaf2':skin.angular?skin.onPrimary:'#39220e'
    const bg=urgent?gradient(y-16,32,'#ea452a','#ae1917'):skin.angular?gradient(y-16,32,skin.primary,skin.end):gradient(y-16,32,'#fff0aa','#ffbd3c')
    ctx.save()
    ctx.shadowColor=edge
    ctx.shadowBlur=5+flash*15
    rect(mid-108,y-16,216,32,16,bg,urgent?'#ffd0b6':'#fff3bd',1.3)
    ctx.restore()
    const label=ui.seconds?prompt:'时间到'
    text(label,mid-34,y,18,fg,750)
    rect(mid+29,y-12,73,24,12,urgent?'#7f1117':'#473016')
    text(ui.seconds?ui.seconds+' 秒':'超时',mid+65,y,16,'#fff9e9',700)
    if(skin.angular && ui.seconds){
      const fraction=Math.min(1,ui.seconds*1000/(v.turnMs||60000))
      rect(mid-94,y+15,188*fraction,3,1,edge)
    }
    // Inward chevrons brighten twice. The words and time never blink out.
    ctx.save()
    ctx.lineWidth=3;ctx.strokeStyle=edge;ctx.lineJoin='round'
    for(const sign of [-1,1])for(let k=0;k<2;k++){
      const x=mid+sign*(122+10*k-flash*5)
      ctx.globalAlpha=(k ? .36 : .72)+flash*.28
      ctx.beginPath();ctx.moveTo(x+sign*6,y-7);ctx.lineTo(x,y)
      ctx.lineTo(x+sign*6,y+7);ctx.stroke()
    }
    ctx.restore()
  }
  const hasDelay=ui.mode==='cloud' && (ui.disconnected || Number.isFinite(ui.latency))
  function latency(x,y){
    if(!hasDelay)return
    const ms=ui.latency,offline=ui.disconnected
    const dot=offline?'#a8adb3':ms<200?'#49e9a1':ms<=500?'#ffca4c':'#ff644d'
    const label=offline?'重连中':ms>9999?'9999+ ms':ms+' ms'
    rect(x-36,y-9,72,18,9,skin.surface,skin.trim+'90')
    rect(x-30,y-3.5,7,7,3.5,dot,'#293c46',.7)
    text(label,x+5,y+.5,11,cream,650)
  }
  function signal(i,x,y){
    if(ui.mode!=='cloud' || !v.seated[i])return
    let n=ui.signals?.[i]
    if(i===me && hasDelay)n=ui.disconnected?0:ui.latency<200?1:ui.latency<=500?2:3
    if(n==null)return
    const colors=['#9da7ac','#49e9a1','#ffca4c','#ff644d','#99a4aa']
    rect(x-5,y-5,10,10,5,colors[n],'#05221d',1.5)
  }
  function clockBadge(x,y,w,h){
    const self=g.turn===me,managed=ui.signals?.[g.turn]===4
    const auto=!v.seated[g.turn] || (self && ui.fast) || managed
    const urgent=!auto && ui.seconds<=5
    const label=auto?(self || managed?'托管中':'思考中'):ui.seconds?ui.seconds+' 秒':'超时'
    rect(x-w/2,y-h/2,w,h,h/2,urgent?'#bc3723':gold)
    text(label,x,y,self?14:12,urgent?'#fff':skin.surface,750)
    if(!auto && ui.seconds){
      const fraction=Math.min(1,ui.seconds*1000/(v.turnMs||60000))
      rect(x-w*.38,y+h/2-3,w*.76*fraction,2,1,urgent?'#ffe2bc':'#946017')
    }
  }
  function myStatus(x,y){
    if(ui.disconnected)return text('重连中',x,y,12,gold,700)
    if(prompt)return
    if(g.turn===me)return clockBadge(x,y,78,20)
    const fin=g.finish.indexOf(me)
    const status=fin>=0?places[fin]:g.top && g.top.seat===me?'我已出牌':
      g.last[me]==='过'?'我已过牌':'等待出牌'
    text(status,x,y,12,cream,600)
  }
  function remaining(n){
    return n>0 && n<=10 ? n+(wide?'张':' 张') : ''
  }
  function myTeam(){
    const count=remaining(g.hand.length)
    return teams[me%2]+(count?' · '+count:'')
  }
  // Only completed transfers are public. The recipient keeps the marker
  // throughout the deal, even if that card has already been played.
  function received(i){
    const t=g.tribute
    if(!t || ui.dealing || (t.phase!=='return' && t.phase!=='done'))return
    for(const a of t.offers){
      if(a.to===i)return a.card
      if(a.from===i)return a.returnCard
    }
  }
  function receipt(id,x,y,small=false){
    const rank=C.value(id),suit=C.suit(id)
    const label=rank>=13?C.faces[rank]+'王':C.suits[suit]+C.faces[rank]
    const red=rank===14 || (rank<13 && (suit===1 || suit===3))
    const w=small?32:34,h=small?18:22
    rect(x-w/2,y-h/2+1,w,h,5,'#00181580')
    rect(x-w/2,y-h/2,w,h,5,'#fff9e9','#d9b977')
    text(label,x,y+.5,(small?14:16)-(rank>=13 || rank===8?2:0),red?'#b52431':'#152232',750)
  }
  function seatReceipt(i,x,y,status){
    const id=received(i)
    if(id==null)return
    const seat=(i-me+6)%6,outer=seat===1 || seat===5
    if(wide){
      if(outer)receipt(id,x,y+39)
      else receipt(id,x+(x<mid?-93:93),y)
    }else{
      receipt(id,x,outer?y-51:y+(status?76:55))
    }
  }
  function myLabel(x,y,fg){
    const id=received(me)
    if(id==null)return text(myTeam(),x,y,13,fg,700)
    const count=remaining(g.hand.length).replace(' ','')
    text(teams[me%2]+count,x-18,y,count?12:13,fg,700)
    receipt(id,x+28,y,true)
  }
  function showMyInfo(x,y){
    if(prompt && !trace[me])return myLabel(x,y,tones[me%2])
    if(g.top?.seat===me){
      litFrame(x-47,y-22,94,44,jade)
      myLabel(x,y-10,jade.ink)
      const rank=g.finish.indexOf(me)
      text(rank>=0?places[rank]:'我已出牌',x,y+9,13,jade.ink,700)
    }else{
      myLabel(x,y-10,tones[me%2])
      if(trace[me])trail(me,x,y+10,80)
      else myStatus(x,y+10)
    }
  }
  function tableSeat(i,x,y){
    const role=side(i),active=ui.dealing?g.drawFirst===i:g.turn===i,owner=g.top?.seat===i
    const palette=role===rival?coral:jade
    const fin=g.finish.indexOf(i),a=ui.motion?.seat===i?ui.motion:null
    const count=fin>=0?places[fin]:remaining(g.counts[i])
    const managed=ui.mode==='cloud' && ui.signals?.[i]===4 && v.seated[i]
    const passed=a?.pass || g.last[i]==='过' || trace[i]?.ids.length===0
    const prior=trace[i]?.ids.length && !owner && (wide || !active && !managed)
    const bw=wide?150:66,bh=wide?48:owner?98:76,top=y-(wide?24:36)
    if(g.partner && i%2===me%2 && g.counts[i])hit(x-bw/2,top,bw,bh,'follow',i)
    if(a){
      const d=2+5*a.progress
      ctx.save();ctx.globalAlpha=1-a.progress
      rect(x-bw/2-d,top-d,bw+2*d,bh+2*d,11+d,null,role.edge,2)
      ctx.restore()
    }
    if(owner)litFrame(x-bw/2,top,bw,bh,palette)
    else rect(x-bw/2,top,bw,bh,Math.min(skin.radius,16),role.body,active?gold:role.edge+'a8',active?2.5:1.2)
    if(speaking(i))rect(x-bw/2+2,top+2,bw-4,bh-4,9,null,'#59ffc3',1.5)
    const fg=owner?palette.ink:cream
    const statusX=wide?x+49:x,statusY=wide?y+(count?10:0):y+50
    if(wide){
      if(skin.id==='panda'){
        rect(x-71,y-20,38,40,12,role.fill)
        text(['🐼','🐶','🐱','🐻','🦊','🐰'][i],x-52,y-6,21,role.ink)
        text(role.label,x-52,y+12,12,role.ink,700)
      }else sideBadge(role,x-52,y,34,35,true)
      nickname(i,x-3,y+(prior?-7:1),58,prior?23:30,fg)
      if(prior)trail(i,x-4,y+13,active||managed?51:62)
      if(count)text(count,statusX,y+(active||owner||passed||managed||prior?-10:0),13,active?gold:fg,700)
    }else{
      if(skin.id==='panda'){
        rect(x-28,y-33,56,19,9,role.fill)
        text(['🐼','🐶','🐱','🐻','🦊','🐰'][i],x-16,y-23,16,role.ink)
        text(role.label,x+9,y-23,13,role.ink,700)
      }else sideBadge(role,x,y-23,56,19)
      nickname(i,x,y+(count || (active && ui.dealing)?3:12),58,26,fg)
      if(count)text(count,x,y+28,14,active?gold:fg,700)
    }
    if(active && ui.dealing)text('先摸',statusX,wide?y:y+28,13,gold,700)
    else if(active)clockBadge(statusX,statusY,wide?44:54,19)
    else if(owner){
      const w=wide?40:54
      rect(statusX-w/2,statusY-8.5,w,17,7,palette.pill)
      text('已出牌',statusX,statusY+.5,wide?11:12,'#fffaf0',700)
    }else if(passed)text('过牌',statusX,statusY,12,muted,650)
    else if(managed && !ui.dealing)text('托管中',statusX,statusY,12,gold,650)
    if(!wide && prior)trail(i,x,y+49,60)
    signal(i,x+bw/2-5,top+4)
    seatReceipt(i,x,y,active || owner || passed || managed || prior)
  }
  function wideBoard(online){
    const bottom=H-163
    link('退出',39,19,'exitMenu',cream,68)
    const stacked=chat && hasDelay
    text((online?'房 '+v.code:'单机练习')+' · 第'+v.round+'局'+viewers,74,stacked?10:19,viewers?12:14,cream,600,'left')
    if(hasDelay)latency(stacked?112:W-172,stacked?28:19)
    text('青队 '+C.faces[v.levels[0]],mid-87,19,14,tones[0],650)
    text('打 '+C.faces[g.level]+' · ♥'+C.faces[g.level]+' 配',mid,19,14,gold,650)
    text('朱队 '+C.faces[v.levels[1]],mid+87,19,14,tones[1],650)
    link('牌谱',W-104,19,'log',gold,54);link('规则',W-40,19,'rules',gold,54)
    rect(10,38,W-20,bottom-38,skin.angular?6:23,skin.felt+'e6',skin.trim,skin.light?2.5:1)
    rect(15,43,W-30,bottom-48,skin.angular?4:19,null,skin.trim+'68')
  }
  function arrangeButtons(x,y,h){
    const end=wide?Math.min(W-332,x+291):385
    const gap=6,available=end-x
    const layout=ui.layout,chosen=ui.chosen
    const current=layout.groups.find(ids=>ids.length===chosen.length && ids.every(id=>chosen.includes(id)))
    const locked=current && A.lockedGroups(layout).includes(current)
    const items=[]
    function add(name,act,w,type='plain'){items.push({name,act,w,type})}
    if(!chosen.length){
      if(g.hand.length>=5)add('花','flush',38)
      add('智能理牌','arrange',74)
      add('设置','sorting',44)
    }else{
      if(current){
        add('拆组','ungroup',51)
        add(locked?'解锁':'锁定','lock',51,locked?'plain':'gold')
      }else if(chosen.length>=2){
        const merge=layout.groups.some(ids=>ids.every(id=>chosen.includes(id)))
        add(merge?'合并':'成组','group',71,'gold')
      }
      add(chosen.length===1?'取消选牌':'取消','clear',chosen.length===1?81:50)
    }
    add('撤销','undo',44,ui.undo?.length?'plain':'off')
    add('托管','auto',40)
    const factor=Math.min(1,(available-gap*(items.length-1))/items.reduce((n,i)=>n+i.w,0))
    for(const {name,act,w,type} of items){
      const width=Math.floor(w*factor)
      if(act==='auto')link(name,x+width/2,y+h/2,act,muted,width)
      else button(x,y,width,h,name,act,type,null,act==='flush'?17:width<48?13:14)
      if(act==='flush' && ui.prefs?.badge!==false){
        const count=A.flushPlan(layout,g.level).main.length
        if(count){
          rect(x+width-15,y-3,16,16,8,'#b52f3c','#fff4dd',1)
          text(count,x+width-7,y+5.5,11,'#fff',750)
        }
      }
      x+=width+gap
    }
  }
  function toolSheet(title,h){
    ui.hits=[]
    rect(0,0,W,H,0,'#06131ed1')
    hit(0,0,W,H,'dismissTools')
    const x=mid-180,y=Math.max(6,Math.min((H-h)/2,(wide?H-92:portraitBase-16)-h))
    rect(x,y,360,h,18,skin.surface,skin.trim,1.5)
    hit(x,y,360,h,'sheet')
    text(title,x+16,y+25,19,cream,700,'left',true)
    link('关闭',x+324,y+25,'close',gold,58)
    return {x,y}
  }
  function feelSheet(){
    const {x,y}=toolSheet('牌感设置',346)
    const f=ui.feel
    const tips=['直排 · 快速落牌','轻弧 · 自然收牌','扇形 · 加强反馈']
    Object.entries(F.presets).forEach(([id,name],i)=>{
      const a=x+13+i*113,b=y+48,active=id===f.mode
      rect(a,b,107,54,10,active?skin.button:skin.panel,active?gold:skin.trim+'77',active?2:1)
      text((active?'✓ ':'')+name,a+53,b+17,16,active?'#fff':cream,700)
      text(tips[i],a+53,b+37,11,active?'#fff':muted)
      hit(a,b,107,54,'feelMode',id)
    })
    const items=[['swipe','上滑甩牌','已选牌越线松手，拉回取消'],['combine','拖动合组','在目标牌中央停留片刻'],
      ['sound','纸牌音效','抽牌、理牌、落桌和提醒'],['speech','人声报牌','使用设备本地普通话语音'],['haptic','触觉反馈','需设备支持震动']]
    items.forEach(([key,label,tip],i)=>{
      const b=y+128+42*i,on=f[key]
      text(label,x+17,b,15,cream,650,'left')
      text(tip,x+92,b,12,muted,500,'left')
      rect(x+297,b-11,44,22,11,on?'#118161':'#737d83')
      rect(x+(on?322:300),b-8,16,16,8,'#fff')
      hit(x+12,b-19,336,38,'feelOption',key)
      if(i<4)line(b+21,x+16,x+344)
    })
    text(ui.voiceMissing?'未检测到本地普通话语音，可继续使用音效':'拖动分组标签只换位  ·  设置自动保存',mid,y+327,12,muted)
  }
  function sortingSheet(){
    const {x,y}=toolSheet('理牌偏好',338)
    button(x+172,y+9,106,32,'牌感设置 ›','feel','plain',null,14)
    const prefs=ui.prefs
    const descriptions=['兼顾炸弹和手数','先用配牌补炸','尝试减少出牌次数','配牌单独留在手里']
    Object.entries(A.modes).forEach(([key,name],i)=>{
      const a=x+14+i%2*170,b=y+48+Math.floor(i/2)*55,active=key===prefs.mode
      rect(a,b,162,49,10,active?skin.button:skin.panel,active?gold:skin.trim+'66',active?2:1)
      text((active?'✓  ':'')+name,a+81,b+15,15,active?'#ffffff':cream,700)
      text(descriptions[i],a+81,b+34,12,active?'#ffffff':muted)
      hit(a,b,162,49,'mode',key)
    })
    ;[['deal','发牌、贡还结束后自动理牌'],['badge','显示可同时组成的同花顺套数'],['lock','手动成组时自动锁定']].forEach(([key,label],i)=>{
      const b=y+175+i*35,on=prefs[key]
      text(label,x+18,b,14,cream,550,'left')
      rect(x+298,b-11,43,22,11,on?'#13805f':'#727b83')
      rect(x+(on?321:301),b-8,16,16,8,'#fff')
      hit(x+14,b-16,332,32,'preference',key)
    })
    line(y+265,x+14,x+346)
    button(x+14,y+279,134,43,'按点数重排','byRank','plain',null,15)
    button(x+158,y+279,188,43,'按此偏好理牌','arrange','gold',null,15)
  }
  function flowerSheet(){
    const plan=A.flushPlan(ui.layout,g.level),main=ui.safeRuns?plan.safe:plan.main,other=plan.other
    const list=ui.alt?other:main
    const pages=Math.ceil(list.length/3),page=ui.page
    const h=148+Math.min(3,list.length)*47+(pages>1?34:0)
    const {x,y}=toolSheet('同花顺 · '+(ui.safeRuns?'保炸 ':'最多 ')+main.length+' 套',h)
    if(!ui.alt && plan.main.some(m=>m.bomb) && plan.safe.length)
      button(x+193,y+10,90,30,ui.safeRuns?'看全部':'保炸 '+plan.safe.length+' 套','safeRuns','plain',null,13)
    text(ui.alt?'备选方案可能共用手牌，点一套选中':'以下各套可同时成组，已排除锁定牌',x+16,y+54,13,muted,500,'left')
    list.slice(page*3,page*3+3).forEach((m,i)=>{
      const b=y+71+i*47
      rect(x+14,b,332,42,9,skin.panel,skin.trim+'84')
      const suit=C.suits[m.suit],red=m.suit===1||m.suit===3
      for(let j=0;j<5;j++){
        const a=x+21+j*32,rank=C.faces[(m.high+9+j)%13]
        const wild=m.uses && C.wild(m.ids[4-j],g.level)
        rect(a,b+5,29,32,4,wild?'#ffe09b':'#fffdfa',wild?'#bd792e':'#c6bca9')
        text(rank,a+14.5,b+15,15,red?'#b3142a':'#132335',700)
        text(wild?'配':suit,a+14.5,b+28,11,wild?'#7e4200':red?'#b3142a':'#132335',700)
      }
      const note=[m.uses?'配'+C.faces[(m.high+13-m.ids.findIndex(id=>C.wild(id,g.level)))%13]:'天然',
        m.bomb?'拆炸':m.split?'拆组':''].filter(Boolean).join(' · ')
      text(note,x+228,b+21,13,m.bomb||m.split?gold:cream,600)
      text('选中 ›',x+314,b+21,14,cream,650)
      hit(x+14,b,332,42,'chooseRun',page*3+i)
    })
    if(pages>1){
      const b=y+h-99
      button(x+16,b,88,30,'上一页','flowerPage',page?'plain':'off',-1,13)
      text((page+1)+' / '+pages,mid,b+15,14,cream)
      button(x+256,b,88,30,'下一页','flowerPage',page+1<pages?'plain':'off',1,13)
    }
    const b=y+h-57
    if(other.length && !ui.safeRuns)button(x+14,b,140,42,ui.alt?'返回推荐':'其他方案 '+other.length,'alternatives','plain',null,14)
    if(!ui.alt)button(x+(other.length && !ui.safeRuns?163:14),b,other.length && !ui.safeRuns?183:332,42,
      main.some(m=>m.bomb)?'全部成组（拆炸）':'全部成组并锁定','groupRuns','gold',null,15)
    else text('点一行选牌，不会出牌',x+254,b+21,13,muted)
  }
  function wideActions(mine,pending,online){
    const y=H-156,h=37
    showMyInfo(57,y+19)
    const arrange=ui.layout && !ui.fast && g.hand.length>1
    if(arrange)arrangeButtons(109,y,h)
    else link(ui.fast?'取消托管':'托管',161,y+19,'auto',ui.fast?gold:muted,88)
    if(pending && mine && !ui.fast){
      button(W-318,y,96,h,'推荐','hint')
      button(W-212,y,197,h,g.tribute.phase==='choose'?'确认选贡':'确认还贡','play',ui.chosen.length?'gold':'off')
    }else if(mine && !ui.fast){
      button(W-324,y,79,h,'过牌','pass',g.top?'plain':'off')
      button(W-236,y,79,h,'提示','hint')
      playButton(W-148,y,133,h)
    }else if(ui.chosen.length)text('已选 '+ui.chosen.length+' 张',W-81,y+19,14,gold)
    else if(!online)link(ui.speed?'恢复常速':'加快节奏',W-81,y+19,'speed',muted,110)
  }
  function position(i){
    // Coordinates run clockwise from the bottom. Increasing seats play to the right.
    const d=(me-i+6)%6
    if(wide){
      const x=[mid,86,W*.232,mid,W*.768,W-86][d]
      const y=d===0?H-52:d===3?68:d===2||d===4?80:138+(H-382)*.55
      return {x,y}
    }
    return {x:[195,41,116,195,274,349][d],y:d===0?portraitBase+44:d===1||d===5?130:94}
  }
  // Compact rank strips keep the last action attached to its seat while the
  // winning play stays full-size in the centre.
  const trace=g && !v.spectator && !T.pending(g) && ui.feel?.mode!=='fast' && !ui.dealing
    ?(ui.motion?.collect||F.onTable(g)):[]
  function traceStrip(m,x,y,w){
    if(!m)return
    const ids=C.sort(m.ids,g.level)
    if(!ids.length){
      rect(x-16,y-8,32,16,8,skin.surface,skin.trim+'88')
      text('过',x,y,12,muted,700)
      return
    }
    const short=ids.length*11>w
    const label=short?(m.kind==='六王炸'?m.kind:m.kind.includes('炸')?C.faces[C.value(ids[0])]+'×'+ids.length:m.kind):''
    const width=short?w:Math.min(w,ids.length*16+6)
    if(short){
      rect(x-width/2,y-8,width,16,5,'#fff9e8e6','#c6b89c')
      text(label,x,y+1,12,'#334140',700)
    }else ids.forEach((c,i)=>{
      const rank=C.value(c),red=rank===14 || rank<13 && C.suit(c)%2
      const step=width/ids.length,a=x+(i-(ids.length-1)/2)*step
      rect(a-step/2+.3,y-8,step-.6,16,2.5,'#fffdf4','#c6b89c',.6)
      text(C.faces[rank],a,y+.5,rank===8 && step<14?9.5:12,red?'#b32225':'#262c35',700)
    })
  }
  function trail(i,x,y,w){
    const m=trace[i]
    if(!m || g.top?.seat===i)return
    ctx.save()
    const p=ui.motion?.collect?ui.motion.progress:0
    ctx.globalAlpha=(1-p)*.91
    traceStrip(m,x+(mid-x)*p,y+((wide?H*.4:H*.35)-y)*p,w)
    ctx.restore()
  }
  function impact(a,p){
    if(!a?.bomb || p<.56 || ui.feel?.mode==='fast')return
    const r=(p-.56)/.44
    const color=a.kind==='同花顺'?'#72ffe0':a.bomb>=6?'#ff8355':'#ffcf64'
    const n=a.bomb===99?28:a.bomb>=6?20:12
    ctx.save()
    ctx.globalAlpha=Math.sin(Math.PI*r)*.9
    ctx.strokeStyle=color;ctx.lineWidth=ui.feel?.mode==='full'?3:2
    for(let i=0;i<n;i++){
      const a=2*Math.PI*i/n,x=Math.cos(a)*105,y=Math.sin(a)*34
      ctx.beginPath();ctx.moveTo(x*(.85+r*.46),y*(.8+r*.55))
      ctx.lineTo(x*(.98+r*.46),y*(1+r*.55));ctx.stroke()
    }
    ctx.restore()
  }
  function playedCards(center) {
    const {seat,kind}=g.top,ids=C.sort(g.top.ids,g.level)
    const a=ui.motion
    const moving=a && !a.pass && a.seat===seat
    const p=moving?Math.min(1,a.progress*1.25):1
    const from=moving && a.from || position(seat),ease=1-(1-p)**2
    const arc=Math.sin(Math.PI*p)
    const x=from.x+(mid-from.x)*ease,y=from.y+(center+6-from.y)*ease-arc*17
    const role=side(seat)
    rect(mid-111,center-54,222,28,12,role.body,role.edge,1.3)
    sideBadge(role,mid-78,center-40,60,22)
    nickname(seat,mid-3,center-40,78,18,cream)
    rect(mid+42,center-49,1,18,0,role.edge+'99')
    text(kind,mid+76,center-40,13,cream,700)
    ctx.save()
    ctx.translate(x,y)
    if(moving)impact(a,a.progress)
    ctx.rotate((from.x-mid)*.0014*(1-p))
    const slam=moving && a.bomb?Math.sin(Math.PI*Math.max(0,(a.progress-.62)/.38))*.08:0
    const scale=(from===a?.from?1.28-.28*ease:.52+.48*ease)+.08*arc+slam
    ctx.scale(scale,scale)
    const gap=Math.min(37,294/Math.max(1,ids.length-1))
    ids.forEach((c,i)=>{
      const spread=kind==='顺子'||kind==='同花顺'?Math.min(1,Math.max(0,(p-i*.045)*1.25)):ease
      const dx=(i-(ids.length-1)/2)*gap*(.06+.94*spread)
      card(c,dx-17.5,-24.5,35,49,false,g.level,true,i===ids.length-1?35:Math.min(35,gap))
    })
    ctx.restore()
  }
  function seats() {
    for(let d=1;d<=5;d++) {
      const i=(me+d)%6,{x,y}=position(i)
      tableSeat(i,x,y)
    }
  }
  function cardBack(x,y,angle,scale=1){
    ctx.save()
    ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale)
    rect(-12,-17,24,35,3,'#02191677')
    rect(-12,-18,24,34,3,'#fff2cf')
    rect(-10.5,-16.5,21,31,2,skin.button)
    rect(-8.5,-14.5,17,27,1.5,null,'#ffc68d',.8)
    ctx.rotate(Math.PI/4)
    rect(-4.5,-4.5,9,9,1,'#f5cb89')
    rect(-2.5,-2.5,5,5,.5,skin.button)
    ctx.restore()
  }
  function dealAnimation(){
    const first=g.drawFirst,p=ui.dealing.progress
    const cy=wide?(H-85)/2:(H-130)/2
    const cut=.14,flight=.095
    const step=(1-cut-flight)/161
    const landed=Math.max(0,Math.min(162,1+Math.floor((p-cut-flight)/step)))
    const mine=Math.floor((landed+5-(me-first+6)%6)/6)
    if(wide)wideBoard(ui.mode==='cloud')
    else{
      link('退出',39,25,'exitMenu',cream,68)
      text('第 '+v.round+' 局',mid,25,16,cream,650)
      link('牌谱',308,25,'log',gold,48);link('规则',359,25,'rules',gold,48)
      rect(12,48,366,H-154,24,skin.felt+'e6',skin.trim)
    }
    seats()
    const spacing=wide?Math.min(23,(W-60)/26):12
    const ownX=j=>mid+(j-13)*spacing
    const ownY=j=>H-52+Math.pow((j-13)/13,2)*9
    for(let j=0;j<mine;j++){
      if(ui.feel?.mode!=='fast' && g.hand[j]!=null && !T.pending(g)){
        ctx.save()
        ctx.transform(1,0,0,1,ownX(j),ownY(j));ctx.rotate((j-13)*.009)
        card(g.hand[j],-18,-27,36,54,false,g.level,true,j===mine-1?36:spacing)
        ctx.restore()
      }else cardBack(ownX(j),ownY(j),(j-13)*.015,1.45)
    }
    const swing=Math.sin(Math.PI*Math.min(1,p/cut))
    if(p<1-flight){
      cardBack(mid-22*swing,cy+3,-swing*.16,1.15)
      cardBack(mid+22*swing,cy-3,swing*.16,1.15)
    }
    // Card backs follow exactly the same seat order as the server. No other hands are needed.
    for(let i=landed;i<162;i++){
      const t=(p-cut-i*step)/flight
      if(t<0)break
      const seat=(first+i)%6,j=Math.floor(i/6),a=position(seat)
      const tx=seat===me?ownX(j):a.x,ty=seat===me?ownY(j):a.y+(wide?38:56)
      const arc=Math.sin(Math.PI*t)
      const x=mid+(tx-mid)*t,y=cy+(ty-cy)*t-arc*8
      cardBack(x,y,(tx-mid)*.0015*arc,.8+(seat===me ? .5 : -.25)*t)
    }
    const label=p<cut?'随机切牌':name(first)+'先摸  ·  '+(v.round===1?name(g.turn)+'先出':'逆时针发牌')
    const y=wide?H-137:cy+95
    rect(mid-118,y-21,236,42,14,skin.surface,skin.trim)
    text(label,mid,y-4,15,cream,700)
    rect(mid-97,y+10,194,3,1.5,skin.panel)
    if(landed)rect(mid-97,y+10,194*landed/162,3,1.5,gold)
  }
  function partnerHand(base){
    const y=base-(wide?41:36),x=wide?mid-180:15
    showMyInfo(x+47,y)
    text('看队友',x+130,y,14,tones[me%2],650)
    const choices=[(me+2)%6,(me+4)%6].filter(i=>g.counts[i])
    choices.forEach((i,j)=>{
      const w=choices.length===1?187:90
      button(x+169+j*97,y-17,w,34,name(i),'follow',g.partner.seat===i?'gold':'plain',i,15)
    })
    hand(g.partner.hand,base,g.level,true)
  }
  function spectatorTable(){
    header('观战 · '+v.code)
    const start=99,dy=(H-start-5)/6
    if(!g)text('等待房主开局 · 已入座 '+v.seated.filter(Boolean).length+'/6',mid,74,16,gold)
    else if(g.done)text('本局结束   ·   青队 '+v.result.scores[0]+' 分   朱队 '+v.result.scores[1]+' 分',mid,74,16,gold)
    else if(ui.dealing)text('发牌中…',mid,74,16,gold)
    else if(g.top){
      const x=wide?mid-240:20
      text(name(g.top.seat)+' · '+g.top.kind,x,74,14,tones[g.top.seat%2],700,'left')
      logCards(C.sort(g.top.ids,g.level),x+132,74,wide?310:220)
    }else{
      const action=T.pending(g)?g.tribute.phase==='choose'?'选贡':'还贡':'先出牌'
      text('第 '+v.round+' 局   ·   打 '+C.faces[g.level]+'   ·   '+name(g.turn)+' '+action,mid,74,16,gold)
    }
    for(let i=0;i<6;i++){
      const y=start+i*dy,h=dy-4,active=g && !g.done && !ui.dealing && g.turn===i
      const role=side(i),cards=g?.watchHands[i],rank=g?.finish.indexOf(i)
      rect(10,y,W-20,h,9,active?skin.panel:role.body,active?gold:role.edge+'66',active?2:1)
      const status=!g?(v.host===i?'房主':v.seated[i]?'已入座':'空座'):ui.dealing?'发牌中':
        active?'行动中 '+ui.seconds+' 秒':rank>=0?places[rank]:g.last[i]==='过'?'已过牌':g.top?.seat===i?'已出牌':cards.length+' 张'
      const label=!g && !v.seated[i]?'等待入座':name(i)
      text(label,wide?79:62,y+(wide?h/2-8:14),wide?16:15,cream,750)
      text(role.label,wide?40:131,y+(wide?h/2+10:14),12,tones[i%2],650)
      text(status,wide?99:W-25,y+(wide?h/2+10:14),wide?12:13,active?gold:muted,650,wide?'center':'right')
      if(!cards || !cards.length || ui.dealing)continue
      const left=wide?150:19,ch=Math.min(54,h-(wide?6:31)),cw=ch*.72
      const gap=Math.min(cw+3,(W-left-19-cw)/Math.max(1,cards.length-1))
      const top=wide?y+(h-ch)/2:y+26
      cards.forEach((id,j)=>card(id,left+j*gap,top,cw,ch,false,g.level,true,j===cards.length-1?cw:Math.min(gap,cw)))
    }
  }
  function table() {
    const online=ui.mode==='cloud'
    const base=wide?H-92:portraitBase,center=wide?(H-85)/2:(174+base-147)/2
    const mine=g.turn===me && !preview
    if(wide)wideBoard(online)
    else{
      link('退出',chat?30:39,25,'exitMenu',cream,chat?56:67)
      if(chat)text(v.code+' · 第'+v.round+'局',220,hasDelay?13:25,13,cream,650)
      else text((online?'房 '+v.code:'单机练习')+' · 第'+v.round+'局'+viewers,182,hasDelay?13:25,viewers?13:15,cream,650)
      if(hasDelay)latency(chat?220:182,34)
      link('牌谱',308,25,'log',gold,48);link('规则',359,25,'rules',gold,48)
      rect(12,48,366,base-106,24,skin.felt+'e6',skin.trim)
      rect(17,53,356,base-116,20,null,skin.trim+'68')
      text(teams[0]+' '+C.faces[v.levels[0]],68,base-82,14,tones[0],650)
      text(teams[1]+' '+C.faces[v.levels[1]],322,base-82,14,tones[1],650)
      text('本局打 '+C.faces[g.level]+'   ·   ♥'+C.faces[g.level]+' 逢人配',195,base-82,13,gold,650)
    }
    seats()
    const pending=T.pending(g),t=g.tribute
    if(pending) {
      const pick=t.phase==='choose'
      const fallback=mine && !pick && !g.hand.some(c=>C.value(c)<=8 && C.value(c)!==g.level)
      const triple=t.offers.length===3,w=triple?112:157,step=w+7
      const choices=pick?T.choices(g):[]
      text(name(g.turn)+(pick?(triple?'选贡 · 可选并列最大牌':'选贡 · 同点优先队友'):fallback?'还贡 · 请选择最小牌':'还贡 · 选 10 及以下非级牌'),mid,center-40,14,cream,650)
      t.offers.forEach((a,i)=>{
        const x=mid-(step*t.offers.length-7)/2+step*i,y=center-24
        const cx=x+(w+38)/2,selectable=choices.includes(a)
        const focus=pick?ui.chosen[0]===a.card:t.index===i
        rect(x,y,w,53,8,focus?skin.felt:skin.surface,focus?gold:skin.trim)
        card(a.card,x+5,y+2,34,48,false,g.level,true)
        text((triple?'':side(a.from).label+' · ')+name(a.from),cx,y+16,triple?12:13,side(a.from).edge,650)
        const label=selectable?(i===0 && !triple?'优先':'可选'):'较小'
        text(pick?label:'给 '+name(a.to),cx,y+37,triple?11:13,pick && !selectable?muted:gold)
        if(mine && selectable)hit(x,y,w,53,'offer',a.card)
      })
    } else if(g.top) {
      if(!preview)playedCards(center)
    } else {
      const last=g.step && g.history.find(m=>m.ids.length)
      text(t && !g.step ? (t.phase==='immune'?'三大王抗贡 · 头游先出':'还贡完成 · 大贡先出'):last?side(last.seat).label+'  '+name(last.seat)+' · 无人压牌':'◆',mid,center-30,15,gold)
      text(mine?'你先出牌':name(g.turn)+' 先出牌',mid,center+3,22,cream,700,'center',true)
    }
    if(g.done){ui.hits=[];return}
    if(preview){
      // Only projected cards are read-only. The real selection survives a rejection.
      const y=wide?H-137:base-37
      hand(preview.layout?.order||g.hand,base,g.level,true)
      if(!pending && g.top)playedCards(center)
      const status=preview.checking || ui.disconnected?'核对中':'确认中'
      rect(mid-100,y-16,200,32,16,skin.button,skin.trim)
      text(preview.label+'  ·  '+status,mid,y,16,'#ffffff',700)
      return
    }
    if(g.partner)return partnerHand(base)
    if(prompt)turnBanner()
    signal(me,wide?9:14,wide?H-137:base-38)
    if(ui.dragging){
      hand(ui.layout?ui.layout.order:g.hand,base,g.level)
      return
    }
    if(wide){
      wideActions(mine,pending,online)
      hand(ui.layout?ui.layout.order:g.hand,base,g.level)
      if(!g.hand.length)text('已出完手牌  ·  等待结算',mid,base+37,16,muted)
      return
    }
    const canArrange=ui.layout && !ui.fast && g.hand.length>1
    if(canArrange) {
      showMyInfo(64,base-38)
      arrangeButtons(116,base-57,34)
    }else{
      if(g.top?.seat===me)showMyInfo(64,base-38)
      else{
        if(received(me)!=null)myLabel(64,base-36,tones[me%2])
        else text('我 · '+myTeam(),21,base-36,14,tones[me%2],650,'left')
        myStatus(201,base-36)
      }
      link(ui.fast?'取消托管':'托管',339,base-36,'auto',ui.fast?gold:muted,75)
    }
    hand(ui.layout?ui.layout.order:g.hand,base,g.level)
    if(!g.hand.length) text('已出完手牌  ·  等待结算',195,base+70,16,muted)
    const y=base-147
    if(pending && mine && !ui.fast) {
      button(44,y,104,43,'推荐','hint')
      button(158,y,188,43,t.phase==='choose'?'确认选贡':'确认还贡','play',ui.chosen.length?'gold':'off')
    } else if(mine && !ui.fast) {
      button(31,y,80,43,'过牌','pass',g.top?'plain':'off')
      button(120,y,80,43,'提示','hint')
      playButton(209,y,150,43)
    } else if(ui.chosen.length) text('已选 '+ui.chosen.length+' 张',195,y+20,14,gold)
    else if(!online)link(ui.speed?'恢复常速':'加快节奏',195,y+20,'speed',muted,110)
  }
  function result() {
    const a=v.result
    header('第 '+v.round+' 局结算')
    if(wide)return wideResult(a)
    text(a.winner<0?'平局':teams[a.winner]+(a.cleared?'通关':'胜出'),195,92,27,gold,700,'center',true)
    text('青队  '+a.scores[0]+'    ∶    '+a.scores[1]+'  朱队',195,137,24,cream,650)
    text(a.winner<0?'双方不升级，打头游队原级 '+C.faces[a.next]:a.cleared?'打 A 获胜，比赛结束':'分差 '+a.gap+'  ·  '+(a.change===0?'未过关，保留 A':a.after[a.winner]===12?'升至 A':'升 '+a.up+' 级')+'  ·  下局打 '+C.faces[a.next],195,174,15,gold)
    const step=Math.min(58,(H-315)/6)
    g.finish.forEach((i,j)=>{
      const y=204+j*step
      rect(24,y,342,step-5,8,i===me?skin.felt:skin.panel)
      text(places[j],60,y+step/2-2,15,cream,600)
      text(name(i),144,y+step/2-2,14,tones[i%2],700)
      text(teams[i%2]+' · '+side(i).label,236,y+step/2-2,13,side(i).edge,650)
      text('+'+S.points[j]+' 分',319,y+step/2-2,16,gold,600)
    })
    if(me===v.host) button(34,H-86,322,50,a.cleared?'再开一场':'下一局','next','gold')
    else text('等待房主开始下一局',195,H-60,17,gold)
  }
  function logCards(ids,x,y,available) {
    const scale=.76,width=35*scale
    const gap=Math.min(width+3,(available-width)/Math.max(1,ids.length-1))
    ctx.save()
    ctx.translate(x,y-49*scale/2)
    ctx.scale(scale,scale)
    ids.forEach((id,i)=>card(id,i*gap/scale,0,35,49,false,g.level,true,
      i===ids.length-1?35:Math.min(35,gap/scale)))
    ctx.restore()
  }
  function historyPanel() {
    const w=Math.min(720,W-22),x=mid-w/2,right=x+w
    const top=82,height=H-top-74,rows=Math.max(1,Math.floor(height/48)),step=height/rows
    const count=g.history.length,limit=Math.max(0,count-rows)
    // Keep the first hand visible when a rotation changes the page height.
    if(ui.logOffset>0 && ui.logOffset===count-ui.logMetrics?.rows)ui.logOffset=limit
    const offset=ui.logOffset=Math.max(0,Math.min(ui.logOffset,limit))
    ui.logMetrics={rows,step}
    rect(x,12,w,H-24,18,skin.surface,skin.trim)
    text('本局牌谱',x+17,36,20,gold,700,'left',true)
    text('第 '+v.round+' 局  ·  '+count+' 条',x+113,36,14,cream,550,'left')
    link('关闭',right-37,36,'close',gold,62)
    const note=count<g.step?'现有记录从第 '+(g.step-count+1)+' 手开始':limit?'最新在上 · 上下滑动翻看':'最新在上'
    text(note,x+17,63,12,muted,500,'left')
    const myTurn=v.state==='playing' && g.turn===me
    const status=v.state==='finished'?'已结算':myTurn?'轮到你  '+ui.seconds+' 秒':name(g.turn)+' 行动中'
    text(status,right-17,63,13,myTurn?gold:muted,600,'right')
    line(top-1,x+13,right-13)
    if(!count)text('还没有人出牌',mid,top+height/2,16,muted)
    // Clip partial rows during a drag. Only draw the hands inside the viewport.
    ctx.save()
    ctx.beginPath();ctx.rect(x+6,top,w-12,height);ctx.clip()
    const cardsX=x+(wide?250:138)
    for(let i=Math.floor(offset);i<Math.min(count,Math.ceil(offset+rows));i++){
      const m=g.history[i],y=top+(i-offset+.5)*step,pass=!m.ids.length
      const role=side(m.seat)
      if(m.seat===me)rect(x+9,y-step/2+1,w-21,step-2,6,skin.panel)
      text('#'+(g.step-i),x+30,y-10,12,i===0?gold:muted,600)
      rect(x+13,y+1,34,17,role===rival?3:8,role.fill)
      text(role.label,x+30,y+10,11,role.ink,700)
      text(name(m.seat),x+54,y-(wide || pass?0:10),13,cream,650,'left')
      if(pass)text('过牌',cardsX,y,14,muted,500,'left')
      else {
        text(m.kind,x+(wide?162:53),y+(wide?0:10),wide?14:12,cream,550,'left')
        logCards(m.ids,cardsX,y,right-cardsX-18)
      }
      line(y+step/2-1,x+13,right-13,skin.trim+'42')
    }
    ctx.restore()
    hit(x,top,w,height,'logList')
    if(limit){
      const bar=Math.max(22,height*rows/count)
      rect(right-8,top,3,height,2,skin.panel)
      rect(right-8,top+(height-bar)*offset/limit,3,bar,2,skin.trim)
    }
    const bw=(w-48)/4,buttons=[['回最新','latest'],['上一页',-1],['下一页',1],['看开局','first']]
    buttons.forEach(([label,target],i)=>{
      const off=i<2?offset===0:offset===limit
      button(x+12+(bw+8)*i,H-64,bw,40,label,'logPage',off?'off':'plain',target,14)
    })
  }
  function panel(title,lines) {
    rect(0,0,W,H,0,'#001711c9')
    ui.hits=[]
    if(wide)return widePanel(title,lines)
    const h=Math.min(H-32,143+lines.length*30),y=(H-h)/2
    rect(18,y,354,h,20,skin.surface,skin.trim)
    text(title,195,y+36,22,gold,700,'center',true)
    lines.forEach((s,i)=>text(s,39,y+79+i*29,14,cream,500,'left'))
    button(43,y+h-68,146,44,ui.panel==='rules'?'计分与进贡':'玩法规则',ui.panel==='rules'?'score':'rules')
    button(201,y+h-68,146,44,'知道了','close','gold')
  }
  function exitPanel(){
    ui.hits=[]
    rect(0,0,W,H,0,'#001711ce')
    const local=ui.mode==='local',playing=v.state==='playing',host=v.host===me
    const last=v.seated.filter(Boolean).length===1
    const options=[]
    if(local){
      options.push(['pause','保存并返回大厅','下次可继续练习'])
      options.push(['finishLocal','结束本局','清除本次练习进度'])
    }else{
      if(playing)options.push(['pause','暂离','保留座位，10 秒后托管'])
      if(host && playing)options.push(['endRound','结束本局','不计分，全员回房间等候'])
      if(!last)options.push(['leave','退出房间',host?'转交房主，其他人继续':playing?'电脑接替，其他人继续':'离开座位，返回大厅'])
      if(host)options.push(['dismiss','解散房间','全员返回大厅，邀请失效'])
    }
    const x=mid-179,confirming=ui.panel==='confirmExit'
    const h=confirming?218:118+options.length*54,y=(H-h)/2
    rect(x,y,358,h,20,skin.surface,skin.trim)
    if(confirming){
      const choice=options.find(row=>row[0]===ui.intent)
      if(!choice){button(x+25,y+87,308,44,'返回牌桌','close');return}
      const [kind,label]=choice
      const lines={
        leave:[playing?'电脑将接替你，本局无法再入座。':'你将离开当前房间。',host?'房主将转交给其他玩家。':'其他玩家可以继续。'],
        endRound:['本局作废，不计分、不升级。','所有人留在原房间，可以重新发牌。'],
        dismiss:[playing?'当前对局将作废，所有人返回大厅。':'所有人将返回大厅。','原房号和邀请链接将失效。'],
        finishLocal:['结束后将清除本次练习进度。','下次练习会重新发牌。']
      }[kind]
      text('确认'+label+'？',mid,y+38,22,gold,700,'center',true)
      lines.forEach((s,i)=>text(s,mid,y+82+i*25,15,cream))
      button(x+19,y+148,142,46,'取消','close')
      button(x+172,y+148,167,46,'确认'+label,'exitConfirm','red',null,15)
      return
    }
    text(local?'单机练习':host?'房主操作':'离开牌桌',mid,y+30,21,gold,700,'center',true)
    options.forEach(([kind,label,detail],i)=>{
      const yy=y+56+i*54,danger=kind==='dismiss'||kind==='finishLocal'
      rect(x+16,yy,326,46,10,danger?'#5e302f':skin.panel,danger?'#bb7063':skin.trim)
      text(label,x+30,yy+24,15,danger?'#ffcebc':cream,700,'left')
      text(detail,x+328,yy+24,13,danger?'#ffdbcb':muted,500,'right')
      hit(x+16,yy,326,46,'exitPick',kind)
    })
    link('切换主题',mid-78,y+h-31,'themes',gold,128)
    link('取消',mid+78,y+h-31,'close',gold,128)
  }
  if(ui.panel==='themes')return themePicker()
  backdrop(!v)
  if(ui.panel==='log' && g)historyPanel()
  else if(!v)home()
  else if(v.spectator)spectatorTable()
  else if(v.state==='waiting')lobby()
  else if(v.state==='finished' && !ui.motion)result()
  else if(ui.dealing)dealAnimation()
  else table()
  if(ui.panel==='feel' && ui.layout)return feelSheet()
  if(ui.panel==='sorting' && ui.layout)return sortingSheet()
  if(ui.panel==='flowers' && ui.layout)return flowerSheet()
  if(ui.panel==='rules')panel('玩法规则',ui.rules)
  if(ui.panel==='score')panel('计分与升级',ui.scoring)
  if(v && (ui.panel==='exit'||ui.panel==='confirmExit'))exitPanel()
  if(ui.notice) {
    const y=v && v.state==='playing' && !ui.panel?2:H*.42
    rect(mid-180,y,360,wide?35:46,12,skin.surface,skin.trim)
    text(ui.notice,mid,y+(wide?18:24),14,cream,600)
  }
}
paint.turnPrompt=turnPrompt
module.exports=paint
