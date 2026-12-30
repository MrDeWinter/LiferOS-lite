// Automation's tools (area `automation`, see ../areas.mjs): the person's flows in Activepieces (the Automation
// wing) and what they did. Same rules as crm.mjs: `needs` are all required, either `part.right` (`flows`, `runs`)
// or an outward action (`running`). Values in flows that look like keys or passwords are never shown.

const read = { readOnlyHint: true };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const change = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };
const remove = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };
const outward = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = (description) => ({ type: 'string', description });

const flowId = text('A flow’s id, as automation_list_flows gives it.');
const definition = {
  type: 'object',
  description:
    'The flow itself, as Activepieces keeps it: {"trigger": {…, "nextAction": {…}}, "schemaVersion": …} (automation_get_flow gives a flow’s, to change and send back). Values shown as ‹hidden› stay what they were.',
};

export const AUTOMATION_TOOLS = [
  {
    name: 'automation_list_flows',
    title: 'Flows',
    description: 'The person’s flows in Automation: id, name, whether it’s on, what starts it (the trigger), how many steps it has, whether its latest changes are published, and when it last changed.',
    needs: ['flows.read'],
    annotations: read,
    inputSchema: obj({ name: text('Only flows whose name has these words.'), on: { type: 'boolean', description: 'Only flows that are on (true) or off (false).' }, limit: { type: 'integer', minimum: 1, maximum: 100 } }),
  },
  {
    name: 'automation_get_flow',
    title: 'Read a flow',
    description: 'One flow whole: what starts it and each step in order (its piece and action, and its settings), and the flow itself as Activepieces keeps it (definition), to change and send back with automation_update_flow.',
    needs: ['flows.read'],
    annotations: read,
    inputSchema: obj({ flowId }, ['flowId']),
  },
  {
    name: 'automation_create_flow',
    title: 'Create a flow',
    description: 'Adds a flow to the person’s Automation, empty or from a definition (Activepieces’ flow JSON). It starts off: the person switches it on, or automation_update_flow does when this connection may run flows.',
    needs: ['flows.create'],
    annotations: write,
    inputSchema: obj({ name: text('The flow’s name.'), definition }, ['name']),
  },
  {
    name: 'automation_update_flow',
    title: 'Change a flow',
    description:
      'Changes a flow: its name, its steps (definition), publishing its latest changes, and switching it on or off. Switching on, and publishing a flow that’s on, let it run by itself: depending on this connection that’s done at once or first goes to the person for approval (see get_request).',
    needs: ['flows.edit'],
    annotations: change,
    inputSchema: obj({ flowId, name: { type: 'string' }, definition, publish: { type: 'boolean' }, on: { type: 'boolean', description: 'Switch it on (true) or off (false).' } }, ['flowId']),
  },
  {
    name: 'automation_delete_flow',
    title: 'Delete a flow',
    description: 'Deletes a flow and what it did. It can’t be undone.',
    needs: ['flows.delete'],
    annotations: remove,
    inputSchema: obj({ flowId }, ['flowId']),
  },
  {
    name: 'automation_list_runs',
    title: 'What flows did',
    description: 'The flows’ latest runs, newest first: which flow, whether it succeeded, failed or is still running, when, how long it took, and the step that failed.',
    needs: ['runs.read'],
    annotations: read,
    inputSchema: obj({ flowId: text('Only this flow’s runs.'), failed: { type: 'boolean', description: 'Only runs that failed.' }, limit: { type: 'integer', minimum: 1, maximum: 100 } }),
  },
  {
    name: 'automation_get_run',
    title: 'Read a run',
    description: 'One run whole: each step’s result in order, what it got and gave (cut short when long), and why it failed.',
    needs: ['runs.read'],
    annotations: read,
    inputSchema: obj({ runId: text('A run’s id, from automation_list_runs.') }, ['runId']),
  },
  {
    name: 'automation_run_flow',
    title: 'Run a flow',
    description:
      'Runs a flow that starts with a webhook (Catch Webhook), sending it data (payload) as the webhook would get it; wait gets the flow’s answer when it gives one. The flow has to be on. Depending on this connection it runs at once or first goes to the person for approval (see get_request).',
    needs: ['flows.read', 'running'],
    annotations: outward,
    inputSchema: obj({ flowId, payload: { type: 'object', description: 'The data it gets, as JSON.' }, wait: { type: 'boolean', description: 'Wait for the flow’s answer (when it returns one).' } }, ['flowId']),
  },
];
