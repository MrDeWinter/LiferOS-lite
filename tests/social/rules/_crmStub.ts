// A stand-in for the CRM's store: the few things Social's connector tools use of it. Requests for the person's approval
// are kept in a list the test reads, as the CRM keeps them as notifications.

export const asked: { id: string; personId: string; request: any; line?: string; state: string }[] = [];

export const crmState = () => ({
  spaces: [{ id: 'space-1', ownerId: 'tester', kind: 'sales', name: 'Private' }],
  notifications: asked.map((a) => ({ id: a.id, personId: a.personId, approval: { ...a.request, state: a.state } })),
});

export const isPrivateSpace = () => true;

export function requestApproval(personId: string, _target: unknown, agent: unknown, request: any, line?: string) {
  const item = { id: `ntf-${asked.length + 1}`, personId, request, line, state: 'waiting', agent };
  asked.push(item);
  return item;
}
