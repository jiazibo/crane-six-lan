const test=require('node:test'),assert=require('node:assert/strict')
const R=require('./room'),T=require('./tribute'),paint=require('./paint')
function fixture(triple=true){
  const room=R.create('me','123456',0)
  R.begin(room,0,()=>.01)
  const g=room.game
  g.level=5
  g.hands=[[0,1],[53,3],[21,4],[52,6],[46,7],[12,8]]
  T.setup(g,triple?[0,2,4,1,3,5]:[0,2,1,4,3,5])
  return room
}
function badges(r,me=0,w=708,h=382,extra={}){
  const v=JSON.parse(JSON.stringify(R.view(r,'me',0)))
  v.me=me;v.game.hand=r.game.hands[me].slice()
  const ui={v,mode:'cloud',chosen:[],seconds:50,...extra}
  const marks=[]
  const ctx=new Proxy({
    createLinearGradient:()=>({addColorStop(){}}),
    fillText:(s,x,y)=>{
      if(/^(大王|小王|[♠♥♣♦](10|[2-9JQKA]))$/.test(s))marks.push({s,x,y})
    }
  },{get:(o,k)=>o[k]||(()=>{})})
  paint(ui,ctx,h,null,w)
  for(const {x,y} of marks){
    assert(x>=16 && x<=w-16 && y>=10 && y<=h-10)
    assert(!ui.hits.some(a=>x>=a.x && x<a.x+a.w && y>=a.y && y<a.y+a.h))
  }
  return marks
}
test('三贡实时显示本人收到的牌，非法还牌不显示，牌号 0 有效',()=>{
  const r=fixture(),g=r.game
  const labels=()=>badges(r).map(m=>m.s).sort()
  assert.deepEqual(labels(),['大王','小王','♠A'].sort())
  assert.throws(()=>T.act(g,[53]))
  assert.deepEqual(labels(),['大王','小王','♠A'].sort())
  T.act(g,[0])
  assert.deepEqual(labels(),['大王','小王','♠A','♠2'].sort())
  T.act(g,[21]);T.act(g,[46])
  assert.deepEqual(labels(),['大王','小王','♠A','♠2','♥10','♦9'].sort())
})
test('三贡完成后换视角和转屏不串座，出掉收到的牌再重连仍保留标记',()=>{
  const r=fixture(),g=r.game
  for(const id of [0,21,46])T.act(g,[id])
  R.move(r,[0],100)
  assert(!g.hands[1].includes(0))
  const saved=JSON.parse(JSON.stringify(r))
  const expected=['大王','♠2','小王','♥10','♠A','♦9']
  for(const [w,h] of [[708,382],[1060,382],[708,640],[390,645],[390,844]]){
    for(let me=0;me<6;me++){
      const marks=badges(saved,me,w,h)
      assert.equal(marks.length,6)
      const edge=h-(w>h?172:240),own=marks.filter(m=>m.y>edge)
      assert.deepEqual(own.map(m=>m.s),[expected[me]])
      const others=marks.filter(m=>m.y<=edge)
      for(let d=1;d<=5;d++){
        const m=others.find(a=>a.s===expected[(me+d)%6])
        assert(m)
        if(d===3)assert(Math.abs(m.x-w/2)<=94)
        else assert(d<=2?m.x>w/2:m.x<w/2)
      }
    }
  }
})
test('双贡只标四人，未分配、首局、抗贡和发牌动画均无标记，新局不带入旧牌',()=>{
  const r=fixture(false),g=r.game
  T.act(g,[0]);T.act(g,[21])
  assert.equal(badges(r).length,4)
  assert.equal(badges(r,1).filter(a=>a.y>200).length,0)
  assert.equal(badges(r,0,708,382,{dealing:{progress:.3}}).length,0)
  const old=g.tribute.offers
  for(const a of old)delete a.returnCard
  assert.equal(badges(r).length,2)
  g.tribute={phase:'choose',offers:[{from:3,card:53},{from:5,card:107}]}
  assert.equal(badges(r).length,0)
  g.tribute={phase:'immune',senders:[3,5]}
  assert.equal(badges(r).length,0)
  R.begin(r,200,()=>.02);assert.equal(badges(r).length,0)
})
