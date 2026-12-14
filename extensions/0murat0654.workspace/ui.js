import {filter} from './core.js'
export function el(tag,text='',cls=''){
  const e=document.createElement(tag);e.className=cls;e.textContent=text;return e
}
export function database(root,spec,open,save=()=>{}){
  const search=el('input'),type=el('select'),list=el('section'),status=el('small'),bar=el('header')
  search.placeholder='Search notes, folders or #tags'
  search.setAttribute('aria-label',search.placeholder)
  search.value=spec.query||''
  type.title='Filter by note type'
  bar.append(search,type)
  root.append(bar,status,list)
  let data={notes:[]},current=''
  function draw(){
    const notes=filter(data.notes,search.value,type.value)
    status.textContent=notes.length+' of '+data.notes.length+' notes'+(data.errors?' · '+data.errors+' skipped':'')+(data.limit?' · file limit reached':'')
    list.replaceChildren()
    if(data.folders&&search.value&&!type.value){
      for(const folder of data.folders.filter(p=>p.toLowerCase().includes(search.value.toLowerCase()))){
        list.append(el('small','Folder · '+folder))
      }
    }
    const active=data.notes.find(n=>n.path===current)
    function row(n){
      const b=el('button',n.title,'row')
      b.append(el('small',[n.path,n.type,...n.tags.map(t=>'#'+t)].join('  ·  ')))
      if(!open)b.disabled=true
      else b.onclick=()=>Promise.resolve(open(n.path)).catch(e=>status.textContent=String(e))
      list.append(b)
    }
    if(active&&!search.value&&!type.value){
      for(const [label,paths] of [['Backlinks',active.back],['Linked notes',active.out]]){
        list.append(el('h4',label+'  '+paths.length))
        for(const p of paths)row(data.notes.find(n=>n.path===p))
      }
      for(const m of active.missing)list.append(el('small',m))
      list.append(el('h4','Workspace'))
    }
    notes.forEach(row)
  }
  search.oninput=type.onchange=()=>{Object.assign(spec,{query:search.value,type:type.value});draw();save()}
  return (next,file='')=>{
    data=next;current=file
    type.replaceChildren(new Option('All types',''),...[...new Set(next.notes.map(n=>n.type))].sort().map(t=>new Option(t,t)))
    type.value=spec.type||''
    draw()
  }
}

