import { describe, expect, it } from 'vitest'
import { commandFor, type KeyPress } from '~/components/keys/keymap'
import { createLayers } from '~/components/keys/layers'

const press = (key: string, extra: Partial<KeyPress> = {}): KeyPress => ({
  key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, repeat: false, ...extra,
})

describe('REQ-017 keys', () => {
  it('maps the grades, undo, edit, help, capture and reveal', () => {
    expect(commandFor(press('1'), 'page', true)).toEqual({ type: 'grade', grade: 1 })
    expect(commandFor(press('4'), 'control', true)).toEqual({ type: 'grade', grade: 4 })
    expect(commandFor(press('z'), 'page', true)).toEqual({ type: 'undo' })
    expect(commandFor(press('z', { metaKey: true }), 'page', true)).toEqual({ type: 'undo' })
    expect(commandFor(press('z', { ctrlKey: true }), 'page', true)).toEqual({ type: 'undo' })
    expect(commandFor(press('E', { shiftKey: true }), 'page', true)).toEqual({ type: 'edit' })
    expect(commandFor(press('?', { shiftKey: true }), 'page', true)).toEqual({ type: 'help' })
    expect(commandFor(press('n'), 'page', true)).toEqual({ type: 'capture' })
    expect(commandFor(press(' '), 'page', true)).toEqual({ type: 'primary' })
    expect(commandFor(press('Escape'), 'text', true)).toEqual({ type: 'close' })
  })

  it('leaves Space to a focused control', () => {
    expect(commandFor(press(' '), 'control', true)).toBeNull()
  })

  it('takes [ however the layout types it', () => {
    expect(commandFor(press('['), 'page', true)).toEqual({ type: 'rail' })
    expect(commandFor(press('[', { altKey: true }), 'page', true)).toEqual({ type: 'rail' })
    expect(commandFor(press('[', { altKey: true, ctrlKey: true }), 'page', true)).toEqual({ type: 'rail' })
    expect(commandFor(press('[', { metaKey: true }), 'page', true)).toBeNull()
  })

  it('leaves browser shortcuts alone', () => {
    expect(commandFor(press('1', { metaKey: true }), 'page', true)).toBeNull()
    expect(commandFor(press('n', { ctrlKey: true }), 'page', true)).toBeNull()
    expect(commandFor(press('z', { metaKey: true, shiftKey: true }), 'page', true)).toBeNull()
  })
})

describe('REQ-018 shortcuts that do not misfire', () => {
  it('gives a text field its letters, digits and Cmd+Z', () => {
    for (const key of ['1', 'z', 'e', 'n', '?', ' ', '[']) expect(commandFor(press(key), 'text', true)).toBeNull()
    expect(commandFor(press('z', { metaKey: true }), 'text', true)).toBeNull()
    expect(commandFor(press('k', { metaKey: true }), 'text', true)).toEqual({ type: 'capture' })
  })

  it('lets Cmd or Ctrl+Z in an untouched answer field undo the last grade, and nothing else', () => {
    expect(commandFor(press('z', { metaKey: true }), 'fresh-answer', true)).toEqual({ type: 'undo' })
    expect(commandFor(press('z', { ctrlKey: true }), 'fresh-answer', false)).toEqual({ type: 'undo' })
    expect(commandFor(press('z', { metaKey: true, shiftKey: true }), 'fresh-answer', true)).toBeNull()
    for (const key of ['1', 'z', 'e', 'n', '?', ' ', '[']) expect(commandFor(press(key), 'fresh-answer', true)).toBeNull()
  })

  it('does nothing while text is being composed, or on a held key', () => {
    expect(commandFor(press('k', { metaKey: true, isComposing: true }), 'text', true)).toBeNull()
    expect(commandFor(press('3', { repeat: true }), 'page', true)).toBeNull()
  })

  it('can switch single-character shortcuts off, keeping the Cmd versions', () => {
    for (const key of ['1', 'z', 'e', 'n', '?', '[']) expect(commandFor(press(key), 'page', false)).toBeNull()
    expect(commandFor(press('z', { metaKey: true }), 'page', false)).toEqual({ type: 'undo' })
    expect(commandFor(press('k', { ctrlKey: true }), 'page', false)).toEqual({ type: 'capture' })
  })
})

describe('REQ-017 one keyboard stack', () => {
  it('lets only the top layer hear a command', () => {
    const layers = createLayers()
    const heard: string[] = []
    const say = (who: string, used: boolean) => () => {
      heard.push(who)
      return used
    }
    layers.listen(say('shell', true))
    layers.listen(say('page', false))
    layers.dispatch({ type: 'help' })
    expect(heard).toEqual(['page', 'shell'])

    heard.length = 0
    const close = layers.open(say('dialog', false))
    expect(layers.dispatch({ type: 'undo' })).toBe(false)
    expect(heard).toEqual(['dialog'])

    heard.length = 0
    close()
    layers.dispatch({ type: 'undo' })
    expect(heard).toEqual(['page', 'shell'])
  })
})
