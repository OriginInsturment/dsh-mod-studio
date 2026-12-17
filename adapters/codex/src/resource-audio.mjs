// Validate container structure before exposing original bytes to the player.
// Actual decoding and playback remain the host's responsibility.
export const audioMime = Object.freeze({wav:'audio/wav',ogg:'audio/ogg',mp3:'audio/mpeg'})
const tag=(b,i,n=4)=>b.toString('latin1',i,i+n)

function wave(b,meta){
 if(b.length<44||tag(b,0)!=='RIFF'||tag(b,8)!=='WAVE'||b.readUInt32LE(4)!==b.length-8)return false
 let align=0,data=false,bytesPerSecond
 for(let i=12;i<b.length;){
  if(i+8>b.length)return false
  const type=tag(b,i),size=b.readUInt32LE(i+4)
  i+=8
  if(i+size>b.length)return false
  if(type==='fmt '){
   if(align||size<16)return false
   let codec=b.readUInt16LE(i)
   if(codec===65534){
    if(size<40||b.readUInt16LE(i+16)<22||b.toString('hex',i+26,i+40)!=='000000001000800000aa00389b71')return false
    codec=b.readUInt16LE(i+24)
   }
   const channels=b.readUInt16LE(i+2),rate=b.readUInt32LE(i+4),bits=b.readUInt16LE(i+14)
   if(!channels||!rate||!(codec===1&&[8,16,24,32].includes(bits)||codec===3&&[32,64].includes(bits)))return false
   align=channels*bits/8
   bytesPerSecond=rate*align
   if(align!==b.readUInt16LE(i+12)||bytesPerSecond!==b.readUInt32LE(i+8))return false
  }
  if(type==='data'){
   if(data||!align||!size||size%align)return false
   meta.duration=size/bytesPerSecond
   data=true
  }
  i+=size
  if(i<b.length)i+=size%2
 }
 return data
}

// Ogg uses the non-reflected CRC-32 polynomial with no initial/final xor.
const table=Uint32Array.from({length:256},(_,n)=>{
 let value=n<<24
 for(let i=0;i<8;i++)value=(value<<1)^(value<0?0x04c11db7:0)
 return value
})
function ogg(b,meta){
 let serial,seq=0,packet=0,continued=false,opus=false,audio=false,rate,skip
 for(let i=0;i<b.length;){
  if(i+27>b.length||tag(b,i)!=='OggS'||b[i+4]!==0)return false
  const flags=b[i+5],count=b[i+26]
  if(i+27+count>b.length||flags>7||!!(flags&1)!==continued||!!(flags&2)!==(i===0))return false
  serial??=b.readUInt32LE(i+14)
  if(serial!==b.readUInt32LE(i+14)||seq++!==b.readUInt32LE(i+18))return false
  let end=i+27+count
  for(let j=0;j<count;j++){
   const size=b[i+27+j]
   if(end+size>b.length)return false
   if(!continued){
    if(packet===0){
     opus=tag(b,end,8)==='OpusHead'
     if(opus?size<19||!b[end+9]:
      size<30||tag(b,end,7)!=='\x01vorbis'||!b[end+11]||!b.readUInt32LE(end+12))return false
     rate=opus?48000:b.readUInt32LE(end+12)
     skip=opus?b.readUInt16LE(end+10):0
    }else if(packet===1){
     if(size<8||(opus?tag(b,end,8)!=='OpusTags':tag(b,end,7)!=='\x03vorbis'))return false
    }else if(!opus&&packet===2){
     if(size<8||tag(b,end,7)!=='\x05vorbis')return false
    }else if(size)audio=true
   }
   continued=size===255
   if(!continued)packet++
   end+=size
  }
  let crc=0
  for(let j=i;j<end;j++)crc=(crc<<8)^table[(crc>>>24)^(j>=i+22&&j<i+26?0:b[j])]
  if((crc>>>0)!==b.readUInt32LE(i+22))return false
  if(flags&4){
   meta.duration=(Number(b.readBigInt64LE(i+6))-skip)/rate
   return end===b.length&&!continued&&audio
  }
  i=end
 }
 return false
}

function mp3(b,meta){
 let i=0,end=b.length,frames=0,rate,samples=0
 if(tag(b,0,3)==='ID3'){
  if(end<10||b[3]<2||b[3]>4)return false
  for(const byte of b.subarray(6,10)){
   if(byte>=128)return false
   i=i*128+byte
  }
  i+=10+(b[3]===4&&(b[5]&16)?10:0)
 }
 if(end>=128&&tag(b,end-128,3)==='TAG')end-=128
 while(i<end){
  if(i+4>end||b[i]!==255||(b[i+1]&230)!==226)return false
  const version=b[i+1]>>3&3,k=b[i+2]>>4,hz=b[i+2]>>2&3
  if(version===1||!k||k===15||hz===3)return false
  const sample=[44100,48000,32000][hz]/(version===3?1:version===2?2:4)
  if(rate&&rate!==sample)return false
  rate=sample
  const bitrate=(version===3?[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320]:
   [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[k]
  i+=Math.floor((version===3?144000:72000)*bitrate/rate)+(b[i+2]>>1&1)
  samples+=version===3?1152:576
  frames++
 }
 meta.duration=samples/rate
 return i===end&&frames>=2
}

export function audioType(b,meta={}){
 if(wave(b,meta))return 'wav'
 if(ogg(b,meta))return 'ogg'
 if(mp3(b,meta))return 'mp3'
}
