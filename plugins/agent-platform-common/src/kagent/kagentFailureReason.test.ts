import {
  classifyFailureText,
  isCredentialsRefusedText,
  readInstanceFailureReason,
  readLoginRefusedTurn,
  readTaskFailureReason,
} from './kagentFailureReason';
import { normalizeTaskList } from './kagentSessionDetail';
import { A2aTaskWire } from './kagentTaskSchema';
import {
  tasksAskUserPending,
  tasksFailed,
  tasksRuntimeLost,
} from '../testFixtures';

/** A task in `state` whose status message says `text`. */
function task(state: string, message?: unknown): A2aTaskWire {
  return {
    id: 't1',
    contextId: 'c1',
    status: { state, ...(message === undefined ? {} : { message }) },
  } as A2aTaskWire;
}

function textMessage(text: string) {
  return {
    kind: 'message',
    messageId: 'm1',
    role: 'agent',
    parts: [{ kind: 'text', text }],
  };
}

describe('classifyFailureText', () => {
  it.each([
    // kagent's Go ADK model clients
    [
      'OpenAI chat completion request failed: POST "https://api.openai.com/v1/chat/completions": 404 Not Found',
    ],
    ['OpenAI responses request failed: 429 Too Many Requests'],
    ['anthropic API error: 529 overloaded'],
    ['SAP AI Core request failed: 503'],
    ['no running orchestration deployment found in SAP AI Core'],
    ['OPENAI_API_KEY environment variable is not set'],
    ['AZURE_OPENAI_ENDPOINT environment variable is not set'],
    [
      'operation error Bedrock Runtime: Converse, https response error StatusCode: 429, ThrottlingException',
    ],
    // the Claude Harness passes Claude Code's own words through
    ['API Error: 529 {"type":"error","error":{"type":"overloaded_error"}}'],
    // the Python ADK's LiteLLM errors
    ['litellm.RateLimitError: RateLimitError: OpenAIException'],
    // Gemini on Vertex AI
    ['Error 404, Message: Publisher Model `gemini-9` was not found'],
    ['{"code": "model_not_found"}'],
    ['anthropic API error: 401 Unauthorized invalid x-api-key'],
    // the Go ADK's A2A server, quoting a model client's streamed error
    [
      'llm error response (code STREAM_ERROR): "POST \\"http://agentgateway.agent-platform.svc:8081/v1/messages\\": 401 Unauthorized (Request-ID: req_011CgszuDCqiu7fWDhLTw29G) {\\"type\\":\\"error\\",\\"error\\":{\\"type\\":\\"authentication_error\\",\\"message\\":\\"invalid x-api-key\\"},\\"request_id\\":\\"req_011CgszuDCqiu7fWDhLTw29G\\"}"',
    ],
    ['llm error response: "anthropic API error: 529 overloaded"'],
    ['{"type":"error","error":{"type":"permission_error"}}'],
    ['litellm.ServiceUnavailableError: the model is overloaded'],
  ])('reads %s as model-unavailable', text => {
    expect(classifyFailureText(text)).toBe('model-unavailable');
  });

  it.each([
    ['failed to connect MCP client for kubernetes: 401 Unauthorized'],
    ['failed to create MCP toolset for github: connection refused'],
    ['failed to list MCP tools for muster: context deadline exceeded'],
    ['failed to resolve agent card for sre-agent: 404'],
  ])('reads %s as tool-failed', text => {
    expect(classifyFailureText(text)).toBe('tool-failed');
  });

  it.each([
    ['runtime lost: node is gone'],
    ['actor "ai-01a09e86" request timed out'],
    ['failed to connect to Session runtime'],
  ])('reads %s as runtime-lost', text => {
    expect(classifyFailureText(text)).toBe('runtime-lost');
  });

  it.each([
    ['Harness runtime execution failed'],
    [
      'anthropic API error: POST "https://api.anthropic.com/v1/messages": 400 Bad Request {"message":"Invalid field: authentication_error"}',
    ],
    ['Claude execution failed'],
    ['Codex execution failed'],
    ['output_validation_failed: root agent produced no result artifact'],
    // A tool call's own error goes back to the model; a turn that still
    // fails with it is not a tool that could not be reached.
    ['the tool returned an error: permission denied'],
    // A status code alone says nothing about who answered it.
    ['request failed with 503'],
    // The request was wrong, not the model unavailable: a new session or a
    // different request is the way out, not waiting for the model.
    [
      'OpenAI chat completion request failed: 400 Bad Request {"code": "context_length_exceeded"}',
    ],
    [
      'anthropic API error: 400 invalid_request_error: prompt is too long: 210000 tokens > 200000 maximum',
    ],
    ['API Error: 400 {"type":"invalid_request_error"}'],
    [
      'llm error response (code STREAM_ERROR): "POST \\"http://agentgateway.agent-platform.svc:8081/v1/messages\\": 400 Bad Request (Request-ID: req_011CgszuDCqiu7fWDhLTw29G) {\\"type\\":\\"error\\",\\"error\\":{\\"type\\":\\"invalid_request_error\\",\\"message\\":\\"max_tokens: must be greater than or equal to 1\\"}}"',
    ],
    [
      'llm error response (code STREAM_ERROR): "POST \\"http://agentgateway.agent-platform.svc:8081/v1/messages\\": 400 Bad Request {\\"type\\":\\"error\\",\\"error\\":{\\"type\\":\\"invalid_request_error\\",\\"message\\":\\"prompt is too long: 210000 tokens > 200000 maximum\\"}}"',
    ],
    // A streamed error says who answered, not that the model is unavailable.
    ['llm error response (code STREAM_ERROR): "unexpected EOF"'],
    // The SDK's status is the answer; a message index is not a status.
    [
      'llm error response (code STREAM_ERROR): "POST \\"http://agentgateway.agent-platform.svc:8081/v1/messages\\": 400 Bad Request {\\"type\\":\\"error\\",\\"error\\":{\\"type\\":\\"invalid_request_error\\",\\"message\\":\\"messages.403: `tool_use` ids were found without `tool_result` blocks immediately after\\"}}"',
    ],
    [
      'OpenAI chat completion request failed: 404 maximum context length is 128000 tokens',
    ],
    ['litellm.ContextWindowExceededError: input is too long'],
    ['litellm.BadRequestError: invalid tool schema'],
    ['litellm.ContentPolicyViolationError: refused'],
    ['Error 400, Message: Request contains an invalid argument.'],
    [
      'operation error Bedrock Runtime: Converse, StatusCode: 400, ValidationException: Input is too long',
    ],
    [''],
    [undefined],
  ])('reads %s as other', text => {
    expect(classifyFailureText(text)).toBe('other');
  });
});

