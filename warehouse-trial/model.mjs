const scenarios = Object.freeze({ normal: 2200, 'balance-zero': 0 });
const fail=(code, message)=>{throw Object.assign(new Error(message),{code});};
const delta=row=>row.type==='in'?row.qty:-row.qty;

export function startTrial(scenario='normal') {
  if (!Object.hasOwn(scenarios,scenario)) fail('TRIAL_SCENARIO','Tình huống không tồn tại.');
  return {scenario,opening:scenarios[scenario],nextId:1,rows:[]};
}

export function trialTotals(state) {
  const change=state.rows.reduce((total,row)=>total+delta(row),0);
  return {display:2200+change,available:state.opening+change};
}

export function changeTrial(state, command) {
  const rows=[...state.rows];
  const index=rows.findIndex(row=>row.id===command.id);
  let nextId=state.nextId;
  if (command.action==='delete') {
    if (index<0) fail('TRIAL_NOT_FOUND','Không còn phiếu mẫu này.');
    rows.splice(index,1);
  } else if (command.action==='create'||command.action==='edit') {
    if (command.type!=='in'&&command.type!=='out') fail('TRIAL_TYPE','Chọn nhập hoặc xuất kho.');
    if (!Number.isSafeInteger(command.qty)||command.qty<1||command.qty>1000000) fail('TRIAL_QUANTITY','Nhập số nguyên từ 1 đến 1.000.000 Thanh.');
    if (command.action==='edit') {
      if (index<0) fail('TRIAL_NOT_FOUND','Không còn phiếu mẫu này.');
      rows[index]={id:command.id,type:command.type,qty:command.qty};
    } else {
      if (rows.length>=100) fail('TRIAL_SESSION_LIMIT','Phiên có tối đa 100 phiếu. Hãy xóa bớt hoặc đặt lại mẫu.');
      rows.unshift({id:nextId++,type:command.type,qty:command.qty});
    }
  } else fail('TRIAL_ACTION','Thao tác không hợp lệ.');
  const next={...state,rows,nextId};
  if (trialTotals(next).available < 0) {
    const available=trialTotals(state).available-(index>=0?delta(state.rows[index]):0);
    fail('TRIAL_INSUFFICIENT_STOCK',
      command.action==='delete'?'Không thể xóa vì số dư mẫu sẽ âm.':`Tồn khả dụng ${Math.max(0,available).toLocaleString('vi-VN')} Thanh. Không thể ghi phiếu mẫu này.`);
  }
  return next;
}
