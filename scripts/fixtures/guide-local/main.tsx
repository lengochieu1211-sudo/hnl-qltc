import React from 'react';
import { createRoot } from 'react-dom/client';
import { UserGuideCenter } from '../../../src/components/UserGuideCenter';
import '../../../src/index.css';
createRoot(document.getElementById('root')!).render(<main className="m-3 sm:m-6"><UserGuideCenter /></main>);