describe('isCredentialsRefusedText', () => {
  it.each([
    [
      'llm error response (code STREAM_ERROR): "POST \\"http://agentgateway.agent-platform.svc:8081/v1/messages\\": 401 Unauthorized (Request-ID: req_1) {\\"type\\":\\"error\\",\\"error\\":{\\"type\\":\\"authentication_error\\",\\"message\\":\\"invalid x-api-key\\"}}"',
    ],
    [
      'OpenAI chat completion request failed: POST "https://api.openai.com/v1/chat/completions": 401 Unauthorized {"code": "invalid_api_key"}',
    ],
    ['{"type":"error","error":{"type":"permission_error"}}'],
    ['litellm.AuthenticationError: AnthropicException - invalid x-api-key'],
    ['litellm.PermissionDeniedError: model access denied'],
    ['anthropic API error: forbidden'],
    ['anthropic API error: 403 Forbidden'],
  ])('reads %s as refused credentials', text => {
    expect(isCredentialsRefusedText(text)).toBe(true);
  });

  it.each([
    ['llm error response: "anthropic API error: 529 overloaded"'],
    [
      'OpenAI chat completion request failed: POST "https://api.openai.com/v1/chat/completions": 429 Too Many Requests {"message":"authentication_error retry limit reached"}',
    ],
    [
      'OpenAI chat completion request failed: POST "https://api.openai.com/v1/chat/completions": 429 Too Many Requests {"message": "Limit 403, Used 403"}',
    ],
    ['litellm.RateLimitError: too many requests'],
    // A 403 that is not the provider's answer, in a failure of another class.
    ['failed to connect MCP client for github: 403 Forbidden'],
    [''],
    [undefined],
  ])('does not read %s as refused credentials', text => {
    expect(isCredentialsRefusedText(text)).toBe(false);
  });
});

