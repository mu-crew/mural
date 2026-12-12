const fs=require('fs');const dagre=require('@dagrejs/dagre');const W=260,H=96;
const dir=__dirname+'/../fixtures/';
function comps(g){const und=new Map(g.nodes.map(n=>[n.id,[]]));g.edges.forEach(e=>{und.get(e.from).push(e.to);und.get(e.to).push(e.from)});const seen=new Set(),out=[];
 for(const n of g.nodes){if(seen.has(n.id))continue;const c=[n.id];seen.add(n.id);for(let i=0;i<c.length;i++)for(const y of und.get(c[i]))if(!seen.has(y)){seen.add(y);c.push(y)}out.push(new Set(c))}return out}
function segX(a,b,c,d){const o=(p,q,r)=>Math.sign((q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x));return o(a,b,c)*o(a,b,d)<0&&o(c,d,a)*o(c,d,b)<0}
function layoutPacked(g,target=1.6,gap=60){const t=performance.now();const cs=comps(g);const boxes=[];
 for(const c of cs){const d=new dagre.graphlib.Graph();d.setGraph({rankdir:'TB',nodesep:40,ranksep:70});d.setDefaultEdgeLabel(()=>({}));
  g.nodes.filter(n=>c.has(n.id)).forEach(n=>d.setNode(n.id,{width:W,height:H}));g.edges.filter(e=>c.has(e.from)).forEach(e=>d.setEdge(e.from,e.to));dagre.layout(d);
  const gr=d.graph();boxes.push({d,w:gr.width,h:gr.height,size:c.size,ids:[...c]})}
 boxes.sort((a,b)=>b.h*b.w-a.h*a.w);const area=boxes.reduce((s,b)=>s+(b.w+gap)*(b.h+gap),0);const maxW=Math.max(Math.sqrt(area*target),boxes[0].w);
 let x=0,y=0,rowH=0,tw=0;const pos=new Map();const edges=[];
 for(const b of boxes){if(x>0&&x+b.w>maxW){x=0;y+=rowH+gap;rowH=0}
  for(const id of b.ids){const p=b.d.node(id);pos.set(id,{x:x+p.x-W/2,y:y+p.y-H/2})}
  for(const e of b.d.edges()){edges.push({from:e.v,to:e.w,pts:b.d.edge(e).points.map(p=>({x:p.x+x,y:p.y+y}))})}
  x+=b.w+gap;tw=Math.max(tw,x-gap);rowH=Math.max(rowH,b.h)}
 const th=y+rowH;const ms=performance.now()-t;let cr=0;
 for(let i=0;i<edges.length;i++)for(let j=i+1;j<edges.length;j++){const A=edges[i],B=edges[j];if(A.from===B.from||A.to===B.to||A.from===B.to||A.to===B.from)continue;let h=false;for(let a=0;a<A.pts.length-1&&!h;a++)for(let b=0;b<B.pts.length-1;b++)if(segX(A.pts[a],A.pts[a+1],B.pts[b],B.pts[b+1])){h=true;break}if(h)cr++}
 return {ms:+ms.toFixed(1),comps:cs.length,w:Math.round(tw),h:Math.round(th),aspect:+(tw/th).toFixed(2),crossings:cr,pos}}
for(const ws of ['crew-dogfood','antony-lanes']){const g=JSON.parse(fs.readFileSync(dir+ws+'.json'));const ts=[];let r;for(let i=0;i<15;i++){r=layoutPacked(g);ts.push(r.ms)}ts.sort((a,b)=>a-b);
 const {pos,...rest}=r;console.log(ws,'dagre+shelfpack',JSON.stringify({...rest,median_ms:ts[7]}));
 // search highlight: filter + pan center
 const q='lane';const t=performance.now();const hits=g.nodes.filter(n=>(n.id+' '+n.title+' '+n.status).toLowerCase().includes(q));const c=pos.get(hits[0]?.id)||{x:0,y:0};
 console.log(' search',hits.length,'hits in',(performance.now()-t).toFixed(2),'ms; pan center',Math.round(c.x+W/2),Math.round(c.y+H/2));
 // open+1hop closed context
 const open=new Set(g.nodes.filter(n=>n.status!=='CLOSED').map(n=>n.id));const ctx=new Set(open);g.edges.forEach(e=>{if(open.has(e.to))ctx.add(e.from);if(open.has(e.from))ctx.add(e.to)});
 const g2={nodes:g.nodes.filter(n=>ctx.has(n.id)),edges:g.edges.filter(e=>ctx.has(e.from)&&ctx.has(e.to))};const r2=layoutPacked(g2);console.log(' collapsed(open+1hop closed ctx)',g2.nodes.length,'nodes',g2.edges.length,'edges',JSON.stringify({ms:r2.ms,w:r2.w,h:r2.h,aspect:r2.aspect,crossings:r2.crossings}))
 // unblocks timing + largest comp
 const cs=comps(g).map(c=>c.size).sort((a,b)=>b-a);console.log(' comp sizes',cs.slice(0,8).join(','),'... singletons',cs.filter(x=>x==1).length)}
// umbrella handling: drop edges touching nodes with fan-in/out >= 8 (render as a header/badge instead), then shelf-pack
for(const ws of ['crew-dogfood','antony-lanes']){const g=JSON.parse(fs.readFileSync(dir+ws+'.json'));const ind={},outd={};g.edges.forEach(e=>{ind[e.to]=(ind[e.to]||0)+1;outd[e.from]=(outd[e.from]||0)+1});
 const um=new Set(g.nodes.filter(n=>(ind[n.id]||0)>=8||(outd[n.id]||0)>=8).map(n=>n.id));const g2={nodes:g.nodes,edges:g.edges.filter(e=>!um.has(e.from)&&!um.has(e.to))};
 const {pos,...r}=layoutPacked(g2);console.log(ws,'dagre+shelfpack, umbrella edges dropped',[...um].join(','),JSON.stringify(r))}
