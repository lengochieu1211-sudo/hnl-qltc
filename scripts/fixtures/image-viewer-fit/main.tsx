import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ImageViewerModal } from '../../../src/components/ImageViewerModal';
import '../../../src/index.css';

function sample(w: number, h: number): string {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"><rect width="100%" height="100%" fill="#94a3b8"/><rect width="20%" height="20%" fill="red"/><rect x="80%" width="20%" height="20%" fill="lime"/><rect y="80%" width="20%" height="20%" fill="blue"/><rect x="80%" y="80%" width="20%" height="20%" fill="yellow"/></svg>';
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
const images = [sample(600,1600),sample(1600,600),sample(800,800)];
function Fixture() {
  const [open,setOpen] = useState(false);
  const [index,setIndex] = useState(0);
  return <div style={{ transform: 'translateZ(0)', overflow: 'hidden', height: 80 }}>
    <button onClick={()=>{setIndex(0);setOpen(true);}}>Mở ảnh</button>
    <ImageViewerModal isOpen={open} onClose={()=>setOpen(false)} images={images} initialIndex={index} onIndexChange={setIndex}/>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
