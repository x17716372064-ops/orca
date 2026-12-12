import { hasPersistedStructuredAgentSessionStore as hasPersistedStructuredAgentSessionStoreOnDisk } from '../../agent-session/records/agent-session-record-store-slot'
import { getProfileUserDataPath } from '../../../orca-profiles/profile-storage-paths'

export function hasPersistedStructuredAgentSessionStore(): boolean {
  return hasPersistedStructuredAgentSessionStoreOnDisk(getProfileUserDataPath())
}
