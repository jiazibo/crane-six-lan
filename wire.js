'use strict'
// Both sides start with a full snapshot on each ordered WebSocket.
// No shared history between players or between connections.
function packer(){
  let last
  return room=>{
    if(room.left){last=null;return room}
    const old=last
    const {code,dealId,rev,me,remaining,game}=room
    last={code,dealId,rev,me,count:game?.history.length}
    if(!old || code!==old.code || old.dealId!==dealId || me!==old.me || rev<old.rev)return room
    if(old.rev===rev)return {code,rev,remaining,same:true}
    if(!game || !old.count || old.count>game.history.length)return room
    return {...room,base:old.count,game:{...game,history:game.history.slice(0,game.history.length-old.count)}}
  }
}
function unpacker(){
  let last
  return room=>{
    if(room.left){last=null;return room}
    if(room.same){
      if(!last || last.code!==room.code || last.rev!==room.rev)throw Error('需要重新同步')
      return {...last,remaining:room.remaining}
    }
    if(room.base){
      if(!last || last.code!==room.code || last.dealId!==room.dealId ||
        last.game?.history.length!==room.base)throw Error('需要重新同步')
      room.game.history=room.game.history.concat(last.game.history)
      delete room.base
    }
    last=room
    return room
  }
}
module.exports={packer,unpacker}
