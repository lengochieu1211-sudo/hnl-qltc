import { changeTrial, startTrial, trialTotals } from './model.mjs';

const node=id=>document.getElementById(id);
const allowed = ['hnl-qltc-dev.web.app','hnl-qltc-dev.firebaseapp.com','localhost','127.0.0.1','[::1]'].includes(location.hostname);
if (!allowed) {
  node('unavailable').textContent='Kho mẫu chỉ có trên Web DEV.';
} else {
  if (location.hostname==='hnl-qltc-dev.firebaseapp.com') node('exit').href='https://hnl-qltc-dev.web.app/';
  node('unavailable').hidden=true;
  node('trial').hidden=false;
  const scenario=node('scenario'), qty=node('qty'), kind=node('kind'), message=node('feedback');
  let state=startTrial(), editing=null;
  const format=value=>value.toLocaleString('vi-VN')+' Thanh';
  const say=(value,error=false)=>{message.textContent=value;message.dataset.severity=error?'error':'ok';};
  const resetForm=()=>{
    editing=null;qty.value='1000';kind.value='out';
    node('cancel').hidden=true;node('form-title').textContent='Tạo phiếu mẫu';
  };
  const apply=(command)=>{
    try {
      const next=changeTrial(state,command);
      state=next;
      if (command.action!=='delete'||editing===command.id) resetForm();
      render();
      say(command.action==='delete'?'Đã xóa phiếu mẫu.':'Đã lưu phiếu mẫu.');
    } catch (error) {say(error.message,true);}
  };
  const render=()=>{
    const total=trialTotals(state);
    node('display-stock').textContent=format(total.display);
    node('available-stock').textContent=format(total.available);
    node('empty').hidden=state.rows.length>0;
    node('scenario-note').textContent=state.scenario==='normal'
      ?'Hai số tồn khớp nhau. Hãy xuất thử 1.000 Thanh.'
      :'Mô phỏng số dư chưa khớp. Hãy xuất 1.000 Thanh để thấy phiếu bị chặn.';
    node('history').replaceChildren(...state.rows.map(row=>{
      const li=document.createElement('li'), desc=document.createElement('span'), edit=document.createElement('button'), del=document.createElement('button');
      desc.textContent=`Mẫu #${row.id} · ${row.type==='in'?'Nhập':'Xuất'} ${format(row.qty)}`;
      for (const button of [edit,del]) {button.type='button';button.className='secondary';}
      edit.textContent='Sửa';edit.setAttribute('aria-label',`Sửa phiếu mẫu ${row.id}`);
      del.textContent='Xóa';del.setAttribute('aria-label',`Xóa phiếu mẫu ${row.id}`);
      edit.addEventListener('click',()=>{
        editing=row.id;qty.value=String(row.qty);kind.value=row.type;
        node('cancel').hidden=false;node('form-title').textContent=`Sửa phiếu mẫu #${row.id}`;say('');qty.focus();
      });
      del.addEventListener('click',()=>{
        if (confirm(`Xóa phiếu mẫu #${row.id} trong phiên này?`)) apply({action:'delete',id:row.id});
      });
      li.append(desc,edit,del);return li;
    }));
  };
  const restart=()=>{
    state=startTrial(scenario.value);resetForm();render();say('Đã mở lại dữ liệu mẫu.');
  };
  scenario.addEventListener('change',restart);
  node('reset').addEventListener('click',restart);
  node('cancel').addEventListener('click',()=>{resetForm();say('');});
  node('entry').addEventListener('submit',event=>{
    event.preventDefault();
    apply({action:editing===null?'create':'edit',id:editing,type:kind.value,qty:Number(qty.value)});
  });
  render();
}
