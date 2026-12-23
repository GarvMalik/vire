/**
 * One keyboard stack. Page shortcuts live in the base; a dialog pushes a layer above it, and while
 * any layer is open only the top one hears anything.
 */
import type { Command } from './keymap'

/** Returns true when the command was used. */
export type Handler = (command: Command) => boolean

export function createLayers() {
  const base: { handler: Handler }[] = []
  const modal: { handler: Handler }[] = []

  const add = (list: { handler: Handler }[], handler: Handler) => {
    const entry = { handler }
    list.push(entry)
    return () => {
      const at = list.indexOf(entry)
      if (at >= 0) list.splice(at, 1)
    }
  }

  return {
    listen: (handler: Handler) => add(base, handler),
    open: (handler: Handler) => add(modal, handler),
    dispatch(command: Command): boolean {
      const top = modal.at(-1)
      if (top) return top.handler(command)
      // Newest first: the page before the shell.
      for (let i = base.length - 1; i >= 0; i--) {
        if (base[i]?.handler(command)) return true
      }
      return false
    },
  }
}

export type Layers = ReturnType<typeof createLayers>
