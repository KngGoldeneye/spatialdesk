import{E as e,c as t,i as n}from"./net-Dk44IJVs.js";var r=n.getMap(`files`),i=()=>new Map([...t].filter(([,e])=>e.get(`type`)===`document`).map(([,e])=>[e.get(`title`),e.get(`text`)])),a=()=>({...r.toJSON(),...Object.fromEntries([...i()].map(([e,t])=>[e,t.toString()]))});function o(e,t){let a=i().get(e);a?a.toString()!==t&&n.transact(()=>{a.delete(0,a.length),a.insert(0,t)}):r.get(e)!==t&&r.set(e,t)}function s(e){r.delete(e);for(let[n,r]of t)r.get(`type`)===`document`&&r.get(`title`)===e&&t.delete(n)}var c=`This is a small shell that runs in your browser. Python is the real thing.

  python3 FILE   run a page       ls            list files
  node FILE      run JavaScript   cat FILE      show a file
  python3 -c '…' run a line       rm FILE       delete a file
  open FILE      put a file on a page
  echo, clear, help, and > FILE to save what a command prints

With a server, this window is a full Linux machine instead.
`,l=`\x1B[1;33mworkspace\x1B[0m $ `;function u(e){let t=[],n=null,r=``;for(let i=0;i<e.length;i++){let a=e[i];r?a===r?r=``:a===`\\`&&r===`"`&&/["\\]/.test(e[i+1]??``)?n+=e[++i]:n+=a:a===`"`||a===`'`?(r=a,n??=``):a===`\\`&&i+1<e.length?n=(n??``)+e[++i]:/\s/.test(a)?(n!==null&&t.push(n),n=null):a===`>`?(n!==null&&t.push(n),n=null,e[i+1]===`>`?(t.push(`\0>>`),i++):t.push(`\0>`)):n=(n??``)+a}if(r)throw Error(`Missing closing ${r}`);return n!==null&&t.push(n),t}var d=class t{id;write;static all=new Map;line=``;at=0;history=[];recall=0;worker=null;stopJob=null;busy=!1;constructor(e,n){this.id=e,this.write=n,t.all.set(e,this),n(`A small shell in your browser. Python is real: try \x1B[1mpython3 average.py\x1B[0m, or \x1B[1mhelp\x1B[0m.\r
\r
`+l)}close(){this.stopJob?.(),this.worker?.terminate(),t.all.delete(this.id)}input(e){if(this.busy){e.includes(``)&&this.interrupt();return}let t={"\x1B[A":()=>this.browse(-1),"\x1B[B":()=>this.browse(1),"\x1B[C":()=>{this.at=Math.min(this.line.length,this.at+1)},"\x1B[D":()=>{this.at=Math.max(0,this.at-1)},"\x1B[H":()=>{this.at=0},"\x1B[F":()=>{this.at=this.line.length},"\x1B[3~":()=>{this.line=this.line.slice(0,this.at)+this.line.slice(this.at+1)}};if(t[e])t[e](),this.redraw();else if(!e.startsWith(`\x1B`)){for(let t of e.replace(/\r\n?/g,`\r`)){if(t===`\r`||t===`
`){let e=this.line;this.at=e.length,this.redraw(),this.line=``,this.at=this.row=0,this.write(`\r
`),this.run(e).then(()=>this.write(l));return}t===``?this.at&&(this.line=this.line.slice(0,this.at-1)+this.line.slice(this.at),this.at--):t===``?(this.write(`^C\r
`+l),this.line=``,this.at=this.row=0):t===``?(this.line=this.line.slice(this.at),this.at=0):t===``?this.at=0:t===``?this.at=this.line.length:t===`\f`?this.write(`\x1B[2J\x1B[H`):t===`	`?this.complete():t>=` `&&(this.line=this.line.slice(0,this.at)+t+this.line.slice(this.at),this.at+=t.length)}this.redraw()}}row=0;redraw(){let e=e=>e>0?`[${e}A`:``,t=e=>12+e,n=t(this.line.length),r=t(this.at),i=n%96==0?`\r
`:``;this.write(e(this.row)+`\r\x1B[J\x1B[1;33mworkspace\x1B[0m $ `+this.line+i+e(Math.floor(n/96)-Math.floor(r/96))+`[${r%96+1}G`),this.row=Math.floor(r/96)}browse(e){this.recall=Math.max(0,Math.min(this.history.length,this.recall+e)),this.line=this.history[this.recall]??``,this.at=this.line.length}complete(){let e=this.line.slice(0,this.at).split(` `).pop(),t=Object.keys(a()).filter(t=>e&&t.startsWith(e));if(t.length===1){let n=t[0].slice(e.length)+` `;this.line=this.line.slice(0,this.at)+n+this.line.slice(this.at),this.at+=n.length}}interrupt(){this.stopJob&&(this.write(`^C\r
`),this.stopJob())}async type(e){if(this.busy)throw Error(`The terminal is busy with another program.`);this.line=e,this.at=e.length,this.redraw(),this.line=``,this.at=this.row=0,this.write(`\r
`);let t=await this.run(e);return this.write(l),t}async run(t){if(!t.trim())return{output:``,exit:0};this.history.at(-1)!==t&&this.history.push(t),this.recall=this.history.length,this.busy=!0;let n=``,r=null,i=e=>{n+=e,r||this.write(e.replace(/\r?\n/g,`\r
`))},s=e=>(n+=e,this.write(e.replace(/\r?\n/g,`\r
`)),1),c;try{let l=u(t),d=l.findIndex(e=>e===`\0>`||e===`\0>>`);if(d>=0){if(!l[d+1]||!e.test(l[d+1]))throw Error(`Give a file name after >`);r=[l[d+1],l[d]===`\0>>`],l.splice(d,2)}c=await this.command(l,i,s),r&&o(r[0],(r[1]?a()[r[0]]??``:``)+n)}catch(e){c=s(e.message+`
`)}return this.busy=!1,n&&!n.endsWith(`
`)&&!r&&this.write(`\r
`),{output:n,exit:c}}async command([e,...n],r,i){let o=a(),l=n.find(e=>!e.startsWith(`-`)&&!(e in o));switch(e){case void 0:return 0;case`help`:return r(c),0;case`clear`:return this.write(`\x1B[2J\x1B[3J\x1B[H`),0;case`pwd`:return r(`/workspace
`),0;case`echo`:return r(n.join(` `)+`
`),0;case`true`:return 0;case`false`:return 1;case`ls`:return r(Object.keys(o).sort().join(`
`)+(Object.keys(o).length?`
`:``)),0;case`cat`:case`rm`:case`open`:if(!n.length)return i(`${e}: give a file name
`);if(l)return i(`${e}: ${l}: there is no such file
`);for(let i of n)e===`cat`?r(o[i]):e===`rm`?s(i):t.openPage(i,o[i]);return 0;case`python`:case`python3`:case`node`:{let t=n[0],a={...o};if(!t)return i(`${e}: give a file to run, for example ${e} ${e===`node`?`app.js`:`average.py`}
`);let s=t===(e===`node`?`-e`:`-c`);if(s)t=`.line`,a[t]=n[1]??``;else if(!(t in o))return i(`${e}: ${t}: there is no such file
`);return this.program(e===`node`?`js`:`python`,t,s?[`-c`,...n.slice(2)]:n,a,r)}default:return i(`${e}: not in this small shell. Type help to see what is.
`)}}static openPage=()=>{};static loaded=!1;program(n,r,i,a,s){n===`python`&&!t.loaded&&this.write(`\x1B[2mFetching Python (about 5 MB, once)…\x1B[0m`);let c=n===`python`&&!t.loaded,l=this.worker??=new Worker(new URL(new URL(`worker-BtPOJwe9.js`,import.meta.url).href,``+import.meta.url),{type:`module`});return new Promise(u=>{let d=0,f=!c,p=()=>{f||(f=!0,this.write(`\r\x1B[K`))},m=e=>{p(),this.stopJob=null,l.onmessage=l.onerror=null,u(e)},h=e=>{l.terminate(),this.worker=null,m(e)};this.stopJob=()=>h(130),l.onerror=e=>{s(`Could not run this here: ${e.message}
`),h(1)},l.onmessage=({data:r})=>{if(r.out&&(p(),d+=r.out.length,s(r.out),d>2e6&&(s(`
Stopped: too much output.
`),h(1))),r.exit!==void 0){if(n===`python`&&(t.loaded=!0),r.files)for(let[t,n]of Object.entries(r.files))t!==`.line`&&e.test(t)&&n!==a[t]&&n.length<5e5&&o(t,n);m(r.exit)}},l.postMessage({base:new URL(`.`,document.baseURI).href,lang:n,name:r,argv:i,files:a})})}};export{u as n,d as t};