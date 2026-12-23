import { SHORTCUTS } from './keys/keymap'
import { Dialog } from './ui/Dialog'

export function ShortcutsDialog({ singleKeys, onClose }: { singleKeys: boolean; onClose: () => void }) {
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      {!singleKeys && <p className="mb-4 type-body text-ink-muted">Single-key shortcuts are switched off in settings.</p>}
      <table className="w-full border-collapse text-left">
        <thead className="sr-only">
          <tr>
            <th scope="col">Keys</th>
            <th scope="col">What it does</th>
          </tr>
        </thead>
        <tbody>
          {SHORTCUTS.filter((s) => singleKeys || !s.single).map((s) => (
            <tr key={s.keys.join() + s.action} className="border-t border-border">
              <th scope="row" className="py-3 pr-4 align-baseline font-normal">
                <span className="flex flex-wrap items-baseline gap-3 type-data">
                  {s.keys.map((k) => (
                    <kbd key={k} className="font-mono">
                      {k}
                    </kbd>
                  ))}
                </span>
              </th>
              <td className="py-3 align-baseline type-body">{s.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  )
}
