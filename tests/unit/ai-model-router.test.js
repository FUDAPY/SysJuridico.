const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');

const router = require('../../server/services/aiModelRouterService');
const { consultarFreeLlmApi, generarRespuestaIA } = require('../../server/services/aiProviderService');

const originalGet = axios.get;
const originalPost = axios.post;
const originalEnv = { ...process.env };

function restoreEnvironment() {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
}

test.afterEach(() => {
  axios.get = originalGet;
  axios.post = originalPost;
  restoreEnvironment();
  router.clearStateForTests();
});

test('model router resolves discovered IDs and rejects blocked providers/models', async () => {
  process.env.FREELLMAPI_BASE_URL = 'http://freellmapi.test/v1';
  axios.get = async () => ({
    data: {
      data: [
        { id: 'vendor/nemotron-3-ultra-550b' },
        { id: 'vendor/qwen3-8-27b' },
        { id: 'aihorde/unsafe-model' },
        { id: 'vendor/uncensored-model' },
        { id: 'vendor/heretic-model' },
      ],
    },
  });

  const chain = await router.getModelChain('EDITOR');
  assert.deepEqual(chain.map((model) => model.id), [
    'vendor/nemotron-3-ultra-550b',
    'vendor/qwen3-8-27b',
  ]);
  assert.equal(chain.some(router.isBlockedModel), false);
  assert.equal(router.isBlockedModel({ id: 'vendor/model-RP' }), true);
});

test('429 cools down the active model and falls through to the next model in the same request', async () => {
  process.env.FREELLMAPI_BASE_URL = 'http://freellmapi.test/v1';
  process.env.FREELLMAPI_TIMEOUT_MS = '1000';
  axios.get = async () => ({
    data: {
      data: [
        { id: 'vendor/nemotron-3-ultra-550b' },
        { id: 'vendor/qwen3-8-27b' },
      ],
    },
  });
  let calls = 0;
  axios.post = async (_url, payload) => {
    calls += 1;
    if (calls === 1) {
      assert.equal(payload.model, 'vendor/nemotron-3-ultra-550b');
      const error = new Error('rate limited');
      error.response = { status: 429 };
      throw error;
    }
    assert.equal(payload.model, 'vendor/qwen3-8-27b');
    return {
      data: {
        choices: [{ message: { content: 'respuesta de prueba' } }],
        usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 },
      },
    };
  };

  const result = await consultarFreeLlmApi({
    messages: [{ role: 'user', content: 'consulta de prueba' }],
    tarea: 'EDITOR',
  });

  assert.equal(result.text, 'respuesta de prueba');
  assert.equal(result.model, 'vendor/qwen3-8-27b');
  assert.equal(result.usage.totalTokens, 7);
  assert.equal(calls, 2);
  assert.equal(router.isCoolingDown('vendor/nemotron-3-ultra-550b'), true);
  assert.equal(router.getCooldownMs({ rate: 'rpm2' }), 65_000);
});

test('502, 503 and 504 responses also cool down and advance the model chain', async () => {
  process.env.FREELLMAPI_BASE_URL = 'http://freellmapi.test/v1';
  axios.get = async () => ({
    data: {
      data: [
        { id: 'vendor/nemotron-3-ultra-550b' },
        { id: 'vendor/qwen3-8-27b' },
      ],
    },
  });

  for (const status of [502, 503, 504]) {
    router.clearStateForTests();
    let calls = 0;
    axios.post = async () => {
      calls += 1;
      if (calls === 1) {
        const error = new Error(`provider returned ${status}`);
        error.response = { status };
        throw error;
      }
      return { data: { choices: [{ message: { content: 'ok' } }] } };
    };

    const result = await consultarFreeLlmApi({
      messages: [{ role: 'user', content: 'test' }],
      tarea: 'EDITOR',
    });
    assert.equal(result.model, 'vendor/qwen3-8-27b');
    assert.equal(router.isCoolingDown('vendor/nemotron-3-ultra-550b'), true);
    assert.equal(calls, 2);
  }
});

test('model discovery failure uses configured chain without exposing secrets', async () => {
  process.env.FREELLMAPI_BASE_URL = 'http://freellmapi.test/v1';
  delete process.env.FREELLMAPI_MODEL;
  delete process.env.FREELMMAPI_MODEL;
  delete process.env.LEXPY_AI_MODEL;
  axios.get = async () => {
    throw Object.assign(new Error('offline'), { code: 'ECONNREFUSED' });
  };

  const chain = await router.getModelChain('CHAT');
  assert.equal(chain[0].id, 'Nemotron 3.5 Lightning');
  assert.equal(chain.length, 7);
});

test('upstream FreeLLMAPI 401 becomes a gateway error, not a user authentication response', async () => {
  process.env.LEXPY_AI_PROVIDER = 'freellmapi';
  process.env.FREELLMAPI_BASE_URL = 'http://freellmapi.test/v1';
  axios.get = async () => ({
    data: { data: [{ id: 'vendor/nemotron-3.5-lightning' }] },
  });
  axios.post = async () => {
    const error = new Error('provider credentials rejected');
    error.response = { status: 401, data: { error: { message: 'provider auth rejected' } } };
    throw error;
  };

  await assert.rejects(
    generarRespuestaIA({ prompt: 'test provider auth', retornarDetalle: true }),
    (error) => error.statusCode === 502 && /FreeLLMAPI rechazó/.test(error.message)
  );
});
