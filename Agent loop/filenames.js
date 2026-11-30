(function(root){
  function makeFilename(path,date=new Date()) {
    if(typeof path!=='string'||!/^[-a-zA-Z0-9_]+\.py$/.test(path)) throw Error('仅允许工作区内的 .py 文件名，例如 bubble_sort.py');
    const datePart=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
    if(/^\d{4}-\d{2}-\d{2}_.+\.py$/.test(path))return path;
    return datePart+'_'+path;
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={makeFilename};else root.agentFilename=makeFilename;
})(globalThis);
