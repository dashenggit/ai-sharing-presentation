(function(root){
  class ConversationMemory {
    constructor(){this.items=[];}
    start(system,task){return [{role:'system',content:system},...structuredClone(this.items),{role:'user',content:task}];}
    commit(messages){this.items=structuredClone(messages.slice(1));}
    clear(){this.items=[];}
    snapshot(){return structuredClone(this.items);}
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={ConversationMemory};else root.ConversationMemory=ConversationMemory;
})(globalThis);
