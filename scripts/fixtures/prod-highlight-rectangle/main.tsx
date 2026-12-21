import React from 'react';
import { createRoot } from 'react-dom/client';
import { ExportPdfModal } from '../../../src/components/ExportPdfModal';
import { plan,catalog,rooms } from './data';
import '../../../src/index.css';
createRoot(document.getElementById('root')!).render(<ExportPdfModal isOpen onClose={()=>{}} projectName="Fixture" userRole="ADMIN" defects={[]} checklist={[]} floorPlans={[plan]} roomProgressList={rooms} workVolumes={catalog}/>);
