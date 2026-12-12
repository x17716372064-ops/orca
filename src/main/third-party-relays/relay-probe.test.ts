import { expect, it } from 'vitest'
import { probeRelayModels } from './relay-probe'

it('requires usable model ids even for HTTP 200 responses', async () => {
  const probe = (body: string) =>
    probeRelayModels({
      protocol: 'openai',
      authMode: 'openai-api-key',
      baseUrl: 'https://relay.example',
      fetcher: async () => new Response(body)
    })
  for (const body of ['<html>Welcome</html>', '{"error":"invalid"}', '{"data":[]}']) {
    expect((await probe(body)).ok).toBe(false)
  }
  expect((await probe('{"data":[{"id":"one"}]}')).models).toEqual(['one'])
})
