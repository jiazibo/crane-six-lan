// Mono capture only. Downsample before crossing the audio thread boundary.
class CraneMic extends AudioWorkletProcessor {
  constructor(){
    super()
    this.frame=new Float32Array(512)
    this.index=this.sum=this.samples=this.phase=0
  }
  process(inputs){
    const mono=inputs[0]?.[0]
    if(!mono)return true
    for(const sample of mono){
      this.sum+=sample;this.samples++
      this.phase+=16000
      if(this.phase<sampleRate)continue
      this.phase-=sampleRate
      this.frame[this.index++]=this.sum/this.samples
      this.sum=this.samples=0
      if(this.index===512){
        this.port.postMessage(this.frame,[this.frame.buffer])
        this.frame=new Float32Array(512);this.index=0
      }
    }
    return true
  }
}
registerProcessor('crane-mic',CraneMic)
