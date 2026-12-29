const test=require('node:test'),assert=require('node:assert/strict')
const deck=require('./deck'),C=require('./cards')
function render(id,level,mini,selected=false,visible,art=true){
  const state={text:[],ranks:[],pips:[],stack:0,edges:[],images:[],inverted:0}
  const ctx={
    save(){state.stack++},restore(){state.stack--},
    transform(...matrix){
      assert(matrix.every(Number.isFinite));state.matrix=matrix
      if(matrix[0]===-1 && matrix[3]===-1)state.inverted++
    },
    measureText(){return {actualBoundingBoxLeft:0,actualBoundingBoxRight:60,actualBoundingBoxAscent:68,actualBoundingBoxDescent:0}},
    fillText(s){state.ranks.push({s,color:this.fillStyle,matrix:state.matrix})},
    drawImage(img,...coords){assert(img);state.images.push(coords)},
    moveTo(){},lineTo(){},quadraticCurveTo(){},bezierCurveTo(){},
    beginPath(){},closePath(){},fill(){state.pips.push(state.matrix)},stroke(){}
  }
  const draw=deck(ctx,(...args)=>state.edges.push(args),t=>state.text.push(t),art?{}:null)
  draw(id,0,0,mini?35:56,mini?49:84,selected,level,mini,visible)
  assert.equal(state.stack,0)
  return state
}
test('三副牌在所有级别中保持双角点数、红黑花色、级牌和逢人配，大小王用不同图案',()=>{
  for(let l=0;l<13;l++)for(let c=0;c<162;c++)for(const mini of [true,false]){
    const face=render(c,l,mini),r=C.value(c)
    if(r>12){
      assert.deepEqual(face.text.slice(0,2),[r===14?'大':'小','王'])
      assert.equal(face.images[0][0],r===14?1026:552)
    }else{
      assert.deepEqual(face.text,r===l?[C.wild(c,l)?'配':'级']:[])
      assert.deepEqual(face.ranks.map(x=>x.s),[C.faces[r],C.faces[r]])
      assert.equal(face.inverted,1)
      for(const {color} of face.ranks)assert.equal(color,C.suit(c)%2?'#d5091d':'#101013')
      if(r<9)assert.equal(face.pips.length,r+2+2)
      else if(r===12 && C.suit(c)!==0)assert.equal(face.pips.length,3)
      else assert.equal(face.images[0][0],[133,624,1093,94][r-9])
    }
  }
})
test('密集叠放时左上角点数和花色完整，右下角不外露',()=>{
  for(let c=0;c<52;c++)for(const mini of [true,false]){
    const visible=mini?17:21
    const face=render(c,0,mini,false,visible)
    assert.equal(face.inverted,0)
    assert.equal(face.ranks.length,1)
    const [sx,,,sy,x,y]=face.ranks[0].matrix
    assert(x>=0 && x+60*sx<=visible && y>=0 && y+68*sy<=(mini?49:84))
    const [dx,,,dy,px,py]=face.pips.at(-1)
    assert(px>=0 && px+dx*100<=visible && py>=0 && py+dy*100<=(mini?49:84))
  }
})
test('插画加载前仍能识别所有牌，图集中的每个来源区域有效',()=>{
  const file=require('node:fs').readFileSync(require.resolve('./court.png'))
  const w=file.readUInt32BE(16),h=file.readUInt32BE(20)
  assert.deepEqual([w,h],[1536,1024])
  for(let c=0;c<54;c++){
    const fallback=render(c,0,false,false,56,false)
    assert.equal(fallback.images.length,0)
    if(c<52)assert.equal(fallback.ranks.at(-1).s,C.faces[C.value(c)])
    else assert.equal(fallback.text[0],c===53?'大':'小')
    for(const [x,y,a,b] of render(c,0,false).images)
      assert(x>=0 && y>=0 && a>0 && b>0 && x+a<=w && y+b<=h)
  }
})
test('普通牌、级牌、逢人配和大小王选中后都显示勾选标记',()=>{
  for(const id of [1,8,0,13,52,53]){
    const hasCheck=state=>state.edges.some(([, ,w,h])=>w===12 && h===12)
    assert(!hasCheck(render(id,0,false)))
    assert(hasCheck(render(id,0,false,true)))
  }
})
