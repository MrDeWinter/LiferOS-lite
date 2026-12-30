import React from 'react';

/** A Settings section's title, and in a few words where what's in it is kept. */
export const SectionHead: React.FC<{ title: string; scope: string; intro?: React.ReactNode }> = ({ title, scope, intro }) => (
  <>
    <div className="settings-head">
      <h3 className="settings-heading">{title}</h3>
      <span className="settings-scope">{scope}</span>
    </div>
    {intro && <p className="settings-intro">{intro}</p>}
  </>
);
