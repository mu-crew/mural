// Effect of dropping edges into/out of "umbrella" nodes (fan-in or fan-out >= 8) before layout
const fs=require('fs');const dagre=require('@dagrejs/dagre');const W=260,H=96;
for(const ws of ['crew-dogfood','antony-lanes']){const g=JSON.parse(fs.readFileSync(__dirname+'/../fixtures/'+ws+'.json'));
 const ind={},outd={};g.edges.forEach(e=>{ind[e.to]=(ind[e.to]||0)+1;outd[e.from]=(outd[e.from]||0)+1});
 const um=new Set(g.nodes.filter(n=>(ind[n.id]||0)>=8||(outd[n.id]||0)>=8).map(n=>n.id));
 for(const [label,es] of [['all edges',g.edges],['umbrella edges dropped',g.edges.filter(e=>!um.has(e.to)&&!um.has(e.from))]]){
  const d=new dagre.graphlib.Graph();d.setGraph({rankdir:'TB',nodesep:40,ranksep:70});d.setDefaultEdgeLabel(()=>({}));g.nodes.forEach(n=>d.setNode(n.id,{width:W,height:H}));es.forEach(e=>d.setEdge(e.from,e.to));dagre.layout(d);
  const gr=d.graph();console.log(ws,label,'umbrellas',[...um].join(',')||'-','edges',es.length,'single-canvas',Math.round(gr.width)+'x'+Math.round(gr.height))}}
