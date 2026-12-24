# Generated kagent protobuf / Connect code

TypeScript for the kagent API v2 control-plane services
(`kagent.api.v1.{SessionService, AgentService, AgentTemplateService,
HarnessService, ModelService, SystemService}`, with the `RuntimeState` and
`RuntimeOperation` enums of `runtime.proto`) and the A2A v1 service
(`lf.a2a.v1.A2AService`),
generated with [buf](https://buf.build) and the remote `buf.build/bufbuild/es`
plugin (protoc-gen-es v2, `target=ts`, `include_imports: true` so the
`buf/validate` and `google/api` descriptors the kagent protos import come out
too). Nothing here is edited by hand, and the Docker build needs neither buf nor
the protos.

## Source pin

The protos are taken from the kagent line the platform consumes,
`github.com/giantswarm/kagent-upstream`, at its release tag `v2.0.0-rc.2`, commit

    fad53e18d61821c7a4f0f968c361a1ffeb761318

(the 2.0 line, which serves `kagent.api.v1`). Pin a release tag's commit SHA,
never a branch: the consumed branch of the line is rebased and force-pushed.
Regenerate on every re-pin of the line and record the new tag and SHA here.

### kagent 1.x

`kagent/api/v1alpha1` and `ateapi_pb.ts` are generated the same way from the
release tag `v1.22.2`, commit

    b9af385b6cb53f33bc0fff5a02a826d498922547

for the installations still on kagent 1.x. Only `src/kagent/v1alpha1.ts` uses
them; delete both with it once no installation runs kagent 1.x.

## Regenerate

```bash
# Export the protos of the pinned commit into a scratch directory.
git -C <kagent-upstream checkout> archive fad53e18d61821c7a4f0f968c361a1ffeb761318 proto \
  | tar -x -C <scratch>

# Generate into this directory (buf resolves the buf.build deps named in buf.yaml).
cd <scratch>/proto
buf generate --template <this dir>/buf.gen.yaml -o <this dir> \
  --path kagent/api/v1/sessions.proto \
  --path kagent/api/v1/agents.proto \
  --path kagent/api/v1/runtime.proto \
  --path kagent/api/v1/agent_templates.proto \
  --path kagent/api/v1/harnesses.proto \
  --path kagent/api/v1/models.proto \
  --path kagent/api/v1/system.proto \
  --path a2a.proto
```

`google/rpc/error_details_pb.ts` holds the `google.rpc.ErrorInfo` that A2A
errors carry (A2A 1.0, section 10.6). No kagent proto imports it, so it is
generated on its own:

```bash
buf generate buf.build/googleapis/googleapis --template <this dir>/buf.gen.yaml \
  -o <this dir> --path google/rpc/error_details.proto
```

`system.proto` imports Substrate's `api/ateapi/v1/ateapi.proto`, which is why
`api/ateapi/v1/ateapi_pb.ts` is generated too.

Runtime: `@bufbuild/protobuf` v2 (`codegenv2`) with `@connectrpc/connect`.
