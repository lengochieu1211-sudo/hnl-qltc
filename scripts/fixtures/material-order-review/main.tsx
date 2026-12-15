import React from 'react';
import {createRoot} from 'react-dom/client';
import {MaterialOrderReviewTable} from '../../../src/components/MaterialOrderReadOnlyReview';
import {buildMaterialOrderReadOnlyReview} from '../../../src/utils/materialOrderReadOnlyReview';
import {warehouseOrderKey} from '../../../src/utils/warehouseCatalogOrder';
import '../../../src/index.css';
const pid='SYNTHETIC';
const order=(name:string)=>{const itemKey=warehouseOrderKey('material',name,'Cây');return {id:encodeURIComponent(itemKey),data:{projectId:pid,itemKey,quantity:68,kgPerUnit:0.03,quantityExpression:'=12*5+8',kgPerUnitExpression:'=0,01*3',expectedDeliveryDate:'',revision:7}};};
const norm={id:'N1',data:{materialName:'Thanh thử mới',materialId:'MAT-LEGACY-aabbccdd',unit:'Cây'}};
const data=buildMaterialOrderReadOnlyReview(pid,[order('Thanh thử mới'),order('Vật tư chưa có ID')],[norm],[]);
const compact=new URLSearchParams(location.search).has('compact');
const retainedRows=[
  {key:warehouseOrderKey('material','Vật tư chưa có ID','Cây'),name:'Vật tư chưa có ID',unit:'Cây',values:{quantity:1000,kgPerUnit:6.76,quantityExpression:'',kgPerUnitExpression:''}},
  {key:warehouseOrderKey('material','Chỉ lưu tại máy','Cây'),name:'Chỉ lưu tại máy',unit:'Cây',values:{quantity:5,kgPerUnit:2,quantityExpression:'=2+3',kgPerUnitExpression:''}}
];
createRoot(document.getElementById('root')!).render(<main className="mx-auto max-w-5xl p-3">{compact?<details data-hnl-retained-material-order-drafts="true"><summary>Dữ liệu đặt hàng đã giữ lại (2)</summary><MaterialOrderReviewTable review={data} retainedRows={retainedRows}/></details>:<MaterialOrderReviewTable review={data}/>}</main>);
