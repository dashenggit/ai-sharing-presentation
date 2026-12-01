(() => {
  const el = id => document.getElementById(id);
  const log = el('demo-log'), status = el('demo-status'), run = el('demo-run'), stop = el('demo-stop');
  const keyInput = el('demo-key'), toggle = el('demo-key-toggle');
  const warning = el('demo-warning'), memoryList = el('demo-memory-list'), memoryCount = el('demo-memory-count');
  const serviceBadge = el('demo-service-status');
  let controller = null;
  const memory = new ConversationMemory();
  function warn(text){warning.textContent=text;warning.hidden=!text;}
  function renderMemory(){const items=memory.snapshot();memoryCount.textContent=items.length+' 条消息';memoryList.textContent=JSON.stringify(items,(k,v)=>k==='reasoning_content'?'[已保存并回传，界面不展示]':v,2);}
  renderMemory();
  function event(title, content) {
    const item=document.createElement('details');item.className='demo-event';
    const summary=document.createElement('summary');summary.textContent=title;
    const body=document.createElement('pre');body.textContent=typeof content==='string'?content:JSON.stringify(content,(k,v)=>k==='reasoning_content'?'[已回传，界面不展示]':v,2);
    item.append(summary,body);log.appendChild(item);log.scrollTop=log.scrollHeight;
  }
  const badSource='def bubble_sort(values):\n    return values\n\nassert bubble_sort([2, 1]) == [1, 2]\n';
  const goodSource='def bubble_sort(values):\n    result = list(values)\n    for end in range(len(result) - 1, 0, -1):\n        for index in range(end):\n            if result[index] > result[index + 1]:\n                result[index], result[index + 1] = result[index + 1], result[index]\n    return result\n\nassert bubble_sort([3, 1, 2]) == [1, 2, 3]\nassert bubble_sort([5, 5, 1]) == [1, 5, 5]\nassert bubble_sort([]) == []\nprint("assertions passed")\n';
  const replayCall=(id,name,args)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
  const replayEvents=[
    ['初始 messages · 系统提示词 + 当前任务',[{role:'system',content:'你是一个 Python 编码 Agent。本案例只支持 Python。'},{role:'user',content:'使用 Python 实现冒泡排序，并在断言失败时修复后重测。'}]],
    ['第 1 轮 · 模拟模型选择 write_file',{content:null,tool_calls:[replayCall('write-bad','write_file',{path:'bubble_sort.py',content:badSource})]}],
    ['Runtime · write_file 执行结果','已保存：presentation/2026-12-01_bubble_sort.py'],
    ['上下文更新 · 保存结果加入 messages',{role:'tool',tool_call_id:'write-bad',content:'已保存：presentation/2026-12-01_bubble_sort.py'}],
    ['第 2 轮 · 模拟模型选择 run_python',{content:null,tool_calls:[replayCall('run-bad','run_python',{path:'2026-12-01_bubble_sort.py'})]}],
    ['Runtime · run_python 执行结果',{exit_code:1,stdout:'',stderr:'AssertionError：bubble_sort([2, 1]) 未返回 [1, 2]',file:'presentation/2026-12-01_bubble_sort.py'}],
    ['上下文更新 · 失败结果加入 messages',{role:'tool',tool_call_id:'run-bad',content:JSON.stringify({exit_code:1,stderr:'AssertionError：bubble_sort([2, 1]) 未返回 [1, 2]'})}],
    ['第 3 轮 · 模拟模型根据错误选择修复',{content:null,tool_calls:[replayCall('write-good','write_file',{path:'bubble_sort.py',content:goodSource})]}],
    ['Runtime · write_file 保存修正版','已保存：presentation/2026-12-01_bubble_sort.py'],
    ['第 4 轮 · 模拟模型选择重新运行测试',{content:null,tool_calls:[replayCall('run-good','run_python',{path:'2026-12-01_bubble_sort.py'})]}],
    ['Runtime · run_python 执行结果',{exit_code:0,stdout:'assertions passed\n',stderr:'',file:'presentation/2026-12-01_bubble_sort.py'}],
    ['上下文更新 · 成功结果加入 messages',{role:'tool',tool_call_id:'run-good',content:JSON.stringify({exit_code:0,stdout:'assertions passed\n',stderr:''})}],
    ['第 5 轮 · 模拟模型输出最终答复','冒泡排序已修复，并通过普通输入、重复值和空列表的断言测试。']
  ];
  el('demo-replay').addEventListener('click',()=>{
    if(controller)return;
    warn('');log.replaceChildren();
    replayEvents.forEach(([title,content])=>event(title,content));
    status.textContent='预录回放完成 · 模拟模型';
  });
  const definitions=[
    {type:'function',function:{name:'write_file',description:'把 Python 源码保存到 presentation 文件夹。',parameters:{type:'object',properties:{path:{type:'string',description:'Python 文件名'},content:{type:'string',description:'完整 Python 源码'}},required:['path','content']}}},
    {type:'function',function:{name:'read_file',description:'读取 presentation 文件夹内已有的 Python 源码。',parameters:{type:'object',properties:{path:{type:'string'}},required:['path']}}},
    {type:'function',function:{name:'run_python',description:'用本机 Python 执行 presentation 文件并运行文件内的测试。返回退出码、标准输出、错误和实际保存路径。退出码非零表示失败，应修正源码并再次运行。',parameters:{type:'object',properties:{path:{type:'string'}},required:['path']}}}
  ];
  toggle.addEventListener('click',()=>{const show=keyInput.type==='password';keyInput.type=show?'text':'password';toggle.setAttribute('aria-label',show?'隐藏 API Key':'显示 API Key');toggle.setAttribute('aria-pressed',String(show));});
  async function refreshService(){
    if(location.origin!=='http://127.0.0.1:8765'){
      serviceBadge.textContent='请先启动本地 Python 服务，并从 http://127.0.0.1:8765/#2 打开本案例。';
      serviceBadge.className='demo-service-status is-error';run.disabled=true;return false;
    }
    try{
      const response=await fetch('/api/status',{cache:'no-store'});
      if(!response.ok)throw Error();
      const info=await response.json();
      serviceBadge.textContent='Python 服务已连接 · 文件保存至 '+info.directory;
      serviceBadge.className='demo-service-status is-ready';run.disabled=false;return true;
    }catch{
      serviceBadge.textContent='未连接本地 Python 服务。请启动下方命令，再打开 http://127.0.0.1:8765/#2';
      serviceBadge.className='demo-service-status is-error';run.disabled=true;return false;
    }
  }
  async function localTool(name,args){
    let response;
    try{response=await fetch('/api/tool',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,arguments:args}),signal:controller.signal});}
    catch(error){if(error.name==='AbortError')throw error;throw Error('本地 Python 服务未连接，请启动页面提示的服务。');}
    const data=await response.json();if(!response.ok)throw Error(data.error||'本地工具执行失败');return data.result;
  }
  async function chat(base,key,payload){
    const url=new URL(base.trim().replace(/\/+$/,''));
    if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('Base URL 无效');
    if(!url.pathname.endsWith('/chat/completions'))url.pathname=url.pathname.replace(/\/+$/,'')+'/chat/completions';
    let response;
    try{response=await fetch(url.href,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify(payload),signal:controller.signal});}
    catch(error){if(error.name==='AbortError')throw error;throw Error('无法连接 API。请检查网络、Base URL，以及服务商是否允许浏览器跨域访问。');}
    const raw=await response.text();let data;try{data=JSON.parse(raw);}catch{throw Error('API 返回非 JSON 响应（HTTP '+response.status+'）');}
    if(!response.ok){if(response.status===401)throw Error('API Key 无效或已失效，请检查后重试。');if(response.status===403)throw Error('API 拒绝访问，请检查密钥权限、账户状态和模型权限。');if(response.status===429)throw Error('请求过于频繁或额度受限，请检查账户并稍后重试。');throw Error('API 请求失败（HTTP '+response.status+'）：'+(data.error?.message||data.message||'请检查配置'));}
    return data;
  }
  function isCodingTask(text){return /(代码|编写|写一个|实现|程序|脚本|函数|算法|调试|修复.*代码|python|coding|code|program|script|implement|debug)/i.test(text);}
  function requestsOtherLanguage(text){return /\b(javascript|typescript|java|c\+\+|cpp|\bc\b|golang|go语言|rust|ruby|php|swift|kotlin|c#|csharp)\b|JavaScript|TypeScript|Java语言|C\+\+|Rust语言|Go语言/i.test(text);}
  function displayToolResult(name,result){
    if(name!=='run_python')return;
    try{
      const data=JSON.parse(result);
      if(data.exit_code===0){serviceBadge.textContent='Python 执行成功 · '+data.file;serviceBadge.className='demo-service-status is-ready';warn('');}
      else{serviceBadge.textContent='Python 执行失败（退出码 '+data.exit_code+'），Agent 正在读取错误并尝试修正。';serviceBadge.className='demo-service-status is-error';warn('程序或测试失败，错误已加入 messages，Agent 将修正后再次运行。');}
    }catch{}
  }
  run.addEventListener('click',async()=>{
    warn('');
    if(location.origin!=='http://127.0.0.1:8765'){warn('请先启动本地 Python 服务，并通过 http://127.0.0.1:8765/#2 打开案例。');return;}
    if(run.disabled){warn('本地 Python 服务未连接。请启动页面提示的服务。');return;}
    const key=keyInput.value.trim(),base=el('demo-base').value.trim(),model=el('demo-model').value.trim(),task=el('demo-task').value.trim();
    if(!key){warn('请先填写 API Key。');keyInput.focus();return;}
    if(!base){warn('请填写 Base URL。');el('demo-base').focus();return;}
    if(!model){warn('请填写模型名称。');el('demo-model').focus();return;}
    if(!task){warn('请输入任务或问题。');el('demo-task').focus();return;}
    try{const u=new URL(base);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)throw Error();}catch{warn('Base URL 无效，请填写完整的 http 或 https 地址。');return;}
    const coding=isCodingTask(task)&&!requestsOtherLanguage(task), messages=memory.start(el('demo-system').value,task), runDate=new Date();
    let lastRunExit=null, savedPath='';
    controller=new AbortController();run.disabled=true;stop.disabled=false;log.replaceChildren();
    event('初始 messages · 系统提示词 + 历史消息 + 当前任务',messages);
    try{
      for(let turn=1;turn<=20;turn++){
        status.textContent='Agent loop · 第 '+turn+' 轮';
        event('第 '+turn+' 轮 · Runtime 将 messages 和工具定义发送给 LLM',{messages,available_tools:definitions.map(item=>item.function.name)});
        const payload={model,messages,tools:definitions,tool_choice:'auto'};
        const isDeepSeek=new URL(base).hostname.toLowerCase()==='api.deepseek.com';
        if(isDeepSeek)payload.thinking={type:el('demo-reasoning').value==='on'?'enabled':'disabled'};else if(el('demo-reasoning').value==='on')payload.reasoning_effort='high';
        const response=await chat(base,key,payload),choice=response.choices?.[0],message=choice?.message;
        if(!message)throw Error('API 响应没有 choices[0].message。');
        const calls=message.tool_calls||[],assistant={role:'assistant',content:message.content??null};
        if(calls.length)assistant.tool_calls=calls;if(message.reasoning_content!=null)assistant.reasoning_content=message.reasoning_content;messages.push(assistant);
        event('第 '+turn+' 轮 · LLM '+(calls.length?'选择工具':'输出回答'),{content:message.content,tool_calls:calls,说明:'展示模型实际返回的文本与工具调用。'});
        if(!calls.length){
          if(choice.finish_reason==='length')throw Error('模型输出达到长度上限。');
          if(coding&&lastRunExit!==0){messages.push({role:'user',content:lastRunExit===null?'任务尚未验证完成。请使用可用工具实现并运行 Python 代码，根据验证结果修正；确认成功后再总结。':'上次 Python 运行或测试未通过。请根据工具返回的错误继续修正并再次验证；成功后再总结。'});event('Agent loop · 要求完成实际运行与验证',messages.at(-1));continue;}
          memory.commit(messages);renderMemory();status.textContent='运行完成';el('demo-task').value='';return;
        }
        for(const call of calls){
          if(call.type!=='function'||!call.function)throw Error('模型返回了不支持的工具类型。');
          let result;
          try{
            const args=JSON.parse(call.function.arguments||'{}');event('Tool calling · '+call.function.name+'（模型提出）',{id:call.id,arguments:args});
            status.textContent='Runtime · '+call.function.name;
            if(args.path)args.path=agentFilename(args.path,runDate);
            result=await localTool(call.function.name,args);
            if(call.function.name==='write_file'){const pathMatch=String(result).match(/已保存：([^\r\n]+)/);if(pathMatch)savedPath=pathMatch[1];lastRunExit=null;}
            if(call.function.name==='run_python'){try{lastRunExit=JSON.parse(result).exit_code;}catch{lastRunExit=1;}displayToolResult(call.function.name,result);}
          }catch(error){if(error.name==='AbortError')throw error;result='工具错误：'+error.message;lastRunExit=call.function.name==='run_python'?1:lastRunExit;warn(result+'；错误已回传给模型。');}
          event('Runtime · '+call.function.name+' 执行结果',result);
          const toolMessage={role:'tool',tool_call_id:call.id,content:String(result)};messages.push(toolMessage);event('上下文更新 · 工具结果已加入 messages',toolMessage);
        }
      }
      status.textContent='达到 20 轮上限';warn('已达到 20 轮上限，任务尚未确认完成。'+(savedPath?' 已保存文件：'+savedPath:''));event('Agent loop · 安全停止','达到最大轮数，停止自动运行。');
    }catch(error){status.textContent=error.name==='AbortError'?'已停止':'运行失败';const message=error.name==='AbortError'?'已停止，本轮未写入会话记忆。':error.message;warn(message);event('运行状态',message);}
    finally{run.disabled=false;stop.disabled=true;controller=null;refreshService();}
  });
  stop.addEventListener('click',()=>controller?.abort());
  el('demo-memory-clear').addEventListener('click',()=>{if(controller){warn('请先停止当前运行，再清除记忆。');return;}memory.clear();renderMemory();warn('');status.textContent='会话记忆已清除；已保存的 Python 文件保留。'});
  el('demo-clear').addEventListener('click',()=>{if(controller)return;log.replaceChildren();status.textContent='准备就绪';});
  function submitOnEnter(e){if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!run.disabled)run.click();}}
  el('demo-task').addEventListener('keydown',submitOnEnter);for(const id of ['demo-key','demo-base','demo-model'])el(id).addEventListener('keydown',submitOnEnter);
  refreshService();
})();
