import type { Track } from '~/lib/shared/card'
import { BUTTON } from '../ui/Button'
import { Kbd } from '../ui/Kbd'

/** The choices of a card, numbered for `1` to `4`. Nothing marks the right one. */
export function Options({ options, lang, busy, label, onChoose }: { options: string[]; lang: Track; busy: boolean; label: string; onChoose: (option: string) => void }) {
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {options.map((option, i) => (
        <li key={option}>
          <button
            type="button"
            onClick={() => onChoose(option)}
            aria-disabled={busy}
            aria-keyshortcuts={String(i + 1)}
            className={`${BUTTON.secondary} w-full justify-start! py-2 text-left`}
          >
            <Kbd single>{String(i + 1)}</Kbd>
            <span lang={lang} className="type-reading">
              {option}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
