import React from 'react';
import ReactDOM from 'react-dom/client';
import { SiteApp } from './worldSite/SiteApp';
import './worldSite/site.css';

// world.html: a world published from LiferOS, read by anyone with its address (/w/<address>), or a preview handed
// over by the author's own LiferOS on this computer (?preview=<key>). Nothing of LiferOS itself loads here.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SiteApp />
  </React.StrictMode>,
);
