/* wiki-plugin-termflow - 0.3.0 - Sat, 18 Jul 2026 00:02:23 GMT */
(()=>{var j=t=>String(t).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"),K=t=>t==="localhost"||t==="127.0.0.1"||t==="::1"||t==="[::1]"||t.endsWith(".localhost"),B=(t,e)=>K(t)||!!e,A=(t,e="http:")=>t.service?t.service.replace(/\/$/,""):`${e==="https:"?"https":"http"}://terminal.localhost`,I=t=>(String(t||"").match(/#\s*wiki-workflow:\s*(.+)/)||[])[1]?.trim(),G=new Set(["done","page","status"]),C=t=>{let e=String(t||"").trim();if(!e)return{kind:"shell",expr:""};let[n,...r]=e.split(/\s+/);return G.has(n)?{kind:n,expr:r.join(" ")}:{kind:"shell",expr:e}},O=/^#.*?\bstep\s+([A-Za-z0-9_-]+)\b(.*)$/,U=/[─\s]+$/,P=t=>{let e=0,n=t.length;for(;e<n&&t[e].trim()==="";)e++;for(;n>e&&t[n-1].trim()==="";)n--;return t.slice(e,n)},Y=t=>{let e=P(t);if(e.length>=2&&/^if .+; then$/.test(e[0])){let n=-1;for(let r=e.length-1;r>0;r--)if(e[r].trim()==="fi"){n=r;break}if(n>0)return P(e.slice(1,n)).join(`
`)}return e.join(`
`)},S=t=>{let e=String(t||"").split(`
`),n=e.findIndex(l=>O.test(l));if(n===-1)return{preamble:e.join(`
`).replace(/\n+$/,""),steps:[]};let r=e.slice(0,n).join(`
`).replace(/\n+$/,""),o=[],i=null,p=[],d=()=>{i&&(i.body=Y(p),o.push(i),p=[])};for(let l=n;l<e.length;l++){let h=e[l].match(O);if(h){d();let w=h[2].replace(U,""),g=w.search(/\bneeds:/),L=g>=0?w.slice(0,g):w,k=g>=0?w.slice(g).replace(/^needs:\s*/,"").trim():"";i={id:h[1]},k&&(i.guard=k),/\btty\b/.test(L)&&(i.tty=!0)}else i&&p.push(e[l])}return d(),{preamble:r,steps:o}},Z=t=>`# \u2500\u2500 step ${t.id}${t.tty?" tty":""}${t.guard?` needs: ${t.guard}`:""} \u2500\u2500`,F=t=>t.guard&&C(t.guard).kind==="shell"?`if ${t.guard}; then
${t.body||""}
fi`:t.body||"",H=t=>`#!/usr/bin/env bash
# wiki-workflow: ${t||"workflow"}

# \u2500\u2500 guards \u2500\u2500
# define guard functions here, then reference them with:  needs: <fn>`,z=(t,e)=>`${(t||"").replace(/\n+$/,"")}
`+e.map(n=>`
${Z(n)}
${F(n)}
`).join(""),M=(t,e)=>{let n=new Map((t||[]).map(r=>[r.id,r]));return e.map(r=>{let o=n.get(r.id)||{};return{id:r.id,body:r.body,...o.guard?{guard:o.guard}:{},...o.tty?{tty:!0}:{}}})},N=(t,e)=>`${(t||"").replace(/\n+$/,"")}
${e}`,_=t=>({type:"edit",id:t.id,item:t});var Q=(t,e)=>{for(let n of document.querySelectorAll(".page"))if($(n).data("key")===t){let r=n.querySelector(`.item[data-id="${e}"]`);if(r)return r}return document.querySelector(`.item[data-id="${e}"]`)},V=async(t,e)=>(await(await fetch(`${t}/terminal/run`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:e})})).json()).exit,X=()=>{let t=window.workflow=window.workflow||{};return t.evaluators||={},t.runners||={},t.scriptOf||={},t.locks||=new Map,t.setLock||(t.setLock=(e,n,r)=>{let o=t.locks.get(e);o||t.locks.set(e,o=new Map),o.set(n,r);let i=Q(e,n);i&&$(i).trigger("workflow-lock",[r])},t.getLock=(e,n)=>t.locks.get(e)?.get(n)),t.evaluators.shell||=async(e,n)=>{let r=N(n.preamble,e);try{let o=await fetch(`${n.base}/terminal/check`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({guards:[{id:"g",test:r}]})});if(o.ok){let i=await o.json();if(i.results&&"g"in i.results)return i.results.g===!0}}catch{}try{return await V(n.base,r)===0}catch{return!1}},t.evaluators.done||=async(e,n)=>(e.trim()==="all"?n.priorIds:e.split(/\s+/).filter(Boolean)).every(o=>n.done.has(o)),t},b=X(),tt=`
  .termflow-item { border:1px solid #ddd; border-radius:4px; padding:6px 8px;
    background:#fafafa }
  .termflow-item .tf-head { font-weight:bold; margin-bottom:4px }
  .termflow-item .tf-steps { margin:0 0 6px; padding-left:20px;
    font-family:monospace; font-size:12px }
  .termflow-item .tf-steps li { margin:1px 0; white-space:nowrap; overflow:hidden;
    text-overflow:ellipsis }
  .termflow-item .tf-steps li.locked { color:#bbb }
  .termflow-item .tf-steps li.running { color:#1565c0 }
  .termflow-item .tf-steps li.done { color:#0a7a32 }
  .termflow-item .tf-steps li.failed { color:#cd3131 }
  .termflow-item .tf-steps li .st { margin-right:4px }
  .termflow-item .tf-steps li .g { color:#aaa }
  .termflow-item .tf-tools button { margin-right:4px; font-size:11px }
  .termflow-item .tf-status { font-size:11px; color:#888; margin-top:4px;
    white-space:pre-wrap }
  .termflow-item .tf-login { font-size:11px; margin:4px 0; padding:3px 6px;
    border-radius:3px; display:none }
  .termflow-item.tf-readonly .tf-login { display:block; background:#fff8e6;
    border-left:3px solid #ffb000; color:#7a5b00 }
  .termflow-item.tf-readonly .tf-run { opacity:.5; cursor:not-allowed }
`,et=()=>{if(document.getElementById("termflow-plugin-style"))return;let t=document.createElement("style");t.id="termflow-plugin-style",t.textContent=tt,document.head.appendChild(t)},D=(t,e)=>{et(),t.append(`
    <div class="termflow-item">
      <div class="tf-head">\u2699 <span class="tf-title">workflow</span></div>
      <ol class="tf-steps"></ol>
      <div class="tf-login"></div>
      <div class="tf-tools">
        <button class="tf-run" title="run the workflow step by step, honouring guards">run workflow</button>
        <button class="tf-gen" title="rebuild the script from the page's runnable items">generate \u21BB</button>
        <button class="tf-copy" title="copy the workflow script">copy</button>
      </div>
      <div class="tf-status"></div>
    </div>
  `)},nt=async t=>{try{return(await fetch(`${t}/terminal/health`,{signal:AbortSignal.timeout(1500)})).ok}catch{return!1}},q=t=>(t.data("data")||{}).title||t.find("h1").first().text().trim()||"workflow",R=async(t,e)=>{if(!t)return!0;let{kind:n,expr:r}=C(t),o=b.evaluators[n];if(!o)return!1;try{return await o(r,e)}catch{return!1}},W=(t,e,n)=>t.find(`li[data-step="${e}"]`).removeClass("locked ready running done failed").addClass(n),rt=(t,e,n)=>{t.empty();for(let{s:r,pass:o}of e){let i=(r.body||"").split(`
`)[0],p=n.has(r.id),d=p?"done":o?"ready":"locked",l=p?"\u2713":o?r.tty?"\u2328":"\u25B6":"\u{1F512}";t.append(`<li class="${d}" data-step="${r.id}"><span class="st">${l}</span>${j(i)}${r.guard?` <span class="g">(needs ${j(r.guard)})</span>`:""}</li>`)}},ot=(t,e,n)=>{let r=t.parents(".page"),o=t.find(".termflow-item"),i=r.data("key")||"page",p=t.find(".tf-steps"),d=t.find(".tf-status"),l=new Set,h=()=>{try{return!!wiki.pageHandler&&wiki.pageHandler.useLocalStorage()===!1}catch{return!1}},w=()=>{let f=h();o.toggleClass("tf-readonly",!f),t.find(".tf-run").prop("disabled",!f),t.find(".tf-login").text(f?"":"\u{1F512} log in as the site owner to run \u2014 each step is recorded in the page history")},g=async()=>{let{preamble:f,steps:y}=S(e.text);t.find(".tf-title").text(I(e.text)||q(r));let m=[],s=[];for(let u of y){let c=await R(u.guard,{base:n,preamble:f,done:l,priorIds:[...m]});s.push({s:u,pass:c}),m.push(u.id)}for(let{s:u,pass:c}of s)b.setLock(i,u.id,{locked:!c,guard:u.guard});return rt(p,s,l),w(),y},L=()=>{let f=[];r.find(".item").each((x,v)=>{let a=$(v).data("item");if(!a||a.id===e.id||!b.runners[a.type])return;let T=b.scriptOf[a.type]?b.scriptOf[a.type](a):a.text||"";f.push({id:a.id,body:T})});let{preamble:y,steps:m}=S(e.text),s=M(m,f),u=z(y||H(I(e.text)||q(r)),s),c={...e,text:u};t.data("item",c),t.empty().off(),D(t,c),J(t,c),wiki.pageHandler.put(r,{type:"edit",id:e.id,item:c})},k=async()=>{if(!h()){w(),d.text("not logged in \u2014 log in as the site owner to run (each step is recorded in the page history)");return}let f=await g(),{preamble:y}=S(e.text),m=[];for(let s of f){let u=await R(s.guard,{base:n,preamble:y,done:l,priorIds:[...m]});if(m.push(s.id),!u){d.text(`stopped at step ${s.id}: guard \`${s.guard}\` not met`);return}if(s.tty){d.text(`step ${s.id} is interactive \u2014 run it in its own terminal, then press \u201Crun workflow\u201D again to continue`);return}let c=r.find(`.item[data-id="${s.id}"]`).get(0),x=c&&$(c).data("item"),v=x&&b.runners[x.type];if(!v){d.text(`step ${s.id}: no runner for type ${x?.type||"?"}`);return}W(p,s.id,"running");let a;try{a=await v({item:x,$item:$(c),body:s.body})}catch(T){a={ok:!1,exit:-1,output:String(T)}}if(a.item){$(c).data("item",a.item);try{wiki.pageHandler.put(r,_(a.item))}catch{}}if(l.add(s.id),W(p,s.id,a.ok?"done":"failed"),!a.ok){d.text(`step ${s.id} exited ${a.exit}; stopping`);return}await g()}d.text("workflow complete")};t.find(".tf-run").on("click",k),t.find(".tf-gen").on("click",L),t.find(".tf-copy").on("click",()=>navigator.clipboard.writeText(e.text));let E;r.off(`terminal-result.tf-${e.id}`).on(`terminal-result.tf-${e.id}`,()=>{clearTimeout(E),E=setTimeout(g,300)}),g()},J=async(t,e)=>{t.find(".tf-head, .tf-steps").on("dblclick",()=>wiki.textEditor(t,e));let n=t.parents(".page").data("site")||window.location.hostname;if(!B(n,window.isLocalMirror))return;let r=t.find(".termflow-item");if(r.data("tf-bound"))return;r.data("tf-bound",!0);let o=A(e,window.location.protocol);if(!await nt(o)){t.find(".tf-status").text("terminal service unreachable \u2014 gating disabled");return}ot(t,e,o)};typeof window<"u"&&(window.plugins.termflow={emit:D,bind:J});})();
//# sourceMappingURL=termflow.js.map
