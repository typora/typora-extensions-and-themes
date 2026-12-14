import {commands,graph,parse,markdown,slash,wiki} from './core.js'
const {workspace,document:doc,editor,ui,storage}=typora
let snapshot={root:'',notes:[]}, pending
async function scan(){
  const root=slash((await workspace.folders())[0]||'')
  if(!root){snapshot={root,notes:[]};await storage.remove('currentIndex');return snapshot}
  const files=await workspace.listFiles(root)
  const records=[]
  let errors=0
  for(const file of files.filter(markdown)){
    const path=slash(file)
    const rel=path.toLowerCase().startsWith(root.toLowerCase()+'/')?path.slice(root.length+1):path
    if(!rel||rel.startsWith('/')||rel.includes(':')||rel.split('/').includes('..'))continue
    try{records.push(parse(rel,await workspace.readFile(file)))}catch{errors++}
  }
  if(root!==slash((await workspace.folders())[0]||''))throw Error('Workspace changed during indexing')
  const next={root,notes:graph(records),errors,limit:files.length>=5000}
  if(!snapshot.root||JSON.stringify(next)!==JSON.stringify(snapshot))await storage.set('currentIndex',next)
  snapshot=next
  return snapshot
}
function refresh(){return pending??=scan().finally(()=>pending=null)}
async function pick(links){
  const {root,notes}=await refresh()
  const file=slash((await doc.info())?.path||'')
  const current=notes.find(n=>(root+'/'+n.path).toLowerCase()===file.toLowerCase())
  if(!current)return ui.toast('Save this note in the open workspace first.')
  const list=links?[...current.back.map(p=>'Incoming · '+p),...current.out.map(p=>'Outgoing · '+p),...current.missing]:
    notes.map(n=>({label:n.title,description:n.path,value:n.path}))
  if(!list.length)return ui.toast('No links found')
  const path=await ui.quickPick(list,{placeholder:links?'Connections':'Find a note'})
  if(!links&&path&&notes.some(n=>n.path===path)&&file===slash((await doc.info())?.path||''))await editor.insertMarkdown(wiki(current.path,path))
}
export function activate(ctx){
  const registry=commands({
    insert:md=>editor.insertMarkdown(md),pick,
    refresh:async()=>ui.toast((await refresh()).notes.length+' notes'),
  })
  registry.add('palette','Workspace commands','Search descriptions',async()=>{
    const q=await ui.input({prompt:'Command name or description',value:''})
    if(q==null)return
    const id=await ui.quickPick(registry.search(q).filter(c=>c.id!=='palette').map(c=>({label:c.title,description:c.description,value:c.id})),{placeholder:'Choose command'})
    if(id)await registry.get(id)?.run()
  })
  for(const c of registry.values())ctx.subscriptions.push(typora.commands.register(c.id,async()=>{
    try{await c.run()}catch(e){await ui.toast(String(e))}
  }))
  const run=()=>refresh().catch(e=>console.warn(String(e)))
  const timer=setInterval(run,60000)
  ctx.subscriptions.push(()=>clearInterval(timer))
  run()
}

