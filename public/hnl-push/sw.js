/* Independent DEV FCM worker. Never replace the HNL offline app-shell service worker.
   Only accept a data message with an opaque event id and DEV scope. */
const labels={crew:'Bảng theo dõi nhân công',warehouse_in:'Nhập kho',warehouse_out:'Xuất kho',acceptance:'Nghiệm thu',floorplan:'Mặt bằng',defect:'Defect',checklist:'Checklist'};
function canDisplay(data){
  return new Promise(resolve=>{
    const req=indexedDB.open('hnl-push-grants-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('grants');
    req.onerror=()=>resolve(false);
    req.onsuccess=()=>{
      const db=req.result;
      try{
        const tx=db.transaction('grants','readonly'),store=tx.objectStore('grants');
        const identity=store.get('activeUid'),grant=store.get(data.deliveryKey);
        tx.oncomplete=()=>{db.close();resolve(Boolean(identity.result && grant.result?.uid===identity.result && Array.isArray(grant.result.groups) && grant.result.groups.includes(data.group)));};
        tx.onerror=tx.onabort=()=>{db.close();resolve(false);};
      }catch{db.close();resolve(false);}
    };
  });
}
self.addEventListener('push',event=>{
  let data;try{data=event.data.json().data;}catch{return;}
  if(!data || data.environment!=='DEV'||!Object.prototype.hasOwnProperty.call(labels,data.group)||!(/^[a-f0-9]{64}$/).test(data.eventId)||!(/^[a-f0-9]{64}$/).test(data.deliveryKey))return;
  // Do not expose names, project IDs or values on a locked screen.
  event.waitUntil((async()=>{if(!await canDisplay(data))return;await self.registration.showNotification('HNL QLTC', {
    body:'Có cập nhật mới: '+labels[data.group],tag:'hnl-push-'+data.eventId,renotify:false,
    icon:'/hnl-logo-original-192.png',data:{eventId:data.eventId,deliveryKey:data.deliveryKey,group:data.group}
  });})());
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const data=event.notification.data;
  if(!data||!/^[a-f0-9]{64}$/.test(data.eventId||'')||!/^[a-f0-9]{64}$/.test(data.deliveryKey||'')||!Object.prototype.hasOwnProperty.call(labels,data.group))return;
  event.waitUntil((async()=>{
    // A previously displayed notification cannot cross logout or opt-out.
    if(!await canDisplay(data))return;
    const target=new URL('/',self.location.origin);target.searchParams.set('hnlPushEvent',data.eventId);
    await self.clients.openWindow(target.href);
  })());
});
