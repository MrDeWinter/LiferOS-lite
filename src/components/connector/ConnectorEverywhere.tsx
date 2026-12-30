import React, { useMemo } from 'react';
import { usePeople } from '../../lib/people';
import { useMyCrm } from '../../lib/crm/useMyCrm';
import { useConnections } from '../../lib/connector/client';
import { useConnectorRunner } from '../../lib/connector/runner';

/** Loads the person's CRM and runs their connections' calls in it. */
const ConnectorWork: React.FC<{ personId: string; people: Record<string, { name: string }> }> = ({ personId, people }) => {
  const source = useMyCrm();
  useConnectorRunner(personId, people, source !== null);
  return null;
};

/**
 * The CRM's connections (Settings → AI connections) work from any wing: while the person has at least one, their
 * AI apps' calls are run in this window (one window per person), whichever wing is open.
 */
export const ConnectorEverywhere: React.FC = () => {
  const { me, people } = usePeople();
  const live = useConnections(me.id);
  const names = useMemo(() => Object.fromEntries(people.map((p) => [p.id, { name: p.name }])), [people]);
  if (!live.available || live.connections.length === 0) return null;
  return <ConnectorWork personId={me.id} people={names} />;
};
