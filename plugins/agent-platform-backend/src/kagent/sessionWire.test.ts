import { fromBinary } from '@bufbuild/protobuf';
import { BinaryWriter, WireType } from '@bufbuild/protobuf/wire';
import { SessionSchema } from './gen/kagent/api/v1/sessions_pb';

describe('kagent session wire format', () => {
  it('decodes workspace data from the fork field numbers', () => {
    const volume = new BinaryWriter()
      .tag(2, WireType.LengthDelimited)
      .string('workspace-volume')
      .finish();
    const source = new BinaryWriter()
      .tag(1, WireType.LengthDelimited)
      .bytes(volume)
      .finish();
    const session = new BinaryWriter()
      .tag(10001, WireType.LengthDelimited)
      .bytes(source)
      .tag(10002, WireType.LengthDelimited)
      .string('giantswarm/devctl')
      .finish();

    expect(fromBinary(SessionSchema, session)).toMatchObject({
      volumeSource: { volume: { volumeHandle: 'workspace-volume' } },
      changed: ['giantswarm/devctl'],
    });
  });
});
