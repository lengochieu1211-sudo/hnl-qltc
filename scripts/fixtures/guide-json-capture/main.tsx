import React from 'react';
import {createRoot} from 'react-dom/client';
import {ProjectManagerModal} from '../../../src/components/ProjectManagerModal';
import '../../../src/index.css';
const forbidden=()=>{document.body.dataset.fixtureUnexpectedWrite='true';throw new Error('Synthetic screenshot fixture: writes forbidden');};
createRoot(document.getElementById('root')!).render(<ProjectManagerModal isOpen initialTab="sync" activeProjectId="guide-demo-project" userRole="ADMIN" onClose={()=>{}} onRestoreData={forbidden} onFlushCurrentProject={forbidden} onSwitchProject={forbidden}/>);
