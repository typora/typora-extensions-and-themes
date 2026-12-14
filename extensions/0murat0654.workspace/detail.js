import {slash} from './core.js'
import {database} from './ui.js'
const v=window.typora.view
let root='',file='',last='',busy=false
const open=p=>v.openFile(root+'/'+p)
const db=database(document.querySelector('main'),{},open)
v.onActiveFile(a=>{root=slash(a.folder||'');file=slash(a.path||'');last='';tick()})
async function tick(){
  if(busy)return
  busy=true
  try{
    const r=root,index=await v.storage.get('currentIndex')
    const data=index&&index.root===r?index:null
    if(r!==root)return
    const key=JSON.stringify(data)+file
    if(key!==last){last=key;db(data||{notes:[]},file.slice(root.length+1))}
  }finally{busy=false}
}
setInterval(tick,900)
