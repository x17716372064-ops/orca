import { defineCheck } from 'orca/testing'

export default defineCheck({
  empty: {},
  configured: {
    storage: {
      relay_manager_state: {
        version: 1,
        masterEnabled: true,
        profiles: [
          {
            id: 'relay-claude',
            name: 'Claude 中转站',
            protocol: 'anthropic',
            baseUrl: 'https://relay.example.com',
            authMode: 'anthropic-token',
            defaultModel: 'claude-sonnet-4-6',
            extraEnv: {},
            extraArgs: [],
            enabled: true,
            cachedModels: ['claude-sonnet-4-6'],
            lastTest: {
              ok: true,
              latencyMs: 88,
              status: 200,
              message: '连接成功 (88ms)',
              testedAt: 1700000000000
            },
            updatedAt: 1700000000000
          }
        ],
        bindings: {
          claude: {
            agentId: 'claude',
            enabled: true,
            profileId: 'relay-claude',
            envOverrides: {},
            argsOverride: []
          }
        },
        overrides: [],
        discoveredAgents: [],
        recentLogs: []
      }
    },
    secrets: {
      'relay_key:relay-claude': 'sk-ant-demo-secret-1234'
    }
  }
})
