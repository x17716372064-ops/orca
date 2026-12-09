import type { StructuredAgentSessionAdoption } from '../lifecycle/structured-session-adoption'
import type { StructuredAgentTranscriptImport } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { StructuredAgentDefinition } from '../../../native-chat/agent-launch/structured-agent-definitions'
import { structuredAgentSessionAdoptAttach } from '../../agent-session/ownership/structured-agent-session-create-adoption'

export function buildCreateSupportAdoption(args: {
  agent: string
  definition: StructuredAgentDefinition
  transcriptImport: StructuredAgentTranscriptImport | undefined
  adoption: StructuredAgentSessionAdoption | null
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
