'use strict'
// Theme IDs are local preferences. Keep them independent of seat, room and deal.
function define(id,name,colors,options={}){
  const [base,surface,panel,felt,trim,fg,accent,muted,primary,end,onPrimary,button,title]=colors.split(' ').map(s=>'#'+s)
  const light=!!options.light
  const tones=light?['#006252','#9e2333']:['#78ffe2','#ffab95']
  const ally={label:'队友',fill:light?'#087560':'#94ffe5',ink:light?'#ffffff':'#003932',edge:tones[0],body:light?'#effbf2':panel}
  const rival={label:'对手',fill:light?'#b93a33':'#8a263c',ink:'#fffaf3',edge:tones[1],body:light?'#fff2e6':options.opponent||'#361f31'}
  return {id,name,base,surface,panel,felt,trim,fg,accent,muted,primary,end,onPrimary,button,title,light,
    tones,ally,rival,radius:12,...options}
}
const all=[
  define('ink','水墨云鹤','042823 093f37 105347 125b4c d8b473 fff3d4 f3ce86 baddcd ffe7ad e4b160 3a270f 135347 ffe8ab',{left:true,serif:true,ornament:true}),
  define('tea','晴昼茶室','f7ead4 fff8e9 eee1c8 afd7bb b6804b 142f35 823611 435648 ff9031 e85a0e 381600 225945 1c2832',{light:true,serif:true,radius:18}),
  define('neon','午夜竞技','041026 081b36 122e51 0a324e 39eaff f4faff 55f9ff adc9e2 65ffff 00cada 001a27 123559 f8fbff',{radius:3,angular:true,opponent:'#392137'}),
  define('panda','熊猫竹舍','fff2d4 fffae8 f2e6b9 abd586 9c6537 293b16 783604 4d552e ffe86a ffad19 502500 376f27 355b1b',{light:true,left:true,radius:23}),
  define('sea','海岛假日','e3f9ff f5fcff d0eef4 92d9ea 177daf 073654 83341b 245876 ffb356 ff773c 451606 006184 00548a',{light:true,radius:21}),
  define('lantern','长安灯会','430f22 62172a 782138 7b2033 ecc071 fff1d9 ffd88b ffd4bf ffed9e f4b64c 541600 912837 ffd68a',{left:true,ornament:true,serif:true,opponent:'#4e1122'}),
  define('aurora','雪山极光','0d153b 1a2454 253b75 283d70 9cbbff f6f7ff 88ffed c8d5ff 91ffde 45ddf4 10244e 364786 f5f3ff',{radius:16,opponent:'#492458'}),
  define('spring','花间春雨','fce7e4 fff9f5 f2d6dc f1c9cd bb7280 43213a 8d2450 664455 b63c64 8e1847 ffffff 663c62 8b2546',{light:true,left:true,serif:true,radius:17})
]
const get=id=>all.find(t=>t.id===id)||all[1]
const file=t=>'skin-'+all.indexOf(t)+'.webp'
const thumbs=['looks-0.webp','looks-4.webp']
const files=[...all.map(file),...thumbs]
// Only fetch the chosen background. Small preview sheets load on opening the picker.
function assets(game,url,makeImage,style){
  let current
  const pending=new Map()
  function load(path,put){
    if(pending.has(path))return
    const im=makeImage()
    pending.set(path,im)
    im.onload=()=>{pending.delete(path);put(im);game.render()}
    im.onerror=()=>{pending.delete(path)}
    im.src=url(path)
  }
  return function refresh(u){
    if(current!==u.theme){
      current=u.theme
      const t=get(current)
      u.art=null
      const vars={base:t.base,fg:t.fg,accent:t.accent,surface:t.surface,panel:t.panel,trim:t.trim,
        muted:t.muted,primary:t.primary,end:t.end,on:t.onPrimary,btn:t.button,round:t.radius+'px'}
      for(const [k,v] of Object.entries(vars))style?.setProperty?.('--'+k,v)
      load(file(t),im=>{if(t.id===u.theme)u.art=im})
    }
    if(u.panel==='themes' && !u.previews){
      u.previews=[]
      thumbs.forEach((path,i)=>load(path,im=>{u.previews[i]=im}))
    }
  }
}
module.exports={all,get,file,files,assets}
