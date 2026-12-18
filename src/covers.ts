// The first release with David Anderegg is v1.7.0-alpha.5.
// Compare numbers, including the alpha number, rather than sorting tags as text.
export type Cover = 'classic' | 'david'
export function versionCover(id:string):Cover|undefined {
  if(/^playtest-/i.test(id))return 'classic'
  const match=/^v?(\d+)\.(\d+)\.(\d+)(?:[-.]alpha[.-]?(\d+))?(?:$|[+.-])/i.exec(id)
  if(!match)return undefined
  const [,major,minor,patch,alpha]=match.map(Number)
  if(major!==1)return major>1?'david':'classic'
  if(minor!==7)return minor>7?'david':'classic'
  if(patch>0)return 'david'
  return alpha<5?'classic':'david'
}

// Local imports have hash-based IDs. Only inspect text, never parse the
// imported document into the launcher or let it supply a resource URL.
const imports=new Map<string,Cover>()
export function coverFor(id:string,read:()=>Buffer):Cover{
  const known=versionCover(id)??imports.get(id)
  if(known)return known
  try{
    const embedded=read().toString('utf8').match(/\bv\d+\.\d+\.\d+(?:-alpha\.\d+)?/i)
    const result=versionCover(embedded?.[0]??'')??'classic'
    imports.set(id,result)
    return result
  }catch{return 'classic'}
}
