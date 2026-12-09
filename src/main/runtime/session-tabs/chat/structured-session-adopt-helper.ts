import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { structuredAgentSessionAdoptAttach } from '../../agent-session/ownership/structured-agent-session-create-adoption'

type AttachInput = Parameters<typeof structuredAgentSessionAdoptAttach>[0]

export function buildCreateSupportAdoption(args: {
  agent: string
  definition: AttachInput['definition']
  transcriptImport:
    | {
        handleNamesTranscript?: AttachInput['handleNamesTranscript']
        conversationStore: (input: {
          accountHome: AgentSessionAccountHome
          launchEnv: Record<string, string>
        }) => AttachInput['conversationStore'] | null | undefined
      }
    | null
    | undefined
  adoption: {
    accountHome: AgentSessionAccountHome
    transcriptPath: string
    folder: string
    conversationName: string | undefined
  } | null
  launchEnv: Record<string, string>
  providerSessionId: string | undefined
  workspaceCwd: string
}) {
  const {
    agent,
    definition,
    transcriptImport,
    adoption,
    launchEnv,
    providerSessionId,
    workspaceCwd
  } = args
  if (!providerSessionId || !adoption) {
    return {}
  }
  return {
    adopt: structuredAgentSessionAdoptAttach({
      definition,
      handleNamesTranscript: transcriptImport!.handleNamesTranscript,
      ...(agent === 'codex'
        ? {
            conversationStore:
              transcriptImport!.conversationStore({
                accountHome: adoption.accountHome,
                launchEnv
              }) ?? undefined
          }
        : {}),
      transcriptPath: adoption.transcriptPath,
      providerSessionId,
      workspaceCwd: adoption.folder,
      conversationName: adoption.conversationName
    }),
    ...(adoption.folder !== workspaceCwd ? { hostLaunchDirectory: adoption.folder } : {})
  }
}
