export const slash = s => s.replaceAll('\\','/').replace(/\/+$/,'')
const fold = s => s.normalize('NFC').toLowerCase()
const stem = p => p.replace(/\.(md|markdown|mdown)$/i,'')
export const markdown = p => stem(p)!==p
export function parse(path,source){
  const front=source.match(/^\uFEFF?(---|\+\+\+)\r?\n([\s\S]*?)\r?\n\1\s*(?:\n|$)/)?.[2]||''
  const field=k=>(front.match(new RegExp('^'+k+'\\s*[:=]\\s*(.+)$','im'))?.[1]||'').trim().replace(/^["']|["']$/g,'')
  let fence=''
  const body=source.split(/\r?\n/).filter(line=>{
    const f=line.match(/^ {0,3}([~`]{3,})/)?.[1]
    if(fence){if(f?.startsWith(fence))fence='';return false}
    if(f){fence=f;return false}
    return !/^(?:    |\t)/.test(line)
  }).join('\n').replace(/<!--[\s\S]*?-->|(`+).*?\1/g,'')
  const refs=[]
  for(const m of body.matchAll(/(?<!\\)\[\[([^\]|\n]+)(?:\|[^\]\n]*)?\]\]|(?<!!)\[[^\]\n]*\]\((?:<([^>]+)>|([^\s)]+))(?:\s+"[^"]*")?\)/g)){
    let target=(m[1]||m[2]||m[3]).split('#')[0].trim()
    if(!target||/^[a-z]+:|^\/\//i.test(target))continue
    try{target=decodeURIComponent(target)}catch{}
    if(!m[1]&&!markdown(target)&&/\.\w+$/.test(target))continue
    refs.push({target:slash(target),wiki:!!m[1]})
  }
  const tags=[...new Set([...field('tags').replace(/[\[\]"']/g,'').split(/[\s,]+/),...Array.from(body.matchAll(/(?:^|\s)#([\p{L}\d_/-]+)/gu),m=>m[1])].filter(Boolean))]
  return {path,title:field('title')||body.match(/^#\s+(.+)$/m)?.[1]?.trim()||stem(path.split('/').pop()),id:field('id')||path,type:field('type')||'Note',tags,refs}
}
export function graph(records){
  const notes=records.map(n=>({...n,out:[],back:[],missing:[]}))
  const exact=new Map(), names=new Map()
  for(const n of notes){
    exact.set(fold(n.path),n)
    for(const key of new Set([stem(n.path.split('/').pop()),n.title].map(fold))){
      if(!names.has(key))names.set(key,[])
      names.get(key).push(n)
    }
  }
  for(const n of notes)for(const {target, wiki} of n.refs){
    const rel=n.path.split('/').slice(0,-1)
    if(target.startsWith('/'))rel.length=0
    let invalid=false
    for(const part of target.split('/')){
      if(part==='..'){if(!rel.length)invalid=true;rel.pop()}
      else if(part&&part!=='.')rel.push(part)
    }
    const lookup=p=>exact.get(fold(markdown(p)?p:p+'.md'))
    const matches=wiki&&!target.includes('/')?names.get(fold(stem(target)))||[]:[]
    const hit=!invalid&&(lookup(rel.join('/'))||(wiki&&target.includes('/')&&lookup(target))||(matches.length===1&&matches[0]))
    if(hit){
      if(!n.out.includes(hit.path)){n.out.push(hit.path);hit.back.push(n.path)}
    }else n.missing.push(target+(matches.length>1?' (ambiguous)':' (unresolved)'))
  }
  return notes
}
export function filter(notes,q='',type=''){
  const terms=fold(q).trim().split(/\s+/)
  return notes.filter(n=>(!type||n.type===type)&&terms.every(t=>fold([n.title,n.path,n.type,n.id,...n.tags.map(x=>'#'+x)].join(' ')).includes(t)))
}
export function wiki(from,to){
  const a=slash(from).split('/').slice(0,-1), b=slash(to).split('/')
  while(a.length&&b.length>1&&fold(a[0])===fold(b[0])){a.shift();b.shift()}
  const p='../'.repeat(a.length)+b.join('/')
  if(/[[\]#|%\r\n]/.test(p))throw Error('Rename this file before using wiki syntax')
  return '[['+p.replace(/\.md$/i,'')+']]'
}
export const templates={
 Foundation:['Definition in my own words','Mechanism • What changes and why?','Worked example and counterexample','Check • Explain it from memory and predict a new case','Connections'],
 Investigation:['Objective and decision','Questions and competing explanations','Evidence\n\n| Source | Observation | Reliability |\n| --- | --- | --- |\n| | | |','Conclusion and reasoning','Unknowns and next test'],
 Implementation:['Outcome and prerequisites','Architecture and interfaces','Steps\n\n1. Prepare\n2. Build\n3. Run','Code\n\n```\n\n```','Validation • Expected and actual results','Limitations and rollback'],
 Workflow:['Trigger and inputs','Procedure\n\n1. Prepare inputs\n2. Perform the work\n3. Record the result','Outputs and destination','Checks\n\n- [ ] Verify quality\n- [ ] Handle exceptions','Reuse • What should change next time?'],
 Experiment:['Hypothesis and falsifiable prediction','Method • Variables, controls and sample','Observations\n\n| Trial | Prediction | Result |\n| --- | --- | --- |\n| 1 | | |','Outcome and alternative explanations','Next action and replication']
}
export class Registry extends Map{
  add(id,title,description,run){
    if(this.has(id))throw Error('Duplicate command '+id)
    this.set(id,{id,title,description,run})
  }
  search(q){return [...this.values()].filter(c=>fold(c.title+' '+c.description).includes(fold(q)))}
}
export function commands(io){
  const r=new Registry()
  for(const [name,sections] of Object.entries(templates))r.add(name.toLowerCase(),name,sections[0],()=>io.insert('---\ntype: '+name+'\nid: '+crypto.randomUUID()+'\ntags: []\n---\n\n# '+name+'\n\n'+sections.map(x=>'## '+x+'\n\n').join('')))
  r.add('reference','Link a note','Insert a wiki reference [[',()=>io.pick(false))
  r.add('links','Linked notes','Inspect backlinks and unresolved references',()=>io.pick(true))
  r.add('refresh','Refresh index','Discover changes on disk',io.refresh)
  return r
}
