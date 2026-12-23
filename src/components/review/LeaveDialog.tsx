import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { GRADE_WORDS, type Failed } from './machine'

/** Asked on the way out when a save has failed. Staying is the default, and what Esc does. */
export function LeaveDialog({ failed, onAnswer }: { failed: Failed; onAnswer: (leave: boolean) => void }) {
  return (
    <Dialog title="Leave without saving?" onClose={() => onAnswer(false)}>
      <p id="leave-unsaved" className="type-body">
        {failed.kind === 'undo' ? (
          'The undo may not have gone through.'
        ) : failed.kind === 'step' ? (
          'The step after that grade may not be saved.'
        ) : (
          <>
            {GRADE_WORDS[failed.grade]} for <span lang={failed.lang}>{failed.word}</span> may not be saved. If it is not, the card stays due.
          </>
        )}
      </p>
      <div className="mt-6 flex flex-wrap gap-4">
        <Button variant="secondary" data-first-focus="" aria-describedby="leave-unsaved" onClick={() => onAnswer(false)}>
          Stay
        </Button>
        <Button variant="secondary" onClick={() => onAnswer(true)}>
          Leave
        </Button>
      </div>
    </Dialog>
  )
}
