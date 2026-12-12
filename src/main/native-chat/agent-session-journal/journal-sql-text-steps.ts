import type { JournalWriterCommand } from './journal-writer-command'
import type { JournalSqlMessage } from './journal-sql-message-commit'

export function journalSqlTextSteps(
  steps: Extract<JournalWriterCommand['operation'], { kind: 'steps' }>['steps']
): JournalSqlMessage[] | null {
  if (steps.length === 0) {
    return null
  }
  const messages: JournalSqlMessage[] = []
  for (const step of steps) {
    if (step.kind !== 'resolved-item' || step.resolution.kind !== 'text-snapshot') {
      return null
    }
    messages.push({ ...step.resolution, options: step.options })
  }
  return messages
}
