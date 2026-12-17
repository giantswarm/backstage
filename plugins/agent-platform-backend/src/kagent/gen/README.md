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
`github.com/giantswarm/kagent-upstream`, at commit

    a48cddbd693686327eafb901b92a7b372904884e

(the head of giantswarm/kagent-upstream#1022, the 2.0 line that serves
`kagent.api.v1`). Pin a release tag's commit SHA once the line is tagged, never
a branch: the consumed branch of the line is rebased and force-pushed.
Regenerate on every re-pin of the line and record the new tag and SHA here.

## Regenerate

```bash
# Export the protos of the pinned commit into a scratch directory.
git -C <kagent-upstream checkout> archive a48cddbd693686327eafb901b92a7b372904884e proto \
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

`system.proto` imports Substrate's `api/ateapi/v1/ateapi.proto`, which is why
`api/ateapi/v1/ateapi_pb.ts` is generated too.

Runtime: `@bufbuild/protobuf` v2 (`codegenv2`) with `@connectrpc/connect`.
