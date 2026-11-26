const fs=require('fs');const dagre=require('@dagrejs/dagre');const ELK=require('elkjs/lib/elk.bundled.js');
const W=260,H=96;
const load=f=>JSON.parse(fs.readFileSync(f));
function stats(g){const n=g.nodes.length;const adj=new Map(g.nodes.map(x=>[x.id,[]]));const und=new Map(g.nodes.map(x=>[x.id,[]]));
 g.edges.forEach(e=>{adj.get(e.from).push(e.to);und.get(e.from).push(e.to);und.get(e.to).push(e.from)});
 const seen=new Set();let comps=0,iso=0;for(const x of g.nodes){if(seen.has(x.id))continue;comps++;const st=[x.id];seen.add(x.id);let sz=0;while(st.length){const c=st.pop();sz++;for(const y of und.get(c))if(!seen.has(y)){seen.add(y);st.push(y)}}if(sz==1)iso++}
 const indeg={};g.edges.forEach(e=>indeg[e.to]=(indeg[e.to]||0)+1);const diamonds=g.nodes.filter(x=>(indeg[x.id]||0)>=2).length;
 return {n,m:g.edges.length,comps,iso,joins:diamonds}}
function pickOpen(g,keepClosedWithOpenNeighbor=false){const keep=new Set(g.nodes.filter(n=>n.status!=='CLOSED').map(n=>n.id));
 return {nodes:g.nodes.filter(n=>keep.has(n.id)),edges:g.edges.filter(e=>keep.has(e.from)&&keep.has(e.to))}}
function unblocks(g){ // open downstream transitively reachable via blocks; cycle-safe
 const st=new Map(g.nodes.map(n=>[n.id,n.status]));const adj=new Map(g.nodes.map(n=>[n.id,[]]));g.edges.forEach(e=>adj.get(e.from).push(e.to));
 const out={};for(const n of g.nodes){const seen=new Set([n.id]);const s=[n.id];let c=0;while(s.length){const x=s.pop();for(const y of adj.get(x)){if(seen.has(y))continue;seen.add(y);if(st.get(y)!=='CLOSED')c++;s.push(y)}}out[n.id]=c}return out}
// geometry
function segX(a,b,c,d){const o=(p,q,r)=>Math.sign((q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x));return o(a,b,c)*o(a,b,d)<0&&o(c,d,a)*o(c,d,b)<0}
function crossings(edges){let c=0;for(let i=0;i<edges.length;i++)for(let j=i+1;j<edges.length;j++){const A=edges[i],B=edges[j];if(A.from===B.from||A.to===B.to||A.from===B.to||A.to===B.from)continue;
 let hit=false;for(let a=0;a<A.pts.length-1&&!hit;a++)for(let b=0;b<B.pts.length-1;b++)if(segX(A.pts[a],A.pts[a+1],B.pts[b],B.pts[b+1])){hit=true;break}if(hit)c++}return c}
function overlaps(ns){let c=0;for(let i=0;i<ns.length;i++)for(let j=i+1;j<ns.length;j++){const a=ns[i],b=ns[j];if(a.x<b.x+W&&b.x<a.x+W&&a.y<b.y+H&&b.y<a.y+H)c++}return c}
function finish(ns,es,ms){const xs=ns.map(n=>n.x),ys=ns.map(n=>n.y);const w=Math.max(...xs)+W-Math.min(...xs),h=Math.max(...ys)+H-Math.min(...ys);
 return {ms,w:Math.round(w),h:Math.round(h),aspect:+(w/h).toFixed(2),crossings:crossings(es),overlaps:overlaps(ns)}}
function runDagre(g,o){const t=performance.now();const d=new dagre.graphlib.Graph();d.setGraph({rankdir:'TB',nodesep:o.nodesep,ranksep:o.ranksep,ranker:o.ranker||'network-simplex'});d.setDefaultEdgeLabel(()=>({}));
 g.nodes.forEach(n=>d.setNode(n.id,{width:W,height:H}));g.edges.forEach(e=>d.setEdge(e.from,e.to));dagre.layout(d);const ms=performance.now()-t;
 const ns=g.nodes.map(n=>{const p=d.node(n.id);return {id:n.id,x:p.x-W/2,y:p.y-H/2}});
 const es=g.edges.map(e=>({from:e.from,to:e.to,pts:d.edge(e.from,e.to).points}));return finish(ns,es,ms)}
