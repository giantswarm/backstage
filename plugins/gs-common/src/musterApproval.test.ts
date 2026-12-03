import { isApprovalView, type ApprovalView } from './musterApproval';

const view: ApprovalView = {
  id: 'ABC',
  status: 'pending',
  heading: 'Approve this action?',
  message: 'A tool needs approval.',
  tool: { title: 'Update', name: 'update', kind: 'tool' },
  changesData: true,
  arguments: [],
  why: { setting: 'ask', source: 'connector' },
  actsFor: { subject: 'person', issuer: 'https://issuer.example' },
  callerKind: 'person bearer',
  canonicalArguments: '{}',
  argumentsHash: 'arguments-hash',
  expiresAt: '2026-12-01T12:00:00Z',
  digest: 'displayed-digest',
};

describe('isApprovalView', () => {
  it('accepts a view with absent optional fields and empty argument lists', () => {
    expect(isApprovalView(view)).toBe(true);
  });

  it('accepts nested display values without discarding additive fields', () => {
    const value = {
      ...view,
      tool: { ...view.tool, exposed: 'x_connector_update' },
      agent: { namespace: 'agents', name: 'helper', displayName: 'Helper' },
      connector: { displayName: 'Connector', server: 'connector' },
      changes: [{ field: 'name', old: 'before', new: 'after' }],
      arguments: [
        { key: 'name', label: 'Name', value: '"after"', type: 'string' },
      ],
      preset: [{ key: 'label', label: 'Label', value: '"value"' }],
      steps: [
        {
          id: 'one',
          label: 'First',
          tool: 'update',
          asks: true,
          workflow: 'nested',
          arguments: [],
        },
      ],
      agentSays: 'Please update it.',
      session: '',
      client: 'portal',
      installation: 'home',
      futureField: { enabled: true },
    };
    expect(isApprovalView(value)).toBe(true);
    expect(isApprovalView({ ...value, status: 'approved' })).toBe(true);
    expect(isApprovalView({ ...value, status: 'declined' })).toBe(true);
    expect(isApprovalView({ ...value, status: 'expired' })).toBe(true);
  });

  it.each([
    'id',
    'status',
    'heading',
    'message',
    'callerKind',
    'canonicalArguments',
    'argumentsHash',
    'expiresAt',
    'digest',
    'tool',
    'why',
    'actsFor',
    'changesData',
    'arguments',
  ])('refuses a view missing required field %s', field => {
    const value: Record<string, unknown> = { ...view };
    delete value[field];
    expect(isApprovalView(value)).toBe(false);
  });

  it.each([
    null,
    [],
    { digest: 'displayed-digest' },
    { ...view, id: '' },
    { ...view, digest: '' },
    { ...view, status: '' },
    { ...view, expiresAt: 'not a date' },
    { ...view, heading: 1 },
    { ...view, tool: null },
    { ...view, tool: { title: 'Update', name: 'update' } },
    { ...view, tool: { ...view.tool, exposed: 1 } },
    { ...view, why: { setting: 'ask', source: null } },
    { ...view, actsFor: { subject: 'person' } },
    { ...view, actsFor: { ...view.actsFor, name: false } },
    { ...view, changesData: 'true' },
    { ...view, arguments: null },
    { ...view, arguments: [null] },
    { ...view, arguments: [{ key: 'name', label: 'Name', value: 1 }] },
    {
      ...view,
      arguments: [{ key: 'name', label: 'Name', value: 'x', type: [] }],
    },
    { ...view, changes: [{ field: 'name', old: 1, new: 'after' }] },
    { ...view, changes: {} },
    { ...view, preset: [null] },
    { ...view, steps: [null] },
    {
      ...view,
      steps: [{ id: 'one', label: 'First', tool: 'update', asks: 'true' }],
    },
    {
      ...view,
      steps: [{ id: 'one', label: 'First', tool: 'update', arguments: [null] }],
    },
    { ...view, agent: { name: 'helper', displayName: 1 } },
    { ...view, agent: null },
    { ...view, connector: { displayName: 'Connector', server: 1 } },
    { ...view, agentSays: {} },
    { ...view, session: 1 },
    { ...view, client: [] },
    { ...view, installation: null },
  ])('refuses malformed display data %j', value => {
    expect(isApprovalView(value)).toBe(false);
  });
});
