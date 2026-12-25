const e=e=>postMessage(e);let t=``,n=0;const r=()=>{t&&e({out:t}),t=``,n=performance.now()},i=e=>{((t+=e).length>8192||performance.now()-n>40)&&r()};let a=null;async function o(e){let{loadPyodide:t}=await import(
/* @vite-ignore */
e+`pyodide/pyodide.mjs`),n=await t({indexURL:e+`pyodide/`}),r=new TextDecoder,a=e=>(i(r.decode(e,{stream:!0})),e.length);return n.setStdout({write:a,isatty:!0}),n.setStderr({write:a,isatty:!0}),n.setStdin({stdin:()=>null}),n.FS.mkdirTree(`/workspace`),n.runPython(`
import os, runpy, sys, traceback, types
def _run(name, argv):
    for k, m in list(sys.modules.items()):   # another page may have changed since
        if (getattr(m, "__file__", None) or "").startswith("/workspace/"): del sys.modules[k]
    sys.argv = list(argv)
    path = "/workspace/" + name
    main = types.ModuleType("__main__"); main.__file__ = path
    before = sys.modules["__main__"]; sys.modules["__main__"] = main
    try:
        with open(path) as f: exec(compile(f.read(), path, "exec"), main.__dict__)
        return 0
    except SystemExit as e:
        if e.code is None or isinstance(e.code, int): return e.code or 0
        print(e.code, file=sys.stderr); return 1
    except BaseException as e:
        traceback.print_exception(type(e), e, e.__traceback__ and e.__traceback__.tb_next); return 1
    finally:
        sys.modules["__main__"] = before
        sys.stdout.flush(); sys.stderr.flush()
if "/workspace" not in sys.path: sys.path.insert(0, "/workspace")
sys.dont_write_bytecode = True
`),n}async function s(e){let t=await(a??=o(e.base)),n=e=>`/workspace/`+e;for(let e of t.FS.readdir(`/workspace`))t.FS.isFile(t.FS.stat(n(e)).mode)&&t.FS.unlink(n(e));for(let[r,i]of Object.entries(e.files))t.FS.writeFile(n(r),i);t.FS.chdir(`/workspace`);let r=t.globals.get(`_run`),i=t.toPy(e.argv),s=r(e.name,i);r.destroy(),i.destroy();let c={};for(let e of t.FS.readdir(`/workspace`))t.FS.isFile(t.FS.stat(n(e)).mode)&&(c[e]=t.FS.readFile(n(e),{encoding:`utf8`}));return{exit:s,files:c}}async function c(e){let t=e=>{try{return typeof e==`string`?e:e instanceof Error?String(e.stack):typeof e==`object`?JSON.stringify(e,null,2):String(e)}catch{return String(e)}},n=(...e)=>i(e.map(t).join(` `)+`
`);try{return await new(Object.getPrototypeOf(async()=>{})).constructor(`console`,e.files[e.name])({log:n,info:n,debug:n,warn:n,error:n}),{exit:0,files:e.files}}catch(t){return n(`Uncaught ${t}`),{exit:1,files:e.files}}}onmessage=async({data:t})=>{try{let n=await(t.lang===`python`?s(t):c(t));r(),e(n)}catch(t){a=null,e({out:`Could not start: ${t}
`,exit:1})}};