describe('readTaskFailureReason', () => {
  it('classifies a failed turn from its status message', () => {
    const { tasks } = normalizeTaskList(tasksFailed);
    expect(readTaskFailureReason(tasks[tasks.length - 1])).toBe(
      'model-unavailable',
    );
  });

  it('reads a lost runtime off a failed turn', () => {
    const { tasks } = normalizeTaskList(tasksRuntimeLost);
    expect(readTaskFailureReason(tasks[tasks.length - 1])).toBe('runtime-lost');
  });

  it('classifies a rejected turn like a failed one', () => {
    expect(
      readTaskFailureReason(
        task('rejected', textMessage('anthropic API error: 503')),
      ),
    ).toBe('model-unavailable');
  });

  it('does not read a bare string message, as the session page does not', () => {
    expect(
      readTaskFailureReason(task('failed', 'runtime lost: node is gone')),
    ).toBe('other');
  });

  it('calls a failed turn without a message other', () => {
    expect(readTaskFailureReason(task('failed'))).toBe('other');
  });

  it.each(['completed', 'canceled', 'working', 'input-required', 'mystery'])(
    'gives no reason to a %s turn',
    state => {
      expect(
        readTaskFailureReason(task(state, textMessage('anthropic API error'))),
      ).toBeUndefined();
    },
  );

  it('gives no reason to a turn waiting on a question', () => {
    const { tasks } = normalizeTaskList(tasksAskUserPending);
    expect(readTaskFailureReason(tasks[tasks.length - 1])).toBeUndefined();
  });
});

describe('readInstanceFailureReason', () => {
  it('reads a lost runtime by its reason, whatever the message says', () => {
    expect(
      readInstanceFailureReason({
        reason: 'RUNTIME_LOST',
        message: 'anthropic API error',
      }),
    ).toBe('runtime-lost');
  });

  it('classifies any other failure by its message', () => {
    expect(
      readInstanceFailureReason({
        reason: 'PreparationFailed',
        message: 'failed to create MCP toolset for github: refused',
      }),
    ).toBe('tool-failed');
    expect(
      readInstanceFailureReason({
        reason: 'PreparationFailed',
        message: 'image pull failed',
      }),
    ).toBe('other');
  });

  it('calls an instance with no recorded failure other', () => {
    expect(readInstanceFailureReason(undefined)).toBe('other');
  });
});

describe('readLoginRefusedTurn', () => {
  const refused = (id: string, text: string, state = 'failed') => ({
    ...task(state, {
      ...textMessage(text),
      metadata: { 'kagent.dev/a2a/failure-reason': 'connection_required' },
    }),
    id,
  });
  const EXPIRED =
    'Codex execution failed: unexpected status 401 Unauthorized: Your authentication token has expired.';

  it('names the newest turn when the provider refused its login', () => {
    expect(
      readLoginRefusedTurn([task('completed'), refused('t2', EXPIRED)]),
    ).toBe('t2');
  });

  it('is undefined once a later turn did anything else', () => {
    expect(
      readLoginRefusedTurn([refused('t1', EXPIRED), task('completed')]),
    ).toBeUndefined();
  });

  it('is undefined for a refusal at the egress gateway', () => {
    expect(
      readLoginRefusedTurn([
        refused(
          't1',
          'unexpected status 403 Forbidden: actor egress policy denied',
        ),
      ]),
    ).toBeUndefined();
  });

  it('is undefined for a login never connected, as kagent 1.x marks it', () => {
    expect(
      readLoginRefusedTurn([
        refused(
          't1',
          'Codex execution failed: credential provider muster.giantswarm.io denied: no grant',
        ),
      ]),
    ).toBeUndefined();
  });

  it('is undefined for a failure kagent did not mark, and for no turn', () => {
    expect(
      readLoginRefusedTurn([task('failed', textMessage(EXPIRED))]),
    ).toBeUndefined();
    expect(readLoginRefusedTurn([])).toBeUndefined();
  });
});
