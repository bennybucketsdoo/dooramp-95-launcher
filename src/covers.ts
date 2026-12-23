// Read embedded raster artwork only. Never load a game document or follow a
// game-supplied URL in the launcher.
export type Artwork={mime:string,bytes:Buffer}
export function extractCover(html:Buffer):Artwork|undefined {
  const source=html.toString('utf8')
  const tag=Array.from(source.matchAll(/<img\b[^>]*>/gi)).find(m=>
    /\sid\s*=\s*(?:"cover"|'cover'|cover(?=\s|>))/i.test(m[0]))?.[0]
  const start=tag?.match(/\ssrc\s*=\s*["'](data:image\/[^"']+)["']/i)
  const uri=tag?start?.[1]:source.match(/\.src\s*=\s*(?:new URL\(\s*)?["'](data:image\/[^"']+)["']/i)?.[1]
  if(!uri||uri.length>16*1024*1024)return
  const data=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(uri)
  if(!data)return
  const bytes=Buffer.from(data[2],'base64')
  const mime=data[1].toLowerCase()
  if(bytes.length<32)return
  if(mime==='image/png'){
    if(bytes.toString('hex',0,8)!=='89504e470d0a1a0a'||bytes.toString('ascii',12,16)!=='IHDR')return
    const w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20)
    if(!w||!h||w>8192||h>8192||w*h>24000000)return
  }
  if(mime==='image/jpeg'&&bytes.readUInt16BE(0)!==0xffd8)return
  if(mime==='image/webp'&&(bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP'))return
  return {mime,bytes}
}