async function runElk(g,o){const elk=new ELK();const t=performance.now();
 const graph={id:'r',layoutOptions:{'elk.algorithm':'layered','elk.direction':'DOWN','elk.spacing.nodeNode':String(o.nodesep),'elk.layered.spacing.nodeNodeBetweenLayers':String(o.ranksep),'elk.layered.spacing.edgeNodeBetweenLayers':'20','elk.edgeRouting':o.routing||'POLYLINE','elk.separateConnectedComponents':'true','elk.spacing.componentComponent':String(o.nodesep*2),'elk.layered.crossingMinimization.strategy':o.cm||'LAYER_SWEEP','elk.layered.nodePlacement.strategy':o.np||'NETWORK_SIMPLEX'},
  children:g.nodes.map(n=>({id:n.id,width:W,height:H})),edges:g.edges.map((e,i)=>({id:'e'+i,sources:[e.from],targets:[e.to]}))};
 const r=await elk.layout(graph);const ms=performance.now()-t;const pos=new Map(r.children.map(c=>[c.id,c]));
 const ns=r.children.map(c=>({id:c.id,x:c.x,y:c.y}));
 const es=r.edges.map((e,i)=>{const s=e.sections[0];return {from:g.edges[i].from,to:g.edges[i].to,pts:[s.startPoint,...(s.bendPoints||[]),s.endPoint]}});return finish(ns,es,ms)}
const med=a=>{a=[...a].sort((x,y)=>x-y);return a[a.length>>1]};
async function bench(name,g,o,N=15){const res={};
 for(const [k,fn] of [['dagre',()=>runDagre(g,o)],['elk',()=>runElk(g,o)]]){
  const first=await fn();const times=[first.ms];let last=first;for(let i=0;i<N;i++){last=await fn();times.push(last.ms)}
  res[k]={cold_ms:+first.ms.toFixed(1),median_ms:+med(times.slice(1)).toFixed(1),p_max_ms:+Math.max(...times.slice(1)).toFixed(1),w:last.w,h:last.h,aspect:last.aspect,crossings:last.crossings,overlaps:last.overlaps}}
 console.log(name,JSON.stringify(stats(g)));console.table(res);return res}
(async()=>{
 const o={nodesep:40,ranksep:70};
const dir=__dirname+'/../fixtures/';
 for(const ws of ['crew-dogfood','antony-lanes']){const g=load(dir+ws+'.json');
  await bench(ws+' ALL',g,o);
  const op=pickOpen(g);await bench(ws+' OPEN-ONLY',op,o);
  const u=unblocks(g);console.log(ws,'unblocks top',Object.entries(u).sort((a,b)=>b[1]-a[1]).slice(0,3).join(' '))}
 // dagre ranker / elk variants on antony-lanes
 const g=load(dir+'antony-lanes.json');
 for(const r of ['network-simplex','tight-tree','longest-path']){console.log('dagre ranker',r,JSON.stringify(runDagre(g,{...o,ranker:r})))}
 for(const [r,cm,np] of [['POLYLINE','LAYER_SWEEP','NETWORK_SIMPLEX'],['ORTHOGONAL','LAYER_SWEEP','NETWORK_SIMPLEX'],['SPLINES','LAYER_SWEEP','NETWORK_SIMPLEX'],['POLYLINE','LAYER_SWEEP','BRANDES_KOEPF'],['POLYLINE','LAYER_SWEEP','LINEAR_SEGMENTS']])console.log('elk',r,np,JSON.stringify(await runElk(g,{...o,routing:r,np})))
 // scale stress: synthetic layered DAG
 for(const N of [200,400,800]){const nodes=[],edges=[];for(let i=0;i<N;i++){nodes.push({id:'n'+i,status:'OPEN'});if(i>0)edges.push({from:'n'+Math.max(0,i-1-Math.floor(Math.random()*8)),to:'n'+i,kind:'blocks'});if(i>3&&i%3==0)edges.push({from:'n'+(i-2-Math.floor(Math.random()*6)),to:'n'+i})}
  const d=edges.filter((e,i,a)=>a.findIndex(x=>x.from==e.from&&x.to==e.to)==i&&e.from!==e.to);const gg={nodes,edges:d};const a=runDagre(gg,o);const b=await runElk(gg,o);console.log('synthetic',N,'dagre ms',a.ms.toFixed(0),'elk ms',b.ms.toFixed(0))}
})()
