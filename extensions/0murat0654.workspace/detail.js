import {slash} from './core.js'
import {database} from './ui.js'

const view=window.typora.view
const main=document.querySelector('main')
const open=view.openFile ? path=>view.openFile(root+'/'+path) : null
const draw=database(main,{},open)
let root='',file='',last='',busy=false
function active(a){
  file=slash(a?.path||'')
  last=''
  tick()
}
if(view.onActiveFile)view.onActiveFile(active)
else view.onDocument(active)
async function tick(){
  if(busy)return
  busy=true
  try{
    const index=await view.storage.get('currentIndex')
    const key=JSON.stringify(index)+file
    if(key===last)return
    root=index?.root||''
    draw(index||{notes:[]},file.startsWith(root+'/')?file.slice(root.length+1):'')
    last=key
  }finally{busy=false}
}
tick()
setInterval(tick,2000)
