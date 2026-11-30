(() => {
  const el = id => document.getElementById(id);
  const log = el('demo-log'), status = el('demo-status'), run = el('demo-run'), stop = el('demo-stop');
  const keyInput = el('demo-key'), toggle = el('demo-key-toggle');
  let controller = null, worker = null;
  const memory=new ConversationMemory(), workspaceFiles=new Map();
  const warning=el('demo-warning'), memoryList=el('demo-memory-list'), memoryCount=el('demo-memory-count');
  function warn(message){warning.textContent=message;warning.hidden=!message;}
  function renderMemory(){const items=memory.snapshot();memoryCount.textContent=items.length+' 条消息';memoryList.textContent=JSON.stringify(items,(k,v)=>k==='reasoning_content'?'[已保存并回传，界面不展示]':v,2);}
  renderMemory();
  const definitions = [
    {type:'function',function:{name:'write_file',description:'将 Python 代码写入浏览器虚拟工作区中的 .py 文件。',parameters:{type:'object',properties:{path:{type:'string'},content:{type:'string'}},required:['path','content']}}},
    {type:'function',function:{name:'read_file',description:'读取虚拟工作区内的 Python 文件。',parameters:{type:'object',properties:{path:{type:'string'}},required:['path']}}},
    {type:'function',function:{name:'run_python',description:'在浏览器中的 Python 运行环境执行工作区文件，返回退出码、标准输出和错误。',parameters:{type:'object',properties:{path:{type:'string'}},required:['path']}}}
  ];
  toggle.addEventListener('click',()=>{const show=keyInput.type==='password';keyInput.type=show?'text':'password';toggle.setAttribute('aria-label',show?'隐藏 API Key':'显示 API Key');toggle.setAttribute('aria-pressed',String(show));});
  function event(title, content) {
    const item = document.createElement('details'); item.className='demo-event';
    const summary = document.createElement('summary'); summary.textContent=title;
    const body=document.createElement('pre'); body.textContent=typeof content==='string'?content:JSON.stringify(content,(k,v)=>k==='reasoning_content'?'[已回传，界面不展示]':v,2);
    item.append(summary,body); log.appendChild(item); log.scrollTop=log.scrollHeight;
  }
  const downloadUrls=[];
  function clearDownloads(){for(const url of downloadUrls)URL.revokeObjectURL(url);downloadUrls.length=0;}
  function addDownload(path, content, files){
    const url=URL.createObjectURL(new Blob([content],{type:'text/x-python;charset=utf-8'}));downloadUrls.push(url);
    let link=files.get(path);
    if(!link){link=document.createElement('a');link.className='demo-download';link.textContent='下载 '+path;link.download=path;log.appendChild(link);files.set(path,link);}
    link.href=url;log.scrollTop=log.scrollHeight;
  }
  // Blob worker works when the presentation itself is opened directly with file://.
  const workerSource = `
    importScripts('https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js');
    let pythonPromise;
    async function python(){ if(!pythonPromise) pythonPromise=loadPyodide(); return pythonPromise; }
    self.onmessage=async e=>{
      const {id,name,args}=e.data;
      try {
        if(!/^[a-zA-Z0-9_-]+\\.py$/.test(args.path||'')) throw Error('仅允许工作区内的 .py 文件名，例如 bubble.py');
        const py=await python(), path='/'+args.path;
        let result;
        if(name==='write_file'){
          if(typeof args.content!=='string'||args.content.length>30000) throw Error('文件内容无效或过长');
          py.FS.writeFile(path,args.content,{encoding:'utf8'});result='已写入 '+args.path+'（'+args.content.length+' 字符）';
        }else if(name==='read_file') result=py.FS.readFile(path,{encoding:'utf8'}).slice(0,30000);
        else if(name==='run_python'){
          const code=py.FS.readFile(path,{encoding:'utf8'});py.globals.set('_agent_source',code);py.globals.set('_agent_filename',args.path);
          const output=await py.runPythonAsync(\`
import io, json, contextlib, traceback
_agent_out, _agent_err = io.StringIO(), io.StringIO()
_agent_exit = 0
try:
    with contextlib.redirect_stdout(_agent_out), contextlib.redirect_stderr(_agent_err):
        exec(compile(_agent_source, _agent_filename, 'exec'), {'__name__': '__main__', '__file__': _agent_filename})
except BaseException:
    _agent_exit = 1
    traceback.print_exc(file=_agent_err)
json.dumps({'exit_code': _agent_exit, 'stdout': _agent_out.getvalue()[:10000], 'stderr': _agent_err.getvalue()[:10000]}, ensure_ascii=False)
\`);
          const o=JSON.parse(output);result='退出码: '+o.exit_code+'\\nstdout:\\n'+o.stdout+'\\nstderr:\\n'+o.stderr;
        }else throw Error('未知工具');
        self.postMessage({id,result});
      }catch(error){self.postMessage({id,error:String(error)});}
    };`;
  function startWorker() {
    const url=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}));
    try {return new Worker(url);} finally {URL.revokeObjectURL(url);}
  }
  let requestId=0;
  function executeTool(name,args){
    return new Promise((resolve,reject)=>{
      const id=++requestId, signal=controller.signal;
      const cleanup=()=>{clearTimeout(timer);worker?.removeEventListener('message',onMessage);worker?.removeEventListener('error',onError);signal.removeEventListener('abort',onAbort);};
      const onMessage=e=>{if(e.data.id!==id)return;cleanup();e.data.error?reject(Error(e.data.error)):resolve(e.data.result);};
      const onError=()=>{cleanup();reject(Error('Python 运行环境加载失败，请检查网络或 CDN 是否可访问。'));};
      const onAbort=()=>{cleanup();reject(new DOMException('已停止','AbortError'));};
      const timer=setTimeout(()=>{cleanup();worker?.terminate();worker=null;reject(Error('Python 运行环境加载或执行超时，请重试。'));},90000);
      worker.addEventListener('message',onMessage);worker.addEventListener('error',onError);signal.addEventListener('abort',onAbort,{once:true});worker.postMessage({id,name,args});
    });
  }
  async function chat(base,key,payload){
    const url=new URL(base.trim().replace(/\/+$/, ''));
    if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('Base URL 无效');
    if(!url.pathname.endsWith('/chat/completions'))url.pathname=url.pathname.replace(/\/+$/,'')+'/chat/completions';
    let response;
    try{response=await fetch(url.href,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify(payload),signal:controller.signal});}
    catch(err){if(err.name==='AbortError')throw err;throw Error('无法连接 API。请检查网络、Base URL，以及服务商是否允许浏览器跨域访问。');}
    const raw=await response.text();let result;try{result=JSON.parse(raw);}catch{throw Error('API 返回了非 JSON 响应（HTTP '+response.status+'）');}
    if(!response.ok){
      if(response.status===401)throw Error('API Key 无效或已失效，请检查后重试。');
      if(response.status===403)throw Error('API 拒绝访问，请检查密钥权限、账户状态和模型权限。');
      if(response.status===429)throw Error('请求过于频繁或额度受限，请检查账户并稍后重试。');
      throw Error('API 请求失败（HTTP '+response.status+'）：'+(result.error?.message||result.message||'请检查配置'));
    }
    return result;
  }
  run.addEventListener('click',async()=>{
    const key=keyInput.value.trim(), base=el('demo-base').value.trim(), model=el('demo-model').value.trim(), task=el('demo-task').value.trim();
    warn('');
    if(!key){warn('请先填写 API Key。');keyInput.focus();return;}
    if(!base){warn('请填写 Base URL。');el('demo-base').focus();return;}
    if(!model){warn('请填写模型名称。');el('demo-model').focus();return;}
    if(!task){warn('请输入任务或问题。');el('demo-task').focus();return;}
    try{const u=new URL(base);if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)throw Error();}catch{warn('Base URL 无效，请输入完整的 http 或 https 地址。');return;}
    const messages=memory.start(el('demo-system').value,task);
    controller=new AbortController();run.disabled=true;stop.disabled=false;clearDownloads();log.replaceChildren();
    const files=new Map(), runDate=new Date();
    event('初始 messages · 系统提示词 + 历史记忆 + 当前输入',messages);
    try {
      for(let turn=1;turn<=12;turn++) {
        status.textContent=`Agent loop · 第 ${turn} 轮`;
        event(`第 ${turn} 轮 · Runtime 将上下文和工具定义发送给 LLM`,{messages,available_tools:definitions.map(x=>x.function.name)});
        const payload={model,messages,tools:definitions,tool_choice:'auto'};
        const isDeepSeek=new URL(base).hostname.toLowerCase()==='api.deepseek.com';
        if(isDeepSeek) payload.thinking={type:el('demo-reasoning').value==='on'?'enabled':'disabled'};
        else if(el('demo-reasoning').value==='on')payload.reasoning_effort='high';
        const response=await chat(base,key,payload);
        const choice=response.choices?.[0], message=choice?.message;
        if(!message)throw Error('API 返回中没有 choices[0].message，请检查接口兼容性。');
        const calls=message.tool_calls || [];
        const assistant={role:'assistant',content:message.content ?? null};
        if(calls.length) assistant.tool_calls=calls;
        if(message.reasoning_content != null)assistant.reasoning_content=message.reasoning_content;
        messages.push(assistant);
        event(`第 ${turn} 轮 · LLM 输出${calls.length?' / 选择工具':' / 最终答复'}`,{content:message.content,tool_calls:calls,说明:'这是模型实际返回的可观察内容。'});
        if(!calls.length){if(choice.finish_reason==='length')throw Error('模型输出达到长度上限，任务可能尚未完成。');memory.commit(messages);renderMemory();status.textContent='运行完成';el('demo-task').value='';for(const link of files.values())link.click();return;}
        for(const call of calls){
          if(call.type!=='function'||!call.function)throw Error('收到不支持的工具调用类型');
          let result;
          try{
            const args=JSON.parse(call.function.arguments||'{}');
            event(`Tool calling · ${call.function.name}（模型提出）`,{id:call.id,arguments:args});
            status.textContent=`Runtime · ${call.function.name}（首次加载 Python 可能需要一些时间）`;
            if(!worker){
              worker=startWorker();
              for(const [path,content] of workspaceFiles)await executeTool('write_file',{path,content});
            }
            const actualArgs={...args,path:agentFilename(args.path,runDate)};
            result=await executeTool(call.function.name,actualArgs);
            if(call.function.name==='write_file'){workspaceFiles.set(actualArgs.path,args.content);addDownload(actualArgs.path,args.content,files);}
          }catch(err){if(err.name==='AbortError')throw err;if(!worker)throw err;result='工具执行错误：'+err.message;warn(result+'；模型将收到错误并可尝试调整。');}
          event(`Runtime · ${call.function.name} 执行结果`,result);
          const toolMessage={role:'tool',tool_call_id:call.id,content:String(result)};
          messages.push(toolMessage);event('上下文更新 · 工具结果已追加，供下一轮 LLM 使用',toolMessage);
        }
      }
      status.textContent='达到 12 轮上限，已停止';warn('已达到 12 轮上限，本次未写入会话记忆。');event('Agent loop · 达到轮次上限','未收到最终答复，已停止以避免无限循环。');
    } catch(err) {
      status.textContent=err.name==='AbortError'?'已停止':'运行失败';
      const message=err.name==='AbortError'?'已停止，本次未写入会话记忆。':err.message;
      warn(message);event('运行状态',message);
      if(err.name==='AbortError'){worker?.terminate();worker=null;}
    } finally {run.disabled=false;stop.disabled=true;controller=null;}
  });
  stop.addEventListener('click',()=>controller?.abort());
  el('demo-memory-clear').addEventListener('click',()=>{if(controller){warn('请先停止当前运行，再清除记忆。');return;}memory.clear();workspaceFiles.clear();worker?.terminate();worker=null;renderMemory();warn('');status.textContent='记忆和工作区已清除';});
  el('demo-clear').addEventListener('click',()=>{if(controller)return;clearDownloads();log.replaceChildren();status.textContent='准备就绪';});
  function submitOnEnter(e){if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!run.disabled)run.click();}}
  el('demo-task').addEventListener('keydown',submitOnEnter);
  for(const id of ['demo-key','demo-base','demo-model'])el(id).addEventListener('keydown',submitOnEnter);
})();
